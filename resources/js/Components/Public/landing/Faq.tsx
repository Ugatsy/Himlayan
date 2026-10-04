import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import { FAQ_ENTRIES } from './content';
import { SectionHeading } from './SectionHeading';

const FaqRow: React.FC<{ question: string; answer: string }> = ({ question, answer }) => {
    const [isOpen, setIsOpen] = useState(false);

    return (
        <div className="mb-4 overflow-hidden rounded-2xl border border-parchment-line bg-parchment-card">
            <button
                type="button"
                onClick={() => setIsOpen((open) => !open)}
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left focus:outline-none"
            >
                <span className="font-heading text-sm font-bold text-ink sm:text-base">
                    {question}
                </span>
                <ChevronDown
                    className={`h-5 w-5 shrink-0 text-gold-deep transition-transform duration-300 ${
                        isOpen ? 'rotate-180' : ''
                    }`}
                />
            </button>
            <div
                className={`overflow-hidden transition-all duration-300 ease-in-out ${
                    isOpen ? 'max-h-48 px-6 pb-4 opacity-100' : 'max-h-0 opacity-0'
                }`}
            >
                <p className="text-sm leading-relaxed text-ink-muted">{answer}</p>
            </div>
        </div>
    );
};

export const Faq: React.FC = () => (
    <section className="bg-parchment py-20">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
            <SectionHeading eyebrow="Got questions?" title="Frequently Asked Questions" />

            <div className="space-y-0">
                {FAQ_ENTRIES.map((entry) => (
                    <FaqRow key={entry.question} question={entry.question} answer={entry.answer} />
                ))}
            </div>
        </div>
    </section>
);

export default Faq;