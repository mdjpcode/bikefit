import type {
  BikeConfig,
  EnduranceCheckpointSnapshot,
  EnduranceSessionSummary,
  EnduranceTelemetrySample,
} from './types';

function formatCheckpointLabel(elapsedSec: number): string {
  const h = Math.floor(elapsedSec / 3600);
  const m = Math.floor((elapsedSec % 3600) / 60);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function extractScheduledCheckpoints(
  samples: EnduranceTelemetrySample[],
  intervalMinutes = 30
): EnduranceCheckpointSnapshot[] {
  if (samples.length === 0) return [];
  const intervalSec = Math.max(5, intervalMinutes) * 60;
  const checkpoints: EnduranceCheckpointSnapshot[] = [];

  // Scheduled checkpoints every 30 minutes (0h 30m, 1h 00m, 1h 30m, ...)
  const maxSec = samples[samples.length - 1].elapsedSec;
  for (let targetSec = intervalSec; targetSec <= maxSec; targetSec += intervalSec) {
    let closest = samples[0];
    let bestDiff = Math.abs(samples[0].elapsedSec - targetSec);
    for (const s of samples) {
      const diff = Math.abs(s.elapsedSec - targetSec);
      if (diff < bestDiff) {
        bestDiff = diff;
        closest = s;
      }
    }
    checkpoints.push({
      id: `cp_${targetSec}`,
      elapsedSec: closest.elapsedSec,
      label: formatCheckpointLabel(targetSec),
      trigger: 'scheduled_30m',
      torsoAngleDeg: closest.torsoAngleDeg,
      hipClosedDeg: closest.hipClosedDeg,
      elbowAngleDeg: closest.elbowAngleDeg,
      forearmPitchDeg: closest.forearmPitchDeg,
      headElevationOffsetMm: closest.headElevationOffsetMm,
      postureState: closest.postureState,
      estimatedBytes: 58_000, // ~58 KB compressed 640x360 annotated JPEG on S21
    });
  }

  // Also bookmark the worst late-ride base-bar sit-up / drift sample after Hour 2 if not already captured
  const lateSitUp = samples.find(
    (s) => s.elapsedSec >= 7200 && s.postureState === 'basebar_situp'
  );
  if (
    lateSitUp &&
    !checkpoints.some((c) => Math.abs(c.elapsedSec - lateSitUp.elapsedSec) < 300)
  ) {
    checkpoints.push({
      id: `cp_drift_${lateSitUp.elapsedSec}`,
      elapsedSec: lateSitUp.elapsedSec,
      label: `${formatCheckpointLabel(lateSitUp.elapsedSec)} (Sit-Up)`,
      trigger: 'drift_alert',
      torsoAngleDeg: lateSitUp.torsoAngleDeg,
      hipClosedDeg: lateSitUp.hipClosedDeg,
      elbowAngleDeg: lateSitUp.elbowAngleDeg,
      forearmPitchDeg: lateSitUp.forearmPitchDeg,
      headElevationOffsetMm: lateSitUp.headElevationOffsetMm,
      postureState: lateSitUp.postureState,
      estimatedBytes: 61_000,
    });
  }

  return checkpoints.sort((a, b) => a.elapsedSec - b.elapsedSec);
}

export function summarizeEnduranceSamples(params: {
  id: string;
  title: string;
  bikeId: string;
  discipline: BikeConfig['discipline'];
  startedAtIso: string;
  targetDurationMinutes: number;
  checkpointIntervalMinutes?: number;
  checkpoints?: EnduranceCheckpointSnapshot[];
  samples: EnduranceTelemetrySample[];
  notes: string;
  isDemo?: boolean;
}): EnduranceSessionSummary {
  const { samples } = params;
  const intervalMinutes = params.checkpointIntervalMinutes ?? 30;
  const total = Math.max(1, samples.length);
  const inOpt = samples.filter((s) => s.postureState === 'aero_optimal').length;
  const drifting = samples.filter((s) => s.postureState === 'aero_drifting').length;
  const sitUps = samples.filter((s) => s.postureState === 'basebar_situp').length;
  const standing = samples.filter((s) => s.postureState === 'out_of_saddle').length;

  // Readings represent the end of a sampling interval. Exactly 6h belongs
  // to hour 6. Count a sit-up only in the hour when it started.
  const hourOf = (seconds: number) => Math.max(1, Math.ceil(seconds / 3600));
  const starts = samples.filter((s, i) =>
    s.postureState === 'basebar_situp' && samples[i - 1]?.postureState !== 'basebar_situp'
  );
  const maxSec = samples.length ? samples[samples.length - 1].elapsedSec : 0;
  const numHours = hourOf(maxSec);
  const hourlyBreakdown = [];
  for (let h = 0; h < numHours; h++) {
    const slice = samples.filter(
      (s) => hourOf(s.elapsedSec) === h + 1
    );
    if (slice.length === 0) continue;
    const hOpt = slice.filter((s) => s.postureState === 'aero_optimal').length;
    const hTorso = slice.reduce((a, b) => a + b.torsoAngleDeg, 0) / slice.length;
    const hHip = slice.reduce((a, b) => a + b.hipClosedDeg, 0) / slice.length;
    hourlyBreakdown.push({
      hourIndex: h + 1,
      label: `Hour ${h + 1}`,
      inPositionPercent: Math.round((hOpt / slice.length) * 100),
      meanTorsoDeg: Number(hTorso.toFixed(1)),
      meanHipClosedDeg: Number(hHip.toFixed(1)),
      sitUpCount: starts.filter((s) => hourOf(s.elapsedSec) === h + 1).length,
    });
  }

  // Sitting up raises CdA from ~0.23 to ~0.33 m² (~65 W penalty at 36 km/h); drifting ~15 W
  const estimatedAeroPenaltyWattsAvg = Number(
    ((sitUps / total) * 65 + (drifting / total) * 15).toFixed(1)
  );

  const checkpoints = params.checkpoints ?? extractScheduledCheckpoints(samples, intervalMinutes);

  return {
    id: params.id,
    title: params.title,
    bikeId: params.bikeId,
    discipline: params.discipline,
    startedAtIso: params.startedAtIso,
    targetDurationMinutes: params.targetDurationMinutes,
    actualDurationSec: maxSec,
    checkpointIntervalMinutes: intervalMinutes,
    inPositionPercent: Number(((inOpt / total) * 100).toFixed(1)),
    driftingPercent: Number(((drifting / total) * 100).toFixed(1)),
    sitUpPercent: Number(((sitUps / total) * 100).toFixed(1)),
    outOfSaddlePercent: Number(((standing / total) * 100).toFixed(1)),
    sitUpCount: starts.length,
    estimatedAeroPenaltyWattsAvg,
    hourlyBreakdown,
    checkpoints,
    samples,
    notes: params.notes,
    isDemo: params.isDemo,
  };
}

// Keep both endpoints and retain full-resolution samples for summaries and exports.
export function chartSamples(samples: EnduranceTelemetrySample[]) {
  const limit = 740;
  if (samples.length <= limit) return samples;
  return Array.from({ length: limit }, (_, i) =>
    samples[Math.round(i * (samples.length - 1) / (limit - 1))]
  );
}
