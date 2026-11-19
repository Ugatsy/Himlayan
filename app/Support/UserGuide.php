<?php

namespace App\Support;

use Illuminate\Support\Facades\Cache;

/**
 * Single source of truth for the end-user guide document
 * (docs/user-guide/USER_GUIDE.md).
 *
 * Two consumers read it: GuideController renders it as HTML for /guide, and
 * HelpBotController feeds a stripped-down corpus of it to the AI provider.
 * Both must resolve the same path — a second copy of the path string is
 * exactly how the two would drift apart and the bot would start answering
 * from a document nobody maintains.
 */
class UserGuide
{
    public const SOURCE = 'docs/user-guide/USER_GUIDE.md';

    /** Public visitor guide — safe, non-staff context for guests. */
    public const PUBLIC_SOURCE = 'docs/user-guide/PUBLIC_GUIDE.md';

    /**
     * Absolute path to the guide. NOTE: `docs` must stay out of `.dockerignore`
     * or the file is missing from the production image and both /guide and the
     * Help Bot break only on Render.
     */
    public static function path(?string $source = null): string
    {
        return base_path($source ?? self::SOURCE);
    }

    public static function exists(?string $source = null): bool
    {
        return is_file(self::path($source));
    }

    /**
     * Modification time as an int — the cache key component that makes an
     * edited guide invalidate every derived entry without a manual
     * cache:clear.
     */
    public static function mtime(?string $source = null): int
    {
        $path = self::path($source);

        return is_file($path) ? (int) filemtime($path) : 0;
    }

    public static function raw(?string $source = null): string
    {
        $path = self::path($source);

        return is_file($path) ? (string) file_get_contents($path) : '';
    }

    /**
     * The guide reduced to what a chat model needs, cached per (mtime, cap).
     *
     * The model is told to answer ONLY from this text, so the reduction is
     * cosmetic, not semantic: headings, tables and prose survive verbatim.
     * What is dropped is payload a model cannot use — screenshot paths
     * (their alt text stays as a caption) and link targets (their labels
     * stay) — plus the blank-line runs that make the raw Markdown bloated.
     *
     * @param  int  $maxChars
     * @param  string|null  $source  Override the guide file (e.g. PUBLIC_SOURCE).
     */
    public static function forModel(int $maxChars, ?string $source = null): string
    {
        $source = $source ?? self::SOURCE;

        if (! self::exists($source)) {
            return '';
        }

        return Cache::remember(
            'userguide.corpus.'.md5($source).'.'.self::mtime($source).'.'.$maxChars,
            now()->addDay(),
            fn (): string => self::corpus(self::raw($source), $maxChars),
        );
    }

    private static function corpus(string $markdown, int $maxChars): string
    {
        // ![alt](path) → alt — keeps "Screenshot: Cemetery Admin Dashboard" as a label
        // without shipping a file path the model will try to describe.
        $text = (string) preg_replace('/!\[([^\]]*)\]\([^)]*\)/', '$1', $markdown);

        // [label](target) → label — anchors and URLs are pure tokens here.
        $text = (string) preg_replace('/\[([^\]]+)\]\([^)]*\)/', '$1', $text);

        // Collapse runs of blank lines; tables and lists keep their own
        // single newlines, so structure is untouched.
        $text = (string) preg_replace("/\n{3,}/", "\n\n", $text);
        $text = trim($text);

        if ($maxChars > 0 && mb_strlen($text) > $maxChars) {
            $text = mb_substr($text, 0, $maxChars)."\n\n[Guide truncated at the configured limit.]";
        }

        return $text;
    }
}
