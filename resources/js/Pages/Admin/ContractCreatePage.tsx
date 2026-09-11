import React, { useState, useEffect, useMemo } from 'react';
import { Link, usePage } from '@inertiajs/react';
import { ArrowLeft, UserRound, MapPin, CalendarDays, Wallet, Landmark } from 'lucide-react';
import type { Inquiry, Plot } from '@/types';
import AdminLayout from '@/Layouts/AdminLayout';
import ContractForm from '@/Components/Contracts/ContractForm';
import type { ContractFormSnapshot } from '@/Components/Contracts/ContractForm';

interface OrdinanceRateRow {
  max_year: number | null;
  start_year?: number | null;
  annual: number;
  decade?: number | null;
  label?: string;
}

interface ContractCreatePageProps {
  inquiries: Inquiry[];
  plots: Plot[];
  cemeteryMaps: { id: string; name: string; cemetery_id: string | null }[];
  rccStaff: { id: string; name: string; title: string | null }[];
  ordinanceFees: {
    individual_rates?: OrdinanceRateRow[];
    family_rates?: OrdinanceRateRow[];
    family_lot_rate?: number;
    new_lot_fee?: number;
  };
}

const peso = (n: number) =>
  '₱' + n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ContractCreatePage() {
  const { inquiries, plots, cemeteryMaps, rccStaff, ordinanceFees } =
    usePage().props as unknown as ContractCreatePageProps;

  // Read inquiry_id from URL query params to auto-select an inquiry.
  const urlInquiryId = useMemo(() => {
    try {
      return new URL(window.location.href).searchParams.get('inquiry_id');
    } catch {
      return null;
    }
  }, []);

  const preselectedInquiry = useMemo(() => {
    if (!urlInquiryId) return null;
    return inquiries.find((inq) => inq.id === urlInquiryId) ?? null;
  }, [urlInquiryId, inquiries]);

  const [activeTab, setActiveTab] = useState<'walkin' | 'inquiry'>(preselectedInquiry ? 'inquiry' : 'walkin');
  const [selectedInquiry, setSelectedInquiry] = useState<Inquiry | null>(preselectedInquiry);
  const [formSnapshot, setFormSnapshot] = useState<ContractFormSnapshot | null>(null);

  // If URL has inquiry_id, auto-pick the inquiry in the form on mount.
  useEffect(() => {
    if (preselectedInquiry && !selectedInquiry) {
      setSelectedInquiry(preselectedInquiry);
      setActiveTab('inquiry');
    }
  }, [preselectedInquiry]);

  return (
    <AdminLayout>
      <div className="w-full px-4 py-6">
        {/* ── Page header ── */}
        <div className="border-b border-slate-200 pb-4 mb-5">
          <Link
            href="/admin/contracts"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-700 mb-3"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Contracts
          </Link>
          <div className="flex items-end justify-between gap-4">
            <div>
              <h1 className="font-heading text-xl font-bold tracking-tight text-slate-900 italic sm:text-2xl">
                {activeTab === 'inquiry' ? 'Contract from Inquiry' : 'Walk-in Contract'}
              </h1>
              <p className="mt-1 text-[11px] text-slate-400 font-medium">
                {activeTab === 'inquiry'
                  ? 'Select an inquiry to auto-populate fields, then review and submit.'
                  : 'Fill in the client and lot details to create a new contract draft.'}
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-[10px] font-bold tracking-widest text-slate-500 uppercase">
              Draft
            </span>
          </div>

          {/* ── Tab bar ── */}
          <div className="mt-4 flex max-w-sm gap-1 bg-slate-100 rounded-xl p-1">
            <button
              onClick={() => setActiveTab('walkin')}
              className={`flex-1 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'walkin'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Walk-in
            </button>
            <button
              onClick={() => setActiveTab('inquiry')}
              className={`flex-1 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'inquiry'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              From Inquiry
            </button>
          </div>
        </div>

        {/* ── Two-column layout ── */}
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          {/* ── Form ── */}
          <div className="min-w-0 flex-1">
            <ContractForm
              key={activeTab}
              defaults={{
                contract_type: 'new',
                commencement_date: new Date().toISOString().slice(0, 10),
                expiration_date: new Date(Date.now() + 10 * 365.25 * 86400000).toISOString().slice(0, 10),
                payment_type: 'installment',
                status: 'draft',
              }}
              origin={activeTab}
              inquiry={selectedInquiry}
              inquiries={inquiries}
              onSelectInquiry={setSelectedInquiry}
              rccStaff={rccStaff}
              ordinanceFees={ordinanceFees}
              plots={plots}
              cemeteryMaps={cemeteryMaps}
              onFormChange={setFormSnapshot}
            />
          </div>

          {/* ── Sticky summary sidebar ── */}
          <aside className="flex flex-col gap-4 lg:sticky lg:top-6 lg:shrink-0 lg:w-[320px]">
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
              <header className="border-b border-slate-100 px-5 py-4">
                <h2 className="text-sm font-bold tracking-tight text-slate-900">Contract Summary</h2>
                <p className="mt-0.5 text-[11px] font-medium text-slate-400">
                  {activeTab === 'inquiry' && selectedInquiry
                    ? `From #${selectedInquiry.id.slice(-5)}`
                    : 'Walk-in draft'}{' '}
                  · updates live
                </p>
              </header>

              <dl className="flex flex-col gap-3 px-5 py-4 text-xs">
                <SummaryRow
                  icon={<UserRound className="h-3.5 w-3.5" />}
                  label="Client"
                  value={formSnapshot?.clientFullName || '—'}
                />
                <SummaryRow
                  icon={<MapPin className="h-3.5 w-3.5" />}
                  label="Plot"
                  value={formSnapshot?.plotLabel || '—'}
                />
                <SummaryRow
                  icon={<CalendarDays className="h-3.5 w-3.5" />}
                  label="Period"
                  value={
                    formSnapshot?.commencementDate && formSnapshot?.expirationDate
                      ? `${formSnapshot.commencementDate} → ${formSnapshot.expirationDate}`
                      : '—'
                  }
                  hint={formSnapshot?.termYears ? `${formSnapshot.termYears} year${formSnapshot.termYears > 1 ? 's' : ''}` : undefined}
                />
                <SummaryRow
                  icon={<Wallet className="h-3.5 w-3.5" />}
                  label="Payment"
                  value={
                    formSnapshot
                      ? `${peso(formSnapshot.amountPaid)} paid`
                      : '—'
                  }
                />
              </dl>

              {/* ── Fee breakdown ── */}
              <div className="border-t border-slate-100 px-5 py-4">
                <h3 className="mb-2 text-[11px] font-bold tracking-wide text-slate-400 uppercase">
                  <Landmark className="mr-1 inline h-3 w-3" /> Fee Breakdown
                </h3>
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-[11px] font-medium">
                    <span className="min-w-0 text-slate-500">Total contract price</span>
                    <span className="shrink-0 font-bold text-slate-900">
                      {formSnapshot ? peso(formSnapshot.totalAmount) : '—'}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 text-[11px] font-medium">
                    <span className="min-w-0 text-slate-500">Amount paid</span>
                    <span className="shrink-0 font-bold text-emerald-700">
                      {formSnapshot ? peso(formSnapshot.amountPaid) : '—'}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 text-[11px] font-medium">
                    <span className="min-w-0 text-slate-500">Balance</span>
                    <span className="shrink-0 font-bold text-rose-600">
                      {formSnapshot ? peso(formSnapshot.balance) : '—'}
                    </span>
                  </div>
                </div>
                <div className="mt-3 flex items-baseline justify-between border-t border-dashed border-slate-200 pt-3">
                  <span className="text-xs font-bold text-slate-900">Remaining balance</span>
                  <span className="text-base font-black tracking-tight text-slate-900">
                    {formSnapshot ? peso(formSnapshot.balance) : '—'}
                  </span>
                </div>
              </div>

              {/* ── Preparer ── */}
              {formSnapshot?.preparerName && (
                <div className="border-t border-slate-100 px-5 py-3">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Prepared by</p>
                  <p className="mt-0.5 text-xs font-bold text-slate-800">{formSnapshot.preparerName}</p>
                  {formSnapshot.preparerTitle && (
                    <p className="text-[10px] text-slate-500">{formSnapshot.preparerTitle}</p>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </AdminLayout>
  );
}

function SummaryRow({ icon, label, value, hint }: { icon: React.ReactNode; label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="flex shrink-0 items-center gap-1.5 font-bold text-slate-500">
        {icon}
        {label}
      </dt>
      <dd className="min-w-0 text-right">
        <span className="truncate font-bold text-slate-900 block">{value}</span>
        {hint && <span className="text-[10px] text-slate-400">{hint}</span>}
      </dd>
    </div>
  );
}
