import React, { Suspense, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import CemeteryAdminLayout from '@/Layouts/CemeteryAdminLayout';
import ImportBatchList from '@/Components/Admin/ImportBatchList';
import OccupancyReport from '@/Components/Reports/OccupancyReport';
import FinancialLedgerReport from '@/Components/Reports/FinancialLedgerReport';
import BurialHistoryReport from '@/Components/Reports/BurialHistoryReport';
import DeceasedRegisterReport from '@/Components/Reports/DeceasedRegisterReport';
import ContractRegisterReport from '@/Components/Reports/ContractRegisterReport';
import ImportContractsPanel from '@/Components/Reports/ImportContractsPanel';
import ReconciliationPanel from '@/Components/Reports/ReconciliationPanel';
import {
    AdminPageHeader,
    AdminPanel,
    AdminSkeleton,
} from '@/Components/Admin/AdminUi';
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

/** Top-level centre tabs — the active one is the solid navy pill. */
const topTabCls = (active: boolean) =>
  `px-4 py-2 rounded-md text-xs font-bold cursor-pointer ${
    active
      ? 'bg-primary text-primary-fg'
      : 'text-muted-fg hover:text-foreground hover:bg-muted'
  }`;

/** Report tabs sit one level deeper, so the active state is the gold underline. */
const reportTabCls = (active: boolean) =>
  `px-3 py-1.5 rounded text-[11px] font-bold cursor-pointer whitespace-nowrap border-b-2 ${
    active
      ? 'border-secondary text-foreground'
      : 'border-transparent text-muted-fg hover:text-foreground'
  }`;

/**
 * Cemetery Admin Reports Center — single `/cemetery-admin/reports` page with tabs (not sub-nav).
 * Top: Reports | Import Contracts | Import History | Reconciliation.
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
    if (topTab === 'reconciliation') {
      return <ReconciliationPanel />;
    }
    if (topTab === 'history') {
      return (
        <div className="space-y-3">
          <div>
            <h2 className="font-display text-base font-bold text-foreground">
              Import History
            </h2>
            <p className="text-xs text-muted-fg mt-0.5">
              Batch list, source file, created / skipped counts, errors, detail logs, and delete —
              single implementation shared with the old Records page.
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
    <div className="h-full flex flex-col gap-5 min-h-0 print:h-auto">
      {/* Pinned shell: page header + tab bars stay put; the report body scrolls */}
      <div className="shrink-0 space-y-5">
        <AdminPageHeader
          eyebrow="Reports Center"
          title="Reports"
          description="One workspace for analytics, registers, exports, and contract imports."
        />

        {/* Top-level tabs */}
        <AdminPanel className="p-1 inline-flex gap-1 flex-wrap">
          {CENTER_TABS.map((t) => (
            <button key={t.id} type="button" onClick={() => handleTopTab(t.id)} className={topTabCls(topTab === t.id)}>
              {t.label}
            </button>
          ))}
        </AdminPanel>

        {topTab === 'reports' && (
          <div className="border-b border-border inline-flex gap-1 flex-wrap">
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
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col print:overflow-visible print:h-auto print:flex-none">
        <Suspense fallback={<ReportsSkeleton />}>
          {reportNode}
        </Suspense>
      </div>
    </div>
  );
}

/** Static placeholder — no spinner, matching the dashboard's calm loading state. */
function ReportsSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading report">
      <p className="text-[11px] text-muted-fg">Loading…</p>
      <AdminSkeleton className="h-24 w-full" />
      <AdminSkeleton className="h-64 w-full" />
    </div>
  );
}

ReportsPage.layout = (page: ReactNode) => <CemeteryAdminLayout>{page}</CemeteryAdminLayout>;
