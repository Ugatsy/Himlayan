<?php

namespace App\Support;

/**
 * Google matches redirect URIs character-for-character, so a stray slash is the
 * difference between a working sign-in and `Error 400: redirect_uri_mismatch`.
 *
 * The usual source is interpolating a callback path onto an APP_URL that already
 * ends in a slash: APP_URL=http://127.0.0.1:8000/ plus "/auth/google/callback"
 * yields "http://127.0.0.1:8000//auth/google/callback".
 */
class GoogleRedirectUri
{
    /**
     * Collapse repeated slashes in the path while preserving a meaningful
     * trailing slash, and drop surrounding whitespace.
     *
     * Non-absolute values (the bare "/auth/google/callback" default) are returned
     * untouched — normalising them would change what the provider receives rather
     * than fix a typo.
     */
    public static function normalize(?string $url): string
    {
        $url = trim((string) $url);

        if ($url === '') {
            return '';
        }

        $parts = parse_url($url);

        if ($parts === false || ! isset($parts['scheme'], $parts['host'])) {
            return $url;
        }

        $path = preg_replace('#/{2,}#', '/', $parts['path'] ?? '') ?? '';

        $normalized = $parts['scheme'].'://'.$parts['host'];

        if (isset($parts['port'])) {
            $normalized .= ':'.$parts['port'];
        }

        $normalized .= $path;

        if (isset($parts['query'])) {
            $normalized .= '?'.$parts['query'];
        }

        if (isset($parts['fragment'])) {
            $normalized .= '#'.$parts['fragment'];
        }

        return $normalized;
    }

    /**
     * Join a base URL with a path, tolerating a trailing slash on the base.
     */
    public static function join(string $base, string $path): string
    {
        return self::normalize(rtrim(trim($base), '/').'/'.ltrim(trim($path), '/'));
    }
}
