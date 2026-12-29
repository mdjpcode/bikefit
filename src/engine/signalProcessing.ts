import { computeJointAngles, clamp } from './kinematics';
import type {
  CalibrationQuality,
  DynamicKinematicsSummary,
  LandmarkName,
  PoseFrame,
  PoseFrameLandmarks,
} from './types';

const MIN_CORE_FRAME_RATIO = 0.8;

const ALL_LANDMARKS: LandmarkName[] = [
  'toe',
  'heel',
  'ankle',
  'knee',
  'hip',
  'shoulder',
  'elbow',
  'wrist',
];

/**
 * 2nd-order Butterworth low-pass biquad coefficients at cutoffHz and sampleRateHz.
 */
function butterworth2Coeffs(cutoffHz: number, sampleRateHz: number) {
  const safeCutoff = Math.min(cutoffHz, sampleRateHz * 0.42);
  const ita = 1 / Math.tan((Math.PI * safeCutoff) / sampleRateHz);
  const q = Math.SQRT2;
  const b0 = 1 / (1 + q * ita + ita * ita);
  const b1 = 2 * b0;
  const b2 = b0;
  const a1 = 2 * (ita * ita - 1) * b0;
  const a2 = -(1 - q * ita + ita * ita) * b0;
  return { b0, b1, b2, a1, a2 };
}

function runBiquadPass(
  signal: number[],
  c: { b0: number; b1: number; b2: number; a1: number; a2: number }
): number[] {
  const n = signal.length;
  if (n < 3) return [...signal];
  const out = new Array<number>(n);
  // Seed initial state with edge value to prevent startup transients
  let x1 = signal[0];
  let x2 = signal[0];
  let y1 = signal[0];
  let y2 = signal[0];
  for (let i = 0; i < n; i++) {
    const x0 = signal[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 + c.a1 * y1 + c.a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/**
 * 4th-order zero-lag Butterworth low-pass filter (forward + backward 2nd-order biquad cascade).
 * Cutoff defaults to 6 Hz per cycling biomechanics residual analysis (4-10 Hz).
 */
export function zeroLagButterworth4(
  signal: number[],
  sampleRateHz: number,
  cutoffHz = 6
): number[] {
  if (signal.length < 6 || sampleRateHz <= 0) return [...signal];
  // Pad both ends by reflection to minimize edge artifacts
  const pad = Math.min(12, signal.length - 1);
  const padded: number[] = [];
  for (let i = pad; i > 0; i--) {
    padded.push(2 * signal[0] - signal[i]);
  }
  for (let i = 0; i < signal.length; i++) {
    padded.push(signal[i]);
  }
  for (let i = 1; i <= pad; i++) {
    padded.push(2 * signal[signal.length - 1] - signal[signal.length - 1 - i]);
  }

  const coeffs = butterworth2Coeffs(cutoffHz, sampleRateHz);
  const forward = runBiquadPass(padded, coeffs);
  const reversed = forward.slice().reverse();
  const backward = runBiquadPass(reversed, coeffs).reverse();

  return backward.slice(pad, pad + signal.length);
}

/**
 * Filter raw PoseFrame series:
 * 1. Gate out low-confidence (< minConfidence) detections and interpolate short gaps.
 * 2. Smooth each landmark X and Y series with 4th-order zero-lag 6 Hz Butterworth.
 */
export function filterPoseSequence(
  frames: PoseFrame[],
  minConfidence = 0.35,
  cutoffHz = 6
): { filtered: PoseFrame[]; validFrameRatio: number; sampleRateHz: number } {
  if (frames.length === 0) {
    return { filtered: [], validFrameRatio: 0, sampleRateHz: 60 };
  }

  // Estimate sample rate from timestamps
  let sampleRateHz = 60;
  if (frames.length > 1) {
    const dtMs =
      (frames[frames.length - 1].timestampMs - frames[0].timestampMs) /
      (frames.length - 1);
    if (dtMs > 0) {
      sampleRateHz = 1000 / dtMs;
    }
  }

  let validFrames = 0;
  const xs: Record<LandmarkName, number[]> = {} as Record<LandmarkName, number[]>;
  const ys: Record<LandmarkName, number[]> = {} as Record<LandmarkName, number[]>;
  const confs: Record<LandmarkName, number[]> = {} as Record<LandmarkName, number[]>;

  for (const name of ALL_LANDMARKS) {
    xs[name] = new Array(frames.length);
    ys[name] = new Array(frames.length);
    confs[name] = new Array(frames.length);
  }

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const coreMin = Math.min(
      f.landmarks.hip.confidence,
      f.landmarks.knee.confidence,
      f.landmarks.ankle.confidence,
      f.landmarks.shoulder.confidence
    );
    if (coreMin >= minConfidence) validFrames++;
    for (const name of ALL_LANDMARKS) {
      const p = f.landmarks[name];
      xs[name][i] = p.x;
      ys[name][i] = p.y;
      confs[name][i] = p.confidence;
    }
  }

  // Reject discontinuous clips before filtering can smooth over lost tracking.
  const maxGapMs = 250;
  for (let i = 1; i < frames.length; i++) {
    const dt = frames[i].timestampMs - frames[i - 1].timestampMs;
    if (!(dt > 0 && dt <= maxGapMs)) throw new Error('Calibration failed. Interrupted timestamps.');
  }
  for (const name of ALL_LANDMARKS) {
    let last = 0;
    for (let i = 0; i < frames.length; i++) {
      if (frames[i].timestampMs - frames[last].timestampMs > maxGapMs) {
        const reason = !confs[name].some(c => c >= minConfidence)
          ? 'No reliable detections for ' + name : 'Tracking gap longer than 250 ms for ' + name;
        throw new Error(`Calibration failed. ${reason}. Pose confidence dropped on ${Math.round(100 * (1 - validFrames / frames.length))}% of frames.`);
      }
      if (confs[name][i] >= minConfidence) last = i;
    }
  }

  // Interpolate low-confidence points linearly before filtering
  for (const name of ALL_LANDMARKS) {
    const xArr = xs[name];
    const yArr = ys[name];
    const cArr = confs[name];
    let lastValid = -1;
    for (let i = 0; i < frames.length; i++) {
      if (cArr[i] >= minConfidence) {
        if (lastValid >= 0 && i - lastValid > 1) {
          for (let j = lastValid + 1; j < i; j++) {
            const t = (frames[j].timestampMs - frames[lastValid].timestampMs) /
              (frames[i].timestampMs - frames[lastValid].timestampMs);
            xArr[j] = xArr[lastValid] + t * (xArr[i] - xArr[lastValid]);
            yArr[j] = yArr[lastValid] + t * (yArr[i] - yArr[lastValid]);
          }
        } else if (lastValid === -1 && i > 0) {
          for (let j = 0; j < i; j++) {
            xArr[j] = xArr[i];
            yArr[j] = yArr[i];
          }
        }
        lastValid = i;
      }
    }
    if (lastValid >= 0 && lastValid < frames.length - 1) {
      for (let j = lastValid + 1; j < frames.length; j++) {
        xArr[j] = xArr[lastValid];
        yArr[j] = yArr[lastValid];
      }
    }

    xs[name] = zeroLagButterworth4(xArr, sampleRateHz, cutoffHz);
    ys[name] = zeroLagButterworth4(yArr, sampleRateHz, cutoffHz);
  }

  const filtered: PoseFrame[] = frames.map((f, i) => {
    const lm = {} as PoseFrameLandmarks;
    for (const name of ALL_LANDMARKS) {
      lm[name] = {
        x: xs[name][i],
        y: ys[name][i],
        confidence: confs[name][i],
      };
    }
    return {
      timestampMs: f.timestampMs,
      crankAngleDeg: f.crankAngleDeg,
      landmarks: lm,
    };
  });

  return {
    filtered,
    validFrameRatio: validFrames / frames.length,
    sampleRateHz,
  };
}

/**
 * Evaluate pedal-circle eccentricity (yaw skew check) and crank-length mm/px calibration.
 * Viewed squarely at 90 deg, 5th-metatarsal trajectory traces a circle of aspect ratio ~1.0.
 * Yaw angle psi compresses horizontal radius by cos(psi); reject if aspect ratio < 0.965 (warn < 0.985).
 */
export function evaluatePedalCircleCalibration(
  frames: PoseFrame[],
  crankLengthMm: number,
  sampleRateHz: number,
  validFrameRatio: number
): CalibrationQuality {
  const warnings: string[] = [];
  if (frames.length < 10) {
    return {
      valid: false,
      fps: sampleRateHz,
      fpsStatus: sampleRateHz >= 60 ? 'optimal' : 'low',
      pedalCircleAspectRatio: 0,
      estimatedYawDeg: 90,
      yawStatus: 'reject',
      mmPerPx: 1,
      crankRadiusPx: 0,
      validFrameRatio,
      revolutionsDetected: 0,
      cadenceRpm: 0,
      warnings: ['Insufficient frames captured. Record at least 10–15 seconds of steady pedaling.'],
    };
  }

  const missing = ALL_LANDMARKS.filter((name) =>
    !frames.some((frame) => frame.landmarks[name].confidence >= 0.35)
  );
  if (missing.length) {
    warnings.push(`No reliable detections for ${missing.join(', ')}. Check the full rider is visible.`);
  }
  const toeXs = frames.map((f) => f.landmarks.toe.x);
  const toeYs = frames.map((f) => f.landmarks.toe.y);

  const minX = Math.min(...toeXs);
  const maxX = Math.max(...toeXs);
  const minY = Math.min(...toeYs);
  const maxY = Math.max(...toeYs);

  const rx = (maxX - minX) / 2;
  const ry = (maxY - minY) / 2;
  const aspectRatio = ry > 1e-6 ? rx / ry : 0;
  // Estimate yaw from horizontal foreshortening cos(psi) = rx/ry (capped <= 1)
  const clampedRatio = clamp(aspectRatio <= 1 ? aspectRatio : 1 / aspectRatio, 0, 1);
  const estimatedYawDeg = Math.acos(clampedRatio) * (180 / Math.PI);

  let yawStatus: 'pass' | 'warning' | 'reject' = 'pass';
  if (clampedRatio < 0.965) {
    yawStatus = 'reject';
    warnings.push(
      `Camera yaw skew detected (~${estimatedYawDeg.toFixed(1)}° off perpendicular; pedal aspect ratio ${aspectRatio.toFixed(3)}). Re-square your tripod to 90° before trusting horizontal reach or setback measurements.`
    );
  } else if (clampedRatio < 0.985) {
    yawStatus = 'warning';
    warnings.push(
      `Minor camera angle skew (~${estimatedYawDeg.toFixed(1)}°; aspect ratio ${aspectRatio.toFixed(3)}). Square tripod slightly closer to 90° for optimal precision.`
    );
  }

  let fpsStatus: 'optimal' | 'acceptable' | 'low' = 'optimal';
  if (sampleRateHz < 45) {
    fpsStatus = 'low';
    warnings.push(
      `Frame rate is ${Math.round(sampleRateHz)} fps (below 60 fps). At 90 rpm, 30 fps advances 18° per frame—switch Samsung S21 camera to 1080p 60 fps or 120 fps.`
    );
  } else if (sampleRateHz < 58) {
    fpsStatus = 'acceptable';
  }

  if (validFrameRatio < MIN_CORE_FRAME_RATIO) {
    warnings.push(
      `Pose confidence dropped on ${Math.round((1 - validFrameRatio) * 100)}% of frames. Ensure front-lit illumination and fitted cycling kit (avoid loose jackets obscuring hip/knee).`
    );
  }

  // Estimate revolutions & cadence via upward zero-crossings of toe Y around pedal center
  const centerY = (minY + maxY) / 2;
  let crossings = 0;
  for (let i = 1; i < frames.length; i++) {
    const prev = toeYs[i - 1] - centerY;
    const curr = toeYs[i] - centerY;
    if (prev < 0 && curr >= 0) {
      crossings++;
    }
  }
  const durationSec =
    (frames[frames.length - 1].timestampMs - frames[0].timestampMs) / 1000;
  const revolutionsDetected = crossings;
  const cadenceRpm =
    durationSec > 0.5 ? Math.round((revolutionsDetected / durationSec) * 60) : 0;

  // Calibrate pixels-to-millimeters using crank length vs vertical pedal radius (co-planar with near-side leg)
  const mmPerPx = ry > 1e-6 ? crankLengthMm / ry : 1;

  return {
    valid: yawStatus !== 'reject' && ry > 1e-3 && crossings > 0 &&
      validFrameRatio >= MIN_CORE_FRAME_RATIO && missing.length === 0,
    fps: Math.round(sampleRateHz),
    fpsStatus,
    pedalCircleAspectRatio: Number(aspectRatio.toFixed(3)),
    estimatedYawDeg: Number(estimatedYawDeg.toFixed(1)),
    yawStatus,
    mmPerPx,
    crankRadiusPx: ry,
    validFrameRatio: Number(validFrameRatio.toFixed(3)),
    revolutionsDetected,
    cadenceRpm,
    warnings,
  };
}

/**
 * Full Layer 1 pipeline: filter landmarks, calibrate scale from crank circle, segment crank
 * phases (TDC 0°, 3 o'clock 90°, Max Knee Extension ~164-170°, BDC 180°), compute dynamic
 * averages across complete pedal revolutions, and apply 2.2° 2D-to-3D bias compensation.
 */
export function processDynamicPoseSequence(
  rawFrames: PoseFrame[],
  crankLengthMm: number
): DynamicKinematicsSummary {
  return analyzeSequence(rawFrames, crankLengthMm).summary;
}

// Video landmarks are in pixels relative to the image. The lab draws millimetres
// relative to the bottom bracket, using the same pedal circle as the analysis.
export function analyzeCapture(
  rawFrames: PoseFrame[], crankLengthMm: number, footLandmarks: 'estimated' | 'measured' = 'measured'
) {
  const { filtered, summary, cx, cy } = analyzeSequence(rawFrames, crankLengthMm);
  const { valid, warnings, mmPerPx } = summary.calibration;
  if (!valid) {
    throw new Error(['Calibration failed. Record steady pedaling with the full rider in view.', ...warnings].join(' '));
  }
  if (footLandmarks === 'estimated') {
    summary.calibration.estimatedFeet = true;
    warnings.push('Provisional calibration. Foot landmarks are estimated or unverified. Scale and crank angles may be inaccurate. Foot scoring and adjustments are disabled.');
  }
  const frames = filtered.map((frame) => {
    const landmarks = {} as PoseFrameLandmarks;
    for (const name of ALL_LANDMARKS) {
      const { x, y, confidence } = frame.landmarks[name];
      landmarks[name] = { x: (x - cx) * mmPerPx, y: (y - cy) * mmPerPx, confidence };
    }
    return { ...frame, landmarks };
  });
  return { frames, summary };
}

function analyzeSequence(rawFrames: PoseFrame[], crankLengthMm: number) {
  if (!rawFrames.length) throw new Error('No pose frames to analyze.');
  const { filtered, validFrameRatio, sampleRateHz } = filterPoseSequence(rawFrames);
  const calibration = evaluatePedalCircleCalibration(
    filtered,
    crankLengthMm,
    sampleRateHz,
    validFrameRatio
  );

  const toeXs = filtered.map((f) => f.landmarks.toe.x);
  const toeYs = filtered.map((f) => f.landmarks.toe.y);
  const cx = (Math.min(...toeXs) + Math.max(...toeXs)) / 2;
  const cy = (Math.min(...toeYs) + Math.max(...toeYs)) / 2;

  const anglesPerFrame = filtered.map((f) => computeJointAngles(f.landmarks));

  // Derive crank angle for each frame (0° = TDC top, 90° = 3 o'clock forward, 180° = BDC bottom)
  const crankAngles = filtered.map((f, idx) => {
    if (typeof f.crankAngleDeg === 'number') {
      return ((f.crankAngleDeg % 360) + 360) % 360;
    }
    const dx = toeXs[idx] - cx;
    const dy = toeYs[idx] - cy;
    // atan2(dx, dy): 0° at (0, +r) TDC, 90° at (+r, 0) 3:00, 180° at (0, -r) BDC
    const deg = Math.atan2(dx, dy) * (180 / Math.PI);
    return ((deg % 360) + 360) % 360;
  });

  // Segment into revolutions by detecting wrap-around past 0° (TDC)
  const cycles: number[][] = [];
  let start = 0;
  for (let i = 1; i <= crankAngles.length; i++) {
    if (i < crankAngles.length && !(crankAngles[i - 1] > 270 && crankAngles[i] < 90)) continue;
    const count = i - start;
    // Allow one sample interval at the seam, but exclude partial edge strokes.
    const tolerance = Math.min(45, 540 / count);
    if (count >= 8 && crankAngles[start] + 360 - crankAngles[i - 1] <= tolerance) {
      cycles.push(Array.from({ length: count }, (_, n) => start + n));
    }
    start = i;
  }
  if (!cycles.length) {
    throw new Error(['Calibration failed. Record a complete pedal stroke.', ...calibration.warnings].join(' '));
  }

  const minHips: number[] = [];
  const maxHips: number[] = [];
  const maxKnees: number[] = [];
  const bdcKneeList: number[] = [];
  const maxExtKneeList: number[] = [];
  const maxExtCrankList: number[] = [];
  const tdcKneeList: number[] = [];
  const hipClosedList: number[] = [];
  const hipOpenList: number[] = [];
  const footTdcList: number[] = [];
  const foot3List: number[] = [];
  const footBdcList: number[] = [];
  const ankleRomList: number[] = [];

  let repBdcIdx = 0;
  let repMaxExtIdx = 0;
  let repTdcIdx = 0;

  for (let cIdx = 0; cIdx < cycles.length; cIdx++) {
    const idxs = cycles[cIdx];
    let bestBdcIdx = idxs[0];
    let bestBdcDist = 999;
    let bestTdcIdx = idxs[0];
    let bestTdcDist = 999;
    let best3Idx = idxs[0];
    let best3Dist = 999;

    let minKneeFlex = 999;
    let minKneeIdx = idxs[0];
    let maxKneeFlex = -999;
    let minHip = 999;
    let maxHip = -999;
    let minFootPitch = 999;
    let maxFootPitch = -999;

    for (const i of idxs) {
      const ca = crankAngles[i];
      const ang = anglesPerFrame[i];

      const distBdc = Math.abs(ca - 180);
      if (distBdc < bestBdcDist) {
        bestBdcDist = distBdc;
        bestBdcIdx = i;
      }
      const distTdc = Math.min(ca, 360 - ca);
      if (distTdc < bestTdcDist) {
        bestTdcDist = distTdc;
        bestTdcIdx = i;
      }
      const dist3 = Math.abs(ca - 90);
      if (dist3 < best3Dist) {
        best3Dist = dist3;
        best3Idx = i;
      }

      if (ang.kneeFlexionDeg < minKneeFlex) {
        minKneeFlex = ang.kneeFlexionDeg;
        minKneeIdx = i;
      }
      if (ang.kneeFlexionDeg > maxKneeFlex) {
        maxKneeFlex = ang.kneeFlexionDeg;
      }
      if (ang.hipAngleDeg < minHip) minHip = ang.hipAngleDeg;
      if (ang.hipAngleDeg > maxHip) maxHip = ang.hipAngleDeg;
      if (ang.footPitchDeg < minFootPitch) minFootPitch = ang.footPitchDeg;
      if (ang.footPitchDeg > maxFootPitch) maxFootPitch = ang.footPitchDeg;
    }

    bdcKneeList.push(anglesPerFrame[bestBdcIdx].kneeFlexionDeg);
    maxExtKneeList.push(minKneeFlex);
    maxExtCrankList.push(crankAngles[minKneeIdx]);
    maxKnees.push(maxKneeFlex);
    minHips.push(minHip);
    maxHips.push(maxHip);
    tdcKneeList.push(anglesPerFrame[bestTdcIdx].kneeFlexionDeg);
    hipClosedList.push(anglesPerFrame[bestTdcIdx].hipAngleDeg);
    hipOpenList.push(anglesPerFrame[bestBdcIdx].hipAngleDeg);
    footTdcList.push(anglesPerFrame[bestTdcIdx].footPitchDeg);
    foot3List.push(anglesPerFrame[best3Idx].footPitchDeg);
    footBdcList.push(anglesPerFrame[bestBdcIdx].footPitchDeg);
    ankleRomList.push(maxFootPitch - minFootPitch);

    // Pick a middle cycle as representative freeze-frames
    if (cIdx === Math.floor(cycles.length / 2)) {
      repBdcIdx = bestBdcIdx;
      repMaxExtIdx = minKneeIdx;
      repTdcIdx = bestTdcIdx;
    }
  }

  const mean = (arr: number[]) =>
    arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0;

  const complete = cycles.flat();
  const cycleAngles = complete.map(i => anglesPerFrame[i]);
  const hipXs = complete.map(i => filtered[i].landmarks.hip.x);
  const hipYs = complete.map(i => filtered[i].landmarks.hip.y);
  const hipVerticalTravelMm = (Math.max(...hipYs) - Math.min(...hipYs)) * calibration.mmPerPx;
  const hipHorizontalTravelMm = (Math.max(...hipXs) - Math.min(...hipXs)) * calibration.mmPerPx;

  const bdcRaw2D = mean(bdcKneeList);
  // 2D sagittal video reads ~2.2° more bent than 3D MoCap due to 2-3 cm frontal knee adduction
  const bdc3DAdjusted = Math.max(0, bdcRaw2D - 2.2);

  const summary: DynamicKinematicsSummary = {
    calibration,
    bdcKneeFlexionRaw2DDeg: Number(bdcRaw2D.toFixed(1)),
    bdcKneeFlexion3DAdjustedDeg: Number(bdc3DAdjusted.toFixed(1)),
    maxExtensionKneeFlexionDeg: Number(mean(maxExtKneeList).toFixed(1)),
    maxExtensionCrankDeg: Number(mean(maxExtCrankList).toFixed(1)),
    tdcKneeFlexionDeg: Number(mean(tdcKneeList).toFixed(1)),
    cycleMinHipDeg: Number(mean(minHips).toFixed(1)),
    cycleMaxHipDeg: Number(mean(maxHips).toFixed(1)),
    cycleMaxKneeFlexionDeg: Number(mean(maxKnees).toFixed(1)),
    hipClosedTdcDeg: Number(mean(hipClosedList).toFixed(1)),
    hipOpenBdcDeg: Number(mean(hipOpenList).toFixed(1)),
    torsoAngleMeanDeg: Number(mean(cycleAngles.map((a) => a.torsoAngleDeg)).toFixed(1)),
    shoulderAngleMeanDeg: Number(
      mean(cycleAngles.map((a) => a.shoulderAngleDeg)).toFixed(1)
    ),
    shoulderWristAngleMeanDeg: Number(
      mean(cycleAngles.map((a) => a.shoulderWristAngleDeg)).toFixed(1)
    ),
    elbowIncludedMeanDeg: Number(
      mean(cycleAngles.map((a) => a.elbowIncludedDeg)).toFixed(1)
    ),
    forearmPitchMeanDeg: Number(
      mean(cycleAngles.map((a) => a.forearmPitchDeg)).toFixed(1)
    ),
    footPitchTdcDeg: Number(mean(footTdcList).toFixed(1)),
    footPitch3OClockDeg: Number(mean(foot3List).toFixed(1)),
    footPitchBdcDeg: Number(mean(footBdcList).toFixed(1)),
    ankleRomDeg: Number(mean(ankleRomList).toFixed(1)),
    hipVerticalTravelMm: Number(hipVerticalTravelMm.toFixed(1)),
    hipHorizontalTravelMm: Number(hipHorizontalTravelMm.toFixed(1)),
    bdcFrameIndex: repBdcIdx,
    maxExtFrameIndex: repMaxExtIdx,
    tdcFrameIndex: repTdcIdx,
    cycleCount: cycles.length,
  };
  return { filtered, summary, cx, cy };
}
