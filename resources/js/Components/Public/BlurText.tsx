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
        <Tag className={`flex flex-wrap justify-center gap-y-1 ${className}`}>
            {words.map((word, i) => (
                <motion.span
                    key={`${word}-${i}`}
                    style={{ display: 'inline-block', marginRight: '0.28em' }}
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
                </motion.span>
            ))}
        </Tag>
    );
};
