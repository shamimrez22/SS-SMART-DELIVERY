import { idbGet, idbSet } from './scaledStore';

const QUEUE_IDB_KEY = 'bt-cloud-sync-queue-v1';
const RETRY_INTERVAL_MS = 3 * 60 * 1000; // Gentle 3-min check ONLY while pending items exist

export type CloudSyncOp =
  | 'product:save'
  | 'product:delete'
  | 'landing:save'
  | 'landing:delete'
  | 'settings:save'
  | 'storeMeta:save'
  | 'category:save'
  | 'category:delete'
  | 'coupon:save'
  | 'coupon:delete'
  | 'heroSlide:save'
  | 'heroSlide:delete'
  | 'order:create'
  | 'order:update'
  | 'order:delete'
  | 'paymentMessage:create'
  | 'paymentMessage:status'
  | 'paymentMessage:delete';

export interface CloudSyncQueueItem {
  key: string;
  op: CloudSyncOp;
  payload: unknown;
  requiresAdmin: boolean;
  queuedAt: number;
}

export type CloudSyncResult = 'ok' | 'retry' | 'skip-auth';

type QueueExecutor = (item: CloudSyncQueueItem) => Promise<CloudSyncResult>;

let executor: QueueExecutor | null = null;
let isAdminReady: () => boolean = () => false;
let memoryQueue: CloudSyncQueueItem[] | null = null;
let loadPromise: Promise<CloudSyncQueueItem[]> | null = null;
let flushing = false;
let retryTimer: number | null = null;
let listenersAttached = false;

export function isQueueableCloudError(error: unknown): boolean {
  const raw =
    error instanceof Error
      ? `${error.name} ${error.message} ${String((error as { code?: unknown }).code || '')}`
      : String(error || '');
  return /resource[-_ ]exhausted|quota|too many requests|429|503|unavailable|deadline[-_ ]exceeded|aborted|offline|network|failed to fetch|internal|unknown/i.test(
    raw
  );
}

async function loadQueue(): Promise<CloudSyncQueueItem[]> {
  if (memoryQueue) return memoryQueue;
  if (!loadPromise) {
    loadPromise = idbGet<CloudSyncQueueItem[]>(QUEUE_IDB_KEY)
      .then((stored) => {
        memoryQueue = Array.isArray(stored) ? stored : [];
        return memoryQueue;
      })
      .catch(() => {
        memoryQueue = [];
        return memoryQueue;
      })
      .finally(() => {
        loadPromise = null;
      });
  }
  return loadPromise;
}

async function persistQueue(items: CloudSyncQueueItem[]): Promise<void> {
  memoryQueue = items;
  try {
    await idbSet(QUEUE_IDB_KEY, items);
  } catch {
    // Keep in memory for this session even if IndexedDB is blocked
  }
  updateRetryTimer(items.length > 0);
}

function updateRetryTimer(hasPending: boolean): void {
  if (typeof window === 'undefined') return;
  if (hasPending && retryTimer === null) {
    retryTimer = window.setInterval(() => {
      void flushCloudSyncQueue();
    }, RETRY_INTERVAL_MS);
  } else if (!hasPending && retryTimer !== null) {
    window.clearInterval(retryTimer);
    retryTimer = null;
  }
}

function attachGlobalListeners(): void {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;

  const triggerFlush = () => {
    void flushCloudSyncQueue();
  };

  window.addEventListener('online', triggerFlush);
  window.addEventListener('focus', triggerFlush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') triggerFlush();
  });

  // On page boot, silently check if any unsynced writes remain from a previous session
  window.setTimeout(() => {
    void loadQueue().then((q) => {
      if (q.length > 0) {
        updateRetryTimer(true);
        void flushCloudSyncQueue();
      }
    });
  }, 4000);
}

export function registerCloudSyncExecutor(fn: QueueExecutor): void {
  executor = fn;
  attachGlobalListeners();
}

export function registerAdminReadyCheck(fn: () => boolean): void {
  isAdminReady = fn;
}

export function scheduleCloudSyncFlush(delayMs = 1500): void {
  if (typeof window === 'undefined') return;
  window.setTimeout(() => {
    void flushCloudSyncQueue();
  }, delayMs);
}

export async function enqueueCloudSyncItem(
  item: Omit<CloudSyncQueueItem, 'queuedAt'>
): Promise<void> {
  attachGlobalListeners();
  const current = [...(await loadQueue())];
  const existingIdx = current.findIndex((entry) => entry.key === item.key);
  const nextEntry: CloudSyncQueueItem = {
    ...item,
    queuedAt: Date.now(),
  };

  if (existingIdx >= 0) {
    if (
      item.op === 'storeMeta:save' &&
      current[existingIdx].op === 'storeMeta:save' &&
      current[existingIdx].payload &&
      typeof current[existingIdx].payload === 'object' &&
      item.payload &&
      typeof item.payload === 'object'
    ) {
      nextEntry.payload = {
        ...(current[existingIdx].payload as Record<string, unknown>),
        ...(item.payload as Record<string, unknown>),
      };
    }
    current[existingIdx] = nextEntry;
  } else {
    current.push(nextEntry);
    // Keep queue bounded so storage stays healthy
    if (current.length > 300) {
      current.splice(0, current.length - 300);
    }
  }

  await persistQueue(current);
}

export async function flushCloudSyncQueue(): Promise<void> {
  if (flushing || !executor) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const current = await loadQueue();
  if (current.length === 0) {
    updateRetryTimer(false);
    return;
  }

  flushing = true;
  try {
    const remaining: CloudSyncQueueItem[] = [];
    let quotaHit = false;
    const adminActive = isAdminReady();

    for (let i = 0; i < current.length; i += 1) {
      const item = current[i];
      if (quotaHit) {
        remaining.push(item);
        continue;
      }
      if (item.requiresAdmin && !adminActive) {
        remaining.push(item);
        continue;
      }
      try {
        const result = await executor(item);
        if (result === 'retry') {
          quotaHit = true;
          remaining.push(item);
        } else if (result === 'skip-auth') {
          remaining.push(item);
        }
        // 'ok' -> dropped from queue (synced live to Firestore!)
      } catch {
        quotaHit = true;
        remaining.push(item);
      }
    }

    // Re-read in case new items were enqueued while flushing
    const latest = memoryQueue || current;
    const queuedKeysNow = new Set(latest.map((x) => x.key));
    const newlyAdded = latest.filter((x) => {
      const old = current.find((c) => c.key === x.key);
      return !old || x.queuedAt > old.queuedAt;
    });

    const finalMap = new Map<string, CloudSyncQueueItem>();
    for (const item of remaining) {
      if (queuedKeysNow.has(item.key)) {
        finalMap.set(item.key, item);
      }
    }
    for (const item of newlyAdded) {
      finalMap.set(item.key, item);
    }

    await persistQueue(Array.from(finalMap.values()));
  } finally {
    flushing = false;
  }
}
