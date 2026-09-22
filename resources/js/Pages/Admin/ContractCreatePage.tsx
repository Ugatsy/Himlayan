import React, { useState, useEffect, useMemo } from 'react';
import { Link, usePage } from '@inertiajs/react';
import { ArrowLeft } from 'lucide-react';
import type { Inquiry, Plot } from '@/types';
import type { WorkspaceStages } from '@/types/workspace-state';
import RccLayout from '@/Layouts/RccLayout';
import ContractForm from '@/Components/Contracts/ContractForm';
import ContractStepper from '@/Components/Contracts/ContractStepper';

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

const creationStages: WorkspaceStages = {
  contract: 'needs_action',
  plot: 'not_started',
  payment: 'not_started',
  print: 'not_started',
  approval: 'not_started',
  release: 'not_started',
};

export default function ContractCreatePage() {
  const { inquiries, plots, cemeteryMaps, rccStaff, ordinanceFees } =
    usePage().props as unknown as ContractCreatePageProps;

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

  useEffect(() => {
    if (preselectedInquiry && !selectedInquiry) {
      setSelectedInquiry(preselectedInquiry);
      setActiveTab('inquiry');
    }
  }, [preselectedInquiry]);

  return (
    <RccLayout>
      <div className="w-full px-4 py-6 max-w-3xl mx-auto">
        {/* ── Page header ── */}
        <div className="border-b border-slate-200 pb-4 mb-5">
          <Link
            href="/rcc/contracts"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-700 mb-3"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Contracts
          </Link>
          <div className="flex items-end justify-between gap-4">
            <div>
              <h1 className="font-heading text-xl font-bold tracking-tight text-slate-900 italic sm:text-2xl">
                Create New Contract
              </h1>
              <p className="mt-1 text-[11px] text-slate-400 font-medium">
                Fill in client and deceased details to create a contract draft.
                Plot, payment, and approval are handled in the workspace.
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

        {/* ── Stepper ── */}
        <div className="mb-6">
          <ContractStepper stages={creationStages} />
        </div>

        {/* ── Form ── */}
        <ContractForm
          key={activeTab}
          defaults={{
            contract_type: 'new',
          }}
          origin={activeTab}
          inquiry={selectedInquiry}
          inquiries={inquiries}
          onSelectInquiry={setSelectedInquiry}
          rccStaff={rccStaff}
          ordinanceFees={ordinanceFees}
        />
      </div>
    </RccLayout>
  );
}
