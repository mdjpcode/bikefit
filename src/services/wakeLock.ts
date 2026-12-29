/**
 * Screen Wake Lock helper so Samsung S21 screen stays awake during 3-6 hour Ironman trainer sessions.
 */

interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener?(event: string, cb: () => void): void;
}

let activeSentinel: WakeLockSentinelLike | null = null;
let requestId = 0;

export function isWakeLockSupported(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

export async function acquireWakeLock(): Promise<boolean> {
  if (!isWakeLockSupported()) return false;
  try {
    const nav = navigator as unknown as {
      wakeLock: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
    };
    const id = ++requestId;
    const sentinel = await nav.wakeLock.request('screen');
    if (id !== requestId) {
      await sentinel.release();
      return false;
    }
    activeSentinel = sentinel;
    return true;
  } catch {
    return false;
  }
}

export async function releaseWakeLock(): Promise<void> {
  requestId++;
  const sentinel = activeSentinel;
  activeSentinel = null;
  if (sentinel && !sentinel.released) {
    try {
      await sentinel.release();
    } catch {
      // ignore release errors
    }
  }
}
