import { describe, expect, it } from 'vitest';
import type { Burial } from '@/types';
import { buildLedgerWorkbook, toLedgerCell } from './exportMtoLedger';

const burial = {
  id: '1', contract_id: 'c', burial_date: '', burial_status: 'completed', createdAt: '',
  ledger_number: '3', deceased_name: 'Credo, Fidencio R.', date_of_birth: '1914-03-14',
  date_of_death: '1979-06-02', section: 'LW', tomb_lot_no: 'LEFT-WING-2', tomb_lot_letter: 'B',
  date_paid: '2012-10-29', receipt_number: '24741', amount_paid: '700.00',
  term_begin: '2009-06-01', term_end: '2019', informant_name: 'Jose E. Credo',
  informant_address_brgy: 'San Juan',
} as unknown as Burial;

describe('MTO ledger export', () => {
  it('types ledger cells like the office files', () => {
    expect(toLedgerCell('2019')).toBe(2019);
    expect(toLedgerCell('2009-06-01')).toEqual(new Date(Date.UTC(2009, 5, 1)));
    expect(toLedgerCell('adj')).toBe('adj');
    expect(toLedgerCell('')).toBeNull();
  });

  it('matches the LEFT-WING ledger layout', async () => {
    const wb = await buildLedgerWorkbook([burial], 'Left-Wing', new Date(2026, 9, 26));
    const ws = wb.worksheets[0];

    expect(ws.name).toBe('LEFT-WING');
    expect(ws.getCell('A1').value).toBe('MUNICIPAL CEMETERY -  LEFT-WING');
    expect(ws.getCell('P1').value).toBe('As of');
    expect(ws.getCell('H2').value).toBe('Tomb/Lot No.');
    expect(ws.getCell('S4').value).toBe('BGY');
    expect(ws.getCell('A2').fill).toMatchObject({ fgColor: { argb: 'FF17365D' } });
    expect(ws.getCell('A2').font).toMatchObject({ name: 'Arial', size: 10, bold: true });
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 5, showGridLines: false });
    expect(ws.getRow(5).getCell(1).value).toBeNull();

    const row = ws.getRow(6);
    expect(row.height).toBe(30);
    expect(row.getCell('A').value).toBe(3);
    expect(row.getCell('D').value).toEqual(new Date(Date.UTC(1914, 2, 14)));
    expect(row.getCell('D').numFmt).toBe('yyyy-mm-dd');
    expect(row.getCell('L').value).toBe('24741');
    expect(row.getCell('M').value).toBe(700);
    expect(row.getCell('O').value).toBe(2019);
    expect(row.getCell('S').value).toBe('San Juan');

    if (process.env.LEDGER_OUT) {
      const { writeFile } = await import('node:fs/promises');
      await writeFile(process.env.LEDGER_OUT, Buffer.from(await wb.xlsx.writeBuffer()));
    }
  });

  it('keeps house numbers and remarks as text', async () => {
    const wb = await buildLedgerWorkbook([{ ...burial, informant_address_no: '0012', remarks: '00123' }]);
    expect(wb.worksheets[0].getCell('Q6').value).toBe('0012');
    expect(wb.worksheets[0].getCell('U6').value).toBe('00123');
  });

  it('keeps a fractional peso amount numeric and formats it as currency', async () => {
    const wb = await buildLedgerWorkbook([{ ...burial, amount_paid: '700.50' }]);
    const cell = wb.worksheets[0].getCell('M6');
    expect(cell.value).toBe(700.5);
    expect(cell.numFmt).toContain('₱');
    expect(cell.numFmt).toContain('0.00');
  });
});
