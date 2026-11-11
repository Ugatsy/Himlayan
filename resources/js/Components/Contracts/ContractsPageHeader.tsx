import React from 'react';
import { FileText, Plus, RefreshCw, Search, ScrollText, Wallet } from 'lucide-react';

export type ContractsTab = 'contracts' | 'renewal' | 'balances' | 'deceased';
export type RenewalFilterKey = 'all' | 'expiring' | 'expired' | 'ready' | 'locked' | 'unreminded' | 'noemail';

/** Flat status-chip counts from the server stats block (renewals live separately). */
export interface ContractStatusCounts {
  all: number;
  inquiry: number;
  contract: number;
  plot: number;
  payment: number;
  print: number;
  approval: number;
  release: number;
  cancelled: number;
}

const RENEWAL_FILTER_CONFIG: { key: RenewalFilterKey; label: string; color: string; bg: string; border: string }[] = [
  { key: 'all', label: 'All', color: 'text-foreground', bg: 'bg-muted', border: 'border-border' },
  { key: 'expiring', label: 'Expiring Soon', color: 'text-secondary-fg', bg: 'bg-secondary/10', border: 'border-secondary/40' },
  { key: 'expired', label: 'Expired', color: 'text-destructive', bg: 'bg-destructive/10', border: 'border-destructive/25' },
  { key: 'ready', label: 'Ready to Renew', color: 'text-success', bg: 'bg-success/10', border: 'border-success/25' },
  { key: 'locked', label: 'Locked', color: 'text-primary', bg: 'bg-primary/10', border: 'border-primary/25' },
  { key: 'unreminded', label: 'Not Yet Reminded', color: 'text-primary-dark', bg: 'bg-primary/10', border: 'border-primary/25' },
  { key: 'noemail', label: 'No Email on File', color: 'text-secondary-fg', bg: 'bg-secondary/20', border: 'border-secondary/50' },
];

const STATUS_TAB_CONFIG: Record<string, { label: string; color: string; bg: string; border: string }> = {
  all: { label: 'All', color: 'text-foreground', bg: 'bg-muted', border: 'border-border' },
  inquiry: { label: 'Inquiry', color: 'text-primary', bg: 'bg-primary/10', border: 'border-primary/25' },
  contract: { label: 'Contract', color: 'text-foreground', bg: 'bg-muted', border: 'border-border' },
  plot: { label: 'Plot', color: 'text-primary-dark', bg: 'bg-primary/10', border: 'border-primary/25' },
  payment: { label: 'Payment', color: 'text-secondary-fg', bg: 'bg-secondary/10', border: 'border-secondary/40' },
  print: { label: 'Print', color: 'text-secondary-fg', bg: 'bg-secondary/20', border: 'border-secondary/50' },
  approval: { label: 'Approval', color: 'text-success', bg: 'bg-success/10', border: 'border-success/25' },
  release: { label: 'Release', color: 'text-primary', bg: 'bg-primary/10', border: 'border-primary/30' },
  cancelled: { label: 'Cancelled', color: 'text-destructive', bg: 'bg-destructive/10', border: 'border-destructive/25' },
};

const STATUS_KEYS = ['all', 'inquiry', 'contract', 'plot', 'payment', 'print', 'approval', 'release', 'cancelled'] as const;

interface ContractsPageHeaderProps {
  activeTab: ContractsTab;
  onTabChange: (tab: ContractsTab) => void;
  search: string;
  onSearchChange: (value: string) => void;
  statusFilter: string;
  onStatusFilterChange: (status: string) => void;
  renewalFilter: RenewalFilterKey;
  onRenewalFilterChange: (filter: RenewalFilterKey) => void;
  statusCounts: ContractStatusCounts;
  renewalCounts: Record<RenewalFilterKey, number>;
  onCreateClick: () => void;
}

/**
 * The pinned page header: module tabs + Create Contract, search, and the
 * status/renewal chip rows. Counts come from the server's stats block, so
 * they stay correct while the table below is paginated.
 */
export default function ContractsPageHeader({
  activeTab,
  onTabChange,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  renewalFilter,
  onRenewalFilterChange,
  statusCounts,
  renewalCounts,
  onCreateClick,
}: ContractsPageHeaderProps) {
  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Module Tabs + Create Button */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex gap-2">
          {([
            { key: 'contracts' as const, label: 'Contracts', icon: FileText },
            { key: 'renewal' as const, label: 'Renewals', icon: RefreshCw },
            { key: 'balances' as const, label: 'Balances', icon: Wallet },
            { key: 'deceased' as const, label: 'Deceased Records', icon: ScrollText },
          ]).map(({ key, label, icon: Icon }) => {
            const isActive = activeTab === key;
            return (
              <button
                key={key}
                onClick={() => onTabChange(key)}
                className={`px-4 py-2.5 rounded-md text-xs font-bold border cursor-pointer flex items-center gap-2 ${
                  isActive
                    ? 'bg-primary text-white border-primary shadow-sm'
                    : 'bg-card border-border text-muted-fg hover:border-border'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <button
          onClick={onCreateClick}
          className="bg-primary hover:bg-primary text-white font-bold px-4 py-2 rounded-md text-xs flex items-center gap-2 cursor-pointer shadow-sm shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Create Contract</span>
        </button>
      </div>

      {(activeTab === 'contracts' || activeTab === 'renewal') && (
        <>
          {/* Search */}
          <div className="bg-card border border-border/80 rounded-md p-5 shadow-sm flex flex-col lg:flex-row items-center justify-between gap-4">
            <div className="relative flex-1 md:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-fg" />
              <input
                type="text"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search contract #, owner, deceased, phone, or plot..."
                className="w-full pl-9 pr-4 py-2 bg-muted border border-border rounded-md text-xs focus:outline-none focus:border-primary"
              />
            </div>
            {activeTab === 'renewal' && (
              <p className="text-xs text-muted-fg font-semibold">
                Contracts whose term expires soon or has already expired.
              </p>
            )}
          </div>

          {/* Renewals chip filters */}
          {activeTab === 'renewal' && (
            <div className="flex gap-2 flex-wrap">
              {RENEWAL_FILTER_CONFIG.map(({ key, label, color, bg, border }) => {
                const isActive = renewalFilter === key;
                return (
                  <button
                    key={key}
                    onClick={() => onRenewalFilterChange(key)}
                    className={`px-4 py-2 rounded-md text-xs font-bold border cursor-pointer ${
                      isActive
                        ? `${bg} ${color} ${border} shadow-sm`
                        : 'bg-card border-border text-muted-fg hover:border-border'
                    }`}
                  >
                    {label}
                    <span className="ml-1.5 text-[10px] opacity-70">({renewalCounts[key] ?? 0})</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Status chip filters */}
          {activeTab === 'contracts' && (
            <div className="flex gap-2 flex-wrap">
              {STATUS_KEYS.map((key) => {
                const cfg = STATUS_TAB_CONFIG[key];
                const isActive = statusFilter === key;
                return (
                  <button
                    key={key}
                    onClick={() => onStatusFilterChange(key)}
                    className={`px-4 py-2 rounded-md text-xs font-bold border cursor-pointer ${
                      isActive
                        ? `${cfg.bg} ${cfg.color} ${cfg.border} shadow-sm`
                        : 'bg-card border-border text-muted-fg hover:border-border'
                    }`}
                  >
                    {cfg.label}
                    <span className="ml-1.5 text-[10px] opacity-70">({statusCounts[key] ?? 0})</span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
