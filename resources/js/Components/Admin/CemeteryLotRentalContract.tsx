import React from 'react';
import type { Contract } from '@/types';

interface CemeteryLotRentalContractProps {
    contract: Contract;
}

const fmt = (d?: string): string => {
    if (!d) return '';
    const [y, m, day] = d.slice(0, 10).split('-');
    if (!y || !m || !day) return d.slice(0, 10);
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return `${months[parseInt(m, 10) - 1] || m} ${parseInt(day, 10)}, ${y}`;
};

const LOT_WORDS = ['one', 'two', 'three', 'four', 'five'] as const;

const Check = ({ on }: { on: boolean }) => (
    <span className="whitespace-pre">[{on ? ' X ' : '    '}]</span>
);

/**
 * APPLICATION FOR MUNICIPAL CEMETERY LOT RENTAL CONTRACT (MTO.F.004) — exact
 * replica of the official paper form. Print-ready via #contract-print-area.
 */
const CemeteryLotRentalContract: React.FC<CemeteryLotRentalContractProps> = ({ contract }) => {
    const lotCount = Math.min(5, Math.max(1, contract.lot_count || 1));
    const controlSuffix = (contract.contract_number || '').replace(/^HMC-(\d{4})-/, '$1').slice(-4);
    const rawPreparedBy = contract.prepared_by;
    const preparedBy = contract.preparedBy?.full_name
      ?? (typeof rawPreparedBy === 'string' ? rawPreparedBy : rawPreparedBy?.full_name ?? '');
    const lessee = contract.client?.full_name || '';
    const address = contract.client?.address || '';
    const isRenewal = contract.contract_type === 'renewal';

    const dotted = (value?: string, len: number = 40) => {
        const filled = value ? value + ' ' : '';
        const need = Math.max(0, len - filled.length);
        return (
            <span className="whitespace-pre">
                {filled}
                <span className="inline-block border-b border-dotted border-slate-900">{'\u00A0'.repeat(Math.min(need, 36))}</span>
            </span>
        );
    };

    return (
        <>
            <style>{`
                @media print {
                    body * { visibility: hidden !important; }
                    #contract-print-area, #contract-print-area * { visibility: visible !important; }
                    #contract-print-area { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; margin: 0 !important; }
                    @page { margin: 12mm; size: letter portrait; }
                }
            `}</style>

            <div
                id="contract-print-area"
                className="mx-auto text-slate-900 bg-white print:bg-white"
                style={{ fontFamily: "'Times New Roman', Times, Georgia, serif", width: '100%', maxWidth: '720px' }}
            >
                {/* Letterhead */}
                <div className="text-center leading-tight">
                    <div className="text-[9pt]">Republic of the Philippines</div>
                    <div className="text-[9pt]">Province of Nueva Vizcaya</div>
                    <div className="text-[11pt] font-bold">MUNICIPALITY OF SOLANO</div>
                    <div className="text-[8pt]">National Highway, Barangay Roxas, Bolano, Nueva Vizcaya, 3709</div>
                    <div className="text-[12pt] font-bold mt-1">MUNICIPAL TREASURER&apos;S OFFICE</div>
                    <div className="text-[9pt]">Document Code: MTO.F.004</div>
                    <div className="text-[9pt]">Control Number: 2026-{controlSuffix || '____'}</div>
                </div>

                {/* Title */}
                <div className="text-center text-[11pt] font-bold mt-2 uppercase tracking-wide">
                    APPLICATION FOR MUNICIPAL CEMETERY LOT RENTAL CONTRACT
                </div>

                {/* Addressee */}
                <div className="text-[10pt] mt-3 leading-snug">
                    <div className="font-bold">ATTY. PHILIP A. DACAYO</div>
                    <div>Municipal Mayor</div>
                    <div>Solano, Nueva Vizcaya</div>
                    <div className="mt-1">Sir:</div>
                </div>

                {/* Preamble */}
                <div className="text-[10pt] mt-2 leading-relaxed text-justify">
                    In accordance with Ordinance No. 190 series of 1997, I am applying to rent a&nbsp;
                    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        {LOT_WORDS.map((word, i) => (
                            <span key={word} className="inline-flex items-center gap-[3px]">
                                <Check on={lotCount === i + 1} /> {word}
                            </span>
                        ))}
                    </span>
                    &nbsp;lots in the Solano Municipal Cemetery at Barangay Roxas, Solano, Nueva Vizcaya, subject to
                    the following conditions and agreements:
                </div>

                {/* Conditions */}
                <div className="text-[10pt] mt-2 leading-relaxed text-justify">
                    <div>
                        <span className="font-bold">1.</span> The dimension of one lot/space is 1 x 2 m or 2 sq m.&nbsp;&nbsp;
                        Location: {dotted(contract.location, 34)}
                    </div>
                    <div>
                        <span className="font-bold">2.</span> The rental of P 2,000.00 per lot is for the duration of
                        TEN (10) YEARS and renewable every ten (10) years.
                    </div>
                    <div>
                        <span className="font-bold">3.</span> The rental shall commence on {dotted(fmt(contract.commencement_date), 22)} and due on {dotted(fmt(contract.expiration_date), 22)}
                    </div>
                </div>

                {/* Deceased table */}
                <table className="w-full mt-2 text-[10pt] border-collapse" style={{ borderCollapse: 'collapse' }}>
                    <tbody>
                        <tr>
                            <td className="py-0.5 pr-2" style={{ width: '32%' }}>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Name of Deceased:</td>
                            <td className="py-0.5" style={{ width: '14%' }}>New: {dotted(contract.deceased_name_new, 18)}</td>
                            <td className="py-0.5 pl-2" style={{ width: '54%' }} />
                        </tr>
                        <tr>
                            <td className="py-0.5 pr-2" style={{ width: '32%' }} />
                            <td className="py-0.5" style={{ width: '14%' }}>Old : {dotted(contract.deceased_name_old, 18)}</td>
                            <td className="py-0.5 pl-2" style={{ width: '54%' }} />
                        </tr>
                        <tr>
                            <td className="py-0.5 pr-2" style={{ width: '32%' }}>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Died on :</td>
                            <td className="py-0.5" style={{ width: '14%' }}>New: {dotted(fmt(contract.died_on_new), 18)}</td>
                            <td className="py-0.5 pl-2" style={{ width: '54%' }} />
                        </tr>
                        <tr>
                            <td className="py-0.5 pr-2" style={{ width: '32%' }} />
                            <td className="py-0.5" style={{ width: '14%' }}>Old : {dotted(fmt(contract.died_on_old), 18)}</td>
                            <td className="py-0.5 pl-2" style={{ width: '54%' }} />
                        </tr>
                        <tr>
                            <td className="py-0.5 pr-2" style={{ width: '32%' }}>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Remarks:</td>
                            <td className="py-0.5" style={{ width: '68%' }}>
                                <span className="inline-flex items-center gap-1">
                                    <Check on={!isRenewal} /> <span className="mr-2">New</span>
                                    <Check on={isRenewal} /> <span>Renewal</span>
                                </span>
                            </td>
                        </tr>
                    </tbody>
                </table>

                {/* Conditions 4-7 */}
                <div className="text-[10pt] mt-2 leading-relaxed text-justify">
                    <div>
                        <span className="font-bold">4.</span> If the rental is not renewed, the lot will be considered abandoned and will be awarded to new applicant.
                    </div>
                    <div>
                        <span className="font-bold">5.</span> The burial lot remains the property of the Municipal Government of Solano.
                    </div>
                    <div>
                        <span className="font-bold">6.</span> No construction / improvement can be made without clearance / permit from the Municipal Government of Solano.
                    </div>
                    <div>
                        <span className="font-bold">7.</span> Any and all constructions shall be approved by the Engineering Office to conform to the approved design and specifications of the Municipal Cemetery
                    </div>
                </div>

                {/* Acceptance */}
                <div className="text-[10pt] mt-2 leading-relaxed">
                    The terms and conditions as stated above is understood and accepted.
                </div>

                {/* Lessee */}
                <div className="text-[10pt] mt-2 leading-relaxed">
                    <div>Lessee {dotted(lessee, 46)}</div>
                    <div className="mt-1">Address: {dotted(address, 48)}</div>
                </div>

                {/* Prepared by */}
                <div className="text-[10pt] mt-3">
                    <div>Prepared by:</div>
                    <div className="font-bold mt-4">{preparedBy || ''}</div>
                    <div>RCCI</div>
                </div>

                {/* Collection fields */}
                <div className="text-[10pt] mt-2 leading-relaxed">
                    <div>Collected by: {dotted(contract.collected_by, 36)}</div>
                    <div className="mt-1">Amount Paid: {dotted(contract.amount_paid ? `₱ ${Number(contract.amount_paid).toLocaleString()}` : '', 30)}</div>
                    <div className="mt-1">OR No. : {dotted(contract.or_number, 40)}</div>
                    <div className="mt-1">Date Paid : {dotted(fmt(contract.date_paid), 36)}</div>
                </div>

                {/* Approval signatures */}
                <table className="w-full mt-4 text-[10pt] border-collapse" style={{ borderCollapse: 'collapse' }}>
                    <tbody>
                        <tr>
                            <td className="font-bold py-1" style={{ width: '50%' }}>Recommending Approval:</td>
                            <td className="font-bold py-1" style={{ width: '50%' }}>Approved by:</td>
                        </tr>
                        <tr>
                            <td className="py-1" style={{ width: '50%' }} />
                            <td className="py-1" style={{ width: '50%' }} />
                        </tr>
                        <tr>
                            <td className="py-1 font-bold leading-snug" style={{ width: '50%' }}>
                                ROGELIO A. BALANGATAN
                                <div className="font-normal">Acting Municipal Treasurer</div>
                            </td>
                            <td className="py-1 font-bold leading-snug" style={{ width: '50%' }}>
                                ATTY. PHILIP A. DACAYO
                                <div className="font-normal">Municipal Mayor</div>
                            </td>
                        </tr>
                    </tbody>
                </table>

                {/* Footer */}
                <div className="text-[8pt] mt-4 leading-snug">
                    <div>
                        Mobile Number: 0953-372-1328 / 0955-920-8671&nbsp;&nbsp;|&nbsp;&nbsp;Email Address: mto.solano@yahoo.com&nbsp;&nbsp;|&nbsp;&nbsp;Website: solano.gov.ph
                    </div>
                    <div className="mt-0.5">
                        LGU Facebook Page: Facebook.com/OfficialLguSolanoFanpage&nbsp;&nbsp;|&nbsp;&nbsp;Office Facebook Page: Facebook.com/lguSolanoOfficialPage
                    </div>
                </div>
            </div>
        </>
    );
};

export default CemeteryLotRentalContract;