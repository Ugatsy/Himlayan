import { Crosshair, LocateFixed, LocateOff, X } from 'lucide-react';
import type { NavSnapshot, NavStatus } from '@/lib/visitorNavigator';
import { LOCATION_THRESHOLDS } from '@/lib/visitorNavigation';

interface LocateMeControlProps {
    snapshot: NavSnapshot;
    follow: boolean;
    onStart: () => void;
    onStop: () => void;
    onRecenter: () => void;
    /** Pixels from the bottom of the map, clearing the navigator sheet. */
    bottomPx: number;
    /** Where the route on screen starts; null when no route is shown at all. */
    origin: 'user' | 'entrance' | null;
}

const TONE: Record<NavStatus, string> = {
    idle: 'bg-slate-400',
    requesting: 'bg-sky-400 animate-pulse',
    checking: 'bg-sky-400 animate-pulse',
    ready: 'bg-emerald-400 animate-pulse',
    navigating: 'bg-emerald-500',
    outside: 'bg-rose-500',
    uncertain: 'bg-amber-400',
    low_accuracy: 'bg-amber-400',
    denied: 'bg-rose-500',
    unavailable: 'bg-rose-500',
    no_boundary: 'bg-slate-400',
    no_route: 'bg-amber-500',
};

const TITLE: Record<NavStatus, string> = {
    idle: 'Navigate from my location',
    requesting: 'Requesting location',
    checking: 'Checking position',
    ready: 'Inside the cemetery',
    navigating: 'Navigating',
    outside: 'Outside the cemetery',
    uncertain: 'Position uncertain',
    low_accuracy: 'Low location accuracy',
    denied: 'Location blocked',
    unavailable: 'Location unavailable',
    no_boundary: 'Not available here',
    no_route: 'No walkway connection',
};

/**
 * Compact "Use my location" control for the public map, bottom-right above the
 * navigator sheet. One small card: a status line and at most two buttons.
 */
const LocateMeControl: React.FC<LocateMeControlProps> = ({ snapshot, follow, onStart, onStop, onRecenter, bottomPx, origin }) => {
    const { status, message, watching, denied, position, accuracy } = snapshot;
    const approximate = status === 'navigating' && accuracy !== null && accuracy > LOCATION_THRESHOLDS.maxAccuracyM;

    return (
        <div
            className="absolute right-3 md:right-6 z-30 w-[min(17rem,calc(100%-1.5rem))] pointer-events-auto"
            style={{ bottom: bottomPx }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
        >
            <div className="bg-white/95 backdrop-blur rounded-xl shadow-xl border border-slate-200 p-2 md:p-2.5 space-y-1.5 md:space-y-2" role="status" aria-live="polite">
                <div className="flex items-start gap-2">
                    <span className={`mt-1 w-2 h-2 rounded-full shrink-0 ${TONE[status]}`} aria-hidden="true" />
                    <div className="min-w-0">
                        {/* Phones: the chip replaces the title row — the message already names the state. */}
                        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="hidden md:inline text-[11px] font-bold text-blue-950 uppercase tracking-wider">
                                {approximate ? 'Navigating — low accuracy' : TITLE[status]}
                            </span>
                            {origin && (
                                <span
                                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                        origin === 'user' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
                                    }`}
                                >
                                    {origin === 'user' ? (approximate ? 'From your location (approximate)' : 'From your location') : 'From entrance'}
                                </span>
                            )}
                        </p>
                        <p className="text-[11px] text-slate-600 leading-snug line-clamp-2 md:line-clamp-none">{message}</p>
                        {!watching && !denied && (
                            <p className="text-[10px] text-slate-400 leading-snug mt-0.5">
                                Accuracy depends on your device, usually within 5–15 m — not exact to the grave. Your location stays on this device.
                            </p>
                        )}
                    </div>
                </div>

                <div className="flex gap-2">
                    {!watching ? (
                        <button
                            type="button"
                            onClick={onStart}
                            disabled={denied}
                            className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-800 hover:bg-blue-900 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold px-3"
                        >
                            {denied ? <LocateOff className="w-4 h-4" aria-hidden="true" /> : <LocateFixed className="w-4 h-4" aria-hidden="true" />}
                            Use my location
                        </button>
                    ) : (
                        <>
                            <button
                                type="button"
                                onClick={onRecenter}
                                disabled={!position}
                                aria-pressed={follow}
                                className={`flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-bold px-3 disabled:opacity-50 ${
                                    follow ? 'bg-blue-50 border-blue-300 text-blue-900' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                }`}
                            >
                                <Crosshair className="w-4 h-4" aria-hidden="true" />
                                {follow ? 'Following' : 'Recenter'}
                            </button>
                            <button
                                type="button"
                                onClick={onStop}
                                aria-label="Stop navigation"
                                className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold px-3"
                            >
                                <X className="w-4 h-4" aria-hidden="true" />
                                <span className="md:hidden">Stop</span>
                                <span className="hidden md:inline">Stop navigation</span>
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

export default LocateMeControl;
