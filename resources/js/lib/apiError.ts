/**
 * Extract the most useful user-facing message from an API error.
 * Prefers: error → message → first validation error → fallback.
 * Never returns stack traces or internal exception details.
 */
export function getApiErrorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  const data = (err as { response?: { data?: unknown } })?.response?.data;

  if (data && typeof data === 'object') {
    const bag = data as Record<string, unknown>;

    if (typeof bag.error === 'string' && bag.error.trim()) {
      return bag.error;
    }
    if (typeof bag.message === 'string' && bag.message.trim()) {
      return bag.message;
    }
    if (bag.errors && typeof bag.errors === 'object') {
      const errors = bag.errors as Record<string, unknown>;
      for (const value of Object.values(errors)) {
        if (Array.isArray(value) && typeof value[0] === 'string' && value[0].trim()) {
          return value[0];
        }
        if (typeof value === 'string' && value.trim()) {
          return value;
        }
      }
    }
  }

  return fallback;
}
