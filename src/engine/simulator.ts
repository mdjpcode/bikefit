import { clamp, DEG_TO_RAD } from './kinematics';
import { processDynamicPoseSequence } from './signalProcessing';
import type {
  BikeConfig,
  Point2D,
  PoseFrame,
  RiderProfile,
} from './types';

/**
 * Exact 2-link circle intersection in 2D.
 * Returns the knee (bendForward = true -> +x) or elbow (bendForward = false -> -x/down) joint.
 */
function solveTwoLinkJoint(
  a: Point2D,
  b: Point2D,
  lenA: number,
  lenB: number,
  preferPositiveSide: boolean
): Point2D {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const rawDist = Math.hypot(dx, dy);
  const maxReach = (lenA + lenB) * 0.996;
  const minReach = Math.abs(lenA - lenB) + 5;
  const d = clamp(rawDist, minReach, maxReach);

  const ex = rawDist > 1e-6 ? dx / rawDist : 1;
  const ey = rawDist > 1e-6 ? dy / rawDist : 0;

  const along = (lenA * lenA - lenB * lenB + d * d) / (2 * d);
  const perpSq = Math.max(0, lenA * lenA - along * along);
  const perp = Math.sqrt(perpSq);

  // Two perpendicular candidates
  const p1 = { x: a.x + along * ex - perp * ey, y: a.y + along * ey + perp * ex, confidence: 0.97 };
  const p2 = { x: a.x + along * ex + perp * ey, y: a.y + along * ey - perp * ex, confidence: 0.97 };

  if (preferPositiveSide) {
    // Knee bends forward (+x)
    return p1.x >= p2.x ? p1 : p2;
  }
  // Elbow bends downward (-y)
  return p1.y <= p2.y ? p1 : p2;
}

/**
 * Generate a physically realistic 60 fps PoseFrame sequence in millimeter coordinates
 * (BB at 0,0; +x forward, +y upward) driven by the exact BikeConfig and RiderProfile!
 * Changing ANY bike parameter (saddle height, setback, cranks, stack, reach, tilt) immediately
 * changes the generated kinematics!
 */
export function simulatePedalSequence(
  rider: RiderProfile,
  bike: BikeConfig,
  options?: {
    durationSec?: number;
    fps?: number;
    cadenceRpm?: number;
    fatigueLevel?: number; // 0..1 (adds torso lift & hip rock for endurance simulation)
  }
): PoseFrame[] {
  const durationSec = options?.durationSec ?? 6;
  const fps = options?.fps ?? 60;
  const cadenceRpm = options?.cadenceRpm ?? 90;
  const fatigue = clamp(options?.fatigueLevel ?? 0, 0, 1);
  const totalFrames = Math.round(durationSec * fps);

  // Hip sits slightly above saddle BRP (~92 mm vertical pelvic offset + ~15 mm forward on TT nose)
  const saddleX = -bike.saddleSetbackMm;
  const saddleY = Math.sqrt(
    Math.max(10000, bike.saddleHeightMm * bike.saddleHeightMm - bike.saddleSetbackMm * bike.saddleSetbackMm)
  );

  // Use STA consistency: Greater Trochanter sits ~52 mm above saddle BRP top
  const nominalHipX = saddleX + (bike.discipline === 'ttt' ? 24 : 8);
  const nominalHipY = saddleY + 52;

  // Estimate whether saddle is excessively high relative to rider leg length to inject realistic
  // toe-down compensation & hip rocking
  const maxNaturalReach = rider.femurLengthMm + rider.tibiaLengthMm;
  const bdcPedalY = -bike.crankLengthMm;
  const nominalBdcSpan = Math.hypot(nominalHipX, nominalHipY - bdcPedalY);
  // Lateral malleolus sits ~98 mm above pedal spindle at ~12° toe-down
  const stretchRatio = (nominalBdcSpan - 98) / maxNaturalReach;
  const overStretch = Math.max(0, stretchRatio - 0.962);
  // Realistic pelvic rocking & toe-down compensation when saddle is too high
  const hipRockAmplitudeMm = 4 + overStretch * 520 + fatigue * 8;
  const extraToeDownDeg = overStretch * 340;
  const hipHorizSlideMm =
    3 + Math.max(0, Math.abs(bike.saddleTiltDeg) - 2) * 5.5 + fatigue * 4;

  // Determine hand/pad contact point in BB coordinates
  const padOrHoodX = bike.cockpitReachMm;
  const padOrHoodY = bike.cockpitStackMm;

  const frames: PoseFrame[] = [];
  const ankleToToeMm = 145 + bike.cleatForeAftOffsetMm; // moving cleat rearward shortens effective lever
  const heelToToeMm = 215;

  for (let i = 0; i < totalFrames; i++) {
    const tSec = i / fps;
    const crankDeg = (tSec * (cadenceRpm / 60) * 360) % 360;
    const crankRad = crankDeg * DEG_TO_RAD;

    // 0° = TDC (0, +r), 90° = 3 o'clock (+r, 0), 180° = BDC (0, -r)
    const pedalX = bike.crankLengthMm * Math.sin(crankRad);
    const pedalY = bike.crankLengthMm * Math.cos(crankRad);

    // Dynamic foot pitch across crank cycle: TDC ~24°, 3:00 ~7°, BDC ~12° (+ compensation)
    const baseFootPitchDeg =
      14 +
      10 * Math.cos(crankRad - 0.35) -
      4 * Math.sin(crankRad) +
      (crankDeg > 110 && crankDeg < 250 ? extraToeDownDeg * Math.sin(((crankDeg - 110) / 140) * Math.PI) : 0);
    const footRad = baseFootPitchDeg * DEG_TO_RAD;

    const toe: Point2D = { x: pedalX, y: pedalY, confidence: 0.96 };
    const heel: Point2D = {
      x: pedalX - heelToToeMm * Math.cos(footRad),
      y: pedalY + heelToToeMm * Math.sin(footRad),
      confidence: 0.94,
    };
    // Lateral malleolus sits ~68 mm above sole line (plus pedal/cleat stack offset)
    const ankle: Point2D = {
      x: pedalX - ankleToToeMm * Math.cos(footRad) + 68 * Math.sin(footRad),
      y: pedalY + ankleToToeMm * Math.sin(footRad) + 68 * Math.cos(footRad),
      confidence: 0.96,
    };

    // Hip drops slightly on near-side bottom-of-stroke when saddle is over-extended
    const hip: Point2D = {
      x: nominalHipX + (hipHorizSlideMm / 2) * Math.sin(crankRad * 2),
      y: nominalHipY - (hipRockAmplitudeMm / 2) * (1 - Math.cos(crankRad)),
      confidence: 0.97,
    };

    // Solve two-link knee position
    const knee = solveTwoLinkJoint(hip, ankle, rider.femurLengthMm, rider.tibiaLengthMm, true);

    // Upper body kinematics based on discipline & cockpit stack/reach
    let elbow: Point2D;
    let wrist: Point2D;
    let shoulder: Point2D;

    if (bike.discipline === 'ttt') {
      // Elbow rests on aero pad; wrist extends along tilted extension
      const extRad = bike.extensionTiltDeg * DEG_TO_RAD;
      elbow = { x: padOrHoodX, y: padOrHoodY, confidence: 0.91 };
      wrist = {
        x: elbow.x + rider.forearmLengthMm * Math.cos(extRad),
        y: elbow.y + rider.forearmLengthMm * Math.sin(extRad),
        confidence: 0.92,
      };
      // Shoulder is intersection of torso from hip and humerus from elbow pad
      // Prefer shoulder above elbow (+y)
      const dx = elbow.x - hip.x;
      const dy = elbow.y - hip.y;
      const dist = Math.hypot(dx, dy);
      const dClamped = clamp(
        dist,
        Math.abs(rider.torsoLengthMm - rider.humerusLengthMm) + 10,
        (rider.torsoLengthMm + rider.humerusLengthMm) * 0.99
      );
      const ex = dx / Math.max(1, dist);
      const ey = dy / Math.max(1, dist);
      const along =
        (rider.torsoLengthMm * rider.torsoLengthMm -
          rider.humerusLengthMm * rider.humerusLengthMm +
          dClamped * dClamped) /
        (2 * dClamped);
      const perp = Math.sqrt(Math.max(0, rider.torsoLengthMm * rider.torsoLengthMm - along * along));
      const c1 = { x: hip.x + along * ex - perp * ey, y: hip.y + along * ey + perp * ex };
      const c2 = { x: hip.x + along * ex + perp * ey, y: hip.y + along * ey - perp * ex };
      const chosen = c1.y >= c2.y ? c1 : c2;
      shoulder = {
        x: chosen.x,
        y: chosen.y + fatigue * 42,
        confidence: 0.96,
      };
    } else {
      // Road / Gravel: hands on brake hoods; solve torso pitch & elbow bend from cockpit geometry
      wrist = { x: padOrHoodX, y: padOrHoodY, confidence: 0.95 };
      // Target comfortable torso pitch inferred from stack/reach geometry
      const reachSpan = wrist.x - hip.x;
      const dropSpan = hip.y - wrist.y;
      const baseTorsoDeg = clamp(
        48 -
          (dropSpan - 40) * 0.14 -
          (reachSpan - 650) * 0.08 +
          (bike.discipline === 'gravel_commuter' ? 8 : 0) +
          fatigue * 5,
        24,
        66
      );
      const torsoRad = baseTorsoDeg * DEG_TO_RAD;
      shoulder = {
        x: hip.x + rider.torsoLengthMm * Math.cos(torsoRad),
        y: hip.y + rider.torsoLengthMm * Math.sin(torsoRad),
        confidence: 0.96,
      };
      elbow = solveTwoLinkJoint(
        shoulder,
        wrist,
        rider.humerusLengthMm,
        rider.forearmLengthMm,
        false
      );
    }

    // Small physiological breathing/cadence micro-motion
    const jitter = Math.sin(crankRad * 2) * 1.2;
    shoulder = { ...shoulder, y: shoulder.y + jitter };

    frames.push({
      timestampMs: Math.round(tSec * 1000),
      crankAngleDeg: crankDeg,
      landmarks: { toe, heel, ankle, knee, hip, shoulder, elbow, wrist },
    });
  }

  return frames;
}

export function runSimulatedKinematics(rider: RiderProfile, bike: BikeConfig) {
  const frames = simulatePedalSequence(rider, bike, { durationSec: 6, fps: 60, cadenceRpm: 90 });
  const summary = processDynamicPoseSequence(frames, bike.crankLengthMm);
  return { frames, summary };
}
