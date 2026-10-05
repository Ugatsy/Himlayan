import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronDown, ChevronUp, MapPin } from 'lucide-react';
import type { PathStep } from '@/types';

interface NavigatorDirectionsTabProps {
    /** Already condensed by the page. One row per meaningful leg of the walk. */
    displaySteps: PathStep[];
    /** Told to pan the map to a step, or null to stop following. */
    onStepFocus: (step: PathStep | null) => void;
}

/**
 * The Directions page: a step pager over the condensed route.
 *
 * Paging rather than scrolling is the point. A walk across a cemetery crosses
 * dozens of junctions, and scrolling a list of them asks the visitor to hold the
 * whole route in their head while also watching the map. One step at a time,
 * with the map following, keeps the two in sync: the sentence on screen names the
 * same place the map has just moved to.
 *
 * Focus is reported on every step change rather than only on an explicit
 * button, so the map tracks the pager whether the visitor used Next, Prev, the
 * step list, or the Start button in the peek row.
 */
const NavigatorDirectionsTab: React.FC<NavigatorDirectionsTabProps> = ({
    displaySteps,
    onStepFocus,
}) => {
    const [stepIndex, setStepIndex] = useState(0);
    const [showAll, setShowAll] = useState(false);

    const stepCount = displaySteps.length;
    const isFirst = stepIndex === 0;
    const isLast = stepCount === 0 || stepIndex >= stepCount - 1;
    const current = stepCount > 0 ? displaySteps[stepIndex] : null;

    // A route change is a new walk, so the pager returns to the start. Clamped
    // because the new route can be shorter than the one already shown.
    useEffect(() => {
        setStepIndex(0);
    }, [displaySteps]);

    useEffect(() => {
        if (stepCount === 0) {
            onStepFocus(null);
            return;
        }
        const step = displaySteps[Math.min(stepIndex, stepCount - 1)];
        onStepFocus(step ?? null);
    }, [displaySteps, stepIndex, stepCount, onStepFocus]);

    if (stepCount === 0) {
        return (
            <div className="bg-blue-50/80 border border-blue-200 rounded-2xl p-4 text-center">
                <MapPin className="w-5 h-5 text-blue-400 mx-auto" aria-hidden="true" />
                <p className="text-xs text-blue-900 mt-2 font-semibold">
                    No walking route found for this lot.
                </p>
                <p className="text-[11px] text-blue-800/80 mt-1">
                    Ask staff at the office for directions to this section.
                </p>
            </div>
        );
    }

    const progress = ((stepIndex + 1) / stepCount) * 100;

    return (
        <div className="space-y-3">
            {/* Progress. A bar rather than a count alone, because the bar answers
                "how much is left" at a glance, which is what tells a visitor
                whether to keep walking or look for a chair. */}
            <div>
                <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-bold text-blue-800 uppercase tracking-wider">
                        Directions
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500">
                        Step {stepIndex + 1} of {stepCount}
                    </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-blue-100 overflow-hidden">
                    <div
                        className="h-full rounded-full bg-blue-700 transition-[width] duration-300"
                        style={{ width: `${progress}%` }}
                        role="progressbar"
                        aria-valuenow={stepIndex + 1}
                        aria-valuemin={1}
                        aria-valuemax={stepCount}
                        aria-label="Directions progress"
                    />
                </div>
            </div>

            {/* Current step. */}
            <div className="bg-blue-50/80 border border-blue-200 rounded-2xl p-3 lg:p-4">
                <div className="flex items-start gap-2.5">
                    <div className="w-7 h-7 rounded-full bg-blue-700 text-white flex items-center justify-center text-[11px] font-bold shrink-0">
                        {stepIndex + 1}
                    </div>
                    <div className="min-w-0">
                        <p className="text-sm text-slate-900 font-semibold leading-snug">
                            {current?.label}
                        </p>
                        {current && current.distanceFromPrevious > 0 && (
                            <p className="text-[11px] text-slate-500 mt-1">
                                Walk {current.distanceFromPrevious} meters
                            </p>
                        )}
                    </div>
                </div>
            </div>

            {/* Prev / Next. Replaced by a confirmation on the last step rather
                than a disabled button, so the end of the list reads as an
                outcome instead of a dead control. */}
            <div className="flex items-center gap-2">
                <button
                    type="button"
                    onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                    disabled={isFirst}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 font-semibold text-xs flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed enabled:hover:bg-slate-50 enabled:hover:border-slate-400 cursor-pointer transition-colors"
                >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                    Prev
                </button>

                {isLast ? (
                    <span className="flex-1 min-h-[44px] rounded-xl bg-green-50 border border-green-200 text-green-800 font-bold text-xs flex items-center justify-center">
                        You have arrived
                    </span>
                ) : (
                    <button
                        type="button"
                        onClick={() => setStepIndex((i) => Math.min(stepCount - 1, i + 1))}
                        className="flex-1 min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer transition-colors"
                    >
                        Next
                        <ChevronLeft className="w-4 h-4 rotate-180" aria-hidden="true" />
                    </button>
                )}
            </div>

            {/* Full route, collapsed. Present for the visitor who wants the whole
                picture, but out of the way by default: it is the very list the
                pager exists to replace. */}
            <div className="border border-slate-200 rounded-2xl bg-white overflow-hidden">
                <button
                    type="button"
                    onClick={() => setShowAll((v) => !v)}
                    aria-expanded={showAll}
                    className="w-full min-h-[44px] px-3 flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                    <span>All steps</span>
                    {showAll ? (
                        <ChevronUp className="w-4 h-4 text-slate-400" aria-hidden="true" />
                    ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
                    )}
                </button>

                {showAll && (
                    <ol className="border-t border-slate-200 divide-y divide-slate-100">
                        {displaySteps.map((step, idx) => (
                            <li key={step.nodeId}>
                                <button
                                    type="button"
                                    onClick={() => setStepIndex(idx)}
                                    aria-current={idx === stepIndex ? 'step' : undefined}
                                    className={`w-full text-left px-3 py-2 flex items-start gap-2 text-xs cursor-pointer transition-colors ${
                                        idx === stepIndex
                                            ? 'bg-blue-50 text-blue-900'
                                            : 'text-slate-800 hover:bg-slate-50'
                                    }`}
                                >
                                    <span className="w-5 h-5 rounded-full bg-blue-100 border border-blue-300 text-blue-800 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">
                                        {idx + 1}
                                    </span>
                                    <span className="min-w-0">
                                        <span className="font-semibold block">{step.label}</span>
                                        {step.distanceFromPrevious > 0 && (
                                            <span className="text-[10px] text-slate-500 block">
                                                Walk {step.distanceFromPrevious} meters
                                            </span>
                                        )}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ol>
                )}
            </div>
        </div>
    );
};

export default NavigatorDirectionsTab;