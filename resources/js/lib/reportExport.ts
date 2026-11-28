/**
 * Shared spreadsheet download helpers. Excel → real .xlsx; CSV → real .csv.
 * Always pass the same filtered rows used for the on-screen preview.
 */

export type CellValue = string | number | boolean | null | undefined;
export const PESO_EXCEL_FORMAT = '"₱"#,##0.00;-"₱"#,##0.00';

function stamp(): { yyyy: string; mm: string; dd: string } {
  const d = new Date();
  return {
    yyyy: String(d.getFullYear()),
    mm: String(d.getMonth() + 1).padStart(2, '0'),
    dd: String(d.getDate()).padStart(2, '0'),
  };
}

function csvEscape(value: CellValue): string {
  const s = value === null || value === undefined ? '' : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename: string, headers: string[], rows: CellValue[][]): void {
  const lines = [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))];
  const csv = 'data:text/csv;charset=utf-8,' + encodeURIComponent(lines.join('\r\n'));
  const link = document.createElement('a');
  link.setAttribute('href', csv);
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function downloadXlsx(
  filename: string,
  sheetName: string,
  aoa: CellValue[][],
  options?: {
    merges?: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }>;
    colWidths?: Array<{ wch: number }>;
  },
): Promise<void> {
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet(aoa as unknown[][]);
  if (options?.merges) ws['!merges'] = options.merges;
  if (options?.colWidths) ws['!cols'] = options.colWidths;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  const safe = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, safe);
}
