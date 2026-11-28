import type { Burial } from '@/types';
import { PESO_EXCEL_FORMAT } from '@/lib/reportExport';
import { lotOf, sectionOf } from './reportFilters';

/**
 * Official MTO Lot Rental Ledger workbook, cell-for-cell with the office's own
 * ledger files (e.g. LEFT-WING.xlsx): title row, navy three-row header, blank
 * row 5, data from row 6 frozen under the header, Arial 10, 30pt rows, no
 * gridlines, real Excel dates in yyyy-mm-dd. ContractImportModal reads this
 * layout back, so export → import round-trips.
 */

const NAVY = 'FF17365D';
const FONT = { name: 'Arial', size: 10 } as const;
const ROW_HEIGHT = 30;
const DATE_FMT = 'yyyy-mm-dd';
const COL_WIDTHS = [9, 36, 36, 18, 18, 18, 18, 27, 18, 18, 18, 18, 18, 18, 18, 36, 18, 18, 18, 18, 18];

/** [cell, text] for header rows 2-4. */
const HEADER_CELLS: Array<[string, string]> = [
  ['A2', 'No.'], ['B2', 'Name of Deceased'], ['D2', 'Date'], ['G2', 'Loc.'],
  ['H2', 'Tomb/Lot No.'], ['J2', 'Tomb/Lot Size'], ['K2', "Date Paid              (Appl'n)"],
  ['L2', 'Official Receipt No.'], ['M2', 'Amount Paid'], ['N2', 'Term of Contract'],
  ['P2', 'INFORMANT'], ['U2', 'Rem'],
  ['B3', 'Old'], ['C3', 'New'], ['D3', 'Born'], ['E3', 'Died'], ['N3', 'Beginning'],
  ['O3', 'Termination'], ['P3', 'Name'], ['Q3', 'ADDRESS'],
  ['E4', 'Old'], ['F4', 'New'], ['Q4', 'No.'], ['R4', 'Street'], ['S4', 'BGY'], ['T4', 'Town'],
];

const HEADER_MERGES = [
  'A2:A4', 'B2:C2', 'B3:B4', 'C3:C4', 'D2:F2', 'D3:D4', 'E3:F3', 'G2:G4', 'H2:I4',
  'J2:J4', 'K2:K4', 'L2:L4', 'M2:M4', 'N2:O2', 'N3:N4', 'O3:O4', 'P2:T2', 'P3:P4',
  'Q3:T3', 'U2:U4',
];

type Cell = string | number | Date | null;

/** `YYYY-MM-DD` → a UTC-midnight Date so Excel shows the same calendar day. */
export function toCellDate(v?: string | null): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v ?? '');
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
}

/** Ledger cells that may hold a date, a bare year/number, or free text (term begin/end). */
export function toLedgerCell(v?: string | number | null): Cell {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return v;
  const date = /^\d{4}-\d{2}-\d{2}/.test(v) ? toCellDate(v) : null;
  if (date) return date;
  return /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : v;
}

const text = (v?: string | null): Cell => (v === undefined || v === null || v === '' ? null : v);

export function ledgerRow(b: Burial, index: number): Cell[] {
  const ledgerNo = toLedgerCell(b.ledger_number);
  return [
    typeof ledgerNo === 'number' ? ledgerNo : index + 1,
    text(b.deceased_name),
    text(b.deceased_name_new),
    toCellDate(b.date_of_birth),
    toCellDate(b.date_of_death),
    toCellDate(b.date_of_death_new),
    text(sectionOf(b)),
    text(lotOf(b)),
    text(b.tomb_lot_letter),
    toLedgerCell(b.tomb_size),
    toCellDate(b.date_paid),
    text(b.receipt_number),
    toLedgerCell(b.amount_paid),
    toLedgerCell(b.term_begin),
    toLedgerCell(b.term_end),
    text(b.informant_name),
    text(b.informant_address_no),
    text(b.informant_address_street),
    text(b.informant_address_brgy),
    text(b.informant_address_town),
    text(b.remarks),
  ];
}

/**
 * @param section the report's section filter, used for the title / sheet name
 *                the way the office names each ledger file by cemetery.
 */
export async function buildLedgerWorkbook(filtered: Burial[], section = '', now = new Date()) {
  const { default: ExcelJS } = await import('exceljs');
  const label = section.trim().toUpperCase();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet((label || 'LEDGER').replace(/[\\/?*[\]:]/g, '-').slice(0, 31), {
    views: [{ state: 'frozen', ySplit: 5, xSplit: 0, topLeftCell: 'A6', showGridLines: false }],
    // exceljs never writes a width of exactly 9 (its default), so column A's 9 comes from here.
    properties: { defaultRowHeight: ROW_HEIGHT, defaultColWidth: 9 },
  });
  ws.columns = COL_WIDTHS.map((width) => ({ width }));

  ws.getCell('A1').value = label ? `MUNICIPAL CEMETERY -  ${label}` : 'MUNICIPAL CEMETERY';
  ws.getCell('P1').value = 'As of';
  ws.getCell('Q1').value = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  ws.mergeCells('Q1:T1');

  for (const [ref, value] of HEADER_CELLS) ws.getCell(ref).value = value;
  for (const range of HEADER_MERGES) ws.mergeCells(range);
  for (let r = 2; r <= 4; r++) {
    for (let c = 1; c <= COL_WIDTHS.length; c++) {
      const cell = ws.getCell(r, c);
      cell.font = { ...FONT, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
      cell.alignment = { vertical: 'middle', wrapText: true };
    }
  }

  // Row 5 is the ledger's deliberate blank spacer under the header.
  filtered.forEach((b, i) => ws.getRow(6 + i).values = ledgerRow(b, i));

  for (let r = 1; r <= Math.max(5, 5 + filtered.length); r++) {
    const row = ws.getRow(r);
    row.height = ROW_HEIGHT;
    if (r >= 2 && r <= 4) continue;
    for (let c = 1; c <= COL_WIDTHS.length; c++) {
      const cell = row.getCell(c);
      cell.font = FONT;
      if (cell.value instanceof Date) cell.numFmt = DATE_FMT;
      if (c === 13 && typeof cell.value === 'number') cell.numFmt = PESO_EXCEL_FORMAT;
    }
  }

  return wb;
}

export async function exportMtoLedgerXlsx(filtered: Burial[], section = ''): Promise<void> {
  const now = new Date();
  const label = section.trim().toUpperCase();
  const buffer = await (await buildLedgerWorkbook(filtered, section, now)).xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  );
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const link = document.createElement('a');
  link.href = url;
  link.download = label
    ? `${label.replace(/[^A-Z0-9-]+/g, '-')}-${yyyy}-AS-OF-${mm}-${dd}.xlsx`
    : `CEMETERY-LOT-RENTAL-${yyyy}-AS-OF-${mm}-${dd}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
