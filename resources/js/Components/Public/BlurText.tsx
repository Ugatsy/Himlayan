import React from 'react';
import { motion } from 'motion/react';

interface BlurTextProps {
    text: string;
    className?: string;
    delay?: number;
    /**
     * Element to render. The word-by-word reveal splits the string into spans,
     * so the wrapper is the only thing carrying the heading level — pass `h1` for
     * the page's one real heading and `h2` for a section heading. `div` remains
     * the default so existing decorative uses are untouched.
     */
    as?: 'h1' | 'h2' | 'h3' | 'p' | 'div';
}

export const BlurText: React.FC<BlurTextProps> = ({
    text,
    className = '',
    delay = 0,
    as: Tag = 'div',
}) => {
    const words = text.split(' ');

    return (
        // Both mechanisms below are load-bearing, and neither alone is enough.
        //
        // The text node inside each span is the *semantic* space: it is what a
        // screen reader announces and what Google indexes. That is why the
        // original inline `marginRight` had to go — it was invisible to anything
        // reading text, so the hero went out as "HonoringLives,PreservingMemories".
        //
        // The flex `gap` is the *visual* one. A word span is `display:
        // inline-block`, which makes it a flex item whose contents form their own
        // line box — and per CSS text processing a collapsible space at the end
        // of a line box is removed. So the trailing `{' '}` renders zero width
        // (measured: 0px between spans in Chrome) and, without this gap, every
        // heading on the site reads as one run-together token despite the DOM
        // being correct. 0.25em matches a word space at every font size, which a
        // fixed `gap-1` would not.
        <Tag className={`flex flex-wrap justify-center gap-x-[0.25em] gap-y-1 ${className}`}>
            {words.map((word, i) => (
                <motion.span
                    key={`${word}-${i}`}
                    style={{ display: 'inline-block' }}
                    initial={{ filter: 'blur(10px)', opacity: 0, y: 50 }}
                    whileInView={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.1 }}
                    transition={{
                        duration: 0.7,
                        delay: delay + i * 0.1,
                        ease: 'easeOut',
                    }}
                >
                    {word}
                    {' '}
                </motion.span>
            ))}
        </Tag>
    );
};
