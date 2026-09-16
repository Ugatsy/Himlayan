import type { ReactNode } from 'react';
import { useState } from 'react';
import RccLayout from '@/Layouts/RccLayout';
import DeceasedRecordsContent from '@/Components/Admin/DeceasedRecordsContent';
import ImportBatchList from '@/Components/Admin/ImportBatchList';

export default function DeceasedRecordsPage() {
  const [activeTab, setActiveTab] = useState<'records' | 'imports'>('records');

  return (
    <div className="space-y-6">
      {/* Tab Navigation */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-1 shadow-xs inline-flex gap-1">
        <button
          onClick={() => setActiveTab('records')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'records'
              ? 'bg-slate-900 text-white'
              : 'text-slate-500 hover:bg-slate-100'
          }`}
        >
          Deceased Records
        </button>
        <button
          onClick={() => setActiveTab('imports')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'imports'
              ? 'bg-slate-900 text-white'
              : 'text-slate-500 hover:bg-slate-100'
          }`}
        >
          Import History
        </button>
      </div>

      {activeTab === 'records' ? <DeceasedRecordsContent /> : <ImportBatchList />}
    </div>
  );
}

DeceasedRecordsPage.layout = (page: ReactNode) => <RccLayout>{page}</RccLayout>;
