/** Record a completed public deceased-search action; failed writes never invent a count. */
export const incrementMapUsageCount = async (): Promise<number | null> => {
    try {
        // A fresh client inherits CSRF defaults without the retry interceptor: one action, one write.
        const { data } = await window.axios.create().post('/api/stats/map-usage/increment');
        if (data?.success && typeof data.count === 'number') {
            window.dispatchEvent(new CustomEvent('himlayan_map_usage_updated', { detail: data.count }));
            return data.count;
        }
    } catch {
        // Analytics must not prevent a visitor from locating a loved one.
    }
    return null;
};
