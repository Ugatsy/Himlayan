<?php

namespace App\Http\Controllers;

use App\Support\UserGuide;
use Illuminate\Support\Facades\Cache;
use Inertia\Inertia;
use Inertia\Response;
use League\CommonMark\Environment\Environment;
use League\CommonMark\Extension\CommonMark\CommonMarkCoreExtension;
use League\CommonMark\Extension\HeadingPermalink\HeadingPermalinkExtension;
use League\CommonMark\Extension\HeadingPermalink\HeadingPermalinkProcessor;
use League\CommonMark\Extension\Table\TableExtension;
use League\CommonMark\MarkdownConverter;

class GuideController extends Controller
{
    /**
     * Render the end-user guide for the staff-only /guide page.
     *
     * Gated by `role:cemetery_admin,engineer,super_admin` on the route because the
     * embedded screenshots (public/images/guide/*.png) show real client and
     * deceased records.
     *
     * The guide is one Markdown document checked into the repository, so the
     * repository copy is the only source of truth — there is no second,
     * admin-edited copy to drift out of sync. `UserGuide` owns the path, so
     * this page and the Help Bot corpus read the same file by construction.
     *
     * NOTE: `docs` must stay out of `.dockerignore` or this file is missing
     * from the production image and /guide 404s only on Render.
     */
    public function show(): Response
    {
        $path = UserGuide::path();
        abort_unless(is_file($path), 404, 'Guide source not found.');

        // Keyed on mtime: editing the document invalidates the entry without
        // a manual cache:clear, while repeat views skip the parse entirely.
        // The closure's return type is what keeps the cached value a string.
        $html = Cache::remember(
            'guide.markdown.'.filemtime($path),
            now()->addDay(),
            fn (): string => $this->render($path),
        );

        return Inertia::render('Guide/Index', [
            'html' => $html,
            'updated' => date('F j, Y', (int) filemtime($path)),
        ]);
    }

    /**
     * Convert the guide Markdown to HTML, wrapped for the guide stylesheet.
     */
    private function render(string $path): string
    {
        $markdown = (string) file_get_contents($path);
        $html = (string) self::converter()->convert($markdown);

        // Markdown only ever emits a bare <table>. The Role Access Matrix and
        // the report tables are wider than a phone, so they need a wrapper
        // that can scroll horizontally without breaking the page layout.
        $html = str_replace('<table>', '<div class="guide-body__table"><table>', $html);
        $html = str_replace('</table>', '</table></div>', $html);

        return $html;
    }

    /**
     * CommonMark 2.x with tables, plus heading ids for the guide's own links.
     *
     * The document's table of contents and its ~65 cross-references link to
     * GitHub-style fragments (#12-the-five-user-roles), so the ids must be
     * generated the way GitHub generates them — which is exactly what the
     * default SlugNormalizer does: lowercase, spaces → dashes, then strip the
     * punctuation that sat between them ("1.2 The five user roles" →
     * "12-the-five-user-roles", "Appendix A — Page…" → "appendix-a--page…").
     * The `content` prefix defaults are therefore cleared, the id is applied
     * to the heading itself, and no visible ¶ marker is inserted.
     */
    private static function converter(): MarkdownConverter
    {
        $environment = new Environment([
            // Escape any raw HTML the document carries — it is trusted prose,
            // but nothing in it needs to emit tags.
            'html_input' => 'escape',
            'allow_unsafe_links' => false,
            'heading_permalink' => [
                'id_prefix' => '',
                'fragment_prefix' => '',
                'apply_id_to_heading' => true,
                'heading_class' => '',
                'insert' => HeadingPermalinkProcessor::INSERT_NONE,
            ],
        ]);

        $environment->addExtension(new CommonMarkCoreExtension());
        $environment->addExtension(new TableExtension());
        $environment->addExtension(new HeadingPermalinkExtension());

        return new MarkdownConverter($environment);
    }
}
