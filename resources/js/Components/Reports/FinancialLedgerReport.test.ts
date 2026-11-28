import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import FinancialLedgerReport from './FinancialLedgerReport';
import { emptyFilters } from './reportFilters';

const { capture, downloadCsv, row } = vi.hoisted(() => ({
  capture: vi.fn(),
  downloadCsv: vi.fn(),
  row: { id: 'burial', amount_paid: null, tomb_lot_no: null, plot: { section: 'Z', plot_number: 'Z-12' } },
}));
vi.mock('./ReportFrame', () => ({
  default: (props: { children: React.ReactNode }) => {
    capture(props);
    return createElement('div', null, props.children);
  },
}));
vi.mock('./useReportRows', () => ({
  useReportRows: () => ({ rows: [row], meta: { current_page: 1, per_page: 25, total: 1 }, loading: false }),
  fetchReportAll: async () => [row],
}));
vi.mock('@/lib/reportExport', () => ({ downloadCsv }));

function renderLedger() {
  return renderToStaticMarkup(createElement(FinancialLedgerReport, {
    filters: emptyFilters(), onFiltersChange: vi.fn(), onClearFilters: vi.fn(),
  }));
}

it('keeps an unknown Financial payment blank in CSV', async () => {
  renderLedger();
  await capture.mock.lastCall?.[0].onExportCsv();
  expect(downloadCsv.mock.lastCall?.[2][0][8]).toBe('');
});

it('uses the linked plot number in the printable preview and CSV when the legacy lot field is blank', async () => {
  const html = renderLedger();
  await capture.mock.lastCall?.[0].onExportCsv();
  expect(html).toContain('>Z-12<');
  expect(downloadCsv.mock.lastCall?.[2][0][5]).toBe('Z-12');
});
