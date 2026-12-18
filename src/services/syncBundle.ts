import type {
  BikeConfig,
  EnduranceSessionSummary,
  RiderProfile,
  SavedFitSession,
} from '../engine/types';
import { downloadBlobLocally } from './storage';

export interface VeloFitSyncBundle {
  schema: 'velofit-sync-v1';
  exportedAtIso: string;
  sourceDevice: string;
  rider: RiderProfile;
  bikes: BikeConfig[];
  fitSessions: SavedFitSession[];
  enduranceSessions: EnduranceSessionSummary[];
}

export function createSyncBundle(params: {
  rider: RiderProfile;
  bikes: BikeConfig[];
  fitSessions: SavedFitSession[];
  enduranceSessions: EnduranceSessionSummary[];
}): VeloFitSyncBundle {
  const isMobile =
    typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  return {
    schema: 'velofit-sync-v1',
    exportedAtIso: new Date().toISOString(),
    sourceDevice: isMobile ? 'Mobile (Samsung S21 / Phone)' : 'Desktop Browser',
    rider: params.rider,
    bikes: params.bikes,
    fitSessions: params.fitSessions,
    enduranceSessions: params.enduranceSessions.filter((s) => !s.isDemo),
  };
}

export function buildSyncBundleBlob(bundle: VeloFitSyncBundle): Blob {
  return new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
}

export function downloadSyncBundle(bundle: VeloFitSyncBundle): void {
  const dateStamp = new Date().toISOString().slice(0, 10);
  downloadBlobLocally(buildSyncBundleBlob(bundle), `velofit-sync-${dateStamp}.velofit.json`);
}

export async function parseSyncBundleText(rawText: string): Promise<VeloFitSyncBundle> {
  const parsed = JSON.parse(rawText) as Partial<VeloFitSyncBundle>;
  if (!parsed || parsed.schema !== 'velofit-sync-v1') {
    throw new Error('Unrecognized file format. Please select a .velofit.json sync bundle.');
  }
  return {
    schema: 'velofit-sync-v1',
    exportedAtIso: parsed.exportedAtIso || new Date().toISOString(),
    sourceDevice: parsed.sourceDevice || 'Imported Device',
    rider: parsed.rider as RiderProfile,
    bikes: Array.isArray(parsed.bikes) ? parsed.bikes : [],
    fitSessions: Array.isArray(parsed.fitSessions) ? parsed.fitSessions : [],
    enduranceSessions: Array.isArray(parsed.enduranceSessions) ? parsed.enduranceSessions : [],
  };
}
