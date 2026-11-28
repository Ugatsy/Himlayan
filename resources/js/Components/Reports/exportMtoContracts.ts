import type { Contract } from '@/types';
import { formatClientName } from '@/lib/clientFormat';
import { PESO_EXCEL_FORMAT } from '@/lib/reportExport';

export type ReportContract = Contract & { total_due: number };

/** Official MTO deed-contracts workbook — filtered contracts only. */
export async function exportMtoContractsXlsx(contracts: ReportContract[]): Promise<void> {
  const XLSX = await import('xlsx');
  const COLS = 22;
  const aoa: unknown[][] = [];
  const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [];

  const titleRow: unknown[] = new Array(COLS).fill('');
  titleRow[0] = 'MUNICIPAL CEMETERY — DEED CONTRACTS';
  aoa.push(titleRow);
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 14 } });

  const h1: unknown[] = new Array(COLS).fill('');
  h1[0] = 'Name of Deceased';
  h1[2] = 'Date';
  h1[5] = 'Loc.';
  h1[6] = 'No. of Tomb/lot';
  h1[8] = 'Tomb/Lot Size';
  h1[9] = 'Date';
  h1[10] = 'Official Receipt No.';
  h1[11] = 'Amount Paid';
  h1[12] = 'Term of Contract';
  h1[14] = 'INFORMANT';
  h1[19] = 'Rem';
  h1[20] = 'Total amount';
  h1[21] = 'Balance';
  aoa.push(h1);

  const h2: unknown[] = new Array(COLS).fill('');
  h2[0] = 'Old';
  h2[1] = 'New';
  h2[2] = 'Born';
  h2[3] = 'Died';
  h2[12] = 'Beginning';
  h2[13] = 'Termination';
  h2[14] = 'Name';
  h2[15] = 'ADDRESS';
  aoa.push(h2);

  const h3: unknown[] = new Array(COLS).fill('');
  h3[3] = 'Old';
  h3[4] = 'New';
  h3[15] = 'No.';
  h3[16] = 'Street';
  h3[17] = 'Barangay';
  h3[18] = 'Town';
  aoa.push(h3);
  aoa.push(new Array(COLS).fill(''));

  merges.push(
    { s: { r: 1, c: 0 }, e: { r: 1, c: 1 } },
    { s: { r: 2, c: 0 }, e: { r: 3, c: 0 } },
    { s: { r: 2, c: 1 }, e: { r: 3, c: 1 } },
    { s: { r: 1, c: 2 }, e: { r: 1, c: 4 } },
    { s: { r: 2, c: 2 }, e: { r: 3, c: 2 } },
    { s: { r: 2, c: 3 }, e: { r: 2, c: 4 } },
    { s: { r: 3, c: 3 }, e: { r: 3, c: 3 } },
    { s: { r: 3, c: 4 }, e: { r: 3, c: 4 } },
    { s: { r: 1, c: 5 }, e: { r: 3, c: 5 } },
    { s: { r: 1, c: 6 }, e: { r: 3, c: 7 } },
    { s: { r: 1, c: 8 }, e: { r: 3, c: 8 } },
    { s: { r: 1, c: 9 }, e: { r: 3, c: 9 } },
    { s: { r: 1, c: 10 }, e: { r: 3, c: 10 } },
    { s: { r: 1, c: 11 }, e: { r: 3, c: 11 } },
    { s: { r: 1, c: 12 }, e: { r: 1, c: 13 } },
    { s: { r: 2, c: 12 }, e: { r: 3, c: 12 } },
    { s: { r: 2, c: 13 }, e: { r: 3, c: 13 } },
    { s: { r: 1, c: 14 }, e: { r: 1, c: 18 } },
    { s: { r: 2, c: 14 }, e: { r: 3, c: 14 } },
    { s: { r: 2, c: 15 }, e: { r: 2, c: 18 } },
    { s: { r: 1, c: 19 }, e: { r: 3, c: 19 } },
    { s: { r: 1, c: 20 }, e: { r: 3, c: 20 } },
    { s: { r: 1, c: 21 }, e: { r: 3, c: 21 } },
  );

  const str = (v?: string | number | null) => (v === undefined || v === null ? '' : String(v));
  const toDateStr = (v?: string | null) => v?.slice(0, 10) ?? '';
  const toYear = (v?: string | null) => v?.slice(0, 4) ?? '';

  contracts.forEach((c) => {
    const plot = c.plot;
    const client = c.client;
    const legacyAddr = client?.address?.trim() ?? '';
    const addrParts = legacyAddr ? legacyAddr.split(',').map((s) => s.trim()) : [];
    const addressNo = client?.address_no?.trim() || addrParts[0] || '';
    const addressStreet = client?.street?.trim() || addrParts[1] || '';
    const addressBrgy = client?.barangay?.trim() || addrParts[2] || '';
    const addressTown = client?.municipality?.trim() || addrParts[3] || '';

    aoa.push([
      str(c.deceased_name_old),
      str(c.deceased_name_new),
      toDateStr(c.deceased_record?.date_of_birth || c.born_on_new),
      toDateStr(c.died_on_old),
      toDateStr(c.deceased_record?.date_of_death || c.died_on_new),
      str(plot?.section),
      str(plot?.plot_number),
      '',
      plot?.actual_width_m && plot?.actual_length_m
        ? `${plot.actual_width_m} × ${plot.actual_length_m}`
        : str(c.dimension) || str(c.lot_area),
      toDateStr(c.date_paid),
      str(c.or_number),
      c.amount_paid,
      toYear(c.commencement_date),
      toYear(c.expiration_date),
      formatClientName(client),
      addressNo,
      addressStreet,
      addressBrgy,
      addressTown,
      str(c.status),
      c.total_due,
      c.balance_remaining,
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  for (let row = 6; row <= aoa.length; row++) {
    for (const col of ['L', 'U', 'V']) {
      const cell = ws[`${col}${row}`];
      if (cell?.t === 'n') cell.z = PESO_EXCEL_FORMAT;
    }
  }
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 21 }, { wch: 8 }, { wch: 7.3 }, { wch: 15.6 }, { wch: 8 }, { wch: 7.1 },
    { wch: 5.7 }, { wch: 4.4 }, { wch: 9.3 }, { wch: 15.6 }, { wch: 10.3 }, { wch: 16 },
    { wch: 6 }, { wch: 8 }, { wch: 23.4 }, { wch: 3.7 }, { wch: 14 }, { wch: 8 },
    { wch: 7.3 }, { wch: 5.6 },
    { wch: 16 }, { wch: 16 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Deed Contracts');

  const stamp = new Date();
  const yyyy = stamp.getFullYear();
  const mm = String(stamp.getMonth() + 1).padStart(2, '0');
  const dd = String(stamp.getDate()).padStart(2, '0');
  XLSX.writeFile(wb, `CEMETERY-DEED-CONTRACTS-${yyyy}-AS-OF-${mm}-${dd}.xlsx`);
}
