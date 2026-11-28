import { expect, it, vi } from 'vitest';
import { exportMtoContractsXlsx, type ReportContract } from './exportMtoContracts';

const { writeFile } = vi.hoisted(() => ({ writeFile: vi.fn() }));
vi.mock('xlsx', async (original) => ({ ...await original<typeof import('xlsx')>(), writeFile }));

it('writes the actual partial payment in the Amount Paid column', async () => {
  await exportMtoContractsXlsx([{ total_amount: 1000, total_due: 1200, amount_paid: 400, balance_remaining: 800 } as ReportContract]);
  const sheet = writeFile.mock.calls[0][0].Sheets['Deed Contracts'];
  expect(sheet.L2.v).toBe('Amount Paid');
  expect(sheet.L6.v).toBe(400);
  expect(sheet.U6.v).toBe(1200);
  expect(sheet.V6.v).toBe(800);
});

it('formats amount paid, total due and balance as numeric peso amounts', async () => {
  await exportMtoContractsXlsx([{ total_due: 1200, amount_paid: 400.5, balance_remaining: 799.5 } as ReportContract]);
  const sheet = writeFile.mock.lastCall?.[0].Sheets['Deed Contracts'];
  for (const position of ['L6', 'U6', 'V6']) {
    expect(sheet[position].t).toBe('n');
    expect(sheet[position].z).toContain('₱');
    expect(sheet[position].z).toContain('0.00');
  }
});
