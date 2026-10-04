<?php

namespace App\Support;

/**
 * Builds the single-use password-invite link.
 *
 * The link is opened on the invitee's own machine, so it cannot be derived from
 * the request host or blindly from APP_URL. A developer box on
 * http://127.0.0.1:8000 produces a link only the sender can open — the invitee
 * clicks "Set your password" and gets nothing. The same raw-IP, non-HTTPS link
 * is also the single strongest reason Gmail files the message in Spam, because
 * a loopback host has no DNS, no SPF/DKIM alignment and no reputation.
 *
 * INVITE_BASE_URL pins the publicly reachable host for exactly this case;
 * APP_URL stays authoritative for everything else (session cookies, the Google
 * OAuth redirect URIs registered in the Cloud console).
 */
class InviteLink
{
    /**
     * Hosts that resolve to the sender's own machine. A link to any of these is
     * unusable by the recipient and should never be mailed as the only channel.
     */
    private const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]'];

    public static function for(string $token): string
    {
        $base = trim((string) config('invite.base_url'));

        if ($base !== '') {
            return GoogleRedirectUri::join($base, '/invite/'.$token);
        }

        return route('invite.show', ['token' => $token], absolute: true);
    }

    /**
     * True when the generated link can only be opened by this machine — i.e. the
     * admin must hand the link over another way rather than trust the inbox.
     */
    public static function pointsToLoopback(): bool
    {
        $host = parse_url(self::for('probe'), PHP_URL_HOST);

        if (! is_string($host) || $host === '') {
            return true;
        }

        $host = strtolower(trim($host, '[]'));

        if (in_array($host, self::LOOPBACK_HOSTS, true) || str_ends_with($host, '.localhost')) {
            return true;
        }

        if (filter_var($host, FILTER_VALIDATE_IP) === false) {
            return false;
        }

        // A literal address that is not globally routable (private, CGNAT,
        // link-local, loopback) is only ever reachable from this machine.
        return filter_var(
            $host,
            FILTER_VALIDATE_IP,
            FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE,
        ) === false;
    }
}