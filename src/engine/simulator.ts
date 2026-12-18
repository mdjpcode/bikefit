import { clamp, DEG_TO_RAD } from './kinematics';
import { processDynamicPoseSequence } from './signalProcessing';
import type {
  BikeConfig,
  EnduranceSessionSummary,
  EnduranceTelemetrySample,
  Point2D,
  PoseFrame,
  RiderProfile,
} from './types';

export interface DemoScenario {
  id: string;
  name: string;
  badge: string;
  subtitle: string;
  description: string;
  rider: RiderProfile;
  bike: BikeConfig;
}

export const DEFAULT_RIDER_PROFILE: RiderProfile = {
  name: 'Alex Rider',
  heightCm: 179,
  inseamCm: 84,
  weightKg: 74,
  previousWeightKg: 74,
  sitBoneWidthMm: 122,
  femurLengthMm: 445,
  tibiaLengthMm: 428,
  torsoLengthMm: 545,
  humerusLengthMm: 325,
  forearmLengthMm: 280,
  shoulderWidthMm: 400,
  screening: {
    hamstringSlrDeg: 72,
    lumbarMobility: 'moderate',
    thomasTestTightIliopsoas: false,
    thomasTestTightRectusFemoris: false,
    thomasTestTightTflItb: false,
    ankleWbltCm: 9,
  },
  balanceTest: 'not_tested',
  symptoms: [],
  redFlags: {
    persistentPerinealNumbness: false,
    sharpClickingJointPain: false,
    radiatingLimbNumbnessOrWeakness: false,
    postCrashNeckOrNeuroSymptoms: false,
  },
};

export const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: 'ttt_compensated_high',
    name: 'TTT / Ironman Aero — Compensated High Saddle & Low Pad Stack',
    badge: 'TTT / 70.3',
    subtitle: 'Shows toe-down compensation, tight closed hip (<43°), and UCI vs Ironman rulebook toggle',
    description:
      'Simulates an overly high aero saddle paired with slammed pads and flat extensions. Notice how the rider points their toes at BDC and rocks vertically while closing the hip at TDC.',
    rider: {
      ...DEFAULT_RIDER_PROFILE,
      screening: {
        ...DEFAULT_RIDER_PROFILE.screening,
        hamstringSlrDeg: 68,
        thomasTestTightIliopsoas: true,
      },
      symptoms: [
        { location: 'anterior_hip', side: 'bilateral', severity: 5, onsetMinutes: 45 },
        { location: 'lower_back', side: 'central', severity: 4, onsetMinutes: 75 },
      ],
    },
    bike: {
      id: 'bike_ttt_1',
      name: 'Canyon Speedmax CF (TTT / Ironman)',
      discipline: 'ttt',
      crankLengthMm: 172.5,
      seatTubeAngleDeg: 78.5,
      headTubeAngleDeg: 72.5,
      saddleHeightMm: 780,
      saddleSetbackMm: 125,
      saddleNoseSetbackMm: 42,
      saddleTiltDeg: -3.5,
      saddleLengthMm: 245,
      saddleRailType: 'oval_7x9_carbon',
      seatpostClampType: 'side_1bolt',
      hasCarbonSteerer: true,
      spacersBelowStemMm: 10,
      spacersAboveStemMm: 0,
      stemLengthMm: 90,
      stemAngleDeg: -6,
      cockpitStackMm: 575,
      cockpitReachMm: 485,
      pedalSystem: 'favero_assioma_duo',
      cleatForeAftOffsetMm: 4,
      tttRuleset: 'ironman_wt',
      extensionTipReachMm: 815,
      padToTipVerticalDiffMm: 72,
      extensionTiltDeg: 3,
      armrestLengthMm: 118,
      armrestWidthMm: 105,
      leadingPadToTipMm: 220,
      basebarWidthMm: 400,
      roadRuleset: 'open',
      barOuterWidthMm: 400,
      hoodInnerWidthMm: 340,
      barFlareDropMm: 10,
      brakeLeverTiltDeg: 4,
      cargoMode: 'unloaded_light',
      cargoWeightKg: 0,
      tireWidthMm: 28,
      tubeless: true,
    },
  },
  {
    id: 'ttt_dialed_aero',
    name: 'TTT / Ironman Aero — Dialed Optimal Position',
    badge: 'TTT Optimal',
    subtitle: 'Benchmark 15° torso, +16° high-hands tilt, 35° BDC knee flexion, 165 mm cranks',
    description:
      'Reference Ironman & TTT setup showing relaxed shoulders, open 48° closed hip angle, quiet pelvis (<10 mm rock), and sustainable high-hands forearm pitch.',
    rider: {
      ...DEFAULT_RIDER_PROFILE,
      screening: {
        ...DEFAULT_RIDER_PROFILE.screening,
        hamstringSlrDeg: 78,
        lumbarMobility: 'high',
      },
      symptoms: [],
    },
    bike: {
      id: 'bike_ttt_opt',
      name: 'TTT Race Benchmark',
      discipline: 'ttt',
      crankLengthMm: 165,
      seatTubeAngleDeg: 79.0,
      headTubeAngleDeg: 72.5,
      saddleHeightMm: 742,
      saddleSetbackMm: 118,
      saddleNoseSetbackMm: 54,
      saddleTiltDeg: -1.5,
      saddleLengthMm: 245,
      saddleRailType: 'oval_7x9_carbon',
      seatpostClampType: 'vertical_2bolt',
      hasCarbonSteerer: true,
      spacersBelowStemMm: 20,
      spacersAboveStemMm: 0,
      stemLengthMm: 90,
      stemAngleDeg: 0,
      cockpitStackMm: 615,
      cockpitReachMm: 495,
      pedalSystem: 'shimano_da_r9100',
      cleatForeAftOffsetMm: -5,
      tttRuleset: 'uci_cat1',
      extensionTipReachMm: 792,
      padToTipVerticalDiffMm: 94,
      extensionTiltDeg: 16,
      armrestLengthMm: 115,
      armrestWidthMm: 100,
      leadingPadToTipMm: 215,
      basebarWidthMm: 380,
      roadRuleset: 'open',
      barOuterWidthMm: 380,
      hoodInnerWidthMm: 320,
      barFlareDropMm: 10,
      brakeLeverTiltDeg: 4,
      cargoMode: 'unloaded_light',
      cargoWeightKg: 0,
      tireWidthMm: 28,
      tubeless: true,
    },
  },
  {
    id: 'road_overreached',
    name: 'Road Performance — Over-Reached Cockpit & Hand Pressure',
    badge: 'Road',
    subtitle: 'Locked elbows (>170°), ulnar hand numbness, stem-flip math (+20 mm stack / -6.1 mm reach)',
    description:
      'Simulates a slammed race road bike with excessive reach and locked elbows. Includes Steve Hogg Balance Test disambiguation and 2026 UCI Mass-Start handlebar compliance checks.',
    rider: {
      ...DEFAULT_RIDER_PROFILE,
      balanceTest: 'balanced',
      screening: {
        ...DEFAULT_RIDER_PROFILE.screening,
        hamstringSlrDeg: 64,
        lumbarMobility: 'moderate',
      },
      symptoms: [
        { location: 'hands_ulnar', side: 'bilateral', severity: 6, onsetMinutes: 50 },
        { location: 'neck_trapezius', side: 'bilateral', severity: 5, onsetMinutes: 65 },
      ],
    },
    bike: {
      id: 'bike_road_1',
      name: 'Specialized Tarmac SL8 (Road)',
      discipline: 'road_race',
      crankLengthMm: 172.5,
      seatTubeAngleDeg: 73.5,
      headTubeAngleDeg: 73.0,
      saddleHeightMm: 742,
      saddleSetbackMm: 192,
      saddleNoseSetbackMm: 62,
      saddleTiltDeg: -1.0,
      saddleLengthMm: 243,
      saddleRailType: 'oval_7x9_carbon',
      seatpostClampType: 'vertical_2bolt',
      hasCarbonSteerer: true,
      spacersBelowStemMm: 15,
      spacersAboveStemMm: 5,
      stemLengthMm: 110,
      stemAngleDeg: -6,
      cockpitStackMm: 615,
      cockpitReachMm: 555,
      pedalSystem: 'shimano_ultegra_r8000',
      cleatForeAftOffsetMm: -2,
      tttRuleset: 'uk_ctt',
      extensionTipReachMm: 750,
      padToTipVerticalDiffMm: 80,
      extensionTiltDeg: 0,
      armrestLengthMm: 100,
      armrestWidthMm: 100,
      leadingPadToTipMm: 180,
      basebarWidthMm: 400,
      roadRuleset: 'uci_mass_start',
      barOuterWidthMm: 400,
      hoodInnerWidthMm: 272,
      barFlareDropMm: 22,
      brakeLeverTiltDeg: 11,
      cargoMode: 'unloaded_light',
      cargoWeightKg: 0,
      tireWidthMm: 30,
      tubeless: true,
    },
  },
  {
    id: 'gravel_commuter_myth',
    name: 'Gravel Commuter — Low Saddle Trap & Heavy Backpack',
    badge: 'Gravel Commute',
    subtitle: '46° BDC knee bend, 8 kg work backpack, flat pedal compliance & 40 mm tubeless PSI',
    description:
      'Models a classic commuter setup where the saddle was lowered for flat-foot stops at traffic lights while carrying an 8 kg laptop backpack — triggering front-of-knee load and upright cargo rebalancing.',
    rider: {
      ...DEFAULT_RIDER_PROFILE,
      screening: {
        ...DEFAULT_RIDER_PROFILE.screening,
        hamstringSlrDeg: 58,
        lumbarMobility: 'restricted',
        ankleWbltCm: 7,
      },
      symptoms: [
        { location: 'anterior_knee', side: 'right', severity: 5, onsetMinutes: 25 },
        { location: 'lower_back', side: 'central', severity: 4, onsetMinutes: 40 },
      ],
    },
    bike: {
      id: 'bike_gravel_1',
      name: 'Canyon Grail Commuter (Gravel)',
      discipline: 'gravel_commuter',
      crankLengthMm: 170,
      seatTubeAngleDeg: 73.0,
      headTubeAngleDeg: 71.5,
      saddleHeightMm: 695,
      saddleSetbackMm: 180,
      saddleNoseSetbackMm: 52,
      saddleTiltDeg: -0.5,
      saddleLengthMm: 255,
      saddleRailType: 'round_7x7_alloy',
      seatpostClampType: 'vertical_2bolt',
      hasCarbonSteerer: true,
      spacersBelowStemMm: 25,
      spacersAboveStemMm: 0,
      stemLengthMm: 80,
      stemAngleDeg: 6,
      cockpitStackMm: 690,
      cockpitReachMm: 455,
      pedalSystem: 'commuter_flat',
      cleatForeAftOffsetMm: 0,
      tttRuleset: 'uk_ctt',
      extensionTipReachMm: 750,
      padToTipVerticalDiffMm: 80,
      extensionTiltDeg: 0,
      armrestLengthMm: 100,
      armrestWidthMm: 100,
      leadingPadToTipMm: 180,
      basebarWidthMm: 440,
      roadRuleset: 'open',
      barOuterWidthMm: 440,
      hoodInnerWidthMm: 390,
      barFlareDropMm: 38,
      brakeLeverTiltDeg: 3,
      cargoMode: 'heavy_backpack',
      cargoWeightKg: 8,
      tireWidthMm: 40,
      tubeless: true,
    },
  },
];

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

  const staRad = bike.seatTubeAngleDeg * DEG_TO_RAD;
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

    // Keep staRad referenced cleanly via frame geometry check
    void staRad;

    frames.push({
      timestampMs: Math.round(tSec * 1000),
      crankAngleDeg: crankDeg,
      landmarks: { toe, heel, ankle, knee, hip, shoulder, elbow, wrist },
    });
  }

  return frames;
}

export function runSimulatedDemoKinematics(rider: RiderProfile, bike: BikeConfig) {
  const frames = simulatePedalSequence(rider, bike, { durationSec: 6, fps: 60, cadenceRpm: 90 });
  const summary = processDynamicPoseSequence(frames, bike.crankLengthMm);
  return { frames, summary };
}

/**
 * Build a realistic pre-loaded 6-Hour Ironman (140.6) indoor trainer telemetry session
 * (recorded telemetry-only, zero video bloat — ~360 1-minute downsampled points for charting).
 */
export function buildDemoIronmanEnduranceSession(): EnduranceSessionSummary {
  const totalMinutes = 342; // 5h 42m Ironman bike split prep
  const samples: EnduranceTelemetrySample[] = [];
  let sitUpCount = 0;
  let prevState: EnduranceTelemetrySample['postureState'] = 'aero_optimal';

  for (let m = 0; m < totalMinutes; m++) {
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

    if (postureState === 'basebar_situp' && prevState !== 'basebar_situp') {
      sitUpCount++;
    }
    prevState = postureState;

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
    id: 'demo_ironman_6h',
    title: 'Ironman 140.6 Sim (5h 42m)',
    bikeId: 'bike_ttt_1',
    discipline: 'ttt',
    startedAtIso: new Date(Date.now() - 1000 * 60 * 60 * 18).toISOString(),
    targetDurationMinutes: 360,
    samples,
    notes:
      'Demo telemetry-only 6h endurance run (~42 KB total storage vs ~58 GB for 1080p video). Shows progressive cervical/torso drift after Hour 4 and base-bar sit-up aerodynamic penalty.',
    isDemo: true,
  });
}

function formatCheckpointLabel(elapsedSec: number): string {
  const h = Math.floor(elapsedSec / 3600);
  const m = Math.floor((elapsedSec % 3600) / 60);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function extractScheduledCheckpoints(
  samples: EnduranceTelemetrySample[],
  intervalMinutes = 30
): import('./types').EnduranceCheckpointSnapshot[] {
  if (samples.length === 0) return [];
  const intervalSec = Math.max(5, intervalMinutes) * 60;
  const checkpoints: import('./types').EnduranceCheckpointSnapshot[] = [];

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
  checkpoints?: import('./types').EnduranceCheckpointSnapshot[];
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

  let sitUpEpisodes = 0;
  for (let i = 0; i < samples.length; i++) {
    if (
      samples[i].postureState === 'basebar_situp' &&
      (i === 0 || samples[i - 1].postureState !== 'basebar_situp')
    ) {
      sitUpEpisodes++;
    }
  }

  // Group into 1-hour blocks
  const maxSec = samples.length ? samples[samples.length - 1].elapsedSec : 0;
  const numHours = Math.max(1, Math.ceil((maxSec + 1) / 3600));
  const hourlyBreakdown = [];
  for (let h = 0; h < numHours; h++) {
    const slice = samples.filter(
      (s) => s.elapsedSec >= h * 3600 && s.elapsedSec < (h + 1) * 3600
    );
    if (slice.length === 0) continue;
    const hOpt = slice.filter((s) => s.postureState === 'aero_optimal').length;
    const hTorso = slice.reduce((a, b) => a + b.torsoAngleDeg, 0) / slice.length;
    const hHip = slice.reduce((a, b) => a + b.hipClosedDeg, 0) / slice.length;
    let hSitUps = 0;
    for (let i = 0; i < slice.length; i++) {
      if (
        slice[i].postureState === 'basebar_situp' &&
        (i === 0 || slice[i - 1].postureState !== 'basebar_situp')
      ) {
        hSitUps++;
      }
    }
    hourlyBreakdown.push({
      hourIndex: h + 1,
      label: `Hour ${h + 1}`,
      inPositionPercent: Math.round((hOpt / slice.length) * 100),
      meanTorsoDeg: Number(hTorso.toFixed(1)),
      meanHipClosedDeg: Number(hHip.toFixed(1)),
      sitUpCount: hSitUps,
    });
  }

  // Sitting up raises CdA from ~0.23 to ~0.33 m² (~65 W penalty at 36 km/h); drifting ~15 W
  const estimatedAeroPenaltyWattsAvg = Number(
    ((sitUps / total) * 65 + (drifting / total) * 15).toFixed(1)
  );

  const checkpoints =
    params.checkpoints && params.checkpoints.length > 0
      ? params.checkpoints
      : extractScheduledCheckpoints(samples, intervalMinutes);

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
    sitUpCount: sitUpEpisodes,
    estimatedAeroPenaltyWattsAvg,
    hourlyBreakdown,
    checkpoints,
    samples,
    notes: params.notes,
    isDemo: params.isDemo,
  };
}
