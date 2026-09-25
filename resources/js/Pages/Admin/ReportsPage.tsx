import React, { Suspense, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import RccLayout from '@/Layouts/RccLayout';
import ImportBatchList from '@/Components/Admin/ImportBatchList';
import OccupancyReport from '@/Components/Reports/OccupancyReport';
import FinancialLedgerReport from '@/Components/Reports/FinancialLedgerReport';
import BurialHistoryReport from '@/Components/Reports/BurialHistoryReport';
import DeceasedRegisterReport from '@/Components/Reports/DeceasedRegisterReport';
import ContractRegisterReport from '@/Components/Reports/ContractRegisterReport';
import ImportContractsPanel from '@/Components/Reports/ImportContractsPanel';
import {
  CENTER_TABS,
  REPORT_TABS,
  emptyFilters,
  isCenterTab,
  isReportId,
  type CenterTab,
  type ReportFilterState,
  type ReportId,
} from '@/Components/Reports/reportFilters';

function readParam(key: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(key);
}

function writeParams(next: Record<string, string | null>): void {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(next)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  const qs = params.toString();
  window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
}

const topTabCls = (active: boolean) =>
  `px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
    active ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'
  }`;

const reportTabCls = (active: boolean) =>
  `px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
    active ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'
  }`;

/**
 * RCC Reports Center — single `/rcc/reports` page with tabs (not sub-nav).
 * Top: Reports | Import Contracts | Import History.
 * Inside Reports: Occupancy | Financial | Burials | Deceased | Contracts.
 * One filter model drives preview, summary, Excel, CSV, and print.
 */
export default function ReportsPage() {
  const initialTab = readParam('tab');
  const initialReport = readParam('report');
  const [topTab, setTopTab] = useState<CenterTab>(
    isCenterTab(initialTab) ? initialTab : 'reports',
  );
  const [reportId, setReportId] = useState<ReportId>(
    isReportId(initialReport) ? initialReport : 'occupancy',
  );
  const [filters, setFilters] = useState<ReportFilterState>(emptyFilters);

  useEffect(() => {
    writeParams({
      tab: topTab === 'reports' ? null : topTab,
      report: topTab === 'reports' ? reportId : null,
    });
  }, [topTab, reportId]);

  const handleTopTab = (id: CenterTab) => setTopTab(id);
  const handleReport = (id: ReportId) => {
    setReportId(id);
    setFilters(emptyFilters());
    setTopTab('reports');
  };
  const clearFilters = () => setFilters(emptyFilters());

  const reportNode = useMemo(() => {
    if (topTab === 'import') {
      return (
        <ImportContractsPanel
          onGoHistory={() => setTopTab('history')}
          onImported={() => setTopTab('history')}
        />
      );
    }
    if (topTab === 'history') {
      return (
        <div className="space-y-3">
          <div>
            <h2 className="text-lg font-heading italic font-bold text-slate-900">Import History</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Batch list, source file, created / skipped counts, errors, detail logs, and delete — single
              implementation shared with the old Records page.
            </p>
          </div>
          <ImportBatchList showImportAction={false} />
        </div>
      );
    }

    switch (reportId) {
      case 'ledger':
        return (
          <FinancialLedgerReport filters={filters} onFiltersChange={setFilters} onClearFilters={clearFilters} />
        );
      case 'burials':
        return (
          <BurialHistoryReport filters={filters} onFiltersChange={setFilters} onClearFilters={clearFilters} />
        );
      case 'deceased':
        return (
          <DeceasedRegisterReport filters={filters} onFiltersChange={setFilters} onClearFilters={clearFilters} />
        );
      case 'contracts':
        return (
          <ContractRegisterReport filters={filters} onFiltersChange={setFilters} onClearFilters={clearFilters} />
        );
      case 'occupancy':
      default:
        return (
          <OccupancyReport filters={filters} onFiltersChange={setFilters} onClearFilters={clearFilters} />
        );
    }
  }, [topTab, reportId, filters]);

  return (
    <div className="space-y-5">
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">Reports Center</span>
        <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Reports</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          One workspace for analytics, registers, exports, and contract imports.
        </p>
      </div>

      {/* Top-level tabs */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-1 shadow-xs inline-flex gap-1 flex-wrap">
        {CENTER_TABS.map((t) => (
          <button key={t.id} type="button" onClick={() => handleTopTab(t.id)} className={topTabCls(topTab === t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {topTab === 'reports' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-2 shadow-xs inline-flex gap-1 flex-wrap">
          {REPORT_TABS.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => handleReport(r.id)}
              className={reportTabCls(reportId === r.id)}
            >
              {r.label}
            </button>
          ))}
        </div>
      )}

      <Suspense
        fallback={
          <div className="p-16 text-center text-slate-500 text-xs">
            <div className="animate-spin w-5 h-5 border-2 border-emerald-700 border-t-transparent rounded-full mx-auto mb-3" />
            Loading…
          </div>
        }
      >
        {reportNode}
      </Suspense>
    </div>
  );
}

ReportsPage.layout = (page: ReactNode) => <RccLayout>{page}</RccLayout>;
