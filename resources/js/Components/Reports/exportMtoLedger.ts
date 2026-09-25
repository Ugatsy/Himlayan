import type { Burial } from '@/types';

/**
 * Official MTO Lot Rental Ledger workbook — same layout as the legacy
 * Reports page export. Always pass the filtered dataset for preview/export parity.
 */
export async function exportMtoLedgerXlsx(filtered: Burial[]): Promise<void> {
  const XLSX = await import('xlsx');
  const asOf = new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
  const COLS = 21;
  const aoa: unknown[][] = [];
  const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [];

  const titleRow: unknown[] = new Array(COLS).fill('');
  titleRow[0] = 'MUNICIPAL CEMETERY';
  titleRow[15] = 'As of';
  titleRow[16] = asOf;
  aoa.push(titleRow);
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 14 } });

  const h1: unknown[] = new Array(COLS).fill('');
  h1[0] = 'No.';
  h1[1] = 'Name of Deceased';
  h1[3] = 'Date';
  h1[6] = 'Loc.';
  h1[7] = 'Tomb/Lot No.';
  h1[9] = 'Tomb/Lot Size';
  h1[10] = 'Date Paid';
  h1[11] = 'Official Receipt No.';
  h1[12] = 'Amount Paid';
  h1[13] = 'Term of Contract';
  h1[15] = 'INFORMANT';
  h1[20] = 'Remarks';
  aoa.push(h1);

  const h2: unknown[] = new Array(COLS).fill('');
  h2[1] = 'Old';
  h2[2] = 'New';
  h2[3] = 'Born';
  h2[4] = 'Died';
  h2[7] = 'Code';
  h2[8] = 'Letter';
  h2[13] = 'Beginning';
  h2[14] = 'Termination';
  h2[15] = 'Name';
  h2[16] = 'Address';
  aoa.push(h2);

  const h3: unknown[] = new Array(COLS).fill('');
  h3[4] = 'Old';
  h3[5] = 'New';
  h3[16] = 'No.';
  h3[17] = 'Street';
  h3[18] = 'Brgy';
  h3[19] = 'Town';
  aoa.push(h3);

  merges.push(
    { s: { r: 1, c: 0 }, e: { r: 3, c: 0 } },
    { s: { r: 1, c: 1 }, e: { r: 1, c: 2 } },
    { s: { r: 1, c: 3 }, e: { r: 1, c: 5 } },
    { s: { r: 1, c: 6 }, e: { r: 3, c: 6 } },
    { s: { r: 1, c: 7 }, e: { r: 1, c: 8 } },
    { s: { r: 1, c: 9 }, e: { r: 3, c: 9 } },
    { s: { r: 1, c: 10 }, e: { r: 3, c: 10 } },
    { s: { r: 1, c: 11 }, e: { r: 3, c: 11 } },
    { s: { r: 1, c: 12 }, e: { r: 3, c: 12 } },
    { s: { r: 1, c: 13 }, e: { r: 1, c: 14 } },
    { s: { r: 2, c: 13 }, e: { r: 3, c: 13 } },
    { s: { r: 2, c: 14 }, e: { r: 3, c: 14 } },
    { s: { r: 1, c: 15 }, e: { r: 1, c: 19 } },
    { s: { r: 2, c: 15 }, e: { r: 3, c: 15 } },
    { s: { r: 2, c: 16 }, e: { r: 2, c: 19 } },
    { s: { r: 1, c: 20 }, e: { r: 3, c: 20 } },
  );

  const str = (v?: string | number | null) => (v === undefined || v === null ? '' : String(v));
  const sectionLabel = (b: Burial) => b.section || b.plot?.section || '';

  filtered.forEach((b) => {
    aoa.push([
      str(b.ledger_number),
      str(b.deceased_name),
      str(b.deceased_name_new),
      str(b.date_of_birth ? String(b.date_of_birth).split('T')[0] : ''),
      str(b.date_of_death ? String(b.date_of_death).split('T')[0] : ''),
      str(b.date_of_death_new ? String(b.date_of_death_new).split('T')[0] : ''),
      sectionLabel(b),
      str(b.tomb_lot_no),
      str(b.tomb_lot_letter),
      str(b.tomb_size),
      str(b.date_paid ? String(b.date_paid).split('T')[0] : ''),
      str(b.receipt_number),
      Number(b.amount_paid) || 0,
      str(b.term_begin),
      str(b.term_end),
      str(b.informant_name),
      str(b.informant_address_no),
      str(b.informant_address_street),
      str(b.informant_address_brgy),
      str(b.informant_address_town),
      str(b.remarks),
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 8 }, { wch: 28 }, { wch: 24 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
    { wch: 10 }, { wch: 12 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 16 },
    { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 26 }, { wch: 8 }, { wch: 18 },
    { wch: 16 }, { wch: 16 }, { wch: 24 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Lot Rental Ledger');

  const stamp = new Date();
  const yyyy = stamp.getFullYear();
  const mm = String(stamp.getMonth() + 1).padStart(2, '0');
  const dd = String(stamp.getDate()).padStart(2, '0');
  XLSX.writeFile(wb, `CEMETERY-LOT-RENTAL-${yyyy}-AS-OF-${mm}-${dd}.xlsx`);
}
