import React, { useEffect, useRef, useState } from 'react';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';

interface GuideIndexProps {
    /** Server-rendered HTML from the Markdown guide (GuideController). */
    html: string;
    /** File mtime of docs/user-guide/USER_GUIDE.md, human-formatted. */
    updated: string;
}

/**
 * /guide — the end-user guide (docs/user-guide/USER_GUIDE.md).
 *
 * Body markup arrives as HTML rather than Markdown: parsing happens once in
 * GuideController, and the heading ids it generates are the ones the
 * document's own table of contents links to, so in-page navigation works.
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
    const articleRef = useRef<HTMLDivElement>(null);
    const [toc, setToc] = useState<Array<{ id: string; text: string; level: number }>>([]);

    useEffect(() => {
        const root = articleRef.current;
        if (!root) return;

        const items = Array.from(root.querySelectorAll('h2, h3'))
            .map((heading) => ({
                id: heading.id,
                text: heading.textContent?.trim() ?? '',
                level: heading.tagName === 'H2' ? 2 : 3,
            }))
            .filter((item) => item.id !== '' && item.text !== '');

        setToc(items);
    }, [html]);

    const scrollTo = (id: string) => (event: React.MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault();
        const target = document.getElementById(id);
        if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            window.history.replaceState(null, '', `#${id}`);
        }
    };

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
                    <span className="shrink-0 rounded-full border border-border bg-muted px-3 py-1 text-[11px] font-semibold uppercase tracking-widest text-muted-fg">
                        Internal reference
                    </span>
                </div>
            }
        >
            <div className="mx-auto mt-4 flex max-w-7xl gap-6 sm:mt-6">
                <aside className="hidden w-64 shrink-0 lg:block">
                    <nav className="sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto rounded-2xl border border-border bg-card p-4">
                        <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-fg">
                            On this page
                        </p>
                        <ul className="mt-3 space-y-1 text-sm">
                            {toc.map((item) => (
                                <li key={item.id} className={item.level === 3 ? 'ml-3' : ''}>
                                    <a
                                        href={`#${item.id}`}
                                        onClick={scrollTo(item.id)}
                                        className="block rounded-md px-2 py-1 text-muted-fg transition-colors hover:bg-muted hover:text-foreground"
                                    >
                                        {item.text}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </nav>
                </aside>

                <article className="guide-body min-w-0 flex-1 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-8">
                    {/* Trusted, server-produced markup — see GuideController. */}
                    <div ref={articleRef} dangerouslySetInnerHTML={{ __html: html }} />
                </article>
            </div>
        </AuthenticatedLayout>
    );
}
