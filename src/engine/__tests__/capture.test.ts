import { runFitAnalysis } from '../diagnostics';
import { computeJointAngles } from '../kinematics';
import { describe, expect, it } from 'vitest';
import { parseColabPoseJson } from '../../services/colabPoseImport';
import { STARTER_GARAGE, STARTER_RIDER } from '../../services/defaults';
import { analyzeCapture, evaluatePedalCircleCalibration } from '../signalProcessing';
import { simulatePedalSequence } from '../simulator';

const bike = STARTER_GARAGE[1];
const frames = simulatePedalSequence(STARTER_RIDER, bike).map(({ timestampMs, landmarks }) => {
  for (const point of Object.values(landmarks)) {
    point.x = 720 + point.x / 2;
    point.y = 190 + point.y / 2;
  }
  return { timestampMs, landmarks };
});

describe('Captured pose analysis', () => {
  it('converts camera pixels to millimetres centered on the crank for the lab', () => {
    const result = analyzeCapture(frames, bike.crankLengthMm);
    const ys = result.frames.map((f) => f.landmarks.toe.y);
    expect(Math.min(...ys)).toBeCloseTo(-bike.crankLengthMm);
    expect(Math.max(...ys)).toBeCloseTo(bike.crankLengthMm);
    expect(result.summary.calibration.mmPerPx).toBeCloseTo(2, 1);
    expect(result.summary.calibration.cadenceRpm).toBe(90);
    expect(frames[0].landmarks.toe.x).toBe(720);
  });

  it('withholds a report when the camera is skewed', () => {
    const skewed = structuredClone(frames);
    for (const f of skewed) f.landmarks.toe.x *= 0.6;
    expect(() => analyzeCapture(skewed, bike.crankLengthMm)).toThrow(/Camera yaw skew/);
  });

  it('does not invent a revolution for a stationary recording', () => {
    const stationary = frames.map((f) => ({ ...f, landmarks: frames[0].landmarks }));
    expect(evaluatePedalCircleCalibration(stationary, 170, 60, 1).revolutionsDetected).toBe(0);
    expect(() => analyzeCapture(stationary, 170)).toThrow(/Calibration failed/);
  });

  it('rejects an apparently circular path when the toe was never tracked', () => {
    const hidden = structuredClone(frames);
    for (const f of hidden) f.landmarks.toe.confidence = 0;
    expect(() => analyzeCapture(hidden, 170)).toThrow(/No reliable detections for toe/);
  });

  it('requires the existing 80% core confidence threshold before scoring', () => {
    const hidden = structuredClone(frames);
    for (const f of hidden.slice(0, frames.length * 0.9)) f.landmarks.hip.confidence = 0;
    expect(() => analyzeCapture(hidden, 170)).toThrow(/Pose confidence dropped on 90%/);
  });

  it('rejects a clip with no usable core detections', () => {
    const hidden = structuredClone(frames);
    for (const f of hidden) f.landmarks.hip.confidence = 0;
    expect(() => analyzeCapture(hidden, 170)).toThrow(/Pose confidence/);
  });

  it('rejects incomplete landmark data and non-increasing Colab timestamps', () => {
    const json = (data: unknown) => JSON.stringify({ schema: 'velofit-colab-pose-v1', frames: data });
    const invalid = structuredClone(frames);
    for (const f of invalid) f.landmarks.hip.confidence = NaN;
    expect(() => parseColabPoseJson(json(invalid))).toThrow(/8-landmark/);
    expect(() => parseColabPoseJson(json(frames.slice().reverse()))).toThrow(/timestamps/);
  });
});

describe('Measurement provenance', () => {
  it('excludes partial strokes and measures TDC separately from the minimum', () => {
    // Frames 40..79 are the only full revolution in this window.
    const clip = simulatePedalSequence(STARTER_RIDER, bike).slice(15, 105);
    const { summary, frames: tracked } = analyzeCapture(clip, 170);
    expect(summary.cycleCount).toBe(1);
    const tdc = computeJointAngles(tracked[summary.tdcFrameIndex].landmarks);
    expect(summary.hipClosedTdcDeg).toBeCloseTo(tdc.hipAngleDeg, 1);
    expect(summary.tdcKneeFlexionDeg).toBeCloseTo(tdc.kneeFlexionDeg, 1);
    expect(summary.cycleMinHipDeg).toBeLessThan(summary.hipClosedTdcDeg);
    expect(() => analyzeCapture(clip.slice(0, 44), 170)).toThrow(/complete pedal stroke/);
  });

  it('does not bridge dropped timestamps or a long occlusion', () => {
    const clip = structuredClone(frames);
    for (const f of clip.slice(120, 145)) f.landmarks.knee.confidence = 0;
    expect(() => analyzeCapture(clip, 170)).toThrow(/Tracking gap/);
    clip.splice(120, 25);
    expect(() => analyzeCapture(clip, 170)).toThrow(/Interrupted timestamps/);
  });

  it('treats legacy pose data conservatively and excludes estimated pitch from scoring', () => {
    const data = { schema: 'velofit-colab-pose-v1', frames };
    const legacy = parseColabPoseJson(JSON.stringify(data));
    expect(legacy.footLandmarks).toBe('estimated');
    expect(parseColabPoseJson(JSON.stringify({ ...data, footLandmarks: 'measured' })).footLandmarks).toBe('measured');
    const { summary } = analyzeCapture(frames, 170, legacy.footLandmarks);
    const report = runFitAnalysis(STARTER_RIDER, bike, summary);
    expect(summary.calibration.warnings.join(' ')).toContain('Provisional');
    expect(report.metrics.some(m => m.id === 'foot_pitch_bdc')).toBe(false);
    expect(report.recommendations).toEqual([]);
    expect(runFitAnalysis(STARTER_RIDER, bike, { ...summary, footPitchBdcDeg: 85 }).overallScore)
      .toEqual(report.overallScore);
  });

  it('withholds personal adjustments until both sets of measurements are checked', () => {
    const { summary } = analyzeCapture(frames, 170);
    const rider = { ...STARTER_RIDER, measurementsConfirmed: true };
    expect(runFitAnalysis(rider, bike, summary, true).recommendations).toEqual([]);
    expect(runFitAnalysis(rider, { ...bike, measurementsConfirmed: true }, summary, true).needsConfirmation).toBe(false);
  });
});
