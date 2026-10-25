<?php

namespace App\Support;

use Illuminate\Support\Facades\Cache;

/**
 * Token-free answer for when the AI provider cannot be reached.
 *
 * The Help Bot normally answers through an OpenAI-compatible provider, and
 * every part of that call can fail: an exhausted credit balance (OpenRouter
 * answers 402 — the state that prompted this class), a timeout, a 5xx from
 * upstream, a completion that comes back empty. Replying "could not answer"
 * to a question the User Guide already covers is the worst outcome available,
 * so this class answers it locally instead: the question is matched against
 * the guide's own sections and the best one is quoted back with a link to the
 * full document.
 *
 * It is retrieval, not generation — no provider, no tokens, no key — so it
 * works during exactly the outage it exists for, and it costs nothing.
 *
 * Scoring is inverse-document-frequency weighted rather than a raw word
 * count: a word that appears in nearly every section ("page", "user") is
 * worth ~nothing, while a word that appears in two ("ordinance") is worth a
 * lot. That is what lets a specific question match confidently while a
 * vague or off-topic one falls through to the honest 502 instead of to a
 * random excerpt.
 *
 * It deliberately does NOT run when no provider is configured: that state is
 * the documented kill switch for this feature, not an outage (see
 * HelpBotController::chat).
 */
class HelpBotFallback
{
    /**
     * Minimum weighted score before a section counts as a real match.
     * One unique title hit scores far above this; a word shared by most of
     * the guide scores under it on its own.
     */
    private const MIN_SCORE = 3.0;

    /** Extra weight for a query word that appears in the section's heading. */
    private const TITLE_WEIGHT = 4.0;

    /** Excerpt length — about one screenful of steps, not a whole workflow. */
    private const MAX_EXCERPT = 600;

    /**
     * Question scaffolding: words that say nothing about which section is
     * being asked for. Everything genuinely discriminative is handled by the
     * idf weighting, so this list only has to catch grammar.
     *
     * @var array<int, string>
     */
    private const STOP_WORDS = [
        'the', 'and', 'for', 'you', 'your', 'yours', 'are', 'was', 'were', 'been',
        'this', 'that', 'these', 'those', 'with', 'from', 'have', 'has', 'had',
        'how', 'what', 'when', 'where', 'why', 'who', 'whom', 'which', 'does',
        'did', 'doing', 'can', 'could', 'should', 'would', 'will', 'shall',
        'may', 'might', 'about', 'into', 'onto', 'over', 'under', 'our', 'ours',
        'their', 'theirs', 'they', 'them', 'there', 'here', 'please', 'need',
        'needs', 'want', 'wants', 'tell', 'show', 'give', 'make', 'made', 'get',
        'got', 'use', 'used', 'using', 'help', 'just', 'any', 'all', 'not',
        'but', 'also', 'much', 'more', 'most', 'some', 'like', 'able', 'via',
        'thank', 'thanks', 'hi', 'hello', 'bot',
    ];

    /**
     * Answer from the guide, or null when the guide cannot answer it either.
     *
     * @param  string|null  $source  Guide file override (public vs staff).
     */
    public static function answer(string $message, ?string $source = null): ?string
    {
        $query = array_keys(self::countWords($message));

        if ($query === []) {
            return null;
        }

        $sections = self::sections($source ?? UserGuide::SOURCE);

        if ($sections === []) {
            return null;
        }

        $total = count($sections);

        // Document frequency for the query words only — the whole index is
        // far bigger than the handful of words we are scoring against.
        $frequency = [];
        foreach ($query as $word) {
            $seen = 0;
            foreach ($sections as $section) {
                if (isset($section['titleWords'][$word]) || isset($section['words'][$word])) {
                    $seen++;
                }
            }
            $frequency[$word] = $seen;
        }

        $best = null;
        $bestScore = 0.0;

        foreach ($sections as $section) {
            $score = 0.0;

            foreach ($query as $word) {
                $seen = $frequency[$word];

                // Never seen → no contribution; seen everywhere → idf is 0,
                // so it carries no signal and is skipped rather than
                // multiplied by zero on every section.
                if ($seen === 0 || $seen === $total) {
                    continue;
                }

                $inTitle = isset($section['titleWords'][$word]);
                $inBody = (int) ($section['words'][$word] ?? 0);

                if (! $inTitle && $inBody === 0) {
                    continue;
                }

                // Body hits are capped: a word repeated fifty times in one
                // section is not fifty times more relevant than one mention.
                $score += (($inTitle ? self::TITLE_WEIGHT : 0.0) + min($inBody, 3))
                    * log($total / $seen);
            }

            if ($score > $bestScore) {
                $bestScore = $score;
                $best = $section;
            }
        }

        if ($best === null || $bestScore < self::MIN_SCORE) {
            return null;
        }

        return self::reply($best);
    }

    /**
     * The guide split at its own headings, cached per (source, mtime) so an
     * edited guide invalidates it exactly like UserGuide's own entries.
     *
     * @return array<int, array{title: string, body: string, titleWords: array<string, int>, words: array<string, int>}>
     */
    private static function sections(string $source): array
    {
        if (! UserGuide::exists($source)) {
            return [];
        }

        return Cache::remember(
            'helpbot.fallback.'.md5($source).'.'.UserGuide::mtime($source),
            now()->addDay(),
            fn (): array => self::parse((string) UserGuide::raw($source)),
        );
    }

    /**
     * Split Markdown on ATX headings. Offsets are byte positions from
     * PREG_OFFSET_CAPTURE, which is what substr() expects, so headings and
     * bodies line up without any encoding arithmetic.
     *
     * @return array<int, array{title: string, body: string, titleWords: array<string, int>, words: array<string, int>}>
     */
    private static function parse(string $markdown): array
    {
        if (! preg_match_all('/^#{1,6}[ \t]+(.+?)[ \t]*$/m', $markdown, $matches, PREG_OFFSET_CAPTURE)) {
            return [];
        }

        $headings = $matches[0];
        $count = count($headings);
        $sections = [];

        foreach ($headings as $index => $heading) {
            $title = trim($heading[0]);
            $bodyStart = $heading[1] + strlen($heading[0]);
            $bodyEnd = $index + 1 < $count ? $headings[$index + 1][1] : strlen($markdown);

            if ($title === '') {
                continue;
            }

            // The TOC is a wall of section labels; quoting it back would
            // answer nothing and send the reader in a circle.
            if ($title === 'Table of Contents') {
                continue;
            }

            $sections[] = [
                'title' => $title,
                'body' => trim(substr($markdown, $bodyStart, $bodyEnd - $bodyStart)),
                'titleWords' => self::countWords($title),
                'words' => self::countWords(substr($markdown, $bodyStart, $bodyEnd - $bodyStart)),
            ];
        }

        return $sections;
    }

    /**
     * Distinct, normalised words of a string, keyed by count.
     *
     * Shared by the query and the index — one path means a word can never be
     * normalised one way when asked and indexed the other way when matched.
     *
     * @return array<string, int>
     */
    private static function countWords(string $text): array
    {
        $parts = preg_split('/[^\pL\pN]+/u', mb_strtolower($text)) ?: [];
        $counts = [];

        foreach ($parts as $part) {
            $word = self::normalise($part);

            if (mb_strlen($word) < 3 || in_array($word, self::STOP_WORDS, true)) {
                continue;
            }

            $counts[$word] = ($counts[$word] ?? 0) + 1;
        }

        return $counts;
    }

    /**
     * The only stemming here: the plural -s, which is what the guide's
     * vocabulary actually needs ("contracts" → "contract"). Suffixes like
     * -ing are deliberately left alone — "string" → "str" would do more
     * harm than "logging" → "log" does good.
     */
    private static function normalise(string $word): string
    {
        $plain = preg_replace('/[^a-z0-9]/u', '', $word) ?? '';

        $length = mb_strlen($plain);

        if (
            $length > 3
            && str_ends_with($plain, 's')
            && ! str_ends_with($plain, 'ss')
            && ! str_ends_with($plain, 'us')
            && ! str_ends_with($plain, 'is')
        ) {
            return mb_substr($plain, 0, -1);
        }

        return $plain;
    }

    /**
     * The section quoted back: heading, a bounded excerpt, and the link out.
     * Plain text by construction, except for the one internal link the panel
     * already knows how to turn into navigation.
     *
     * @param  array{title: string, body: string, titleWords: array<string, int>, words: array<string, int>}  $section
     */
    private static function reply(array $section): string
    {
        $lines = [$section['title']];

        $excerpt = self::excerpt($section['body']);

        if ($excerpt !== '') {
            $lines[] = $excerpt;
        }

        $lines[] = 'Open the full guide: [User Guide](/guide)';

        return implode("\n\n", $lines);
    }

    /**
     * Markdown reduced to what the chat bubble renders: link and image
     * targets dropped (labels stay), emphasis markers removed, table pipes
     * flattened, and the whole thing cut at a word boundary near the cap.
     */
    private static function excerpt(string $body): string
    {
        $text = (string) preg_replace('/!\[([^\]]*)\]\([^)]*\)/', '$1', $body);
        $text = (string) preg_replace('/\[([^\]]+)\]\([^)]*\)/', '$1', $text);
        $text = (string) preg_replace('/^#{1,6}\s+/m', '', $text);
        $text = (string) preg_replace('/\*\*|__|`/', '', $text);
        $text = (string) preg_replace('/^>\s?/m', '', $text);
        $text = (string) str_replace('|', ' ', $text);
        $text = (string) preg_replace("/\n{3,}/", "\n\n", $text);
        $text = trim($text);

        if (mb_strlen($text) <= self::MAX_EXCERPT) {
            return $text;
        }

        $cut = mb_substr($text, 0, self::MAX_EXCERPT);
        $lastSpace = mb_strrpos($cut, ' ');

        // Only back up to a word if it is recognisably inside the excerpt —
        // a section with no space late enough is cut where it is.
        if ($lastSpace !== false && $lastSpace > self::MAX_EXCERPT * 0.6) {
            $cut = mb_substr($cut, 0, $lastSpace);
        }

        return rtrim($cut)."\n…";
    }
}
