import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';

interface GuideIndexProps {
    /** Server-rendered HTML from the Markdown guide (GuideController). */
    html: string;
    /** File mtime of docs/user-guide/USER_GUIDE.md, human-formatted. */
    updated: string;
}

/** A link target: either a TOC entry or a heading the sidebar jumps to. */
interface GuideLink {
    id: string;
    text: string;
}

/** One numbered chapter of the document's own table of contents. */
interface TocSection {
    id: string;
    /** Position in the document's `<ol>` — the chapter number the markdown omits. */
    number: string;
    title: string;
    /** Sub-entries (1.1, 2.4, Appendix A, …) grouped inside the chapter card. */
    children: GuideLink[];
}

interface GuideHeading extends GuideLink {
    level: 1 | 2 | 3;
}

/** An h2 with the h3s that belong to it — one sidebar block. */
interface HeadingGroup {
    id: string;
    text: string;
    children: GuideLink[];
}

/** The guide split around its table-of-contents list. */
interface SplitGuide {
    before: string;
    after: string;
    sections: TocSection[];
}

/**
 * Pull the `## Table of Contents` list out of the rendered document so the
 * page can present it as a card grid instead of a wall of nested links.
 *
 * `before` keeps everything up to and including the TOC heading (so the
 * sidebar still offers that jump), `after` keeps everything that followed the
 * list. If the document ever loses that section, the untouched HTML is
 * returned with no sections and the page renders exactly as it did before —
 * the cards are an enhancement, never a dependency.
 *
 * Runs once per `html` (the prop is cached server-side on the file mtime) and
 * only in the browser: this page is not in the SSR whitelist.
 */
function splitTableOfContents(html: string): SplitGuide {
    const untouched: SplitGuide = { before: html, after: '', sections: [] };
    if (typeof document === 'undefined') return untouched;

    // Detached parse: inert, no script execution, and cheap enough to run in
    // a useMemo for a document this size.
    const container = document.createElement('div');
    container.innerHTML = html;

    const heading = Array.from(container.querySelectorAll('h2')).find(
        (element) =>
            element.id === 'table-of-contents' ||
            element.textContent?.trim() === 'Table of Contents',
    );
    const list = heading?.nextElementSibling ?? null;
    if (!heading || !list || list.tagName !== 'OL') return untouched;

    const sections: TocSection[] = Array.from(list.children).flatMap((item, index) => {
        if (item.tagName !== 'LI') return [];
        const link = item.querySelector('a');
        const href = link?.getAttribute('href') ?? '';
        if (!link || !href.startsWith('#') || !(link.textContent ?? '').trim()) return [];

        // Sub-entries carry their number as plain text before the link
        // ("1.1 What the system does"), so the whole <li> is the label.
        const children: GuideLink[] = Array.from(
            item.querySelectorAll(':scope > ul > li'),
        ).flatMap((child) => {
            const childLink = child.querySelector('a');
            const childHref = childLink?.getAttribute('href') ?? '';
            if (!childLink || !childHref.startsWith('#')) return [];
            return [{ id: childHref.slice(1), text: (child.textContent ?? '').trim() }];
        });

        return [
            {
                id: href.slice(1),
                number: String(index + 1),
                title: (link.textContent ?? '').trim(),
                children,
            },
        ];
    });
    if (sections.length === 0) return untouched;

    list.remove();

    const before = document.createElement('div');
    const after = document.createElement('div');
    let pastHeading = false;
    for (const node of Array.from(container.childNodes)) {
        if (pastHeading) {
            after.appendChild(node);
        } else {
            before.appendChild(node);
            if (node === heading) pastHeading = true;
        }
    }
    if (!pastHeading) return untouched;

    return { before: before.innerHTML, after: after.innerHTML, sections };
}

/**
 * /guide — the end-user guide (docs/user-guide/USER_GUIDE.md).
 *
 * Body markup arrives as HTML rather than Markdown: parsing happens once in
 * GuideController, and the heading ids it generates are the ones the
 * document's own table of contents links to, so in-page navigation works.
 *
 * Three reading aids sit on top of that markup, all derived from it rather
 * than hardcoded, so editing the document cannot leave them stale:
 *   - the TOC section becomes a responsive card grid (splitTableOfContents),
 *   - the sidebar groups h3s under their h2 behind a left rule,
 *   - the footer pager tracks the reading position through the h1/h2 outline.
 *
 * The shell is AuthenticatedLayout — the role-agnostic one — because this
 * page serves three roles and must not borrow any single workspace's nav.
 * Its sidebar is built from dashboardNav, which lists /guide for all of them.
 *
 * Styling for the injected markup lives in resources/css/app.css under
 * `.guide-body` (the Tailwind typography plugin is not installed, so the
 * prose styles are hand-written and scoped to this page).
 */
export default function GuideIndex({ html, updated }: GuideIndexProps) {
    const articleRef = useRef<HTMLElement>(null);
    const [headings, setHeadings] = useState<GuideHeading[]>([]);
    /** Index into `outline`: the section the reader is currently inside. */
    const [position, setPosition] = useState(0);
    const { before, after, sections } = useMemo(() => splitTableOfContents(html), [html]);

    useEffect(() => {
        const root = articleRef.current;
        if (!root) return;

        const outline = Array.from(root.querySelectorAll('h1, h2, h3'))
            .map((heading) => ({
                id: heading.id,
                text: heading.textContent?.trim() ?? '',
                level: Number(heading.tagName.slice(1)) as GuideHeading['level'],
            }))
            .filter((item) => item.id !== '' && item.text !== '');

        setHeadings(outline);
    }, [html]);

    /** Sidebar blocks: an h2 opens one, the h3s after it nest inside it. */
    const groups = useMemo<HeadingGroup[]>(() => {
        const built: HeadingGroup[] = [];
        for (const heading of headings) {
            if (heading.level === 2) {
                built.push({ id: heading.id, text: heading.text, children: [] });
            } else if (heading.level === 3) {
                const parent = built[built.length - 1];
                // An h3 with no h2 above it still has to appear somewhere —
                // it becomes its own block rather than vanishing.
                if (parent) parent.children.push({ id: heading.id, text: heading.text });
                else built.push({ id: heading.id, text: heading.text, children: [] });
            }
        }
        return built;
    }, [headings]);

    /** Pager outline: every chapter (h1) and section (h2), in document order. */
    const outline = useMemo(
        () => headings.filter((heading) => heading.level <= 2),
        [headings],
    );

    /**
     * Reading position → which headings the footer pager points at.
     *
     * The scroll root is <main>: AuthenticatedLayout scrolls the page inside
     * that element, so a window scroll listener would never fire here.
     */
    useEffect(() => {
        if (outline.length === 0) return;

        let frame = 0;
        const measure = () => {
            let index = 0;
            outline.forEach((heading, i) => {
                const element = document.getElementById(heading.id);
                // 140px ≈ the fixed header plus a line, so a heading counts as
                // "current" once it is under the reader's eye, not before.
                if (element && element.getBoundingClientRect().top <= 140) index = i;
            });
            setPosition(index);
        };
        const handleScroll = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
        };

        const scroller = articleRef.current?.closest('main');
        const target: EventTarget = scroller ?? window;
        measure();
        target.addEventListener('scroll', handleScroll, { passive: true });
        window.addEventListener('resize', handleScroll);

        return () => {
            cancelAnimationFrame(frame);
            target.removeEventListener('scroll', handleScroll);
            window.removeEventListener('resize', handleScroll);
        };
    }, [outline]);

    const jumpTo = (id: string) => {
        const target = document.getElementById(id);
        if (!target) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        window.history.replaceState(null, '', `#${id}`);
    };

    const scrollTo = (id: string) => (event: React.MouseEvent<HTMLElement>) => {
        event.preventDefault();
        jumpTo(id);
    };

    const handleBackToTop = () => {
        const scroller = articleRef.current?.closest('main');
        if (scroller) scroller.scrollTo({ top: 0, behavior: 'smooth' });
        else window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    // Clamp before use: `position` is reset by the effect above one render
    // after the document changes, and an out-of-range index must not render
    // as an empty step card in between.
    const index = Math.min(position, Math.max(outline.length - 1, 0));
    const previous = index > 0 ? outline[index - 1] ?? null : null;
    const next = index + 1 < outline.length ? outline[index + 1] ?? null : null;

    return (
        <AuthenticatedLayout
            header={
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <h1 className="font-display text-2xl font-bold text-foreground">User Guide</h1>
                        <p className="mt-1 text-sm text-muted-fg">
                            How to use the system — every role in one document. Updated {updated}.
                        </p>
                    </div>
                    {/* Metadata tag, not chrome: light gold ground with the
                        navy text keeps it readable at 11px while still reading
                        as "internal use" at a glance. */}
                    <span className="shrink-0 rounded-full border border-secondary/50 bg-secondary/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-widest text-secondary-fg">
                        Internal reference
                    </span>
                </div>
            }
        >
            {/* Full-bleed: the card is meant to eat the page. The horizontal
                padding is what keeps it off the edge of a wide monitor (and
                off the very side of a phone) once the max-width is gone. */}
            <div className="mt-4 flex w-full gap-6 px-4 sm:mt-6 sm:px-6 lg:px-8">
                <aside className="hidden w-64 shrink-0 lg:block">
                    {/*
                     * The panel fits the window and sits the same distance
                     * from its top and bottom:
                     *
                     *   100vh − 4rem header (h-16)
                     *          − 3rem above (main p-6 1.5rem + wrapper mt-6 1.5rem)
                     *          − 3rem below (the same gap again)
                     *
                     * `top-12` is that 3rem above, measured from main's
                     * scrollport — so the panel pins exactly where it starts
                     * (level with the article card's top edge) instead of
                     * jumping up 1rem when it becomes stuck, and its bottom
                     * edge lands with an equal gap rather than the 48px it
                     * used to lose off the bottom of the window.
                     */}
                    <nav
                        aria-label="On this page"
                        className="sticky top-12 max-h-[calc(100vh-10rem)] overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-sm"
                    >
                        <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-fg">
                            On this page
                        </p>
                        <ul className="mt-3 space-y-1">
                            {groups.map((group) => (
                                <li key={group.id}>
                                    <a
                                        href={`#${group.id}`}
                                        onClick={scrollTo(group.id)}
                                        className="block rounded-md px-2 py-1.5 text-sm font-semibold text-foreground/80 transition-colors hover:bg-muted hover:text-foreground"
                                    >
                                        {group.text}
                                    </a>
                                    {/* The left rule is what makes a run of
                                        h3s read as "belonging to" the h2
                                        above instead of as peers of it. */}
                                    {group.children.length > 0 && (
                                        <ul className="mb-1 ml-2 border-l border-border/80 space-y-0.5 pl-3">
                                            {group.children.map((child) => (
                                                <li key={child.id}>
                                                    <a
                                                        href={`#${child.id}`}
                                                        onClick={scrollTo(child.id)}
                                                        className="block rounded-md px-2 py-1 text-xs leading-5 text-muted-fg transition-colors hover:bg-muted hover:text-foreground"
                                                    >
                                                        {child.text}
                                                    </a>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </nav>
                </aside>

                <article
                    ref={articleRef}
                    className="guide-body min-w-0 flex-1 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-8"
                >
                    {sections.length > 0 ? (
                        <>
                            {/* Trusted, server-produced markup — see GuideController. */}
                            <div dangerouslySetInnerHTML={{ __html: before }} />
                            <nav
                                aria-label="Table of contents"
                                className="my-6 grid gap-3 sm:grid-cols-2"
                            >
                                {sections.map((section) => (
                                    <div
                                        key={section.id}
                                        className="group rounded-xl border border-border bg-background/60 p-4 transition-colors hover:border-primary/40 hover:bg-muted/70"
                                    >
                                        <a
                                            href={`#${section.id}`}
                                            onClick={scrollTo(section.id)}
                                            className="flex items-start gap-3"
                                        >
                                            <span className="mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-[11px] font-bold text-muted-fg transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-primary-fg">
                                                {section.number}
                                            </span>
                                            <span className="font-display text-sm font-semibold leading-6 text-foreground transition-colors group-hover:text-primary">
                                                {section.title}
                                            </span>
                                        </a>
                                        {section.children.length > 0 && (
                                            <ul className="mt-2.5 ml-1 border-l border-border/80 space-y-1 pl-3">
                                                {section.children.map((child) => (
                                                    <li key={child.id}>
                                                        <a
                                                            href={`#${child.id}`}
                                                            onClick={scrollTo(child.id)}
                                                            className="block text-xs leading-5 text-muted-fg transition-colors hover:text-primary"
                                                        >
                                                            {child.text}
                                                        </a>
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>
                                ))}
                            </nav>
                            <div dangerouslySetInnerHTML={{ __html: after }} />
                        </>
                    ) : (
                        <div dangerouslySetInnerHTML={{ __html: html }} />
                    )}

                    {/* Reading pager: the two headings around the one on
                        screen, so the document ends in a decision instead of
                        scrolling on forever. */}
                    {outline.length > 1 && (
                        <nav
                            aria-label="Guide pagination"
                            className="mt-12 flex flex-col gap-3 border-t border-border pt-6 sm:flex-row sm:items-stretch"
                        >
                            {previous ? (
                                <button
                                    type="button"
                                    onClick={() => jumpTo(previous.id)}
                                    className="group flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl border border-border bg-background/60 px-4 py-3 text-left transition-colors hover:border-primary/40 hover:bg-muted"
                                >
                                    <ArrowLeft className="h-4 w-4 shrink-0 text-muted-fg transition-colors group-hover:text-primary" />
                                    <span className="min-w-0">
                                        <span className="block text-[10px] font-semibold uppercase tracking-widest text-muted-fg">
                                            Previous
                                        </span>
                                        <span className="mt-0.5 block truncate text-sm font-semibold text-foreground transition-colors group-hover:text-primary">
                                            {previous.text}
                                        </span>
                                    </span>
                                </button>
                            ) : (
                                <div className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-dashed border-border px-4 py-3 text-muted-fg/80">
                                    <ArrowLeft className="h-4 w-4 shrink-0" />
                                    <span className="min-w-0">
                                        <span className="block text-[10px] font-semibold uppercase tracking-widest">
                                            Previous
                                        </span>
                                        <span className="mt-0.5 block truncate text-sm font-medium">
                                            Start of the guide
                                        </span>
                                    </span>
                                </div>
                            )}

                            {next ? (
                                <button
                                    type="button"
                                    onClick={() => jumpTo(next.id)}
                                    className="group flex min-w-0 flex-1 cursor-pointer items-center justify-end gap-3 rounded-xl border border-border bg-background/60 px-4 py-3 text-right transition-colors hover:border-primary/40 hover:bg-muted"
                                >
                                    <span className="min-w-0">
                                        <span className="block text-[10px] font-semibold uppercase tracking-widest text-muted-fg">
                                            Next
                                        </span>
                                        <span className="mt-0.5 block truncate text-sm font-semibold text-foreground transition-colors group-hover:text-primary">
                                            {next.text}
                                        </span>
                                    </span>
                                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-fg transition-colors group-hover:text-primary" />
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={handleBackToTop}
                                    className="group flex min-w-0 flex-1 cursor-pointer items-center justify-end gap-3 rounded-xl border border-border bg-background/60 px-4 py-3 text-right transition-colors hover:border-primary/40 hover:bg-muted"
                                >
                                    <span className="min-w-0">
                                        <span className="block text-[10px] font-semibold uppercase tracking-widest text-muted-fg">
                                            End of guide
                                        </span>
                                        <span className="mt-0.5 block truncate text-sm font-semibold text-foreground transition-colors group-hover:text-primary">
                                            Back to top
                                        </span>
                                    </span>
                                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-fg transition-colors group-hover:text-primary" />
                                </button>
                            )}
                        </nav>
                    )}
                </article>
            </div>
        </AuthenticatedLayout>
    );
}
