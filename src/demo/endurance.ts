import { summarizeEnduranceSamples } from '../engine/endurance';
import type { EnduranceSessionSummary, EnduranceTelemetrySample } from '../engine/types';

export const DEMO_RIDE_ID = 'demo_ironman_6h';
export const DEMO_RIDE_BIKE = { bikeId: 'bike_ttt_1', discipline: 'ttt' } as const;

export function simulateEnduranceSample(simMin: number, targetMinutes: number): EnduranceTelemetrySample {
  const progress = simMin / Math.max(60, targetMinutes);
  const isSitUp =
    (simMin % 48 >= 45 && simMin > 25) || (progress > 0.65 && simMin % 21 >= 18);
  const isStand = simMin % 39 === 0 && simMin > 0;
  const torso = isStand
    ? 37
    : isSitUp
      ? 30 + (Math.random() - 0.5) * 2
      : 15 + progress * 4.2 + (Math.random() - 0.5) * 1.1;
  const state: EnduranceTelemetrySample['postureState'] = isStand
    ? 'out_of_saddle'
    : isSitUp
      ? 'basebar_situp'
      : torso > 18.5
        ? 'aero_drifting'
        : 'aero_optimal';

  return {
    elapsedSec: simMin * 60,
    torsoAngleDeg: Number(torso.toFixed(1)),
    hipClosedDeg: Number((46 + progress * 2.5 + (isSitUp ? 11 : 0)).toFixed(1)),
    elbowAngleDeg: isSitUp ? 148 : 94,
    forearmPitchDeg: isSitUp ? -4 : 16,
    headElevationOffsetMm: isSitUp ? 92 : Math.round(5 + progress * 26),
    inTargetAeroPosition: state === 'aero_optimal',
    postureState: state,
    confidence: 0.95,
  };
}

/**
 * Build a realistic pre-loaded 6-Hour Ironman (140.6) indoor trainer telemetry session
 * (recorded telemetry-only, zero video bloat — ~360 1-minute downsampled points for charting).
 */
export function buildDemoIronmanEnduranceSession(): EnduranceSessionSummary {
  const totalMinutes = 342; // 5h 42m Ironman bike split prep
  const samples: EnduranceTelemetrySample[] = [];

  for (let m = 0; m <= totalMinutes; m++) {
    const progress = m / totalMinutes; // 0 -> 1
    const hour = Math.floor(m / 60);
    // Realistic fatigue drift: Hour 1-2 crisp aero, Hour 3-4 gradual head/torso rise, Hour 5-6 periodic sit-ups
    const isFuelingBreak = m % 45 >= 43 && m > 20;
    const isLateFatigueSitUp =
      (hour >= 3 && m % 29 >= 26) || (hour >= 4 && m % 19 >= 16);
    const isOutOfSaddleStretch = m % 35 === 34;

    let postureState: EnduranceTelemetrySample['postureState'] = 'aero_optimal';
    let torsoDeg = 15.2 + progress * 3.8 + Math.sin(m * 0.4) * 0.8;
    let hipClosedDeg = 46.5 + progress * 2.1 + Math.cos(m * 0.3) * 0.6;
    let elbowDeg = 94 + progress * 4;
    let forearmPitchDeg = 16.5 - progress * 1.5;
    let headOffsetMm = 4 + progress * 28;

    if (isOutOfSaddleStretch) {
      postureState = 'out_of_saddle';
      torsoDeg = 38;
      hipClosedDeg = 68;
      elbowDeg = 155;
      forearmPitchDeg = -10;
      headOffsetMm = 140;
    } else if (isFuelingBreak || isLateFatigueSitUp) {
      postureState = 'basebar_situp';
      torsoDeg = 31 + Math.sin(m) * 2;
      hipClosedDeg = 58;
      elbowDeg = 148;
      forearmPitchDeg = -5;
      headOffsetMm = 95;
    } else if (progress > 0.62 && torsoDeg > 18.2) {
      postureState = 'aero_drifting';
    }

    samples.push({
      elapsedSec: m * 60,
      torsoAngleDeg: Number(torsoDeg.toFixed(1)),
      hipClosedDeg: Number(hipClosedDeg.toFixed(1)),
      elbowAngleDeg: Number(elbowDeg.toFixed(1)),
      forearmPitchDeg: Number(forearmPitchDeg.toFixed(1)),
      headElevationOffsetMm: Math.round(headOffsetMm),
      inTargetAeroPosition: postureState === 'aero_optimal',
      postureState,
      confidence: 0.94,
    });
  }

  return summarizeEnduranceSamples({
    id: DEMO_RIDE_ID,
    title: 'Demo · Ironman 140.6 (5h 42m)',
    ...DEMO_RIDE_BIKE,
    startedAtIso: new Date(Date.now() - 1000 * 60 * 60 * 18).toISOString(),
    targetDurationMinutes: 360,
    samples,
    notes:
      'Simulated endurance ride. Shows progressive cervical/torso drift after Hour 4 and base-bar sit-up aerodynamic penalty.',
    isDemo: true,
  });
}
