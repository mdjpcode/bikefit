import type {
  Discipline,
  JointAnglesSnapshot,
  PedalTypeId,
  Point2D,
  PoseFrameLandmarks,
} from './types';

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function distance2D(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Included angle at vertex B between proximal A and distal C in degrees [0..180].
 * Formula: arccos(((A - B) · (C - B)) / (||A - B|| ||C - B||))
 */
export function includedAngleDeg(a: Point2D, b: Point2D, c: Point2D): number {
  const ux = a.x - b.x;
  const uy = a.y - b.y;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const magU = Math.hypot(ux, uy);
  const magV = Math.hypot(vx, vy);
  if (magU < 1e-6 || magV < 1e-6) return 0;
  const cosTheta = clamp((ux * vx + uy * vy) / (magU * magV), -1, 1);
  return Math.acos(cosTheta) * RAD_TO_DEG;
}

/**
 * Compute all standardized sagittal joint angles from a single landmark frame.
 * Assumes +x points forward (direction of travel) and +y points vertically upward.
 */
export function computeJointAngles(lm: PoseFrameLandmarks): JointAnglesSnapshot {
  const kneeInteriorDeg = includedAngleDeg(lm.hip, lm.knee, lm.ankle);
  const kneeFlexionDeg = 180 - kneeInteriorDeg;

  const torsoAngleDeg =
    Math.atan2(lm.shoulder.y - lm.hip.y, lm.shoulder.x - lm.hip.x) * RAD_TO_DEG;

  const hipAngleDeg = includedAngleDeg(lm.shoulder, lm.hip, lm.knee);
  const shoulderAngleDeg = includedAngleDeg(lm.hip, lm.shoulder, lm.elbow);
  const shoulderWristAngleDeg = includedAngleDeg(lm.hip, lm.shoulder, lm.wrist);
  const elbowIncludedDeg = includedAngleDeg(lm.shoulder, lm.elbow, lm.wrist);

  const forearmPitchDeg =
    Math.atan2(lm.wrist.y - lm.elbow.y, lm.wrist.x - lm.elbow.x) * RAD_TO_DEG;

  // Foot pitch vs ground: toe-down positive (heel higher than toe when facing +x)
  const footPitchDeg =
    Math.atan2(lm.heel.y - lm.toe.y, lm.toe.x - lm.heel.x) * RAD_TO_DEG;

  return {
    kneeFlexionDeg,
    kneeInteriorDeg,
    torsoAngleDeg,
    hipAngleDeg,
    shoulderAngleDeg,
    shoulderWristAngleDeg,
    elbowIncludedDeg,
    forearmPitchDeg,
    footPitchDeg,
  };
}

/**
 * Nonlinear two-link hip-to-ankle distance R(theta_flex) via Law of Cosines.
 * thetaFlexDeg: flexion from straight leg (0° = fully straight, 35° = 145° interior).
 */
export function hipToAnkleDistanceMm(
  femurMm: number,
  tibiaMm: number,
  thetaFlexDeg: number
): number {
  const rad = thetaFlexDeg * DEG_TO_RAD;
  const val = femurMm * femurMm + tibiaMm * tibiaMm + 2 * femurMm * tibiaMm * Math.cos(rad);
  return Math.sqrt(Math.max(0, val));
}

/**
 * Exact derivative dR/d(theta_flex) in mm per degree of knee flexion.
 * Negative because larger flexion (more bend) shortens hip-to-ankle distance.
 */
export function saddleHeightSensitivityMmPerDeg(
  femurMm: number,
  tibiaMm: number,
  thetaFlexDeg: number
): number {
  const r = hipToAnkleDistanceMm(femurMm, tibiaMm, thetaFlexDeg);
  if (r < 1e-6) return 0;
  const rad = thetaFlexDeg * DEG_TO_RAD;
  return -((femurMm * tibiaMm * Math.sin(rad)) / r) * DEG_TO_RAD;
}

/**
 * Compute exact total saddle height change needed and safe clamped single-iteration step (3-5 mm).
 * Positive delta = raise saddle; negative delta = lower saddle.
 */
export function computeSaddleHeightAdjustmentMm(
  femurMm: number,
  tibiaMm: number,
  measuredFlexDeg: number,
  targetFlexDeg: number
): {
  exactTotalDeltaMm: number;
  clampedStepMm: number;
  sensitivityMmPerDeg: number;
  requiresMultipleIterations: boolean;
} {
  const rTarget = hipToAnkleDistanceMm(femurMm, tibiaMm, targetFlexDeg);
  const rMeas = hipToAnkleDistanceMm(femurMm, tibiaMm, measuredFlexDeg);
  const exactTotalDeltaMm = rTarget - rMeas;
  const sensitivityMmPerDeg = saddleHeightSensitivityMmPerDeg(
    femurMm,
    tibiaMm,
    measuredFlexDeg
  );

  const absTotal = Math.abs(exactTotalDeltaMm);
  const sign = Math.sign(exactTotalDeltaMm);
  // Clamp single step to 3-5 mm per iteration; if tiny (<2mm), keep as 0 unless forced
  let clampedStepMm = 0;
  if (absTotal >= 2) {
    clampedStepMm = sign * clamp(Math.round(absTotal), 3, 5);
  }
  return {
    exactTotalDeltaMm,
    clampedStepMm,
    sensitivityMmPerDeg,
    requiresMultipleIterations: absTotal > 5.5,
  };
}

/**
 * Seatpost extension along angled seat tube -> vertical height & horizontal setback drift.
 */
export function seatpostExtensionCoupling(
  deltaSeatpostMm: number,
  seatTubeAngleDeg: number
): { deltaVerticalMm: number; deltaSetbackMm: number } {
  const rad = seatTubeAngleDeg * DEG_TO_RAD;
  return {
    deltaVerticalMm: deltaSeatpostMm * Math.sin(rad),
    deltaSetbackMm: deltaSeatpostMm * Math.cos(rad),
  };
}

/**
 * Horizontal saddle rail move (+deltaXMm = forward) -> effective BB-to-saddle height change.
 * Exact geometry + compensation raise needed to preserve knee extension.
 */
export function saddleForeAftHeightCoupling(
  deltaForwardMm: number,
  saddleHeightMm: number,
  seatTubeAngleDeg: number
): {
  exactEffectiveHeightChangeMm: number;
  linearApproxChangeMm: number;
  compensatingRaiseMm: number;
} {
  const rad = seatTubeAngleDeg * DEG_TO_RAD;
  const x0 = -saddleHeightMm * Math.cos(rad);
  const y0 = saddleHeightMm * Math.sin(rad);
  const newH = Math.hypot(x0 + deltaForwardMm, y0);
  const exactEffectiveHeightChangeMm = newH - saddleHeightMm;
  const linearApproxChangeMm = -deltaForwardMm * Math.cos(rad);
  return {
    exactEffectiveHeightChangeMm,
    linearApproxChangeMm,
    compensatingRaiseMm: -exactEffectiveHeightChangeMm,
  };
}

/**
 * Head-tube spacer change (+deltaSpacerMm = adding spacers under stem).
 */
export function spacerStackReachCoupling(
  deltaSpacerMm: number,
  headTubeAngleDeg: number
): { deltaStackMm: number; deltaReachMm: number } {
  const rad = headTubeAngleDeg * DEG_TO_RAD;
  return {
    deltaStackMm: deltaSpacerMm * Math.sin(rad),
    deltaReachMm: -deltaSpacerMm * Math.cos(rad),
  };
}

/**
 * Stem clamp coordinates relative to steerer centerline.
 */
export function stemClampOffset(
  stemLengthMm: number,
  stemAngleDeg: number,
  headTubeAngleDeg: number
): { reachMm: number; stackMm: number } {
  const thetaH = (90 - headTubeAngleDeg + stemAngleDeg) * DEG_TO_RAD;
  return {
    reachMm: stemLengthMm * Math.cos(thetaH),
    stackMm: stemLengthMm * Math.sin(thetaH),
  };
}

/**
 * Exact delta from flipping an existing stem from -|angle| to +|angle| (or vice versa).
 */
export function stemFlipDelta(
  stemLengthMm: number,
  currentStemAngleDeg: number,
  headTubeAngleDeg: number
): {
  from: { reachMm: number; stackMm: number };
  to: { reachMm: number; stackMm: number };
  deltaStackMm: number;
  deltaReachMm: number;
} {
  const from = stemClampOffset(stemLengthMm, currentStemAngleDeg, headTubeAngleDeg);
  const to = stemClampOffset(stemLengthMm, -currentStemAngleDeg, headTubeAngleDeg);
  return {
    from,
    to,
    deltaStackMm: to.stackMm - from.stackMm,
    deltaReachMm: to.reachMm - from.reachMm,
  };
}

/**
 * Cleat rearward shift (+deltaRearwardMm) lowers ankle at BDC by deltaC * sin(footPitch),
 * effectively increasing leg reach and requiring a saddle drop.
 */
export function cleatShiftHeightCoupling(
  deltaRearwardMm: number,
  bdcFootPitchDeg: number
): { ankleDropMm: number; recommendedSaddleDropMm: number } {
  const ankleDropMm = deltaRearwardMm * Math.sin(Math.max(0, bdcFootPitchDeg) * DEG_TO_RAD);
  return {
    ankleDropMm,
    recommendedSaddleDropMm: Math.round(ankleDropMm * 10) / 10,
  };
}

/**
 * Crank length shortening (oldCrankMm -> newCrankMm).
 */
export function crankLengthChangeEffects(oldCrankMm: number, newCrankMm: number): {
  deltaCrankMm: number;
  saddleRaiseRequiredMm: number;
  tdcVerticalClearanceGainMm: number;
  corneringClearanceGainMm: number;
  gearingPercentHarder: number;
  matchedCadenceFrom90Rpm: number;
  estimatedTdcKneeOpenDeg: number;
  estimatedTdcHipOpenDeg: number;
} {
  const deltaCrankMm = oldCrankMm - newCrankMm;
  const ratio = oldCrankMm / newCrankMm;
  return {
    deltaCrankMm,
    saddleRaiseRequiredMm: deltaCrankMm,
    tdcVerticalClearanceGainMm: 2 * deltaCrankMm,
    corneringClearanceGainMm: deltaCrankMm,
    gearingPercentHarder: (ratio - 1) * 100,
    matchedCadenceFrom90Rpm: 90 * ratio,
    estimatedTdcKneeOpenDeg: (deltaCrankMm / 10) * 3.2,
    estimatedTdcHipOpenDeg: (deltaCrankMm / 10) * 2.3,
  };
}

export interface PedalStackSpec {
  id: PedalTypeId;
  name: string;
  totalStackMm: number;
  pedalOnlyMm: number;
  cleatOnlyMm: number;
  floatReference: string;
  category: 'road' | 'gravel_mtb' | 'flat';
}

export const PEDAL_STACK_TABLE: Record<PedalTypeId, PedalStackSpec> = {
  speedplay_4bolt: {
    id: 'speedplay_4bolt',
    name: 'Wahoo Speedplay (4-bolt direct)',
    totalStackMm: 8.5,
    pedalOnlyMm: 8.5,
    cleatOnlyMm: 0.0,
    floatReference: '0°–15° adjustable',
    category: 'road',
  },
  speedplay_3bolt: {
    id: 'speedplay_3bolt',
    name: 'Wahoo Speedplay (3-bolt adapter)',
    totalStackMm: 11.5,
    pedalOnlyMm: 11.5,
    cleatOnlyMm: 0.0,
    floatReference: '0°–15° adjustable',
    category: 'road',
  },
  powrlink_zero: {
    id: 'powrlink_zero',
    name: 'Wahoo Powrlink Zero (Power)',
    totalStackMm: 13.0,
    pedalOnlyMm: 13.0,
    cleatOnlyMm: 0.0,
    floatReference: '0°–15° adjustable',
    category: 'road',
  },
  shimano_da_r9100: {
    id: 'shimano_da_r9100',
    name: 'Shimano Dura-Ace PD-R9100 (SPD-SL)',
    totalStackMm: 14.6,
    pedalOnlyMm: 9.3,
    cleatOnlyMm: 5.3,
    floatReference: '0° Red / 2° Blue / 6° Yellow',
    category: 'road',
  },
  time_xpro: {
    id: 'time_xpro',
    name: 'Time Xpro / Xpresso',
    totalStackMm: 14.7,
    pedalOnlyMm: 9.7,
    cleatOnlyMm: 5.0,
    floatReference: '5° (+1.25 mm lateral) or 0°',
    category: 'road',
  },
  look_keo_blade: {
    id: 'look_keo_blade',
    name: 'Look Kéo Blade',
    totalStackMm: 14.8,
    pedalOnlyMm: 8.5,
    cleatOnlyMm: 6.3,
    floatReference: '0° Black / 4.5° Grey / 9° Red',
    category: 'road',
  },
  shimano_ultegra_r8000: {
    id: 'shimano_ultegra_r8000',
    name: 'Shimano Ultegra PD-R8000 / Assioma PRO RS',
    totalStackMm: 15.8,
    pedalOnlyMm: 10.5,
    cleatOnlyMm: 5.3,
    floatReference: '0° / 2° / 6°',
    category: 'road',
  },
  shimano_105_r7000: {
    id: 'shimano_105_r7000',
    name: 'Shimano 105 PD-R7000',
    totalStackMm: 16.5,
    pedalOnlyMm: 11.2,
    cleatOnlyMm: 5.3,
    floatReference: '0° / 2° / 6°',
    category: 'road',
  },
  favero_assioma_duo: {
    id: 'favero_assioma_duo',
    name: 'Favero Assioma Duo (Look Kéo)',
    totalStackMm: 16.8,
    pedalOnlyMm: 10.5,
    cleatOnlyMm: 6.3,
    floatReference: '0° / 4.5° / 9°',
    category: 'road',
  },
  look_keo_2_max: {
    id: 'look_keo_2_max',
    name: 'Look Kéo 2 Max / Blade Power',
    totalStackMm: 17.2,
    pedalOnlyMm: 10.9,
    cleatOnlyMm: 6.3,
    floatReference: '0° / 4.5° / 9°',
    category: 'road',
  },
  garmin_rally_rs: {
    id: 'garmin_rally_rs',
    name: 'Look Kéo Classic / Garmin Rally RS',
    totalStackMm: 17.6,
    pedalOnlyMm: 11.8,
    cleatOnlyMm: 5.8,
    floatReference: 'System-specific',
    category: 'road',
  },
  garmin_rally_rk: {
    id: 'garmin_rally_rk',
    name: 'Garmin Rally RK110/210 (Look Power)',
    totalStackMm: 18.5,
    pedalOnlyMm: 12.2,
    cleatOnlyMm: 6.3,
    floatReference: '0° / 4.5° / 9°',
    category: 'road',
  },
  shimano_spd_2bolt: {
    id: 'shimano_spd_2bolt',
    name: 'Shimano SPD (2-bolt MTB / Gravel)',
    totalStackMm: 15.0,
    pedalOnlyMm: 11.0,
    cleatOnlyMm: 4.0,
    floatReference: 'SH51 single-release or SH56 multi-release',
    category: 'gravel_mtb',
  },
  commuter_flat: {
    id: 'commuter_flat',
    name: 'Commuter Flat Platform Pedal',
    totalStackMm: 16.0,
    pedalOnlyMm: 16.0,
    cleatOnlyMm: 0.0,
    floatReference: 'Unlimited; often needs 5–10 mm saddle drop vs clipless with midfoot placement',
    category: 'flat',
  },
};

export function pedalSwapSaddleOffsetMm(fromPedal: PedalTypeId, toPedal: PedalTypeId): number {
  const from = PEDAL_STACK_TABLE[fromPedal];
  const to = PEDAL_STACK_TABLE[toPedal];
  return Number((to.totalStackMm - from.totalStackMm).toFixed(1));
}

/**
 * Static starting bounds (used ONLY as sanity baseline, never overriding dynamic video).
 */
export function computeStaticStartingBounds(
  heightCm: number,
  inseamCm: number,
  crankLengthMm: number,
  discipline: Discipline
): {
  lemondSaddleHeightMm: number;
  hamleyPedalToSaddleMm: number;
  recommendedCrankMm: number;
  empfieldTT?: {
    cockpitLengthCm: number;
    saddleToPadCm: number;
    padDropCm: number;
  };
} {
  const inseamMm = inseamCm * 10;
  let lemond = 0.883 * inseamMm + (170 - crankLengthMm);
  if (discipline === 'ttt') {
    lemond += 8; // FitInspector +8 mm (+5 to +10 mm) aero starting offset
  }
  const hamley = 1.09 * inseamMm;

  // Fit Kit Systems crank starting table
  let baseCrank = 170;
  if (inseamCm < 75) baseCrank = 155;
  else if (inseamCm < 82) baseCrank = 160;
  else if (inseamCm < 85) baseCrank = 165;
  else if (inseamCm < 89) baseCrank = 170;
  else if (inseamCm <= 94) baseCrank = 175;
  else baseCrank = 177.5;

  const recommendedCrankMm =
    discipline === 'ttt' ? Math.max(155, baseCrank - 5) : baseCrank;

  let empfieldTT;
  if (discipline === 'ttt') {
    const dCm = lemond / 10;
    const eCockpit = 0.72 * heightCm - 0.67 * dCm;
    const fSaddleToPad = 0.58 * eCockpit;
    const cPadDrop = 0.005 * dCm * dCm + 0.0075 * 79.5 * dCm - 0.7775 * dCm;
    empfieldTT = {
      cockpitLengthCm: Number(eCockpit.toFixed(1)),
      saddleToPadCm: Number(fSaddleToPad.toFixed(1)),
      padDropCm: Number(cPadDrop.toFixed(1)),
    };
  }

  return {
    lemondSaddleHeightMm: Math.round(lemond),
    hamleyPedalToSaddleMm: Math.round(hamley),
    recommendedCrankMm,
    empfieldTT,
  };
}

/**
 * SQlab minimum effective usable saddle width formula:
 * Width_min = Sit-Bone Width + Delta_posture (measured across flat usable zone dropping <= 1 cm)
 */
export function computeRecommendedSaddleWidthMm(
  sitBoneWidthMm: number,
  discipline: Discipline
): { minUsableWidthMm: number; postureDeltaMm: number; note: string } {
  const deltaMap: Record<Discipline, { delta: number; note: string }> = {
    ttt: {
      delta: 0,
      note: '+0 mm (pubic rami load; narrow or split-nose aero saddle)',
    },
    road_race: {
      delta: 10,
      note: '+10 mm (aggressive road pelvic rotation)',
    },
    road_endurance: {
      delta: 20,
      note: '+20 mm (endurance road / sport gravel posture)',
    },
    gravel_commuter: {
      delta: 30,
      note: '+30 mm (upright gravel commuter / urban visibility posture)',
    },
  };
  const cfg = deltaMap[discipline];
  return {
    minUsableWidthMm: Math.round(sitBoneWidthMm + cfg.delta),
    postureDeltaMm: cfg.delta,
    note: cfg.note,
  };
}

/**
 * Gravel commuter tubeless tire pressure baseline (38-45 mm tires).
 * Baseline at 75 kg rider+cargo on 40 mm: 30-38 psi F / 35-42 psi R (+3-4 psi per +10 kg).
 */
export function computeGravelTirePressurePsi(
  riderWeightKg: number,
  cargoWeightKg: number,
  tireWidthMm: number,
  tubeless: boolean
): { frontPsi: number; rearPsi: number; note: string } {
  const totalLoadKg = riderWeightKg + cargoWeightKg;
  const loadDeltaSteps = (totalLoadKg - 75) / 10;
  const widthAdj = (40 - clamp(tireWidthMm, 35, 50)) * 1.0;
  const tubeBonus = tubeless ? 0 : 4;

  const frontPsi = Math.round(clamp(34 + loadDeltaSteps * 3.5 + widthAdj + tubeBonus, 24, 58));
  const rearPsi = Math.round(clamp(38 + loadDeltaSteps * 3.5 + widthAdj + tubeBonus, 28, 62));

  return {
    frontPsi,
    rearPsi,
    note: tubeless
      ? `${tireWidthMm} mm tubeless baseline for ${totalLoadKg.toFixed(0)} kg system load (+3.5 psi per +10 kg).`
      : `${tireWidthMm} mm inner-tube setup (+4 psi pinch-flat margin vs tubeless).`,
  };
}
