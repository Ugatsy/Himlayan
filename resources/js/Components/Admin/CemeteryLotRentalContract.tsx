import React from 'react';
import type { Contract } from '@/types';

interface CemeteryLotRentalContractProps {
    contract: Contract;
}

const fmtVerbose = (d?: string): string => {
    if (!d) return '';
    const [y, m, day] = d.slice(0, 10).split('-');
    if (!y || !m || !day) return d.slice(0, 10);
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return `${months[parseInt(m, 10) - 1] || m} ${parseInt(day, 10)}, ${y}`;
};

const fmtYear = (d?: string): string => {
    if (!d) return '________';
    return d.slice(0, 4) || '________';
};

const fmtAmount = (v?: number | string): string => {
    const n = typeof v === 'string' ? parseFloat(v) : v;
    if (!n || isNaN(n)) return '';
    return 'P' + n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const LOT_WORDS = ['one', 'two', 'three', 'four', 'five'] as const;

const Check = ({ on }: { on: boolean }) => (
    <span className="whitespace-pre" style={{ fontFamily: "'Courier New', monospace", fontWeight: 'bold' }}>[{on ? 'X' : '#'}]</span>
);

const CemeteryLotRentalContract: React.FC<CemeteryLotRentalContractProps> = ({ contract }) => {
    const lotCount = Math.min(5, Math.max(1, contract.lot_count || 1));
    const controlSuffix = (contract.contract_number || '').replace(/^HMC-(\d{4})-/, '$1').slice(-4);
    const preparedBy = contract.preparedBy?.full_name ?? '';
    const preparedByPosition = contract.preparedBy?.department || 'RCC';
    const lessee = contract.client?.full_name || '';
    const isRenewal = contract.contract_type === 'renewal';
    const isFamily = contract.lot_type === 'family';

    const address = contract.client?.address || '';
    const addressParts = address.split(',').map((s: string) => s.trim());
    const barangay = addressParts[0] || '';
    const municipality = addressParts[1] || '';
    const province = addressParts[2] || '';

    const perLotRate = isFamily && lotCount > 0 && contract.total_amount
        ? fmtAmount((contract.total_amount as number) / lotCount)
        : '';

    const dotted = (value?: string, len: number = 40) => {
        const filled = value ? value + ' ' : '';
        const need = Math.max(0, len - filled.length);
        return (
            <span className="whitespace-pre">
                {filled}
                <span className="inline-block border-b border-dotted border-[#1f2d5c]">{'\u00A0'.repeat(Math.min(need, 36))}</span>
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
                    @page { margin: 0.5in 0.6in; size: 8.5in 13in; }
                }
            `}</style>

            <div
                id="contract-print-area"
                className="mx-auto bg-white print:bg-white"
                style={{ fontFamily: "'Times New Roman', Georgia, serif", color: '#1f2d5c', fontSize: '11.5pt', lineHeight: '1.35', width: '100%', maxWidth: '720px' }}
            >
                {/* Letterhead — text-only fallback (logos unreliable in React preview) */}
                <div className="text-center leading-tight">
                    <div className="text-[10pt]">Republic of the Philippines</div>
                    <div className="text-[10pt]">Province of Nueva Vizcaya</div>
                    <div className="text-[15pt] font-bold my-0.5" style={{ letterSpacing: '0.5px' }}>MUNICIPALITY OF SOLANO</div>
                    <div className="text-[10pt]">National Highway, Barangay Roxas, Solano, Nueva Vizcaya, 3709</div>
                </div>

                {/* Office title */}
                <div className="text-center text-[14pt] border-b-2 border-[#1f2d5c] pb-1.5 my-2.5">
                    MUNICIPAL TREASURER&rsquo;S OFFICE
                </div>

                {/* Doc Code / Control Number — right-aligned */}
                <div className="text-right text-[9.5pt] mb-1.5" style={{ color: '#111' }}>
                    Document Code: <b>MTO.F.004</b><br />
                    Control Number: <b>2026-{controlSuffix || '____'}</b>
                </div>

                {/* Form title */}
                <div className="text-center font-bold text-[13.5pt] my-3.5 uppercase" style={{ letterSpacing: '1px' }}>
                    APPLICATION FOR MUNICIPAL CEMETERY LOT RENTAL CONTRACT
                </div>

                {/* Date */}
                <p className="text-[11.5pt]">{fmtVerbose(contract.contract_date) || '_______________'}</p>

                {/* Addressee */}
                <div className="text-[11.5pt] leading-snug">
                    <div className="font-bold" style={{ color: '#111' }}>{(import.meta as any).env?.VITE_MAYOR_NAME || 'ATTY. PHILIP A. DACAYO'}</div>
                    <div>Municipal Mayor</div>
                    <div>Solano, Nueva Vizcaya</div>
                    <div className="mt-1">Sir:</div>
                </div>

                {/* Preamble */}
                <div className="text-[11.5pt] mt-2 leading-relaxed text-justify">
                    In accordance with Ordinance No. 190 series of 1997, I am applying to rent a&nbsp;
                    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        {LOT_WORDS.map((word, i) => (
                            <span key={word} className="inline-flex items-center gap-[3px]">
                                <Check on={lotCount === i + 1} /> {word}
                            </span>
                        ))}
                    </span>
                    {isFamily ? ' FL' : ''} lots in the Solano Municipal Cemetery at Barangay Roxas, Solano, Nueva Vizcaya, subject to
                    the following conditions and agreements:
                </div>

                {/* Condition 1 */}
                <div className="text-[11.5pt] mt-2 leading-relaxed text-justify">
                    <span className="font-bold">1.</span>{' '}
                    {isFamily ? (
                        <>The dimension of lot is {dotted(contract.lot_area ? `${Number(contract.lot_area).toFixed(2)} sq m` : (contract.dimension || ''), 34)}</>
                    ) : (
                        <>The dimension of one lot/space is 1 x 2 m or 2 sq m.</>
                    )}
                    &nbsp;&nbsp;Location: {dotted(contract.location, 34)}
                </div>

                {/* Condition 2 */}
                <div className="text-[11.5pt] mt-2 leading-relaxed text-justify">
                    <span className="font-bold">2.</span> The rental of{' '}
                    {isFamily ? (
                        <span className="font-bold" style={{ color: '#111' }}>{perLotRate}</span>
                    ) : (
                        <span className="font-bold" style={{ color: '#111' }}>P2,000.00</span>
                    )}{' '}
                    per lot is for the duration of TEN (10) YEARS and renewable every ten (10) years.
                </div>

                {/* Condition 3 */}
                <div className="text-[11.5pt] mt-2 leading-relaxed text-justify">
                    <span className="font-bold">3.</span> The rental shall commence on {dotted(fmtYear(contract.commencement_date), 22)} and due on {dotted(fmtYear(contract.expiration_date), 22)}
                </div>

                {/* Deceased table */}
                <table className="w-full mt-2 text-[11.5pt] border-collapse" style={{ borderCollapse: 'collapse' }}>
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
                            <td className="py-0.5" style={{ width: '14%' }}>New: {dotted(fmtVerbose(contract.died_on_new), 18)}</td>
                            <td className="py-0.5 pl-2" style={{ width: '54%' }} />
                        </tr>
                        <tr>
                            <td className="py-0.5 pr-2" style={{ width: '32%' }} />
                            <td className="py-0.5" style={{ width: '14%' }}>Old : {dotted(fmtVerbose(contract.died_on_old), 18)}</td>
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
                <div className="text-[11.5pt] mt-2 leading-relaxed text-justify">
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
                        <span className="font-bold">7.</span> Any and all constructions shall be approved by the Engineering Office to conform to the approved design and specifications of the Municipal Cemetery.
                    </div>
                </div>

                {/* Acceptance */}
                <div className="text-[11.5pt] mt-2 leading-relaxed">
                    The terms and conditions as stated above is understood and accepted.
                </div>

                {/* Lessee */}
                <div className="text-[11.5pt] mt-5 leading-relaxed">
                    <div>Lessee {dotted(lessee, 46)}</div>
                    <div className="mt-1">Address: {barangay} &nbsp;&nbsp; {municipality} &nbsp;&nbsp; {province}</div>
                </div>

                {/* Prepared by */}
                <div className="text-[11.5pt] mt-4">
                    <div>Prepared by:</div>
                    <div className="font-bold mt-4" style={{ color: '#111' }}>{preparedBy || ''}</div>
                    <div>{preparedByPosition}</div>
                </div>

                {/* Collection fields */}
                <div className="text-[11.5pt] mt-2 leading-relaxed">
                    <div>Collected by: {dotted(contract.collected_by, 36)}</div>
                    <div className="mt-1">Amount Paid: {dotted(contract.amount_paid ? fmtAmount(contract.amount_paid) : '', 30)}</div>
                    <div className="mt-1">OR No. : {dotted(contract.or_number, 40)}</div>
                    <div className="mt-1">Date Paid : {dotted(fmtVerbose(contract.date_paid), 36)}</div>
                </div>

                {/* Approval signatures */}
                <div className="flex justify-between mt-6">
                    <div className="w-[45%]">
                        <div>Recommending Approval:</div>
                        <div className="font-bold mt-9 text-[11.5pt]" style={{ color: '#111', textTransform: 'uppercase' }}>
                            {((import.meta as any).env?.VITE_TREASURER_NAME || 'ROGELIO A. BALANGATAN')}
                        </div>
                        <div className="text-[11.5pt]">Acting Municipal Treasurer</div>
                    </div>
                    <div className="w-[45%]">
                        <div>Approved by:</div>
                        <div className="font-bold mt-9 text-[11.5pt]" style={{ color: '#111', textTransform: 'uppercase' }}>
                            {((import.meta as any).env?.VITE_MAYOR_NAME || 'ATTY. PHILIP A. DACAYO')}
                        </div>
                        <div className="text-[11.5pt]">Municipal Mayor</div>
                    </div>
                </div>

                {/* Footer */}
                <div className="text-[8.5pt] mt-4 pt-1.5 border-t border-gray-400 leading-snug" style={{ color: '#333' }}>
                    <div>
                        <b>Mobile Number:</b> 0953-372-1328 / 0955-920-8671&nbsp;&nbsp;|&nbsp;&nbsp;
                        <b>Email Address:</b> mto.solano@yahoo.com&nbsp;&nbsp;|&nbsp;&nbsp;
                        <b>Website:</b> solano.gov.ph
                    </div>
                    <div className="mt-0.5">
                        <b>LGU Facebook Page:</b> facebook.com/OfficialLguSolanoFanpage&nbsp;&nbsp;|&nbsp;&nbsp;
                        <b>Office Facebook Page:</b> facebook.com/LguSolanoOfficialPage
                    </div>
                </div>
            </div>
        </>
    );
};

export default CemeteryLotRentalContract;
