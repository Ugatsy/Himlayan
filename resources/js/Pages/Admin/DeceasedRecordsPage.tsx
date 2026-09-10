import type { ReactNode } from 'react';
import AdminLayout from '@/Layouts/AdminLayout';
import DeceasedRecordsContent from '@/Components/Admin/DeceasedRecordsContent';

export default function DeceasedRecordsPage() {
  return (
    <div className="space-y-6">
      {/* Header Area */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 border border-slate-200/80 rounded-3xl shadow-xs">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">Deceased Registry</span>
          <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Deceased Records</h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Deceased records from contracts and inquiries.
          </p>
        </div>
      </div>

      <DeceasedRecordsContent />
    </div>
  );
}

DeceasedRecordsPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;
