// Device-level controls only. Never persist messages, turn IDs or appeal references here.
export const OBJECTION_KEY = 'kadvora-review-objection';
export const ERASURE_PREFIX = 'kadvora-erasure-v1:';
export const REVIEW_PERIOD = 30 * 86_400_000;

export function isReviewStorageKey(key: string | null) {
  return key === null || key === OBJECTION_KEY || key.startsWith(ERASURE_PREFIX);
}

// Keep this small enough for the launcher, even when the visitor never opens chat.
export function purgeExpiredKeys() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key?.startsWith(ERASURE_PREFIX)) continue;
      let start: unknown;
      try {
        start = JSON.parse(localStorage.getItem(key) ?? 'null')?.archiveStartedAt;
      } catch {
        // Remove unreadable entries as well.
      }
      if (typeof start !== 'number' || start > Date.now() || start + REVIEW_PERIOD <= Date.now()) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Browsers can restrict access to persistent storage.
  }
}
