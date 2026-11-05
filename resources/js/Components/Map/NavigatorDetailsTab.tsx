import { Calendar, MapPin } from 'lucide-react';
import type { Burial, Plot } from '@/types';

/**
 * Plot availability, as the navigator reports it.
 *
 * Mirrors `Plot['computed_status']`. Narrowed to a union rather than reusing the
 * wider type so the badge colours stay exhaustive: a new status added to the
 * model will not silently fall through to the default colour here.
 */
export type NavigatorLotStatus = 'Occupied' | 'Available' | 'Full';

interface NavigatorDetailsTabProps {
    plot: Plot;
    burials: Burial[];
    /** Name the visitor searched for, when one matched a person rather than a lot. */
    selectedDeceasedName: string | null;
    /** Name from the occupying contract, when the plot has one. */
    contractDeceasedName: string | null;
    contractDob: string | null;
    contractDod: string | null;
    status: NavigatorLotStatus;
    totalDistance: number | null;
    showDeceasedNames: boolean;
    showDates: boolean;
    onSelectOccupant: (name: string) => void;
    /** Where the shown route starts: the entrance, or the visitor's live location. */
    gateSummary: string | null;
    /**
     * Phase 10 (docs/automatic-plot-matching-implementation.md): true while
     * the public map's on-demand detail fetch for this exact plot is in
     * flight. The searched name is already shown from the search result
     * itself (set before the fetch even starts), so this only needs to
     * explain why dates and other stacked-lot occupants have not appeared
     * yet — never blocks the card from rendering.
     */
    isLoadingDetail?: boolean;
    /** Set when the detail fetch failed — shown instead of silently leaving dates/other occupants blank forever. */
    detailError?: string | null;
}

function formatDate(dateStr: string | null | undefined): string | null {
    if (!dateStr) return null;
    try {
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return null;
        return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
        return null;
    }
}

/**
 * Status badge colour. Uses the same green and red the plot markers use, so the
 * card and the map cannot disagree about whether a lot is taken.
 */
const STATUS_BADGE: Record<NavigatorLotStatus, string> = {
    Occupied: 'bg-red-500/15 text-red-200 border-red-400/40',
    Available: 'bg-green-500/15 text-green-200 border-green-400/40',
    Full: 'bg-amber-500/15 text-amber-200 border-amber-400/40',
};

/**
 * Names of the other deceased sharing this lot, for the "other occupants"
 * list below the headline name.
 *
 * An ordinary lot is one grave or one family plot — every non-"Available"
 * occupant belongs together, so the whole `occupants` list applies. An
 * apartment lot is a columbarium structure with several independent niches
 * ("stacks"), each holding its own small group of names; showing every niche
 * in the whole structure next to one searched name would bury their actual
 * niche-mates under names from unrelated families. For an apartment lot this
 * narrows the list to the same stack/section as `displayedName` only.
 */
export function lotOccupantNames(plot: Plot, displayedName: string | null | undefined): string[] {
    if ((plot.lot_view ?? plot.lot_type) !== 'apartment') {
        return (plot.occupants ?? [])
            .filter((o) => o.label !== 'Available')
            .map((o) => o.label)
            .filter((n) => n && n.trim().length > 0);
    }

    const entries = [
        ...(plot.occupying_contracts ?? [])
            .filter((c) => c.deceased?.full_name)
            .map((c) => ({ name: c.deceased!.full_name as string, section: c.section ?? null })),
        ...(plot.direct_deceased_records ?? [])
            .filter((r) => r.full_name)
            .map((r) => ({ name: r.full_name as string, section: r.section ?? null })),
    ];

    const targetSection = entries.find((e) => e.name === displayedName)?.section ?? null;
    if (targetSection === null) return [];

    return entries.filter((e) => e.section === targetSection).map((e) => e.name);
}

/**
 * The Details page of the pathfinding navigator.
 *
 * Holds the record card the public panel has always shown: who is buried here,
 * their dates, and where the lot is. That card was the most recognisable part of
 * the old panel, so it is carried over rather than redesigned, down to the navy
 * gradient and the blue border. The only additions are the status badge, which
 * used to be conveyed only by the pin's colour on the map, and the total
 * distance, which is the one number the whole sheet is about.
 */
const NavigatorDetailsTab: React.FC<NavigatorDetailsTabProps> = ({
    plot,
    burials,
    selectedDeceasedName,
    contractDeceasedName,
    contractDob,
    contractDod,
    status,
    totalDistance,
    showDeceasedNames,
    showDates,
    onSelectOccupant,
    gateSummary,
    isLoadingDetail = false,
    detailError = null,
}) => {
    const selectedBurial = burials.find((b) => b.plot_id === plot.id) ?? null;

    const dob = formatDate(contractDob) || formatDate(selectedBurial?.date_of_birth);
    const dod = formatDate(contractDod) || formatDate(selectedBurial?.date_of_death);

    const isApartment = (plot.lot_view ?? plot.lot_type) === 'apartment';

    const displayedName =
        selectedDeceasedName ||
        contractDeceasedName ||
        selectedBurial?.deceased_name ||
        plot.occupants?.find((o) => o.label !== 'Available')?.label ||
        null;

    const occupantNames = lotOccupantNames(plot, displayedName);

    return (
        <div className="space-y-2 lg:space-y-3">
            {/* Deceased Memorial Record */}
            <div className="bg-gradient-to-br from-blue-950 to-slate-900 text-white rounded-2xl p-3 lg:p-4 shadow-md border border-blue-800 space-y-1.5 lg:space-y-2">
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-blue-400 text-xs font-semibold">
                        <span>🌹 Deceased Memorial Record</span>
                    </div>
                    <span
                        className={`text-[9px] font-bold uppercase tracking-wider border rounded px-1.5 py-0.5 shrink-0 ${STATUS_BADGE[status]}`}
                    >
                        {status}
                    </span>
                </div>

                <div>
                    <h3 className="text-lg font-semibold line-clamp-2 lg:text-lg lg:font-bold lg:line-clamp-none lg:truncate font-heading text-white">
                        {showDeceasedNames
                            ? displayedName || `Grave Lot #${plot.plot_number}`
                            : `Grave Lot #${plot.plot_number}`}
                    </h3>
                    {showDates && (dob || dod) && (
                        <div className="text-xs text-blue-200/90 font-medium flex items-center gap-2 mt-1">
                            <Calendar className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                            {dob && <span>Born: {dob}</span>}
                            {dob && dod && <span>•</span>}
                            {dod && <span>Died: {dod}</span>}
                        </div>
                    )}
                    {isLoadingDetail && (
                        <p className="text-[11px] text-blue-300 font-medium mt-1 animate-pulse">
                            Loading memorial details…
                        </p>
                    )}
                    {detailError && (
                        <p className="text-[11px] text-amber-300 font-medium mt-1">{detailError}</p>
                    )}
                </div>

                {/* A stacked lot (or an apartment niche) buries several
                    people. Picking one narrows the card to that person
                    without changing the route. */}
                {showDeceasedNames && occupantNames.length > 1 && (
                    <div className="mt-2 pt-2 border-t border-blue-800/50">
                        <span className="text-[10px] uppercase tracking-wider text-blue-400 font-bold block mb-1">
                            {isApartment ? 'Other Names in This Niche' : 'Stacked Lot Occupants'} ({occupantNames.length}):
                        </span>
                        <div className="space-y-1">
                            {occupantNames.map((name, idx) => (
                                <button
                                    key={idx}
                                    type="button"
                                    onClick={() => onSelectOccupant(name)}
                                    className={`w-full text-left text-xs px-2.5 py-1.5 rounded-lg cursor-pointer transition-all flex items-center justify-between border ${
                                        selectedDeceasedName === name
                                            ? 'bg-blue-800/80 text-white font-bold border-blue-500 shadow-sm'
                                            : 'bg-blue-950/40 border-transparent hover:bg-blue-950/80 text-blue-200 hover:text-white'
                                    }`}
                                >
                                    <span className="truncate">🌹 Level {idx + 1}: {name}</span>
                                    {selectedDeceasedName === name && (
                                        <span className="text-[9px] bg-blue-600 border border-blue-400 px-1.5 py-0.2 rounded font-bold uppercase shrink-0">
                                            Active
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                <div className="pt-2 border-t border-blue-800/80 flex items-center text-xs">
                    <div className="flex items-center gap-1.5 text-slate-300 min-w-0">
                        <MapPin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span className="truncate">
                            Himlayan Park • Section {plot.section || 'A'} • Lot #
                            {plot.plot_number || 'A-01'}
                        </span>
                    </div>
                </div>
            </div>

            {/* Total distance. The whole sheet exists to get someone to this
                number, so it is on the Details page as well as the Directions
                page: the peek row shows it, and this is where it is explained. */}
            <div className="bg-blue-50/80 border border-blue-200 rounded-2xl px-3 lg:px-4 py-2.5 lg:py-3">
                <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-blue-800 uppercase tracking-wider">
                        Total Distance
                    </span>
                    <span className="text-sm font-bold font-heading text-slate-900">
                        {totalDistance === null ? 'Not available' : `${totalDistance} meters`}
                    </span>
                </div>
            </div>

            {/* Starting gate. */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 lg:p-3 space-y-0.5">
                <label className="block text-xs font-semibold text-slate-700">
                    Starting Point
                </label>
                <p className="text-sm lg:text-xs text-slate-500">
                    {gateSummary || 'Walk through the cemetery main walkway'}
                </p>
            </div>
        </div>
    );
};

export default NavigatorDetailsTab;