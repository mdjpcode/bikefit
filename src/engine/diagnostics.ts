import {
  computeRecommendedSaddleWidthMm,
  computeStaticStartingBounds,
} from './kinematics';
import { evaluateRegulatoryCompliance } from './regulations';
import { buildPlaybookAndAdaptation } from './playbook';
import type {
  BikeConfig,
  DiagnosticFinding,
  Discipline,
  DynamicKinematicsSummary,
  FitAnalysisReport,
  MetricEvaluation,
  PersonalizedTargets,
  RiderProfile,
} from './types';

export const BANNED_CLINICAL_PATTERNS: RegExp[] = [
  /\bdiagnos(e|is|tic|ed|ing)\b/i,
  /\btreat(s|ment|ed|ing)?\b/i,
  /\bcure(s|d|ing)?\b/i,
  /\bprevent(s|ing)?\s+injur(y|ies)\b/i,
  /\bpatellofemoral\s+syndrome\b/i,
  /\bpudendal\s+neuralgia\b/i,
  /\bulnar\s+neuropathy\b/i,
  /\bmedical[\s-]grade\b/i,
];

/**
 * Runtime SaMD claims filter enforcing UK MHRA / EU MDR / US FDA 2026 wellness boundaries.
 * Replaces any inadvertently clinical wording with neutral biomechanical ergonomics terms.
 */
export function sanitizeWellnessCopy(text: string): string {
  return text
    .replace(/\bdiagnos(e|is|tic|ed|ing)\b/gi, 'evaluate')
    .replace(/\btreat(s|ment|ed|ing)?\b/gi, 'address')
    .replace(/\bcure(s|d|ing)?\b/gi, 'alleviate')
    .replace(/\bprevent(s|ing)?\s+injur(y|ies)\b/gi, 'reduce mechanical tissue load')
    .replace(/\bpatellofemoral\s+syndrome\b/gi, 'front-of-knee mechanical load')
    .replace(/\bpudendal\s+neuralgia\b/gi, 'saddle-area pressure sensitivity')
    .replace(/\bulnar\s+neuropathy\b/gi, 'outer-hand pressure sensitivity')
    .replace(/\bmedical[\s-]grade\b/gi, 'precision ergonomics');
}

export function verifyNoBannedClaims(report: FitAnalysisReport): boolean {
  const serialized = JSON.stringify({
    findings: report.findings,
    recommendations: report.recommendations,
    metrics: report.metrics,
    hardStopAlert: report.hardStopAlert,
    wellnessDisclaimer: report.wellnessDisclaimer,
  });
  return !BANNED_CLINICAL_PATTERNS.some((rx) => rx.test(serialized));
}

export const WELLNESS_DISCLAIMER =
  'VeloFit Studio is a cycling ergonomics, comfort, and performance positioning tool — not a medical device. Output metrics estimate mechanical joint load and posture trends from 2D video (±2°–3° measurement tolerance) and do not replace an in-person IBFI bike fitter or healthcare professional.';

function hasHeavyBackpack(rider: RiderProfile, bike: BikeConfig): boolean {
  return bike.discipline === 'gravel_commuter' &&
    bike.cargoMode === 'heavy_backpack' && bike.cargoWeightKg >= rider.weightKg * 0.1;
}

/**
 * Layer 2: Compute personalized target windows by shifting Master Target Matrix bounds
 * based on off-bike physical screening, segment ratios, and commuter cargo load.
 */
export function computePersonalizedTargets(
  rider: RiderProfile,
  bike: BikeConfig
): PersonalizedTargets {
  const d = bike.discipline;
  const hamstringRestricted = rider.screening.hamstringSlrDeg < 60;
  const hamstringHigh = rider.screening.hamstringSlrDeg > 80;
  const lumbarRestricted = rider.screening.lumbarMobility === 'restricted';
  const hipFlexorTight =
    rider.screening.thomasTestTightIliopsoas ||
    rider.screening.thomasTestTightRectusFemoris;
  const ankleRestricted = rider.screening.ankleWbltCm < 6;

  const bdcNotes: string[] = [];
  const hipNotes: string[] = [];
  const torsoNotes: string[] = [];
  const footNotes: string[] = [];

  // Master Target Matrix base values
  let bdcMin = d === 'ttt' || d === 'road_race' ? 30 : d === 'road_endurance' ? 33 : 32;
  let bdcMax = d === 'ttt' || d === 'road_race' ? 40 : d === 'road_endurance' ? 43 : 42;

  if (hamstringRestricted) {
    bdcMin = Math.min(bdcMin + 5, 38);
    bdcMax = Math.max(bdcMax + 3, 44);
    bdcNotes.push('Hamstring SLR <60°: shifted toward slightly more knee bend to reduce posterior pelvic pull.');
  } else if (hamstringHigh) {
    bdcNotes.push('High hamstring mobility (>80° SLR): full extension band supported.');
  }

  const femurTibiaRatio = rider.femurLengthMm / Math.max(1, rider.tibiaLengthMm);
  if (femurTibiaRatio > 1.1) {
    bdcNotes.push('Relatively long femur: favors slightly lower saddle & greater setback.');
  } else if (femurTibiaRatio < 0.96) {
    bdcNotes.push('Relatively long tibia: tolerates slightly higher saddle & forward balance.');
  }

  let hipClosedMin =
    d === 'ttt' ? 43 : d === 'road_race' ? 44 : d === 'road_endurance' ? 52 : 55;
  let hipClosedMax =
    d === 'ttt' ? 52 : d === 'road_race' ? 52 : d === 'road_endurance' ? 60 : 70;

  if (hamstringRestricted || lumbarRestricted) {
    hipClosedMin += 5;
    hipClosedMax += 6;
    hipNotes.push('Restricted hamstring/lumbar screen: +5°–6° more open closed-hip floor to reduce lower-back flexion load.');
  }
  if (hipFlexorTight) {
    hipClosedMin = Math.max(hipClosedMin, d === 'ttt' ? 47 : 50);
    hipNotes.push('Modified Thomas screen indicates tight hip flexors: preserve extra TDC hip clearance (consider higher stack or 5–10 mm shorter cranks).');
  }

  let torsoMin =
    d === 'ttt' ? 10 : d === 'road_race' ? 35 : d === 'road_endurance' ? 45 : 45;
  let torsoMax =
    d === 'ttt' ? 20 : d === 'road_race' ? 43 : d === 'road_endurance' ? 55 : 60;

  if (hamstringRestricted || lumbarRestricted) {
    torsoMin += 5;
    torsoMax += 6;
    torsoNotes.push('Mobility screen: raised torso target +5°–6° for sustainable lumbar comfort.');
  }
  if (hasHeavyBackpack(rider, bike)) {
    torsoMin = Math.max(torsoMin, 50);
    torsoMax = Math.max(torsoMax, 60);
    torsoNotes.push('Heavy Commuter Backpack (≥10% BW): biased torso +5° upright (50°–60°) to offload lumbar spine and hands.');
  }
  if (d === 'gravel_commuter') {
    torsoNotes.push('45°–60° torso keeps cervical extension <20° for clear over-the-shoulder urban traffic checks.');
  }

  let footBdcMin = 5;
  let footBdcMax = 20;
  if (ankleRestricted) {
    footBdcMin = 8;
    footBdcMax = 22;
    footNotes.push('Ankle WBLT <6 cm: avoid forcing heel-drop mechanics; favor slightly rearward cleats.');
  }

  const saddleWidth = computeRecommendedSaddleWidthMm(rider.sitBoneWidthMm, d);
  const staticBounds = computeStaticStartingBounds(
    rider.heightCm,
    rider.inseamCm,
    bike.crankLengthMm,
    d
  );

  return {
    discipline: d,
    bdcKneeFlexion: {
      min: bdcMin,
      max: bdcMax,
      unit: '°',
      label: 'BDC Knee Flexion (3D-Adj)',
      evidenceTier: 'Peer-reviewed validated',
      modifierNotes: bdcNotes,
    },
    tdcKneeFlexion: {
      min: 85,
      max: d === 'ttt' || d === 'road_race' ? 112 : 110,
      unit: '°',
      label: 'Knee Bend at TDC',
      evidenceTier: 'Commercial 3D & clinical convention',
      modifierNotes: [],
    },
    hipClosedTdc: {
      min: hipClosedMin,
      max: hipClosedMax,
      unit: '°',
      label: 'Closed Hip Angle (TDC)',
      evidenceTier: 'Commercial 3D & clinical convention',
      modifierNotes: hipNotes,
    },
    hipOpenBdc: {
      min: d === 'ttt' ? 85 : d === 'road_race' ? 90 : d === 'road_endurance' ? 95 : 100,
      max: d === 'ttt' ? 105 : d === 'road_race' ? 105 : d === 'road_endurance' ? 110 : 115,
      unit: '°',
      label: 'Open Hip Angle (BDC)',
      evidenceTier: 'Commercial 3D & clinical convention',
      modifierNotes: [],
    },
    torsoAngle: {
      min: torsoMin,
      max: torsoMax,
      unit: '°',
      label: 'Torso Pitch Angle',
      evidenceTier: 'Physics crossover + convention',
      modifierNotes: torsoNotes,
    },
    shoulderAngle: {
      min: d === 'ttt' ? 75 : d === 'road_race' ? 84 : 80,
      max: d === 'ttt' ? 90 : d === 'road_race' ? 93 : 90,
      unit: '°',
      label: 'Shoulder Angle (Hip–Shoulder–Elbow)',
      evidenceTier: 'Commercial 3D & clinical convention',
      modifierNotes: [],
    },
    elbowIncluded: {
      min: d === 'ttt' ? 81 : d === 'road_endurance' ? 155 : 150,
      max: d === 'ttt' ? 110 : d === 'road_endurance' ? 170 : 165,
      unit: '°',
      label: 'Elbow Included Angle',
      evidenceTier: 'Practitioner consensus',
      modifierNotes:
        d === 'gravel_commuter'
          ? ['150°–165° maintains a 15°–30° shock-absorbing bend for rough gravel & urban potholes.']
          : [],
    },
    forearmPitch:
      d === 'ttt'
        ? {
            min: 5,
            max: 25,
            unit: '°',
            label: 'TTT Forearm Pitch',
            evidenceTier: 'Wind-tunnel convention + UCI rule',
            modifierNotes: [
              '15°–20° TTT sweet spot balances aero drag relief with paceline sightlines & crosswind stability (≤30° UCI cap).',
            ],
          }
        : undefined,
    footPitchBdc: {
      min: footBdcMin,
      max: footBdcMax,
      unit: '°',
      label: 'BDC Foot Pitch (+ Toe Down)',
      evidenceTier: 'Practitioner consensus',
      modifierNotes: footNotes,
    },
    hipVerticalTravelMm: { good: 15, acceptable: 39, flag: 40 },
    hipHorizontalTravelMm: { good: 10, acceptable: 39, flag: 40 },
    recommendedSaddleWidthMm: saddleWidth.minUsableWidthMm,
    recommendedCrankLengthMm: staticBounds.recommendedCrankMm,
  };
}

/**
 * Quadratic penalty score [0..100] with ±2.5° measurement deadband around target edges.
 */
function scoreMetricBand(
  value: number,
  min: number,
  max: number,
  deadband = 2.5,
  penaltyScale = 2.2
): { score: number; status: 'optimal' | 'borderline' | 'adjust'; delta: number } {
  if (value >= min && value <= max) {
    return { score: 100, status: 'optimal', delta: 0 };
  }
  const dist = value < min ? min - value : value - max;
  const signedDelta = value < min ? value - min : value - max;
  if (dist <= deadband) {
    return { score: 96, status: 'borderline', delta: Number(signedDelta.toFixed(1)) };
  }
  const excess = dist - deadband;
  const penalty = Math.min(85, Math.pow(excess, 1.55) * penaltyScale);
  return {
    score: Math.max(15, Math.round(100 - penalty)),
    status: 'adjust',
    delta: Number(signedDelta.toFixed(1)),
  };
}

const DISCIPLINE_WEIGHTS: Record<
  Discipline,
  { lower: number; hip: number; torso: number; upper: number; stability: number }
> = {
  ttt: { lower: 0.3, hip: 0.25, torso: 0.25, upper: 0.15, stability: 0.05 },
  road_race: { lower: 0.35, hip: 0.25, torso: 0.2, upper: 0.15, stability: 0.05 },
  road_endurance: { lower: 0.35, hip: 0.25, torso: 0.2, upper: 0.15, stability: 0.05 },
  gravel_commuter: { lower: 0.3, hip: 0.15, torso: 0.25, upper: 0.2, stability: 0.1 },
};

/**
 * Full Layer 3–5 Diagnostic, Multi-Objective Scoring, Cross-Check, and Playbook Engine.
 */
export function runFitAnalysis(
  rider: RiderProfile,
  bike: BikeConfig,
  kinematics: DynamicKinematicsSummary,
  requireConfirmation = false
): FitAnalysisReport {
  const targets = computePersonalizedTargets(rider, bike);
  const regulatory = evaluateRegulatoryCompliance(bike);

  // Hard-stop safety escalation check
  const hardStopReasons: string[] = [];
  if (rider.redFlags.persistentPerinealNumbness) {
    hardStopReasons.push(
      'Perineal numbness persisting hours off the bike, sitting discomfort off the bike, or bladder/bowel sensory changes.'
    );
  }
  if (rider.redFlags.sharpClickingJointPain) {
    hardStopReasons.push(
      'Sharp, stabbing, or clicking joint discomfort, or discomfort worsening beyond two weeks.'
    );
  }
  if (rider.redFlags.radiatingLimbNumbnessOrWeakness) {
    hardStopReasons.push(
      'Radiating numbness, tingling, or motor weakness/clumsiness traveling down an arm or leg.'
    );
  }
  if (rider.redFlags.postCrashNeckOrNeuroSymptoms) {
    hardStopReasons.push(
      'Post-crash neck tenderness or sudden severe head/neck discomfort with dizziness, vision changes, or speech changes.'
    );
  }
  const hardStopTriggered = hardStopReasons.length > 0;

  // Evaluate individual metrics
  const bdcEval = scoreMetricBand(
    kinematics.bdcKneeFlexion3DAdjustedDeg,
    targets.bdcKneeFlexion.min,
    targets.bdcKneeFlexion.max,
    2.5,
    2.8
  );
  const tdcKneeEval = scoreMetricBand(
    kinematics.tdcKneeFlexionDeg,
    targets.tdcKneeFlexion.min,
    targets.tdcKneeFlexion.max,
    2.0,
    2.5
  );
  const hipClosedEval = scoreMetricBand(
    kinematics.hipClosedTdcDeg,
    targets.hipClosedTdc.min,
    targets.hipClosedTdc.max,
    2.0,
    3.0
  );
  const torsoEval = scoreMetricBand(
    kinematics.torsoAngleMeanDeg,
    targets.torsoAngle.min,
    targets.torsoAngle.max,
    2.5,
    2.2
  );
  const shoulderEval = scoreMetricBand(
    kinematics.shoulderAngleMeanDeg,
    targets.shoulderAngle.min,
    targets.shoulderAngle.max,
    2.5,
    2.0
  );
  const elbowEval = scoreMetricBand(
    kinematics.elbowIncludedMeanDeg,
    targets.elbowIncluded.min,
    targets.elbowIncluded.max,
    3.0,
    1.8
  );
  const footEval = scoreMetricBand(
    kinematics.footPitchBdcDeg,
    targets.footPitchBdc.min,
    targets.footPitchBdc.max,
    2.0,
    1.8
  );
  const forearmEval = targets.forearmPitch
    ? scoreMetricBand(
        kinematics.forearmPitchMeanDeg,
        targets.forearmPitch.min,
        targets.forearmPitch.max,
        2.0,
        1.8
      )
    : null;

  const metrics: MetricEvaluation[] = [
    {
      id: 'bdc_knee',
      label: targets.bdcKneeFlexion.label,
      measured: kinematics.bdcKneeFlexion3DAdjustedDeg,
      targetMin: targets.bdcKneeFlexion.min,
      targetMax: targets.bdcKneeFlexion.max,
      unit: '°',
      status: bdcEval.status,
      deltaDegOrMm: bdcEval.delta,
      evidenceTier: targets.bdcKneeFlexion.evidenceTier,
      explanation: `2D raw ${kinematics.bdcKneeFlexionRaw2DDeg}° (−2.2° projection offset → ${kinematics.bdcKneeFlexion3DAdjustedDeg}°; max extension ${kinematics.maxExtensionKneeFlexionDeg}° at ${Math.round(kinematics.maxExtensionCrankDeg)}° crank).`,
    },
    {
      id: 'tdc_knee',
      label: targets.tdcKneeFlexion.label,
      measured: kinematics.tdcKneeFlexionDeg,
      targetMin: targets.tdcKneeFlexion.min,
      targetMax: targets.tdcKneeFlexion.max,
      unit: '°',
      status: tdcKneeEval.status,
      deltaDegOrMm: tdcKneeEval.delta,
      evidenceTier: targets.tdcKneeFlexion.evidenceTier,
      explanation: `Mean knee flexion at top dead center. Mean peak flexion across the full stroke is ${kinematics.cycleMaxKneeFlexionDeg}°.`,
    },
    {
      id: 'hip_closed',
      label: targets.hipClosedTdc.label,
      measured: kinematics.hipClosedTdcDeg,
      targetMin: targets.hipClosedTdc.min,
      targetMax: targets.hipClosedTdc.max,
      unit: '°',
      status: hipClosedEval.status,
      deltaDegOrMm: hipClosedEval.delta,
      evidenceTier: targets.hipClosedTdc.evidenceTier,
      explanation: `Mean at top dead center over ${kinematics.cycleCount} complete strokes. Mean cycle range ${kinematics.cycleMinHipDeg}° to ${kinematics.cycleMaxHipDeg}°. The freeze frame shows one stroke.`,
    },
    {
      id: 'torso_pitch',
      label: targets.torsoAngle.label,
      measured: kinematics.torsoAngleMeanDeg,
      targetMin: targets.torsoAngle.min,
      targetMax: targets.torsoAngle.max,
      unit: '°',
      status: torsoEval.status,
      deltaDegOrMm: torsoEval.delta,
      evidenceTier: targets.torsoAngle.evidenceTier,
      explanation: 'Back angle above horizontal balances aerodynamic drag against cervical sightline and lumbar endurance.',
    },
    {
      id: 'shoulder_angle',
      label: targets.shoulderAngle.label,
      measured: kinematics.shoulderAngleMeanDeg,
      targetMin: targets.shoulderAngle.min,
      targetMax: targets.shoulderAngle.max,
      unit: '°',
      status: shoulderEval.status,
      deltaDegOrMm: shoulderEval.delta,
      evidenceTier: targets.shoulderAngle.evidenceTier,
      explanation: 'Humeral-head shoulder angle tracks reach balance and skeletal support through the upper body.',
    },
    {
      id: 'elbow_angle',
      label: targets.elbowIncluded.label,
      measured: kinematics.elbowIncludedMeanDeg,
      targetMin: targets.elbowIncluded.min,
      targetMax: targets.elbowIncluded.max,
      unit: '°',
      status: elbowEval.status,
      deltaDegOrMm: elbowEval.delta,
      evidenceTier: targets.elbowIncluded.evidenceTier,
      explanation:
        bike.discipline === 'ttt'
          ? 'Included angle on arm pads (~90°–100° gives relaxed skeletal weight support).'
          : '180° is locked straight; 150°–165° provides shock absorption and relieves wrist & neck tension.',
    },
    {
      id: 'foot_pitch_bdc',
      label: targets.footPitchBdc.label,
      measured: kinematics.footPitchBdcDeg,
      targetMin: targets.footPitchBdc.min,
      targetMax: targets.footPitchBdc.max,
      unit: '°',
      status: footEval.status,
      deltaDegOrMm: footEval.delta,
      evidenceTier: targets.footPitchBdc.evidenceTier,
      explanation: `Foot pitch across stroke — TDC ${kinematics.footPitchTdcDeg}°, 3:00 ${kinematics.footPitch3OClockDeg}°, BDC ${kinematics.footPitchBdcDeg}° (ROM ${kinematics.ankleRomDeg}°).`,
    },
  ];

  if (targets.forearmPitch && forearmEval) {
    metrics.push({
      id: 'forearm_pitch',
      label: targets.forearmPitch.label,
      measured: kinematics.forearmPitchMeanDeg,
      targetMin: targets.forearmPitch.min,
      targetMax: targets.forearmPitch.max,
      unit: '°',
      status: forearmEval.status,
      deltaDegOrMm: forearmEval.delta,
      evidenceTier: targets.forearmPitch.evidenceTier,
      explanation: 'Positive angles indicate hands elevated above elbows (15°–20° TTT sweet spot; ≤30° UCI limit).',
    });
  }

  // --- MANDATORY 3 DIAGNOSTIC CROSS-CHECKS ---
  const findings: DiagnosticFinding[] = [];
  const scoreCapsApplied: string[] = [];

  // Cross-Check 1: Compensated High Saddle
  const bdcInOrAboveLowBound =
    kinematics.bdcKneeFlexion3DAdjustedDeg >= targets.bdcKneeFlexion.min - 2 &&
    kinematics.bdcKneeFlexion3DAdjustedDeg <= targets.bdcKneeFlexion.max + 2;
  const estimatedFeet = kinematics.calibration.estimatedFeet;
  const excessiveToeDown = !estimatedFeet && kinematics.footPitchBdcDeg > 22;
  const hipRockingFlag = kinematics.hipVerticalTravelMm >= 25;
  const severeHipRocking = kinematics.hipVerticalTravelMm >= 40;
  const compensatedHighSaddle =
    (bdcInOrAboveLowBound && (excessiveToeDown || hipRockingFlag)) ||
    (kinematics.bdcKneeFlexion3DAdjustedDeg < targets.bdcKneeFlexion.min &&
      (excessiveToeDown || hipRockingFlag));

  const saddleTooHigh =
    kinematics.bdcKneeFlexion3DAdjustedDeg < targets.bdcKneeFlexion.min - 2.5;
  const saddleTooLow =
    kinematics.bdcKneeFlexion3DAdjustedDeg > targets.bdcKneeFlexion.max + 2.5;

  if (!estimatedFeet && compensatedHighSaddle) {
    findings.push({
      id: 'compensated_high_saddle',
      severity: 'high',
      category: 'lower_body',
      title: 'Compensated High Saddle Detected',
      summary: sanitizeWellnessCopy(
        `BDC knee flexion reads ${kinematics.bdcKneeFlexion3DAdjustedDeg}°, but sharp toe-down pointing (${kinematics.footPitchBdcDeg}°) and/or hip vertical rocking (${kinematics.hipVerticalTravelMm} mm) masks excess saddle height.`
      ),
      rootCauses: [
        'Saddle positioned too high, causing ankle plantarflexion reaching or pelvic drop at bottom dead center',
        'Possible rear-of-knee hamstring tension or calf overload under sustained tempo',
      ],
      isCompensatedPattern: true,
    });
    scoreCapsApplied.push('Capped ≤70: Compensated high saddle / hip vertical rocking');
  } else if (saddleTooHigh) {
    findings.push({
      id: 'saddle_too_high',
      severity: 'high',
      category: 'lower_body',
      title: 'Saddle Too High (Over-Extended Knee at BDC)',
      summary: sanitizeWellnessCopy(
        `3D-adjusted BDC knee flexion is ${kinematics.bdcKneeFlexion3DAdjustedDeg}° (straighter than your ${targets.bdcKneeFlexion.min}°–${targets.bdcKneeFlexion.max}° window), elevating posterior knee and outer-knee band tension.`
      ),
      rootCauses: [
        'Saddle height above optimal efficiency band',
        'Excessive saddle setback increasing effective leg reach',
      ],
    });
  } else if (saddleTooLow) {
    const commuterMyth = bike.discipline === 'gravel_commuter';
    findings.push({
      id: 'saddle_too_low',
      severity: 'high',
      category: 'lower_body',
      title: commuterMyth
        ? 'Saddle Too Low (Stop-and-Go Commuter Height Trap)'
        : 'Saddle Too Low (Excess Knee Bend at BDC)',
      summary: sanitizeWellnessCopy(
        `3D-adjusted BDC knee flexion is ${kinematics.bdcKneeFlexion3DAdjustedDeg}° (above your ${targets.bdcKneeFlexion.min}°–${targets.bdcKneeFlexion.max}° band), elevating front-of-knee mechanical compression.${
          commuterMyth
            ? ' Preserve dynamic knee flexion rather than dropping the saddle to touch both feet flat at traffic lights—step forward off the saddle at stops.'
            : ''
        }`
      ),
      rootCauses: [
        'Saddle positioned below optimal extension band',
        'Saddle too far forward reducing effective BB-to-saddle span',
      ],
    });
  }

  // Cross-Check 2: Coupled Upper-Body Root-Cause Clustering vs Cranks Too Long
  const hipPinched = kinematics.hipClosedTdcDeg < targets.hipClosedTdc.min - 1.5;
  const hipCriticalImpingement = kinematics.hipClosedTdcDeg < 43;
  const torsoTooLow = kinematics.torsoAngleMeanDeg < targets.torsoAngle.min - 2;
  const torsoTooHigh = kinematics.torsoAngleMeanDeg > targets.torsoAngle.max + 2.5;
  const tdcKneeCramped = kinematics.tdcKneeFlexionDeg > targets.tdcKneeFlexion.max + 1.5;

  if (hipPinched && torsoTooLow) {
    findings.push({
      id: 'excessive_cockpit_drop',
      severity: hipCriticalImpingement ? 'critical' : 'high',
      category: 'upper_body',
      title: 'Excessive Cockpit Drop (Coupled Low Torso & Closed Hip)',
      summary: sanitizeWellnessCopy(
        `Closed hip angle (${kinematics.hipClosedTdcDeg}°) and low torso pitch (${kinematics.torsoAngleMeanDeg}°) share one root cause: bars or arm pads are dropped too low for your current hip/lumbar clearance.`
      ),
      rootCauses: [
        'Handlebar or aero pad stack too low for pelvic rotation & mobility profile',
        'Compressing the hip angle at TDC restricts breathing space and seated surge power',
      ],
      isCompensatedPattern: true,
    });
  } else if (
    !torsoTooLow &&
    !saddleTooLow &&
    (tdcKneeCramped || hipPinched)
  ) {
    findings.push({
      id: 'cranks_too_long',
      severity: hipCriticalImpingement ? 'critical' : 'high',
      category: 'lower_body',
      title: 'Cranks Too Long for TDC Clearance',
      summary: sanitizeWellnessCopy(
        `Your torso (${kinematics.torsoAngleMeanDeg}°) and BDC knee extension (${kinematics.bdcKneeFlexion3DAdjustedDeg}°) are well balanced, yet TDC knee bend (${kinematics.tdcKneeFlexionDeg}°) or closed hip (${kinematics.hipClosedTdcDeg}°) remains cramped. Raising an already-optimal saddle would destabilize BDC; shortening cranks 5–10 mm directly opens top-of-stroke clearance.`
      ),
      rootCauses: [
        `Current ${bike.crankLengthMm} mm cranks push the knee too high at top dead center`,
        'Shortening cranks by 7.5 mm opens 15 mm of vertical TDC clearance with zero power penalty across 165–175 mm',
      ],
      isCompensatedPattern: true,
    });
  } else if (torsoTooHigh) {
    findings.push({
      id: 'torso_too_upright',
      severity: 'moderate',
      category: 'upper_body',
      title:
        bike.discipline === 'ttt'
          ? 'High Aerodynamic Drag Posture (Torso Above Aero Band)'
          : 'Cockpit Slightly Short or Tall for Target Discipline',
      summary: sanitizeWellnessCopy(
        `Mean torso pitch is ${kinematics.torsoAngleMeanDeg}° vs target ${targets.torsoAngle.min}°–${targets.torsoAngle.max}°. ${
          bike.discipline === 'ttt'
            ? 'Extend reach slightly and narrow arm pads before dropping stack aggressively so hip clearance stays open.'
            : 'Modestly lowering spacers or lengthening reach can improve aerodynamic efficiency above 32 km/h if lumbar mobility allows.'
        }`
      ),
      rootCauses: [
        'Excessive stack height or short cockpit reach relative to discipline speed profile',
      ],
    });
  }

  if (hipCriticalImpingement) {
    scoreCapsApplied.push('Capped ≤65: TDC closed hip <43° (high anterior hip compression threshold)');
  }

  // Cross-Check 3: Saddle Setback vs Over-Reach Disambiguation (Steve Hogg Balance Test)
  // The wrist on a TT extension sits well forward of the supported elbow.
  // Hood reach and the hands-off test apply to unsupported arms only.
  const lockedElbows = kinematics.elbowIncludedMeanDeg > 170;
  const overReachedShoulder =
    kinematics.shoulderAngleMeanDeg > targets.shoulderAngle.max + 2.5 ||
    kinematics.shoulderWristAngleMeanDeg > 96;
  const hasHandSymptom = rider.symptoms.some(
    (s) =>
      (s.location === 'hands_ulnar' || s.location === 'hands_median') && s.severity >= 3
  );

  if (bike.discipline !== 'ttt' && (lockedElbows || overReachedShoulder || hasHandSymptom)) {
    const balanceHint =
      rider.balanceTest === 'pitched_forward'
        ? 'Your logged Balance Test (pitched forward) confirms insufficient saddle setback is tipping upper-body weight onto your hands—move the saddle rearward FIRST before shortening the stem.'
        : rider.balanceTest === 'balanced'
          ? 'Your logged Balance Test passed (weight balanced), confirming excessive cockpit reach / low stack as the primary driver of arm locking and hand pressure.'
          : 'Run the on-trainer Balance Test (lift hands briefly off hoods at tempo): pitching forward indicates insufficient saddle setback; holding steady confirms excessive cockpit reach.';
    findings.push({
      id: 'reach_or_setback_overload',
      severity: lockedElbows && hasHandSymptom ? 'high' : 'moderate',
      category: 'upper_body',
      title:
        rider.balanceTest === 'pitched_forward'
          ? 'Insufficient Saddle Setback (Forward Weight Shift)'
          : 'Over-Extended Reach / Locked Elbows',
      summary: sanitizeWellnessCopy(
        `Elbow angle reads ${kinematics.elbowIncludedMeanDeg}° and shoulder angle ${kinematics.shoulderAngleMeanDeg}°. ${balanceHint}`
      ),
      rootCauses:
        rider.balanceTest === 'pitched_forward'
          ? [
              'Saddle too far forward or nose-down tilt (>2°) shifting >20% body weight onto hands',
              'Forward balance locks elbows and elevates hypothenar/wrist and upper-trapezius load',
            ]
          : [
              'Stem/cockpit reach too long or bar stack too low to sustain a relaxed 15°–30° elbow bend',
              'Slammed bars prevent comfortable aero-hoods posture (~35 W aero savings at 45 km/h)',
            ],
      isCompensatedPattern: true,
    });
  }

  // Stability checks
  if (severeHipRocking) {
    findings.push({
      id: 'severe_hip_rock',
      severity: 'high',
      category: 'stability',
      title: 'High Pelvic Vertical Rocking (≥40 mm)',
      summary: sanitizeWellnessCopy(
        `Hip vertical travel measured ${kinematics.hipVerticalTravelMm} mm (optimal <15 mm). Check saddle height first, then verify saddle width (${targets.recommendedSaddleWidthMm} mm usable width recommended) and bilateral leg symmetry.`
      ),
      rootCauses: ['Saddle too high', 'Saddle too narrow for sit-bone support', 'Cranks too long'],
    });
    if (!scoreCapsApplied.some((c) => c.includes('≤70'))) {
      scoreCapsApplied.push('Capped ≤70: Hip vertical rocking ≥40 mm');
    }
  }
  if (kinematics.hipHorizontalTravelMm >= 25) {
    findings.push({
      id: 'hip_horizontal_slide',
      severity: 'moderate',
      category: 'stability',
      title: 'Fore-Aft Saddle Sliding Detected',
      summary: sanitizeWellnessCopy(
        `Hip horizontal travel measured ${kinematics.hipHorizontalTravelMm} mm (optimal <10 mm). Excessive nose-down tilt (${bike.saddleTiltDeg}°) or mismatched reach causes constant repositioning during surges.`
      ),
      rootCauses: ['Saddle tilted too far nose-down', 'Unstable saddle shape or excessive reach'],
    });
  }

  // TTT Forearm Pitch Check
  if (bike.discipline === 'ttt' && targets.forearmPitch && forearmEval && forearmEval.status === 'adjust') {
    findings.push({
      id: 'ttt_forearm_pitch',
      severity: 'moderate',
      category: 'upper_body',
      title:
        kinematics.forearmPitchMeanDeg < targets.forearmPitch.min
          ? 'Flat Extensions Increasing Upper-Body Drag & Wrist Strain'
          : 'Steep Extension Angle (>25°)',
      summary: sanitizeWellnessCopy(
        kinematics.forearmPitchMeanDeg < targets.forearmPitch.min
          ? `Forearm pitch is ${kinematics.forearmPitchMeanDeg}°. Angling extensions up to 15°–20° puts wrists in a neutral handshake posture, relaxes shoulders, and can save 14–25 W at 50 km/h while preserving TTT paceline visibility.`
          : `Forearm pitch is ${kinematics.forearmPitchMeanDeg}°. For TTT pacelines, cap tilt near 15°–20° for crosswind stability and clear rear-wheel sightlines (UCI cap ≤30°).`
      ),
      rootCauses: ['Extension wedge angle outside 15°–20° TTT sweet spot'],
    });
  }

  // Gravel Commuter Cargo / Saddle Width / Weight Change advisory
  if (hasHeavyBackpack(rider, bike)) {
    findings.push({
      id: 'commuter_heavy_backpack',
      severity: 'moderate',
      category: 'commuter',
      title: 'Heavy Commuter Backpack Increasing Trunk & Hand Load',
      summary: sanitizeWellnessCopy(
        `Carrying ${bike.cargoWeightKg} kg on your back (≥10% body weight) shifts your center of mass higher and elevates shoulder/lumbar fatigue. Target torso has been biased +5° upright; consider switching to low-mounted, bilaterally balanced rear rack panniers.`
      ),
      rootCauses: ['High backpack mass (>10% BW)', 'Increased spinal & hand-pressure leverage'],
    });
  }

  if (
    typeof rider.previousWeightKg === 'number' &&
    Math.abs(rider.weightKg - rider.previousWeightKg) >= 4.5
  ) {
    findings.push({
      id: 'weight_change_recheck',
      severity: 'info',
      category: 'stability',
      title: 'Body-Weight Shift Recheck Triggered (>4.5 kg)',
      summary: sanitizeWellnessCopy(
        `Weight changed from ${rider.previousWeightKg} kg to ${rider.weightKg} kg. Re-confirm saddle pressure balance, tire pressure, and hip clearance.`
      ),
      rootCauses: ['Body-mass change alters center of mass and saddle weight distribution'],
    });
  }

  // Regulatory failure cap for UCI TTT
  if (
    bike.discipline === 'ttt' &&
    bike.tttRuleset.startsWith('uci_') &&
    !regulatory.allPassed
  ) {
    findings.push({
      id: 'uci_ttt_noncompliant',
      severity: 'high',
      category: 'regulatory',
      title: `UCI 2026 Compliance Alert (${regulatory.rulesetLabel})`,
      summary: sanitizeWellnessCopy(
        `One or more cockpit/saddle dimensions exceed ${regulatory.rulesetLabel} limits. Adjust before UCI or Scottish SCU competition (or switch rulebook to UK CTT / IRONMAN if applicable).`
      ),
      rootCauses: regulatory.items
        .filter((i) => !i.passed)
        .map((i) => `${i.rule}: ${i.measuredText} vs ${i.limitText}`),
    });
    scoreCapsApplied.push('Capped ≤65: UCI 2026 TTT dimensional check failed');
  }

  // Symptom tie-breaker findings
  for (const sym of rider.symptoms) {
    if (sym.severity < 3) continue;
    if (sym.location === 'perineal_numbness') {
      findings.push({
        id: 'symptom_perineal',
        severity: 'high',
        category: 'symptom',
        title: 'Logged Saddle-Area Numbness (Never Ride Through Numbness)',
        summary: sanitizeWellnessCopy(
          `Logged severity ${sym.severity}/10 at ${sym.onsetMinutes} min. Match firm saddle width to your ${rider.sitBoneWidthMm} mm sit bones first (${targets.recommendedSaddleWidthMm} mm usable width), set 0° to −2° tilt, check saddle height, and stand 20–30 s every 10–15 min.`
        ),
        rootCauses: ['Saddle too narrow or overly soft gel foam', 'Nose-up tilt or excessive drop'],
      });
    } else if (sym.location === 'lateral_knee') {
      findings.push({
        id: 'symptom_lateral_knee',
        severity: 'moderate',
        category: 'symptom',
        title: 'Logged Outer-Knee Discomfort',
        summary: sanitizeWellnessCopy(
          `Outer-knee band compression peaks near 30° knee flexion. Aim for 38°–40° BDC knee flexion, align cleat rotation to natural gait, and verify stance width.`
        ),
        rootCauses: ['Saddle too high (extending into ≤30° zone)', 'Cleats rotated toe-in or worn float'],
      });
    } else if (!estimatedFeet && sym.location === 'foot_achilles') {
      findings.push({
        id: 'symptom_foot_achilles',
        severity: 'moderate',
        category: 'symptom',
        title: 'Logged Foot Hot Spots / Achilles Tension',
        summary: sanitizeWellnessCopy(
          `Shift cleats rearward (7–16 mm behind 1st MTP) to shorten the foot lever and offload calf/Achilles tension—then drop the saddle 2–4 mm to compensate for ankle-height change.`
        ),
        rootCauses: ['Cleats positioned too far forward', 'High saddle forcing toe-down pedaling'],
      });
    }
  }

  // Compute weighted multi-objective 0–100 score
  const w = DISCIPLINE_WEIGHTS[bike.discipline];
  const lowerScore = Math.round(
    estimatedFeet ? (bdcEval.score * 0.72 + tdcKneeEval.score * 0.1) / 0.82 :
    bdcEval.score * 0.72 + footEval.score * 0.18 + tdcKneeEval.score * 0.1
  );
  const hipScore = Math.round(
    hipClosedEval.score * 0.8 +
      (rider.balanceTest === 'pitched_forward' ? 65 : 100) * 0.2
  );
  const torsoScore = forearmEval
    ? Math.round(torsoEval.score * 0.68 + forearmEval.score * 0.32)
    : torsoEval.score;
  const upperScore = Math.round(shoulderEval.score * 0.45 + elbowEval.score * 0.55);

  const vertStabScore =
    kinematics.hipVerticalTravelMm < 15
      ? 100
      : kinematics.hipVerticalTravelMm < 40
        ? Math.round(100 - ((kinematics.hipVerticalTravelMm - 15) / 25) * 35)
        : 45;
  const horizStabScore =
    kinematics.hipHorizontalTravelMm < 10
      ? 100
      : kinematics.hipHorizontalTravelMm < 40
        ? Math.round(100 - ((kinematics.hipHorizontalTravelMm - 10) / 30) * 35)
        : 50;
  const stabilityScore = Math.round(vertStabScore * 0.65 + horizStabScore * 0.35);

  let overallScore = Math.round(
    lowerScore * w.lower +
      hipScore * w.hip +
      torsoScore * w.torso +
      upperScore * w.upper +
      stabilityScore * w.stability
  );

  // Apply hard caps
  if (scoreCapsApplied.some((c) => c.includes('≤70'))) {
    overallScore = Math.min(overallScore, 70);
  }
  if (scoreCapsApplied.some((c) => c.includes('≤65'))) {
    overallScore = Math.min(overallScore, 65);
  }

  // Build Layer 5 Wrench Playbook & 14-28 Day Adaptation Plan
  const { recommendations, adaptationPlan } = buildPlaybookAndAdaptation({
    rider,
    bike,
    kinematics,
    targets,
    findings,
    hardStopTriggered,
  });

  const needsConfirmation = requireConfirmation &&
    (rider.measurementsConfirmed !== true || bike.measurementsConfirmed !== true);
  const report: FitAnalysisReport = {
    needsConfirmation,
    generatedAtIso: new Date().toISOString(),
    discipline: bike.discipline,
    overallScore,
    scoreCapsApplied,
    scoreBreakdown: {
      lowerBody: { score: lowerScore, weight: Math.round(w.lower * 100) },
      hipAndBalance: { score: hipScore, weight: Math.round(w.hip * 100) },
      torsoAndAlignment: { score: torsoScore, weight: Math.round(w.torso * 100) },
      shoulderAndReach: { score: upperScore, weight: Math.round(w.upper * 100) },
      stability: { score: stabilityScore, weight: Math.round(w.stability * 100) },
    },
    hardStopAlert: {
      triggered: hardStopTriggered,
      reasons: hardStopReasons,
      guidance: sanitizeWellnessCopy(
        'Automated fit adjustments are paused because you logged a high-priority comfort or sensory flag. Please consult a qualified physiotherapist, healthcare professional, or IBFI-certified bike fitter before making further mechanical changes.'
      ),
    },
    kinematics,
    targets,
    metrics: estimatedFeet ? metrics.filter(m => m.id !== 'foot_pitch_bdc') : metrics,
    findings,
    recommendations: (needsConfirmation || estimatedFeet) && !hardStopTriggered ? [] : recommendations,
    regulatory,
    adaptationPlan,
    wellnessDisclaimer: WELLNESS_DISCLAIMER,
    claimsFilterPassed: true,
  };

  report.claimsFilterPassed = verifyNoBannedClaims(report);
  return report;
}
