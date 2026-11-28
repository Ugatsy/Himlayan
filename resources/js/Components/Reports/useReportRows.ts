import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

export interface ReportMeta {
  current_page: number;
  per_page: number;
  total: number;
  last_page: number;
}

interface ReportResponse<Row, Summary> {
  success?: boolean;
  data?: Row[];
  meta?: ReportMeta;
  summary?: Summary;
}

const EMPTY_META: ReportMeta = { current_page: 1, per_page: 25, total: 0, last_page: 1 };

/**
 * One paginated, server-filtered report fetch. `params` identity drives the
 * refetch — callers memoize it on [filters, page, deferredSearch] — and the
 * request-sequence guard drops out-of-order responses when the user types or
 * pages faster than the API answers. `Extra` captures additional top-level
 * response fields (e.g. the occupancy report's `sections[]` dropdown list).
 */
export function useReportRows<Row, Summary, Extra extends object = Record<string, never>>(
  url: string,
  params: Record<string, string | number>,
): {
  rows: Row[];
  meta: ReportMeta;
  summary: Summary | null;
  loading: boolean;
  loadFailed: boolean;
  extra: (ReportResponse<Row, Summary> & Extra) | null;
  reload: () => void;
  printAll: () => Promise<void>;
} {
  const [printData, setPrintData] = useState<ReportResponse<Row, Summary> | null>(null);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  const request = useMemo(() => ({ url, params, revision }), [url, params, revision]);
  const [result, setResult] = useState<{
    request: typeof request;
    body: (ReportResponse<Row, Summary> & Extra) | null;
  } | null>(null);
  const currentRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    currentRequest.current = controller;
    window.axios
      .get<ReportResponse<Row, Summary> & Extra>(request.url, { params: request.params, signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setResult({ request, body: data?.success && data.data && data.meta ? data : null });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          console.error(`Error loading ${request.url}:`, err);
          setResult({ request, body: null });
        }
      });
    return () => controller.abort();
  }, [request]);

  const current = result?.request === request ? result : null;
  const body = printData ?? current?.body;
  return {
    rows: body?.data ?? [],
    meta: body?.meta ?? EMPTY_META,
    summary: body?.summary ?? null,
    loading: !printData && current === null,
    loadFailed: current?.body === null,
    extra: current?.body ?? null,
    reload,
    printAll: () => printReport(url, params, setPrintData, currentRequest.current?.signal),
  };
}

/**
 * The full filtered set for CSV/Excel export — same filters as the preview,
 * no paging. Paid for only when the user actually exports.
 */
export async function fetchReportAll<Row>(
  url: string,
  params: Record<string, string | number>,
): Promise<Row[]> {
  return (await fetchFullReport<Row, never>(url, params)).data ?? [];
}

async function fetchFullReport<Row, Summary>(
  url: string,
  params: Record<string, string | number>,
  signal?: AbortSignal,
): Promise<ReportResponse<Row, Summary>> {
  const res = await window.axios.get<ReportResponse<Row, Summary>>(url, {
    params: { ...params, page: 1, per_page: 'all' },
    ...(signal ? { signal } : {}),
  });
  if (!res.data?.success || !res.data.meta || !res.data.data || res.data.meta.total !== res.data.data.length) {
    throw new Error('The full report could not be loaded.');
  }
  return res.data;
}

export async function printReport<Row, Summary>(
  url: string,
  params: Record<string, string | number>,
  show: (report: ReportResponse<Row, Summary> | null) => void,
  signal?: AbortSignal,
): Promise<void> {
  const full = await fetchFullReport<Row, Summary>(url, params, signal);
  if (signal?.aborted) return;
  await new Promise<void>((resolve, reject) => {
    const restore = () => {
      window.removeEventListener('afterprint', restore);
      show(null);
      resolve();
    };
    window.addEventListener('afterprint', restore);
    try {
      flushSync(() => show(full));
      window.print();
    } catch (error) {
      window.removeEventListener('afterprint', restore);
      show(null);
      reject(error);
    }
  });
}
