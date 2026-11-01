import { useCallback, useEffect, useRef, useState } from 'react';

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
  extra: (ReportResponse<Row, Summary> & Extra) | null;
  reload: () => void;
} {
  const [rows, setRows] = useState<Row[]>([]);
  const [meta, setMeta] = useState<ReportMeta>(EMPTY_META);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [extra, setExtra] = useState<(ReportResponse<Row, Summary> & Extra) | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    const mine = ++seq.current;
    setLoading(true);
    window.axios
      .get(url, { params })
      .then((res) => {
        if (mine !== seq.current) return;
        const body = (res.data ?? {}) as ReportResponse<Row, Summary> & Extra;
        if (body.success) {
          setRows(body.data ?? []);
          setMeta(body.meta ?? EMPTY_META);
          setSummary(body.summary ?? null);
          setExtra(body);
        }
      })
      .catch((err) => {
        if (mine !== seq.current) return;
        console.error(`Error loading ${url}:`, err);
      })
      .finally(() => {
        if (mine === seq.current) setLoading(false);
      });
  }, [url, params, revision]);

  return { rows, meta, summary, loading, extra, reload };
}

/**
 * The full filtered set for CSV/Excel export — same filters as the preview,
 * no paging. Paid for only when the user actually exports.
 */
export async function fetchReportAll<Row>(
  url: string,
  params: Record<string, string | number>,
): Promise<Row[]> {
  const res = await window.axios.get(url, { params: { ...params, page: 1, per_page: 'all' } });
  return res.data?.success ? ((res.data.data ?? []) as Row[]) : [];
}
