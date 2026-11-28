import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import ReportFrame from './ReportFrame';
import { emptyFilters } from './reportFilters';

it('shows a load error and blocks every export instead of showing old section A figures under section B', () => {
  const html = renderToStaticMarkup(createElement(ReportFrame, {
    title: 'Plot & Occupancy',
    filters: { ...emptyFilters(), section: 'B' },
    onFiltersChange: vi.fn(),
    onClearFilters: vi.fn(),
    onPrint: vi.fn(),
    onExportExcel: vi.fn(),
    onExportCsv: vi.fn(),
    resultCount: 5,
    loadFailed: true,
    summary: [{ label: 'Stale total', value: 5 }],
    children: createElement('p', null, 'A-12'),
  }));

  expect(html).toContain('Could not load the report');
  expect(html).not.toContain('A-12');
  expect(html).not.toContain('Stale total');
  expect(html).not.toContain('5 records');
  expect(html.match(/<button[^>]+disabled=""/g)).toHaveLength(3);
});
