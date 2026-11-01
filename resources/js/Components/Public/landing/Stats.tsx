import React from 'react';

interface StatsProps {
    mapUsageCount: number | null;
    websiteVisitsCount: number | null;
    availablePlotsCount: number | null;
}

export const Stats: React.FC<StatsProps> = ({ mapUsageCount, websiteVisitsCount, availablePlotsCount }) => {
    const stats = [
        {
            value: mapUsageCount?.toLocaleString() ?? '—',
            label: 'Map visits',
            description: 'Deceased-record searches submitted or selected on the public memorial map.',
        },
        {
            value: websiteVisitsCount?.toLocaleString() ?? '—',
            label: 'Website visits',
            description: 'Recorded views of public website pages, including repeat visits.',
        },
        {
            value: availablePlotsCount?.toLocaleString() ?? '—',
            label: 'Available lots',
            description: 'Lots with no active contract against them, counted from live records.',
        },
        {
            value: '24/7',
            label: 'Public access',
            description: 'Search, live lot status and inquiries any time of day, without an account.',
        },
    ];

    return (
        <div aria-label="Public website statistics" className="mt-8 grid w-full grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {stats.map((stat) => (
                <div key={stat.label} className="rounded-2xl border border-white/15 bg-navy-deep/75 p-5 text-center shadow-lg backdrop-blur-md">
                    <p className="font-heading text-3xl font-bold italic text-gold-soft sm:text-4xl">{stat.value}</p>
                    <p className="mt-2 text-xs font-bold uppercase tracking-wider text-navy-fg">{stat.label}</p>
                    <p className="mt-2 text-sm leading-relaxed text-navy-fg/75">{stat.description}</p>
                </div>
            ))}
        </div>
    );
};

export default Stats;
