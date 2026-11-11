import type { Contract } from '@/types';

/**
 * Saves a released contract's PDF onto the clerk's own PC:
 *   <picked folder>/Himlayan Files/<YYYY>/<MM - Month>/<Deceased Name>.pdf
 *
 * Uses the File System Access API (Chrome / Edge). The folder is picked once per
 * PC and its handle is kept in IndexedDB, so later releases save silently.
 * Browsers without the API fall back to a normal download with the same name.
 */

const ROOT_NAME = 'Himlayan Files';
const DB_NAME = 'himlayan-local-archive';
const STORE = 'handles';
const KEY = 'root';

// Not yet in TypeScript's lib.dom.
type PermissionedDir = FileSystemDirectoryHandle & {
  queryPermission(d: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(d: { mode: 'readwrite' }): Promise<PermissionState>;
};
type PickerWindow = Window & {
  showDirectoryPicker?: (o: { id?: string; mode: 'readwrite'; startIn?: string }) => Promise<PermissionedDir>;
};

function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = run(open.result.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => { resolve(req.result as T | undefined); open.result.close(); };
      req.onerror = () => { reject(req.error); open.result.close(); };
    };
  });
}

export function isLocalArchiveSupported(): boolean {
  return typeof (window as PickerWindow).showDirectoryPicker === 'function';
}

/**
 * Returns the "Himlayan Files" folder with write access, prompting the clerk
 * only when needed. Must be called straight from a click (user activation),
 * before any await on the network. Resolves null when the clerk cancels.
 */
export async function getArchiveRoot(): Promise<FileSystemDirectoryHandle | null> {
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (!picker) return null;

  let dir = await idb<PermissionedDir>('readonly', (s) => s.get(KEY)).catch(() => undefined);
  if (dir && (await dir.queryPermission({ mode: 'readwrite' })) !== 'granted'
    && (await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') {
    dir = undefined;
  }
  if (!dir) {
    try {
      dir = await picker({ id: 'himlayan-files', mode: 'readwrite', startIn: 'documents' });
    } catch {
      return null; // picker cancelled
    }
    await idb('readwrite', (s) => s.put(dir, KEY)).catch(() => undefined);
  }
  // Picking the "Himlayan Files" folder itself is fine; otherwise create it inside.
  return dir.name === ROOT_NAME ? dir : dir.getDirectoryHandle(ROOT_NAME, { create: true });
}

/** Windows-safe file name. */
export function safeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*]/g, '').replace(/\p{Cc}/gu, '').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
}

export function archiveFolderParts(date: Date): [string, string] {
  const month = date.toLocaleString('en-US', { month: 'long' });
  return [String(date.getFullYear()), `${String(date.getMonth() + 1).padStart(2, '0')} - ${month}`];
}

export function archiveFileBase(contract: Contract): string {
  const deceased = contract.deceased_record?.full_name || contract.deceased_name_new || '';
  return safeFileName(deceased) || safeFileName(contract.contract_number ?? '') || contract.id;
}

async function exists(dir: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try { await dir.getFileHandle(name); return true; } catch { return false; }
}

/** Fetches the official PDF and writes it under root. Returns the saved relative path. */
export async function saveContractPdf(root: FileSystemDirectoryHandle | null, contract: Contract): Promise<string> {
  const res = await window.axios.get<Blob>(`/api/contracts/${contract.id}/print`, { responseType: 'blob' });
  const base = archiveFileBase(contract);

  if (!root) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(res.data);
    a.download = `${base}.pdf`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    return a.download;
  }

  const [year, month] = archiveFolderParts(new Date());
  const monthDir = await (await root.getDirectoryHandle(year, { create: true }))
    .getDirectoryHandle(month, { create: true });

  // Never overwrite another contract's copy that shares the deceased's name.
  let name = `${base}.pdf`;
  if (await exists(monthDir, name) && contract.contract_number) {
    name = `${base} (${safeFileName(contract.contract_number)}).pdf`;
  }
  for (let n = 2; await exists(monthDir, name); n++) name = `${base} (${n}).pdf`;

  const writable = await (await monthDir.getFileHandle(name, { create: true })).createWritable();
  await writable.write(res.data);
  await writable.close();
  return `${ROOT_NAME}/${year}/${month}/${name}`;
}
