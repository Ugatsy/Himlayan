import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, Trash2, Eye, ChevronLeft, ChevronRight, Upload } from 'lucide-react';
import ContractImportModal from '@/Components/Admin/ContractImportModal';

interface ImportBatch {
  id: string;
  source_file: string | null;
  file_type: string | null;
  rows_total: number;
  rows_imported: number;
  rows_skipped: number;
  status: string;
  errors: Array<{ row: number; error: string }> | null;
  created_at: string;
  user?: { id: string; name: string } | null;
}

interface ImportBatchListProps {
  /** Hide the Import Contracts CTA when the parent already has an Import tab. */
  showImportAction?: boolean;
}

export default function ImportBatchList({ showImportAction = true }: ImportBatchListProps) {
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ last_page: 1, total: 0 });
  const [selectedBatch, setSelectedBatch] = useState<ImportBatch | null>(null);
  const [batchDetails, setBatchDetails] = useState<ImportBatch | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);

  const fetchBatches = async (p = 1) => {
    setLoading(true);
    try {
      const res = await window.axios.get(`/api/import-batches?page=${p}&per_page=15`);
      if (res.data?.success) {
        setBatches(res.data.data);
        setMeta(res.data.meta);
        setPage(p);
      }
    } catch {
      // silently fail
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchBatches(); }, []);

  const fetchBatchDetail = async (id: string) => {
    setLoadingDetails(true);
    try {
      const res = await window.axios.get(`/api/import-batches/${id}`);
      if (res.data?.success) {
        setBatchDetails(res.data.data);
      }
    } catch {
      // silently fail
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('This will permanently delete all records from this import batch. Continue?')) return;
    try {
      await window.axios.delete(`/api/import-batches/${id}`);
      fetchBatches(page);
      setSelectedBatch(null);
      setBatchDetails(null);
    } catch {
      // silently fail
    }
  };

  const formatDate = (d?: string | null) => {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const statusColor = (s: string) => {
    if (s === 'completed') return 'bg-success/10 text-success border-success/25';
    if (s === 'partial') return 'bg-secondary/10 text-secondary-fg border-secondary/40';
    if (s === 'processing') return 'bg-primary/10 text-primary border-primary/25';
    if (s === 'failed') return 'bg-destructive/10 text-destructive border-destructive/25';
    return 'bg-muted text-muted-fg border-border';
  };

  return (
    <div className="space-y-4">
      {/* Import Button */}
      {showImportAction && (
        <div className="flex justify-end">
          <button
            onClick={() => setShowImportModal(true)}
            className="bg-primary hover:bg-primary text-white font-bold px-4 py-2.5 rounded-md text-xs flex items-center gap-2 cursor-pointer shadow-sm "
          >
            <Upload className="w-4 h-4" />
            <span>Import Contracts</span>
          </button>
        </div>
      )}

      {/* Batch List Table */}
      <div className="bg-card border border-border/80 rounded-md shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-muted-fg text-xs">
            <div className="h-8 w-8 rounded-lg bg-muted mx-auto mb-3" />
            <p className="font-semibold text-muted-fg">Loading import history...</p>
          </div>
        ) : batches.length === 0 ? (
          <div className="p-16 text-center text-muted-fg text-xs space-y-2">
            <FileSpreadsheet className="w-10 h-10 text-muted-fg/40 mx-auto" />
            <p className="font-bold text-muted-fg">No import batches found.</p>
            <p className="text-muted-fg text-[11px]">Imported contract data will appear here.</p>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs text-muted-fg border-collapse">
                <thead>
                  <tr className="bg-primary text-white">
                    <th colSpan={7} className="p-3 pl-6 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                      Import History
                    </th>
                  </tr>
                  <tr className="bg-muted text-muted-fg uppercase text-[10px] tracking-wider border-b border-border font-bold">
                    <th className="p-3 pl-6">Batch ID</th>
                    <th className="p-3">Source File</th>
                    <th className="p-3">Imported By</th>
                    <th className="p-3">Rows</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Date</th>
                    <th className="p-3 text-right pr-6">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b, i) => (
                    <tr key={b.id} className={`border-b border-border hover:bg-muted/50 ${i % 2 === 0 ? 'bg-card' : 'bg-muted/30'}`}>
                      <td className="p-3 pl-6 font-mono text-[10px] text-muted-fg">{b.id.slice(0, 18)}...</td>
                      <td className="p-3 font-medium text-foreground">{b.source_file || '—'}</td>
                      <td className="p-3 text-muted-fg">{b.user?.name || '—'}</td>
                      <td className="p-3">
                        <span className="font-bold text-foreground">{b.rows_imported}</span>
                        {b.rows_skipped > 0 && <span className="text-secondary-fg ml-1">({b.rows_skipped} skipped)</span>}
                      </td>
                      <td className="p-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[9px] font-bold uppercase border ${statusColor(b.status)}`}>
                          {b.status}
                        </span>
                      </td>
                      <td className="p-3 text-muted-fg">{formatDate(b.created_at)}</td>
                      <td className="p-3 pr-6 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => { setSelectedBatch(b); fetchBatchDetail(b.id); }}
                            className="p-1.5 rounded-md hover:bg-muted text-muted-fg hover:text-muted-fg cursor-pointer"
                            title="View Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDelete(b.id)}
                            className="p-1.5 rounded-md hover:bg-destructive/10 text-muted-fg hover:text-destructive cursor-pointer"
                            title="Delete Batch"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-border">
              {batches.map((b) => (
                <div key={b.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] text-muted-fg">{b.id.slice(0, 20)}...</span>
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-[9px] font-bold uppercase border ${statusColor(b.status)}`}>
                      {b.status}
                    </span>
                  </div>
                  <div className="text-xs text-foreground font-medium">{b.source_file || '—'}</div>
                  <div className="text-[11px] text-muted-fg">
                    {b.rows_imported} rows imported by {b.user?.name || '—'} on {formatDate(b.created_at)}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => { setSelectedBatch(b); fetchBatchDetail(b.id); }}
                      className="flex-1 border border-border bg-card hover:bg-muted text-foreground font-bold py-2 rounded-md text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" /> View
                    </button>
                    <button
                      onClick={() => handleDelete(b.id)}
                      className="border border-destructive/25 bg-card hover:bg-destructive/10 text-destructive font-bold py-2 px-3 rounded-md text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Pagination */}
            {meta.last_page > 1 && (
              <div className="flex items-center justify-between p-4 border-t border-border">
                <span className="text-[11px] text-muted-fg font-medium">
                  Page {page} of {meta.last_page} ({meta.total} batches)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => fetchBatches(page - 1)}
                    disabled={page <= 1}
                    className="p-1.5 rounded-md hover:bg-muted text-muted-fg hover:text-muted-fg disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="bg-primary text-white text-[10px] font-bold px-2.5 py-1 rounded-md">{page}</span>
                  <button
                    onClick={() => fetchBatches(page + 1)}
                    disabled={page >= meta.last_page}
                    className="p-1.5 rounded-md hover:bg-muted text-muted-fg hover:text-muted-fg disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Batch Detail Modal */}
      {selectedBatch && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="absolute inset-0" onClick={() => { setSelectedBatch(null); setBatchDetails(null); }} />
          <div className="relative bg-card rounded-md shadow-2xl w-full max-w-lg max-h-[80vh] overflow-y-auto">
            <div className="sticky top-0 bg-card border-b border-border p-4 flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-foreground">Import Batch Details</h3>
                <p className="text-[11px] text-muted-fg font-mono">{selectedBatch.id}</p>
              </div>
              <button
                onClick={() => { setSelectedBatch(null); setBatchDetails(null); }}
                className="p-1.5 rounded-md hover:bg-muted text-muted-fg hover:text-muted-fg cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="p-4 space-y-3">
              {loadingDetails ? (
                <div className="p-8 text-center text-muted-fg text-xs">
                  <div className="h-8 w-8 rounded-lg bg-muted mx-auto mb-2" />
                  Loading details...
                </div>
              ) : batchDetails ? (
                <>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="bg-muted p-3 rounded-md">
                      <span className="text-muted-fg text-[9px] uppercase tracking-wider font-bold block">Source File</span>
                      <span className="font-bold text-foreground">{batchDetails.source_file || '—'}</span>
                    </div>
                    <div className="bg-muted p-3 rounded-md">
                      <span className="text-muted-fg text-[9px] uppercase tracking-wider font-bold block">Imported By</span>
                      <span className="font-bold text-foreground">{batchDetails.user?.name || '—'}</span>
                    </div>
                    <div className="bg-muted p-3 rounded-md">
                      <span className="text-muted-fg text-[9px] uppercase tracking-wider font-bold block">Rows Imported</span>
                      <span className="font-bold text-primary">{batchDetails.rows_imported}</span>
                    </div>
                    <div className="bg-muted p-3 rounded-md">
                      <span className="text-muted-fg text-[9px] uppercase tracking-wider font-bold block">Rows Skipped</span>
                      <span className="font-bold text-secondary-fg">{batchDetails.rows_skipped}</span>
                    </div>
                    <div className="bg-muted p-3 rounded-md col-span-2">
                      <span className="text-muted-fg text-[9px] uppercase tracking-wider font-bold block">Date</span>
                      <span className="font-bold text-foreground">{formatDate(batchDetails.created_at)}</span>
                    </div>
                  </div>

                  {batchDetails.errors && batchDetails.errors.length > 0 && (
                    <div className="bg-destructive/10 border border-destructive/25 rounded-md p-3">
                      <span className="text-destructive text-[10px] font-bold uppercase tracking-wider block mb-2">Import Errors</span>
                      <div className="space-y-1 max-h-40 overflow-y-auto">
                        {batchDetails.errors.map((err, i) => (
                          <div key={i} className="text-[11px] text-destructive">
                            Row {err.row}: {err.error}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <button
                    onClick={() => handleDelete(selectedBatch.id)}
                    className="w-full border border-destructive/25 bg-card hover:bg-destructive/10 text-destructive font-bold py-2.5 rounded-md text-xs flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete This Batch & All Its Records
                  </button>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      <ContractImportModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        onImported={() => {
          setShowImportModal(false);
          fetchBatches(1);
        }}
      />
    </div>
  );
}
