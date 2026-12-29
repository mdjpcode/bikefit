import { describe, expect, it } from 'vitest';
import {
  cleatShiftHeightCoupling,
  computeGravelTirePressurePsi,
  computeRecommendedSaddleWidthMm,
  computeSaddleHeightAdjustmentMm,
  crankLengthChangeEffects,
  hipToAnkleDistanceMm,
  pedalSwapSaddleOffsetMm,
  saddleForeAftHeightCoupling,
  stemFlipDelta,
} from '../kinematics';
import {
  evaluatePedalCircleCalibration,
  zeroLagButterworth4,
} from '../signalProcessing';
import { evaluateRegulatoryCompliance } from '../regulations';
import {
  runFitAnalysis,
  sanitizeWellnessCopy,
  verifyNoBannedClaims,
} from '../diagnostics';
import { buildDemoIronmanEnduranceSession } from '../../demo/endurance';
import { DEMO_SCENARIOS } from '../../demo/scenarios';
import { runSimulatedKinematics } from '../simulator';
import type { PoseFrame } from '../types';

describe('Layer 4: Exact Trigonometric Kinematics & Coupled Drift', () => {
  it('computes exact 100 mm ±6° stem flip delta on a 73° HTA frame (+20.0 mm stack, -6.1 mm reach)', () => {
    const flip = stemFlipDelta(100, -6, 73);
    expect(flip.from.reachMm).toBeCloseTo(98.16, 1);
    expect(flip.from.stackMm).toBeCloseTo(19.08, 1);
    expect(flip.to.reachMm).toBeCloseTo(92.05, 1);
    expect(flip.to.stackMm).toBeCloseTo(39.07, 1);
    expect(flip.deltaStackMm).toBeCloseTo(20.0, 1);
    expect(flip.deltaReachMm).toBeCloseTo(-6.1, 1);
  });

  it('computes seatpost fore-aft height coupling (+2.9 mm @ 73° and +2.0 mm @ 78° per 10 mm forward)', () => {
    const road = saddleForeAftHeightCoupling(10, 740, 73);
    expect(road.linearApproxChangeMm).toBeCloseTo(-2.92, 1);
    expect(road.compensatingRaiseMm).toBeCloseTo(2.9, 1);

    const tt = saddleForeAftHeightCoupling(10, 740, 78);
    expect(tt.linearApproxChangeMm).toBeCloseTo(-2.08, 1);
    expect(tt.compensatingRaiseMm).toBeCloseTo(2.0, 1);
  });

  it('computes cleat rearward shift ankle drop (1.74 / 2.59 / 3.42 mm per 10 mm at 10°/15°/20°)', () => {
    expect(cleatShiftHeightCoupling(10, 10).ankleDropMm).toBeCloseTo(1.74, 2);
    expect(cleatShiftHeightCoupling(10, 15).ankleDropMm).toBeCloseTo(2.59, 2);
    expect(cleatShiftHeightCoupling(10, 20).ankleDropMm).toBeCloseTo(3.42, 2);
  });

  it('computes crank shortening 172.5 -> 165 mm effects (+7.5 mm saddle, +15.0 mm TDC, +4.5% gearing)', () => {
    const fx = crankLengthChangeEffects(172.5, 165);
    expect(fx.saddleRaiseRequiredMm).toBeCloseTo(7.5, 2);
    expect(fx.tdcVerticalClearanceGainMm).toBeCloseTo(15.0, 2);
    expect(fx.gearingPercentHarder).toBeCloseTo(4.54, 1);
    expect(fx.matchedCadenceFrom90Rpm).toBeCloseTo(94.1, 1);
  });

  it('computes nonlinear law-of-cosines saddle height adjustment and clamps step to 3-5 mm', () => {
    const r35 = hipToAnkleDistanceMm(430, 410, 35);
    const r45 = hipToAnkleDistanceMm(430, 410, 45);
    expect(r35).toBeGreaterThan(r45);

    const adj = computeSaddleHeightAdjustmentMm(430, 410, 46, 36);
    expect(adj.exactTotalDeltaMm).toBeGreaterThan(15);
    expect(adj.clampedStepMm).toBe(5);
    expect(adj.requiresMultipleIterations).toBe(true);
  });

  it('computes SQlab sit-bone usable saddle width and pedal stack offsets accurately', () => {
    expect(computeRecommendedSaddleWidthMm(120, 'ttt').minUsableWidthMm).toBe(120);
    expect(computeRecommendedSaddleWidthMm(120, 'road_race').minUsableWidthMm).toBe(130);
    expect(computeRecommendedSaddleWidthMm(120, 'road_endurance').minUsableWidthMm).toBe(140);
    expect(computeRecommendedSaddleWidthMm(120, 'gravel_commuter').minUsableWidthMm).toBe(150);

    // Switching Speedplay 4-bolt (8.5 mm) to Favero Assioma Duo (16.8 mm) = +8.3 mm saddle raise
    expect(pedalSwapSaddleOffsetMm('speedplay_4bolt', 'favero_assioma_duo')).toBeCloseTo(8.3, 1);

    const psi = computeGravelTirePressurePsi(75, 0, 40, true);
    expect(psi.frontPsi).toBeGreaterThanOrEqual(30);
    expect(psi.frontPsi).toBeLessThanOrEqual(38);
    expect(psi.rearPsi).toBeGreaterThan(psi.frontPsi);
  });
});

describe('Layer 1: Butterworth Filter & Pedal-Circle Yaw-Skew Validation', () => {
  it('smooths high-frequency marker jitter without shifting low-frequency phase', () => {
    const fps = 60;
    const clean: number[] = [];
    const noisy: number[] = [];
    for (let i = 0; i < 180; i++) {
      const t = i / fps;
      const base = Math.sin(2 * Math.PI * 1.5 * t) * 170; // 90 rpm = 1.5 Hz
      const noise = Math.sin(2 * Math.PI * 22 * t) * 18; // 22 Hz jitter
      clean.push(base);
      noisy.push(base + noise);
    }
    const filtered = zeroLagButterworth4(noisy, fps, 6);
    // Measure middle-window RMSE vs clean
    let errRaw = 0;
    let errFilt = 0;
    for (let i = 40; i < 140; i++) {
      errRaw += (noisy[i] - clean[i]) ** 2;
      errFilt += (filtered[i] - clean[i]) ** 2;
    }
    expect(Math.sqrt(errFilt / 100)).toBeLessThan(Math.sqrt(errRaw / 100) * 0.25);
  });

  it('rejects severely yaw-skewed camera clips when pedal aspect ratio < 0.965', () => {
    const skewedFrames: PoseFrame[] = [];
    const cos20 = Math.cos((20 * Math.PI) / 180); // ~0.94 -> 20° yaw
    for (let i = 0; i < 120; i++) {
      const angle = (i / 40) * 2 * Math.PI;
      const toe = { x: 170 * Math.sin(angle) * cos20, y: 170 * Math.cos(angle), confidence: 0.95 };
      const pt = { x: 0, y: 0, confidence: 0.95 };
      skewedFrames.push({
        timestampMs: Math.round((i / 60) * 1000),
        landmarks: { toe, heel: pt, ankle: pt, knee: pt, hip: pt, shoulder: pt, elbow: pt, wrist: pt },
      });
    }
    const cal = evaluatePedalCircleCalibration(skewedFrames, 170, 60, 1);
    expect(cal.yawStatus).toBe('reject');
    expect(cal.valid).toBe(false);
    expect(cal.estimatedYawDeg).toBeGreaterThan(15);
  });
});

describe('Layers 2-5: Demo Scenarios, 2026 Regulations & SaMD Claims Filter', () => {
  it('runs all 4 discipline demo scenarios cleanly and passes zero banned clinical claims', () => {
    for (const scenario of DEMO_SCENARIOS) {
      const { summary } = runSimulatedKinematics(scenario.rider, scenario.bike);
      const report = runFitAnalysis(scenario.rider, scenario.bike, summary);

      expect(report.overallScore).toBeGreaterThanOrEqual(15);
      expect(report.overallScore).toBeLessThanOrEqual(100);
      expect(report.claimsFilterPassed).toBe(true);
      expect(verifyNoBannedClaims(report)).toBe(true);
      expect(report.recommendations.length).toBeGreaterThan(0);
      expect(report.adaptationPlan.length).toBe(4);
    }
  });

  it('distinguishes dialed TTT benchmark from compensated high-saddle TTT scenario', () => {
    const bad = DEMO_SCENARIOS.find((s) => s.id === 'ttt_compensated_high')!;
    const good = DEMO_SCENARIOS.find((s) => s.id === 'ttt_dialed_aero')!;

    const badRep = runFitAnalysis(bad.rider, bad.bike, runSimulatedKinematics(bad.rider, bad.bike).summary);
    const goodRep = runFitAnalysis(good.rider, good.bike, runSimulatedKinematics(good.rider, good.bike).summary);

    expect(goodRep.overallScore).toBeGreaterThan(badRep.overallScore);
    expect(goodRep.overallScore).toBeGreaterThanOrEqual(85);
    expect(badRep.findings.some((f) => f.id === 'compensated_high_saddle' || f.id === 'saddle_too_high')).toBe(true);
  });

  it('flags UCI 2026 Mass-Start Road violations (narrow hoods <280 mm & lever tilt >10°)', () => {
    const road = DEMO_SCENARIOS.find((s) => s.id === 'road_overreached')!;
    const reg = evaluateRegulatoryCompliance(road.bike);
    expect(reg.applicable).toBe(true);
    expect(reg.allPassed).toBe(false);
    expect(reg.items.find((i) => i.id === 'uci_road_hood_inner')?.passed).toBe(false);
    expect(reg.items.find((i) => i.id === 'uci_road_lever_tilt')?.passed).toBe(false);
  });

  it('pauses automated adjustments when a hard-stop escalation red flag is checked', () => {
    const base = DEMO_SCENARIOS[0];
    const flaggedRider = {
      ...base.rider,
      redFlags: { ...base.rider.redFlags, persistentPerinealNumbness: true },
    };
    const { summary } = runSimulatedKinematics(flaggedRider, base.bike);
    const rep = runFitAnalysis(flaggedRider, base.bike, summary);
    expect(rep.hardStopAlert.triggered).toBe(true);
    expect(rep.recommendations[0].id).toBe('hard_stop_pause');
  });

  it('sanitizes clinical/diagnostic wording cleanly', () => {
    const cleaned = sanitizeWellnessCopy(
      'This medical-grade tool can diagnose patellofemoral syndrome and cure ulnar neuropathy.'
    );
    expect(cleaned).not.toMatch(/diagnose/i);
    expect(cleaned).not.toMatch(/patellofemoral syndrome/i);
    expect(cleaned).not.toMatch(/ulnar neuropathy/i);
    expect(cleaned).not.toMatch(/medical-grade/i);
  });

  it('generates a valid 6-hour Ironman endurance telemetry summary with 30-minute checkpoints', () => {
    const session = buildDemoIronmanEnduranceSession();
    expect(session.samples.length).toBeGreaterThan(300);
    expect(session.hourlyBreakdown.length).toBe(6);
    expect(session.checkpointIntervalMinutes).toBe(30);
    expect(session.inPositionPercent).toBeGreaterThan(50);
    expect(session.sitUpCount).toBeGreaterThan(0);
    // 5h 42m = 11 scheduled 30-minute checkpoints (0:30..5:30) + optional sit-up drift bookmark
    const scheduled = session.checkpoints.filter((c) => c.trigger === 'scheduled_30m');
    expect(scheduled.length).toBe(11);
    expect(scheduled[0].label).toBe('0h 30m');
    expect(scheduled[1].label).toBe('1h 00m');
    const totalKb = session.checkpoints.reduce((sum, c) => sum + c.estimatedBytes, 0) / 1024;
    expect(totalKb).toBeLessThan(1024); // < 1 MB total for all 30-minute snapshots
  });

  it('parses a Colab ViTPose GPU pose export JSON and runs the full 5-layer analysis', async () => {
    const { parseColabPoseJson } = await import('../../services/colabPoseImport');
    const { processDynamicPoseSequence } = await import('../signalProcessing');
    const scenario = DEMO_SCENARIOS[1]; // TTT optimal
    const { frames } = runSimulatedKinematics(scenario.rider, scenario.bike);
    const mockColabJson = JSON.stringify({
      schema: 'velofit-colab-pose-v1',
      model: 'usyd-community/vitpose-plus-base',
      sourceClip: 's21_ttt_120fps.mp4',
      fps: 60,
      width: 1920,
      height: 1080,
      facing: 'right',
      processedAtIso: '2026-12-18T12:00:00Z',
      frames,
    });

    const parsed = parseColabPoseJson(mockColabJson);
    expect(parsed.frames.length).toBe(frames.length);
    const summary = processDynamicPoseSequence(parsed.frames, scenario.bike.crankLengthMm);
    const report = runFitAnalysis(scenario.rider, scenario.bike, summary);
    expect(report.overallScore).toBeGreaterThanOrEqual(85);
    expect(report.claimsFilterPassed).toBe(true);
  });
});
