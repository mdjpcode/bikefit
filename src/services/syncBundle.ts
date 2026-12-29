import { isDemoBike, isDemoRide, isDemoRider } from '../demo/legacy';
import { PEDAL_STACK_TABLE } from '../engine/kinematics';
import { STARTER_GARAGE, STARTER_RIDER } from './defaults';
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
  rider?: RiderProfile;
  bikes: BikeConfig[];
  fitSessions: SavedFitSession[];
  enduranceSessions: EnduranceSessionSummary[];
}

type SyncData = Pick<VeloFitSyncBundle, 'rider' | 'bikes' | 'fitSessions' | 'enduranceSessions'>;

function personalData(data: SyncData): SyncData {
  return {
    rider: data.rider && !isDemoRider(data.rider) ? data.rider : undefined,
    bikes: data.bikes.filter((bike) => !isDemoBike(bike)),
    // Video blobs stay on the source device. A receiving device keeps its own copy on ID conflicts.
    fitSessions: data.fitSessions.filter((s) => !s.isDemo).map((s) => ({ ...s, hasLocalVideo: false })),
    enduranceSessions: data.enduranceSessions.filter((s) => !isDemoRide(s)),
  };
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
    ...personalData(params),
  };
}

export function buildSyncBundleBlob(bundle: VeloFitSyncBundle): Blob {
  return new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
}

export function downloadSyncBundle(bundle: VeloFitSyncBundle): void {
  const dateStamp = new Date().toISOString().slice(0, 10);
  downloadBlobLocally(buildSyncBundleBlob(bundle), `velofit-sync-${dateStamp}.velofit.json`);
}

// Check required profile and bike fields before an import can replace working settings.
function hasFields(value: unknown, example: unknown): boolean {
  if (Array.isArray(example)) return Array.isArray(value);
  if (typeof example === 'number') return Number.isFinite(value);
  if (!example || typeof example !== 'object') return typeof value === typeof example;
  return !!value && typeof value === 'object' && Object.entries(example).every(([key, field]) =>
    hasFields((value as Record<string, unknown>)[key], field)
  );
}

function validBike(bike: BikeConfig): boolean {
  return hasFields(bike, STARTER_GARAGE[0]) && !!bike.id && bike.crankLengthMm > 0 &&
    ['ttt', 'road_race', 'road_endurance', 'gravel_commuter'].includes(bike.discipline) &&
    ['uci_cat1', 'uci_cat2', 'uci_cat3', 'uci_default', 'ironman_wt', 'uk_ctt'].includes(bike.tttRuleset) &&
    Object.hasOwn(PEDAL_STACK_TABLE, bike.pedalSystem);
}

export async function parseSyncBundleText(rawText: string): Promise<VeloFitSyncBundle> {
  const parsed = JSON.parse(rawText) as Partial<VeloFitSyncBundle>;
  if (!parsed || parsed.schema !== 'velofit-sync-v1') {
    throw new Error('Unrecognized file format. Please select a .velofit.json sync bundle.');
  }
  const { rider, bikes = [], fitSessions = [], enduranceSessions = [] } = parsed;
  if (
    (rider !== undefined && (!hasFields(rider, STARTER_RIDER) ||
      !rider.symptoms.every((s) => typeof s?.location === 'string' && Number.isFinite(s.severity)))) ||
    !Array.isArray(bikes) || !bikes.every(validBike) ||
    new Set(bikes.map((b) => b.id)).size !== bikes.length ||
    !Array.isArray(fitSessions) || !fitSessions.every((s) => typeof s?.id === 'string') ||
    !Array.isArray(enduranceSessions) || !enduranceSessions.every((s) => typeof s?.id === 'string')
  ) {
    throw new Error('Invalid rider, bike or session data in sync bundle.');
  }
  const data = personalData({ rider, bikes, fitSessions, enduranceSessions });
  if (
    !data.fitSessions.every((s) => typeof s.createdAtIso === 'string' && typeof s.title === 'string'
      && typeof s.discipline === 'string' && Number.isFinite(s.overallScore)
      && Number.isFinite(s.report?.kinematics?.bdcKneeFlexion3DAdjustedDeg)
      && Number.isFinite(s.report.kinematics.hipClosedTdcDeg)
      && Number.isFinite(s.report.kinematics.torsoAngleMeanDeg)) ||
    !data.enduranceSessions.every((s) => typeof s.startedAtIso === 'string' && typeof s.title === 'string'
      && Array.isArray(s.samples) && s.samples.every((sample) => Number.isFinite(sample?.torsoAngleDeg))
      && Array.isArray(s.checkpoints) && s.checkpoints.every((cp) => Number.isFinite(cp?.torsoAngleDeg))
      && Array.isArray(s.hourlyBreakdown) && s.hourlyBreakdown.every((row) => Number.isFinite(row?.hourIndex)))
  ) {
    throw new Error('Incomplete session in sync bundle.');
  }
  return {
    schema: 'velofit-sync-v1',
    exportedAtIso: typeof parsed.exportedAtIso === 'string' ? parsed.exportedAtIso : new Date().toISOString(),
    sourceDevice: typeof parsed.sourceDevice === 'string' ? parsed.sourceDevice : 'Imported Device',
    ...data,
  };
}
