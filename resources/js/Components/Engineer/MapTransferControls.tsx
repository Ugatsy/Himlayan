import { useState, useRef, type ChangeEvent } from 'react';
import { Download, Upload } from 'lucide-react';

interface Props {
  cemeteryId: string;
  blocks: Array<{ id: string; label: string }>;
}

const COLLECTIONS = ['blocks', 'plots', 'path_nodes', 'reference_images'] as const;

/** The file carries map entities only. Context and block selection are request options. */
export default function MapTransferControls({ cemeteryId, blocks }: Props) {
  const [isTransferring, setIsTransferring] = useState(false);
  const [selection, setSelection] = useState<{ cemeteryId: string; ids: string[] }>({ cemeteryId, ids: [] });
  const selectedIds = selection.cemeteryId === cemeteryId ? selection.ids.filter((id) => blocks.some((block) => block.id === id)) : [];
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonClass = 'w-full min-w-0 bg-primary/95 hover:bg-primary-dark text-primary-fg font-bold text-xs py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 border border-primary-fg/20 cursor-pointer disabled:opacity-50';

  const handleExport = async (blockIds?: string[]) => {
    setIsTransferring(true);
    try {
      const query = new URLSearchParams({ cemetery_id: cemeteryId });
      blockIds?.forEach((id) => query.append('block_ids[]', id));
      const response = await window.axios.get(`/api/cemetery-data/export?${query.toString()}`);
      if (!response.data?.data) throw new Error('Empty export payload');
      const url = URL.createObjectURL(new Blob([JSON.stringify(response.data.data, null, 2)], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `himlayan-map-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Failed to export map data:', error);
      window.alert('Failed to export map data. See console for details.');
    } finally {
      setIsTransferring(false);
    }
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      window.alert('Invalid JSON map-data file.');
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      window.alert('Expected a map-data bundle.');
      return;
    }
    const bundle = parsed as Record<string, unknown>;
    if (!Number.isInteger(bundle.version) || !Array.isArray(bundle.plots)
      || COLLECTIONS.some((key) => bundle[key] !== undefined && !Array.isArray(bundle[key]))) {
      window.alert('Invalid map-data version or entity collections.');
      return;
    }
    if (!window.confirm('Import into the current cemetery? Matching records and their outgoing connections will be overwritten. Cemetery metadata in older files is ignored. This cannot be undone.')) return;
    setIsTransferring(true);
    try {
      const response = await window.axios.post('/api/cemetery-data/import', { cemetery_id: cemeteryId, data: parsed });
      if (!response.data?.success) throw new Error('Import failed');
      window.location.reload();
    } catch (error) {
      console.error('Failed to import map data:', error);
      window.alert('Failed to import map data. Check that IDs do not belong to another cemetery and that the file includes its referenced entities.');
    } finally {
      setIsTransferring(false);
    }
  };

  return (
    <div className="min-w-0 space-y-2 text-xs text-primary-fg">
      <fieldset disabled={isTransferring} className="min-w-0 space-y-1.5">
        <legend className="mb-2 w-full border-b border-primary-fg/15 pb-2 font-bold text-secondary">Blocks to export</legend>
        <div className="no-scrollbar max-h-40 overflow-x-hidden overflow-y-auto space-y-1.5">
          {blocks.map((block) => (
            <label key={block.id} className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-primary-fg/15 bg-primary-fg/5 px-3 py-2 hover:bg-primary-fg/10">
              <input type="checkbox" checked={selectedIds.includes(block.id)} onChange={(event) => {
                const ids = event.target.checked ? [...selectedIds, block.id] : selectedIds.filter((id) => id !== block.id);
                setSelection({ cemeteryId, ids });
              }} />
              <span className="min-w-0 break-words">{block.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <button type="button" className={buttonClass} disabled={isTransferring || selectedIds.length === 0} onClick={() => void handleExport(selectedIds)}>
        <Download className="w-4 h-4" /> Export selected blocks
      </button>
      <button type="button" className={buttonClass} disabled={isTransferring} onClick={() => void handleExport()}>
        <Download className="w-4 h-4" /> Export all in current cemetery
      </button>
      <button type="button" className={buttonClass} disabled={isTransferring} onClick={() => inputRef.current?.click()}>
        <Upload className="w-4 h-4" /> {isTransferring ? 'Working…' : 'Import Data'}
      </button>
      <input ref={inputRef} type="file" accept="application/json,.json" className="hidden" onChange={(event) => void handleImport(event)} />
    </div>
  );
}
