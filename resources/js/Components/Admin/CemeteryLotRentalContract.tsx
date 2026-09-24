import React from 'react';
import type { Contract } from '@/types';
import { formatClientName } from '@/lib/clientFormat';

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
    <span style={{ fontFamily: "'Courier New', monospace", fontWeight: 'bold' }}>[{on ? '\u00A0X\u00A0' : '\u00A0\u00A0\u00A0'}]</span>
);

const CemeteryLotRentalContract: React.FC<CemeteryLotRentalContractProps> = ({ contract }) => {
    const lotCount = Math.min(5, Math.max(1, contract.lot_count || 1));
    const preparedBy = contract.preparedBy?.full_name ?? contract.prepared_by_name ?? '';
    const preparedByPosition = contract.preparedBy?.department || 'RCC';
    const lessee = formatClientName(contract.client);
    const isRenewal = contract.contract_type === 'renewal';
    const isFamily = contract.lot_type === 'family';

    const address = contract.client?.address || '';
    const addressParts = address ? address.split(',').map((s: string) => s.trim()) : [];
    const barangay = contract.client?.barangay || addressParts[0] || '';
    const municipality = contract.client?.municipality || addressParts[1] || '';
    const province = addressParts.length >= 3 && addressParts[addressParts.length - 1] !== municipality
        ? addressParts[addressParts.length - 1]
        : '';

    const perLotRate = isFamily && lotCount > 0 && contract.total_amount
        ? fmtAmount((contract.total_amount as number) / lotCount)
        : '';

    const location = contract.location || contract.plot
        ? `${contract.plot?.section ?? ''} ${contract.plot?.plot_number ?? ''}`.trim()
        : '';

    const mayorName = (import.meta.env.VITE_MAYOR_NAME as string) || 'ATTY. PHILIP A. DACAYO';
    const treasurerName = (import.meta.env.VITE_TREASURER_NAME as string) || 'ROGELIO A. BALANGATAN';

    return (
        <>
            <style>{`
                @media print {
                    body * { visibility: hidden !important; }
                    #contract-print-area, #contract-print-area * { visibility: visible !important; }
                    #contract-print-area { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; margin: 0 !important; }
                    @page { margin: 0.5in; size: 8.5in 13in; }
                }
            `}</style>

            <div
                id="contract-print-area"
                style={{
                    fontFamily: 'Cambria, "Times New Roman", Georgia, serif',
                    color: '#000',
                    fontSize: '13px',
                    lineHeight: '1.5',
                    width: '100%',
                    maxWidth: '8.5in',
                    margin: '0 auto',
                    background: '#fff',
                }}
            >
                {/* LETTERHEAD */}
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                        <tr>
                            <td style={{ width: '70px', verticalAlign: 'middle', textAlign: 'center', padding: '2px 6px' }}>
                                <div style={{ width: '64px', height: '64px', border: '1px dashed #999', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '8px', color: '#888', textAlign: 'center', lineHeight: 1.1, padding: '2px' }}>
                                    Municipality<br />of Solano<br />Seal
                                </div>
                            </td>
                            <td style={{ width: '70px', verticalAlign: 'middle', textAlign: 'center', padding: '2px 6px' }}>
                                <div style={{ width: '64px', height: '64px', border: '1px dashed #999', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '8px', color: '#888', textAlign: 'center', lineHeight: 1.1, padding: '2px' }}>
                                    Seal of Good<br />Local<br />Governance
                                </div>
                            </td>
                            <td style={{ verticalAlign: 'middle', textAlign: 'center', padding: '2px 6px' }}>
                                <p style={{ fontSize: '12px', margin: 0 }}>Republic of the Philippines</p>
                                <p style={{ fontSize: '12px', margin: 0 }}>Province of Nueva Vizcaya</p>
                                <p style={{ fontSize: '17px', fontWeight: 'bold', margin: '2px 0' }}>MUNICIPALITY OF SOLANO</p>
                                <p style={{ fontSize: '10.5px', margin: 0 }}>National Highway, Barangay Roxas, Solano, Nueva Vizcaya, 3709</p>
                            </td>
                            <td style={{ width: '70px', verticalAlign: 'middle', textAlign: 'center', padding: '2px 6px' }}>
                                <div style={{ width: '64px', height: '64px', border: '1px dashed #999', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '8px', color: '#888', textAlign: 'center', lineHeight: 1.1, padding: '2px' }}>
                                    Bagong<br />Pilipinas
                                </div>
                            </td>
                            <td style={{ width: '70px', verticalAlign: 'middle', textAlign: 'center', padding: '2px 6px' }}>
                                <div style={{ width: '64px', height: '64px', border: '1px dashed #999', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '8px', color: '#888', textAlign: 'center', lineHeight: 1.1, padding: '2px' }}>
                                    ISO 9001<br />T&#220;V NORD<br />Cert. No. PHP<br />QMS 25 93 0342
                                </div>
                            </td>
                        </tr>
                    </tbody>
                </table>

                {/* DOC CODE */}
                <table style={{ width: 'auto', marginLeft: 'auto', marginTop: '6px', fontSize: '11px', borderCollapse: 'collapse' }}>
                    <tbody>
                        <tr><td style={{ padding: '1px 4px' }}>Document Code:</td><td style={{ padding: '1px 4px', fontWeight: 'bold' }}>MTO.F.004</td></tr>
                        <tr><td style={{ padding: '1px 4px' }}>Control Number:</td><td style={{ padding: '1px 4px', fontWeight: 'bold' }}>2026-___</td></tr>
                    </tbody>
                </table>

                {/* HEADER RULE */}
                <hr style={{ border: 'none', borderTop: '2px solid #000', margin: '10px 0 18px 0' }} />

                {/* FORM TITLE */}
                <h1 style={{ textAlign: 'center', fontSize: '15px', letterSpacing: '0.5px', margin: '10px 0 22px 0' }}>
                    APPLICATION FOR MUNICIPAL CEMETERY LOT RENTAL CONTRACT
                </h1>

                {/* DATE */}
                <table style={{ marginBottom: '14px', fontSize: '13px', width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                        <tr><td style={{ padding: '1px 0', textAlign: 'right' }}>{fmtVerbose(contract.contract_date) || '_______________'}</td></tr>
                    </tbody>
                </table>

                {/* ADDRESSEE */}
                <p style={{ fontSize: '13px', lineHeight: 1.5, margin: '10px 0' }}>
                    <b>{mayorName}</b><br />
                    Municipal Mayor<br />
                    Solano, Nueva Vizcaya
                </p>

                <p style={{ margin: '4px 0', fontSize: '13px' }}>Sir:</p>

                {/* LOT COUNT CHECKBOXES */}
                <table style={{ margin: '10px 0', fontSize: '13px', borderCollapse: 'collapse' }}>
                    <tbody>
                        <tr>
                            <td style={{ padding: '2px 8px 2px 0' }}>In accordance with Ordinance No. 190 series of 1997, I am applying to rent a</td>
                            {LOT_WORDS.map((word, i) => (
                                <td key={word} style={{ padding: '2px 8px 2px 0' }}>
                                    <Check on={lotCount === i + 1} /> {word}
                                </td>
                            ))}
                        </tr>
                    </tbody>
                </table>

                <p style={{ fontSize: '13px', lineHeight: 1.5, margin: '10px 0 -6px 0' }}>
                    lots in the Solano Municipal Cemetery at Barangay Roxas, Solano, Nueva Vizcaya, subject to the following conditions and agreements:
                </p>

                {/* TERMS */}
                <ol style={{ fontSize: '13px', lineHeight: 1.6, paddingLeft: '22px', margin: '10px 0' }}>
                    <li style={{ marginBottom: '10px' }}>
                        {isFamily ? (
                            <>The dimension of lot is <span style={{ fontWeight: 'bold' }}>{contract.lot_area ? `${Number(contract.lot_area).toFixed(2)} sq m` : (contract.dimension || '________')}</span>.</>
                        ) : (
                            <>The dimension of one lot/space is 1 x 2 m or 2 sq m.</>
                        )}
                        <table style={{ borderCollapse: 'collapse', margin: '6px 0 6px 22px', fontSize: '13px' }}>
                            <tbody>
                                <tr><td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', whiteSpace: 'nowrap' }}>Location:</td><td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', fontWeight: 'bold' }}>{location}</td></tr>
                            </tbody>
                        </table>
                    </li>
                    <li style={{ marginBottom: '10px' }}>
                        The rental of <span style={{ fontWeight: 'bold' }}>{isFamily ? perLotRate : 'P 2,000.00'}</span> per lot is for the duration of TEN (10) YEARS and renewable every ten (10) years.
                    </li>
                    <li style={{ marginBottom: '10px' }}>
                        The rental shall commence on <span style={{ fontWeight: 'bold' }}>{fmtYear(contract.commencement_date)}</span> and due on <span style={{ fontWeight: 'bold' }}>{fmtYear(contract.expiration_date)}</span>
                        <table style={{ borderCollapse: 'collapse', margin: '6px 0 6px 22px', fontSize: '13px' }}>
                            <tbody>
                                <tr>
                                    <td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', whiteSpace: 'nowrap' }}>Name of Deceased:</td>
                                    <td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', fontWeight: 'bold', width: '40px' }}>New:</td>
                                    <td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', fontWeight: 'bold' }}>{contract.deceased_record?.full_name || contract.deceased_name_new || ''}</td>
                                </tr>
                                <tr>
                                    <td></td>
                                    <td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', fontWeight: 'bold', width: '40px' }}>Old:</td>
                                    <td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', fontWeight: 'bold' }}>{contract.deceased_name_old || ''}</td>
                                </tr>
                                <tr>
                                    <td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', whiteSpace: 'nowrap' }}>Died on:</td>
                                    <td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', fontWeight: 'bold', width: '40px' }}>New:</td>
                                    <td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', fontWeight: 'bold' }}>{fmtVerbose(contract.deceased_record?.date_of_death || contract.died_on_new)}</td>
                                </tr>
                                <tr>
                                    <td></td>
                                    <td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', fontWeight: 'bold', width: '40px' }}>Old:</td>
                                    <td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', fontWeight: 'bold' }}>{fmtVerbose(contract.died_on_old)}</td>
                                </tr>
                                {/* TODO: born_on_old column does not exist in the contracts table */}
                                <tr>
                                    <td style={{ padding: '2px 10px 2px 0', verticalAlign: 'top', whiteSpace: 'nowrap' }}>Remarks:</td>
                                    <td colSpan={2} style={{ padding: '2px 10px 2px 0', verticalAlign: 'top' }}>
                                        <Check on={!isRenewal} /> New{'                '}<Check on={isRenewal} /> Renewal
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </li>
                    <li style={{ marginBottom: '10px' }}>If the rental is not renewed, the lot will be considered abandoned and will be awarded to new applicant.</li>
                    <li style={{ marginBottom: '10px' }}>The burial lot remains the property of the Municipal Government of Solano.</li>
                    <li style={{ marginBottom: '10px' }}>No construction / improvement can be made without clearance / permit from the Municipal Government of Solano.</li>
                    <li style={{ marginBottom: '10px' }}>Any and all constructions shall be approved by the Engineering Office to conform to the approved design and specifications of the Municipal Cemetery.</li>
                </ol>

                {/* ACCEPTANCE */}
                <p style={{ fontSize: '13px', margin: '16px 0 30px 0' }}>The terms and conditions as stated above is understood and accepted.</p>

                {/* SIGNATURES */}
                <table style={{ width: '100%', fontSize: '13px', marginTop: '10px', borderCollapse: 'collapse' }}>
                    <tbody>
                        <tr>
                            <td style={{ verticalAlign: 'top', padding: '4px 0' }}>
                                <div style={{ fontWeight: 'bold', textTransform: 'uppercase' }}>{lessee}</div>
                                <div style={{ marginTop: 0 }}>Lessee</div>
                                <div style={{ marginTop: '6px' }}>
                                    <span style={{ display: 'inline-block', width: '70px' }}>Address:</span>
                                    <span style={{ fontWeight: 'bold' }}>{barangay}&nbsp;&nbsp;&nbsp;&nbsp;{municipality}&nbsp;&nbsp;&nbsp;&nbsp;{province}</span>
                                </div>
                            </td>
                        </tr>
                        <tr><td style={{ paddingTop: '24px' }}>Prepared by:</td></tr>
                        <tr>
                            <td style={{ verticalAlign: 'top', padding: '4px 0' }}>
                                <div style={{ fontWeight: 'bold', textTransform: 'uppercase', marginTop: '20px' }}>{preparedBy}</div>
                                <div>{preparedByPosition}</div>
                            </td>
                        </tr>
                    </tbody>
                </table>

                {/* PAYMENT */}
                <table style={{ fontSize: '13px', margin: '20px 0', borderCollapse: 'collapse' }}>
                    <tbody>
                        <tr><td style={{ padding: '3px 10px 3px 0' }}>Collected by:</td><td style={{ padding: '3px 10px 3px 0', fontWeight: 'bold' }}>{contract.collected_by || ''}{/* TODO: collected_by_position does not exist in contracts table */}</td></tr>
                        <tr><td style={{ padding: '3px 10px 3px 0' }}>Amount Paid:</td><td style={{ padding: '3px 10px 3px 0', fontWeight: 'bold' }}>{contract.amount_paid ? fmtAmount(contract.amount_paid) : ''}</td></tr>
                        <tr><td style={{ padding: '3px 10px 3px 0' }}>OR No.:</td><td style={{ padding: '3px 10px 3px 0', fontWeight: 'bold' }}>{contract.or_number || ''}</td></tr>
                        <tr><td style={{ padding: '3px 10px 3px 0' }}>Date Paid:</td><td style={{ padding: '3px 10px 3px 0', fontWeight: 'bold' }}>{fmtVerbose(contract.date_paid)}</td></tr>
                    </tbody>
                </table>

                {/* APPROVALS */}
                <table style={{ width: '100%', fontSize: '13px', marginTop: '50px', borderCollapse: 'collapse' }}>
                    <tbody>
                        <tr>
                            <td style={{ width: '50%', verticalAlign: 'top', fontStyle: 'italic' }}>Recommending Approval:</td>
                            <td style={{ width: '50%', verticalAlign: 'top', fontStyle: 'italic' }}>Approved by:</td>
                        </tr>
                        <tr>
                            <td style={{ width: '50%', verticalAlign: 'top' }}>
                                <span style={{ fontWeight: 'bold', textTransform: 'uppercase', display: 'block', marginTop: '45px' }}>{treasurerName}</span>
                                Acting Municipal Treasurer
                            </td>
                            <td style={{ width: '50%', verticalAlign: 'top' }}>
                                <span style={{ fontWeight: 'bold', textTransform: 'uppercase', display: 'block', marginTop: '45px' }}>{mayorName}</span>
                                Municipal Mayor
                            </td>
                        </tr>
                    </tbody>
                </table>

                {/* FOOTER */}
                <footer style={{ marginTop: '60px' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', borderTop: '2px solid #f7c600', fontSize: '10px', marginTop: '6px' }}>
                        <tbody>
                            <tr>
                                <td style={{ width: '90px', padding: '8px 6px 0 6px', verticalAlign: 'top' }}>
                                    <div style={{ width: '80px', height: '40px', border: '1px dashed #999', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '8px', color: '#888', textAlign: 'center' }}>
                                        oneSOLANO<br />loveSOLANO<br />banner
                                    </div>
                                </td>
                                <td style={{ padding: '8px 6px 0 6px', verticalAlign: 'top' }}>
                                    <b>Mobile Number:</b> 0953-372-1326 / 0955-920-8671
                                </td>
                                <td style={{ padding: '8px 6px 0 6px', verticalAlign: 'top' }}>
                                    <b>Email Address:</b> mto.solano@yahoo.com<br />
                                    <b>Website:</b> solano.gov.ph
                                </td>
                                <td style={{ padding: '8px 6px 0 6px', verticalAlign: 'top' }}>
                                    <b>LGU Facebook Page:</b> Facebook.com/OfficialLguSolanoFanpage<br />
                                    <b>Office Facebook Page:</b> facebook.com/LguSolanoOfficialPage
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </footer>
            </div>
        </>
    );
};

export default CemeteryLotRentalContract;
