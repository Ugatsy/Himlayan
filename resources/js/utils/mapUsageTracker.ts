/**
 * Record a completed public deceased-search action; failed writes never invent a count.
 * Pass `name` only when this call represents an actual locate (the visitor landed on a
 * grave) — the backend audits it as a public search, so it must never be sent for an
 * autocomplete-as-typed lookup that hasn't located anything yet.
 */
export const incrementMapUsageCount = async (name?: string): Promise<number | null> => {
    try {
        // A fresh client inherits CSRF defaults without the retry interceptor: one action, one write.
        const { data } = await window.axios.create().post('/api/stats/map-usage/increment', name ? { name } : undefined);
        if (data?.success && typeof data.count === 'number') {
            window.dispatchEvent(new CustomEvent('himlayan_map_usage_updated', { detail: data.count }));
            return data.count;
        }
    } catch {
        // Analytics must not prevent a visitor from locating a loved one.
    }
    return null;
};
