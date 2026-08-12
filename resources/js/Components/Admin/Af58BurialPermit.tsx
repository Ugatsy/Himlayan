import React from 'react';
import type { Burial } from '@/types';

interface Af58BurialPermitProps {
    burial: Burial;
    cemeteryName?: string | null;
    province?: string | null;
}

const fmt = (d?: string): string => {
    if (!d) return '';
    const [y, m, day] = d.slice(0, 10).split('-');
    if (!y || !m || !day) return d.slice(0, 10);
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return `${months[parseInt(m, 10) - 1] || m} ${parseInt(day, 10)}, ${y}`;
};

/**
 * Philippine Accountable Form No. 58 — City/Municipal Burial Permit and Fee
 * Receipt. Printable vertical receipt layout matching the official LGU form.
 */
const Af58BurialPermit: React.FC<Af58BurialPermitProps> = ({ burial, cemeteryName, province }) => {
    const serialNo = burial.af_number || '7003329 C';
    const amount = burial.amount_paid
        ? Number(burial.amount_paid).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : '';
    const dateLine = burial.af_date ? fmt(burial.af_date) : (burial.date_paid ? fmt(burial.date_paid) : '');

    const dotted = (value?: string, len: number = 60) => {
        const filled = value ? value + ' ' : '';
        const need = Math.max(0, len - filled.length);
        return (
            <span className="whitespace-pre">
                {filled}
                <span className="inline-block border-b border-dotted border-slate-900">{'\u00A0'.repeat(Math.min(need, 40))}</span>
            </span>
        );
    };

    return (
        <>
            <style>{`
                @media print {
                    body * { visibility: hidden !important; }
                    #af58-print-area, #af58-print-area * { visibility: visible !important; }
                    #af58-print-area { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; margin: 0 !important; }
                    @page { margin: 10mm; size: auto; }
                }
            `}</style>

            <div id="af58-print-area" className="mx-auto font-serif text-slate-900 bg-white print:bg-white" style={{ fontFamily: "'Times New Roman', Times, Georgia, serif", width: '100%', maxWidth: '420px' }}>
                {/* Top metadata */}
                <div className="flex items-center justify-between text-[10px] leading-tight px-1 pb-1">
                    <span>Revised 1993</span>
                    <span className="font-bold">(ORIGINAL)</span>
                </div>

                {/* Header box */}
                <div className="border-2 border-slate-900">
                    <div className="grid grid-cols-2 min-h-[110px]">
                        {/* Left: OFFICIAL RECEIPT + seal */}
                        <div className="border-r border-slate-900 p-2 text-center flex flex-col items-center justify-center gap-1">
                            <div className="text-[11px] leading-tight font-bold uppercase tracking-wide">
                                Official Receipt
                                <br />
                                of the Republic
                                <br />
                                of the Philippines
                            </div>
                            <div className="w-14 h-14 rounded-full border-[1.5px] border-slate-900 flex items-center justify-center text-[6px] leading-tight text-slate-800 text-center uppercase">
                                Seal of<br />the Republic<br />of the Philippines
                            </div>
                        </div>
                        {/* Right: Serial number */}
                        <div className="p-2 text-center flex flex-col items-center justify-center">
                            <div className="text-[9px] uppercase tracking-wider text-slate-600 mb-1">Serial Number</div>
                            <div className="font-bold text-[22px] leading-none" style={{ fontFamily: "'Times New Roman', Georgia, serif" }}>
                                № {serialNo}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Title */}
                <div className="text-center font-bold text-[14px] leading-snug tracking-wide mt-3 px-1 uppercase">
                    City/Municipal Burial Permit and Fee Receipt
                </div>

                {/* Mr. / Dr. + To the City/Municipality of */}
                <div className="mt-3 px-1 text-[12px] leading-relaxed">
                    <div>
                        <span className="font-bold">Mr.</span> {dotted(burial.deceased_name, 34)}
                    </div>
                    <div className="mt-1">
                        <span className="font-bold">Dr.</span> {dotted('', 30)}{' '}
                        <span className="font-bold">To the CITY/MUNICIPALITY OF:</span> {dotted(cemeteryName || 'Solano', 24)}{' '}
                        <span className="font-bold">PROVINCE OF:</span> {dotted(province || 'Nueva Vizcaya', 22)}
                    </div>
                </div>

                {/* Permission granted */}
                <div className="mt-3 px-1 text-[12px] leading-relaxed">
                    <div>
                        PERMISSION IS HEREBY GRANTED{' '}
                        <span className="inline-flex items-center gap-1">
                            <span className="inline-block w-8 border-b border-slate-900 text-center">✓</span> INTER
                        </span>
                        {' '}/{' '}
                        <span className="inline-flex items-center gap-1">
                            <span className="inline-block w-8 border-b border-slate-900" /> DIAMETER
                        </span>
                        {' '}/{' '}
                        <span className="inline-flex items-center gap-1">
                            <span className="inline-block w-8 border-b border-slate-900" /> REMOVE
                        </span>{' '}
                        THE REMAINS OF —
                    </div>
                </div>

                {/* Numbered list */}
                <div className="mt-3 px-1 text-[12px] leading-[1.9]">
                    <div><span className="font-bold">1.</span> Name of Deceased: {dotted(burial.deceased_name, 42)}</div>
                    <div><span className="font-bold">2.</span> Date of Birth: {dotted(burial.date_of_birth ? fmt(burial.date_of_birth) : '', 28)} &nbsp; Place of Birth: {dotted(burial.section || '', 22)}</div>
                    <div><span className="font-bold">3.</span> Age {dotted('', 10)} years.&nbsp;&nbsp; Sex {dotted('', 8)}</div>
                    <div><span className="font-bold">4.</span> Civil Status: {dotted('', 14)} &nbsp; Nationality: {dotted('', 14)}</div>
                    <div><span className="font-bold">5.</span> Residence: {dotted(burial.informant_address || '', 44)}</div>
                    <div><span className="font-bold">6.</span> Date &amp; Time of Death: {dotted(burial.date_of_death ? fmt(burial.date_of_death) : '', 28)}</div>

                    <div className="pl-5 mt-0.5 text-[12px] font-bold italic">* In case of disinterment—</div>
                    <div className="pl-5 leading-[1.9] text-[12px]">
                        <div><span className="font-bold">7.</span> Date of Original Burial: {dotted('', 28)}</div>
                        <div><span className="font-bold">8.</span> Original Lot/Tomb No.: {dotted(burial.tomb_lot_no || '', 28)} &nbsp; Section: {dotted(burial.section || '', 12)}</div>
                        <div><span className="font-bold">9.</span> Certificate of Death No.: {dotted(burial.death_certificate_number || '', 28)}</div>
                    </div>

                    <div><span className="font-bold">10.</span> Informant: {dotted(burial.informant_name || '', 44)}</div>
                </div>

                {/* Payment grid */}
                <div className="mt-4 mx-1 border-2 border-slate-900 text-[12px]">
                    <div className="grid grid-cols-2 text-center">
                        <div className="border-r border-slate-900 py-1 font-bold">NO.</div>
                        <div className="py-1 font-bold">DATED</div>
                    </div>
                    <div className="border-t border-slate-900 py-1 px-2 font-bold text-right">
                        ₱ {amount || '_______________'}
                    </div>
                    <div className="grid grid-cols-2 text-center border-t border-slate-900">
                        <div className="border-r border-slate-900 py-1 font-bold">CITY/MUNICIPALITY</div>
                        <div className="py-1 font-bold">PROVINCE</div>
                    </div>
                </div>

                {/* Certification */}
                <div className="mt-4 px-1 text-[12px] leading-relaxed">
                    <div className="font-bold">DATE {dotted(dateLine, 34)}</div>
                    <div className="mt-2 text-justify leading-[1.7]">
                        I HEREBY CERTIFY that I have this day issued this burial permit and received the above
                        sum as payment for the burial of the above-named deceased, and that the same has been
                        entered in the proper records of this municipality.
                    </div>

                    <div className="mt-7 text-center pl-24">
                        <div className="border-b border-slate-900 w-56 mx-auto">{burial.informant_name || ''}</div>
                        <div className="text-[10px] uppercase tracking-wide mt-0.5">Acting Municipal Treasurer</div>
                    </div>
                    <div className="mt-6 text-right pr-0">
                        <div className="border-b border-slate-900 w-56 ml-auto"></div>
                        <div className="text-[10px] uppercase tracking-wide mt-0.5">Municipal Secretary</div>
                    </div>
                </div>
            </div>
        </>
    );
};

export default Af58BurialPermit;