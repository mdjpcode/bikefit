/**
 * Screen Wake Lock helper so Samsung S21 screen stays awake during 3-6 hour Ironman trainer sessions.
 */

interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener?(event: string, cb: () => void): void;
}

let activeSentinel: WakeLockSentinelLike | null = null;

export function isWakeLockSupported(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

export async function acquireWakeLock(): Promise<boolean> {
  if (!isWakeLockSupported()) return false;
  try {
    const nav = navigator as unknown as {
      wakeLock: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
    };
    activeSentinel = await nav.wakeLock.request('screen');
    return true;
  } catch {
    return false;
  }
}

export async function releaseWakeLock(): Promise<void> {
  if (activeSentinel && !activeSentinel.released) {
    try {
      await activeSentinel.release();
    } catch {
      // ignore release errors
    }
  }
  activeSentinel = null;
}
