import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, MapPin, MapPinned, Search } from 'lucide-react';
import Modal from '@/Components/Modal';
import MiniCemeteryMap from '@/Components/Admin/MiniCemeteryMap';
import type { Plot } from '@/types';

interface PlotPickerModalProps {
    show: boolean;
    /** Initial lot-kind filter, usually contracts.lot_type ('individual' | 'family'). */
    initialLotKind?: 'individual' | 'family' | '';
    /** Initial section filter (e.g. the inquiry's requested area code). */
    initialSection?: string;
    onConfirm: (plot: Plot) => void;
    onCancel: () => void;
}

type LotKindFilter = 'individual' | 'family' | '';

const inferLotKind = (plot: Plot): 'individual' | 'family' | null => {
    if (plot.lot_kind === 'individual' || plot.lot_kind === 'family') return plot.lot_kind;
    if (plot.lot_type === 'family') return 'family';
    return null;
};

const formatPeso = (value: number): string =>
    `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Select-only plot assignment dialog for RCC. Reuses MiniCemeteryMap in
 * view+select mode: available plots matching the section/lot-kind filters are
 * clickable with an info popup; everything else renders greyed-out purely for
 * spatial context. Confirm only stages the choice in the caller's form state —
 * nothing is persisted here.
 */
export default function PlotPickerModal({
    show,
    initialLotKind = '',
    initialSection = '',
    onConfirm,
    onCancel,
}: PlotPickerModalProps) {
    const [loading, setLoading] = useState(false);
    const [allPlots, setAllPlots] = useState<Plot[]>([]);
    const [sectionFilter, setSectionFilter] = useState<string>(initialSection);
    const [lotKindFilter, setLotKindFilter] = useState<LotKindFilter>(initialLotKind);
    const [selectedPlot, setSelectedPlot] = useState<Plot | null>(null);
    const [searchQuery, setSearchQuery] = useState('');

    useEffect(() => {
        if (!show) return;

        setSectionFilter(initialSection);
        setLotKindFilter(initialLotKind);
        setSelectedPlot(null);

        let cancelled = false;
        setLoading(true);
        window.axios
            .get('/api/plots', { params: { limit: 10000 } })
            .then((res) => {
                if (!cancelled && res.data?.success) {
                    setAllPlots(Array.isArray(res.data.data) ? res.data.data : []);
                }
            })
            .catch((err) => console.error('Error fetching plots:', err))
            .finally(() => {
                if (!cancelled) setLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [show, initialSection, initialLotKind]);

    const sections = useMemo(
        () =>
            Array.from(new Set(allPlots.map((p) => p.section).filter((s): s is string => Boolean(s)))).sort(),
        [allPlots],
    );

    const getDeceasedName = (plot: Plot): string | null => {
        const contracts = plot.occupying_contracts;
        if (!contracts || contracts.length === 0) return null;
        for (const c of contracts) {
            if (c.deceased?.full_name) return c.deceased.full_name;
        }
        return null;
    };

    const searchResults = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return [];
        return allPlots.filter((p) => {
            if (p.plot_number?.toLowerCase().includes(q)) return true;
            const name = getDeceasedName(p);
            if (name?.toLowerCase().includes(q)) return true;
            return false;
        }).slice(0, 12);
    }, [allPlots, searchQuery]);

    const selectablePlots = useMemo(
        () =>
            allPlots.filter(
                (p) =>
                    p.computed_status !== 'full' &&
                    (!sectionFilter || p.section === sectionFilter) &&
                    (!lotKindFilter || inferLotKind(p) === lotKindFilter),
            ),
        [allPlots, sectionFilter, lotKindFilter],
    );

    const selectableIds = useMemo(() => new Set(selectablePlots.map((p) => p.id)), [selectablePlots]);

    const contextPlots = useMemo(
        () => allPlots.filter((p) => !selectableIds.has(p.id)),
        [allPlots, selectableIds],
    );

    const selectedPrice = selectedPlot ? Number(selectedPlot.ordinance_price ?? selectedPlot.price ?? 0) : 0;
    const isPlotSelectable = selectedPlot ? selectablePlots.some((p) => p.id === selectedPlot.id) : false;

    const cemeteryId = useMemo(() => {
        if (allPlots.length > 0 && allPlots[0].cemetery_id) return allPlots[0].cemetery_id;
        return undefined;
    }, [allPlots]);

    const handleConfirm = () => {
        if (!selectedPlot) return;
        onConfirm(selectedPlot);
    };

    return (
        <Modal show={show} onClose={onCancel} maxWidth="2xl" closeable={false}>
            <div className="p-5 sm:p-6 space-y-4">
                <div className="relative z-10 flex items-start justify-between gap-3">
                    <div>
                        <h3 className="text-base font-heading italic font-bold text-slate-900 flex items-center gap-2">
                            <MapPinned className="w-4 h-4 text-emerald-700" />
                            Select a Plot
                        </h3>
                        <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                            Only <span className="font-bold text-emerald-700">available</span> lots are selectable.
                            Dimmed markers are shown for spatial reference.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onCancel}
                        className="relative z-10 p-1.5 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                    >
                        <span className="sr-only">Close</span>
                        <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                <div className="relative z-10 grid grid-cols-2 gap-3">
                    <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Section / Area</label>
                        <select
                            value={sectionFilter}
                            onChange={(e) => { setSectionFilter(e.target.value); setSelectedPlot(null); }}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer focus:outline-none focus:border-emerald-600"
                        >
                            <option value="">All sections</option>
                            {sections.map((s) => (
                                <option key={s} value={s}>Section {s}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Lot Kind</label>
                        <select
                            value={lotKindFilter}
                            onChange={(e) => { setLotKindFilter(e.target.value as LotKindFilter); setSelectedPlot(null); }}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer focus:outline-none focus:border-emerald-600"
                        >
                            <option value="">Any kind</option>
                            <option value="individual">Individual</option>
                            <option value="family">Family</option>
                        </select>
                    </div>
                </div>

                <div className="relative z-10">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Search Plot / Deceased Name</label>
                    <div className="relative">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="e.g. Plot #4 or Juan Dela Cruz"
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-2 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-emerald-600"
                        />
                    </div>
                    {searchQuery.trim() && searchResults.length > 0 && (
                        <div className="absolute z-[600] mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg max-h-40 overflow-y-auto">
                            {searchResults.map((p) => {
                                const name = getDeceasedName(p);
                                return (
                                    <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => {
                                            setSelectedPlot(p);
                                            setSearchQuery('');
                                        }}
                                        className="w-full text-left px-3 py-2 text-xs hover:bg-emerald-50 flex items-center justify-between gap-2 cursor-pointer border-b border-slate-100 last:border-0"
                                    >
                                        <span className="font-bold text-slate-800">Plot #{p.plot_number}</span>
                                        {name && <span className="text-slate-500 truncate">{name}</span>}
                                        <span className={`ml-auto text-[9px] font-bold px-1.5 py-0.5 rounded ${p.computed_status === 'available' ? 'bg-green-100 text-green-700' : p.computed_status === 'occupied' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                                            {p.computed_status}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    {searchQuery.trim() && searchResults.length === 0 && !loading && (
                        <div className="absolute z-[600] mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg px-3 py-2 text-xs text-slate-400 italic">
                            No plots match "{searchQuery}"
                        </div>
                    )}
                </div>

                <div className="relative rounded-xl border border-slate-200 overflow-hidden">
                    <MiniCemeteryMap
                        plots={selectablePlots}
                        contextPlots={contextPlots}
                        selectedPlotId={selectedPlot?.id}
                        onSelectPlot={(id) => setSelectedPlot(selectablePlots.find((p) => p.id === id) ?? null)}
                        infoPopup
                        fitTrigger={`${sectionFilter}|${lotKindFilter}`}
                        height="380px"
                        cemeteryId={cemeteryId}
                    />

                    {loading && (
                        <div className="absolute inset-0 z-[500] bg-white/70 backdrop-blur-[2px] flex items-center justify-center">
                            <Loader2 className="w-6 h-6 text-emerald-700 animate-spin" />
                        </div>
                    )}

                    {!loading && selectablePlots.length === 0 && (
                        <div className="absolute inset-0 z-[500] bg-white/85 backdrop-blur-[1px] flex items-center justify-center p-6">
                            <div className="text-center max-w-xs space-y-2">
                                <MapPin className="w-8 h-8 text-slate-300 mx-auto" />
                                <p className="text-sm font-bold text-slate-700">No available plots match</p>
                                <p className="text-[11px] text-slate-500 font-medium leading-relaxed">
                                    There are currently no available{lotKindFilter ? ` ${lotKindFilter}` : ''} lots
                                    {sectionFilter ? ` in Section ${sectionFilter}` : ''}. Try another section or lot
                                    kind, or coordinate with the Engineer on opening new inventory.
                                </p>
                            </div>
                        </div>
                    )}
                </div>

                <div className="relative z-10 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 min-h-[42px] flex items-center">
                    {selectedPlot ? (
                        <div className="text-[11px] font-semibold text-slate-700 leading-relaxed">
                            <p>
                                Selected:{' '}
                                <span className="font-bold text-emerald-800">Lot #{selectedPlot.plot_number}</span>
                                {' '}· Section {selectedPlot.section || '—'}
                                {' '}· <span className="capitalize">{inferLotKind(selectedPlot) ?? selectedPlot.lot_type}</span> lot
                                {' '}· {(selectedPlot.actual_area_sqm ?? 0).toFixed(2)} sq m
                                {selectedPrice > 0 && <> · <span className="font-bold text-emerald-700">{formatPeso(selectedPrice)}</span></>}
                            </p>
                            {!isPlotSelectable && (
                                <p className="text-[10px] text-amber-600 font-bold mt-0.5">
                                    This plot is {selectedPlot.computed_status === 'full' ? 'full' : 'occupied'} and cannot be assigned.
                                </p>
                            )}
                        </div>
                    ) : (
                        <p className="text-[11px] italic text-slate-400 font-medium">
                            Click an available lot on the map to select it.
                        </p>
                    )}
                </div>

                <div className="relative z-10 flex items-center justify-end gap-2 pt-1">
                    <button
                        type="button"
                        onClick={onCancel}
                        className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleConfirm}
                        disabled={!selectedPlot || !isPlotSelectable}
                        className="bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-bold px-5 py-2.5 rounded-xl text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
                    >
                        Confirm Selection
                    </button>
                </div>
            </div>
        </Modal>
    );
}
