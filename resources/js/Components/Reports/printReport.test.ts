import { afterEach, expect, it, vi } from 'vitest';
import { printReport } from './useReportRows';

afterEach(() => vi.unstubAllGlobals());

it('prints all 30 matching rows and their summary when started from page 2', async () => {
  const target = new EventTarget();
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: i + 1 }));
  const response = { success: true, data: rows, meta: { current_page: 1, per_page: 30, total: 30, last_page: 1 }, summary: { total: 30 } };
  const get = vi.fn().mockResolvedValue({ data: response });
  const show = vi.fn();
  const print = vi.fn(() => {
    expect(show).toHaveBeenLastCalledWith(response);
    target.dispatchEvent(new Event('afterprint'));
  });
  vi.stubGlobal('window', Object.assign(target, { axios: { get }, print }));

  await printReport('/api/reports/occupancy', { section: 'A', page: 2, per_page: 25 }, show);

  expect(get).toHaveBeenCalledWith('/api/reports/occupancy', { params: { section: 'A', page: 1, per_page: 'all' } });
  expect(print).toHaveBeenCalledOnce();
  expect(show).toHaveBeenLastCalledWith(null);
});
