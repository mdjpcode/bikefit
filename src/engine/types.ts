export type Discipline = 'ttt' | 'road_race' | 'road_endurance' | 'gravel_commuter';

export type TTTRuleset =
  | 'uci_cat1'
  | 'uci_cat2'
  | 'uci_cat3'
  | 'uci_default'
  | 'ironman_wt'
  | 'uk_ctt';

export type RoadRuleset = 'open' | 'uci_mass_start';

export type CargoMode = 'unloaded_light' | 'heavy_backpack' | 'rear_panniers';

export type PedalTypeId =
  | 'speedplay_4bolt'
  | 'speedplay_3bolt'
  | 'powrlink_zero'
  | 'shimano_da_r9100'
  | 'time_xpro'
  | 'look_keo_blade'
  | 'shimano_ultegra_r8000'
  | 'shimano_105_r7000'
  | 'favero_assioma_duo'
  | 'look_keo_2_max'
  | 'garmin_rally_rs'
  | 'garmin_rally_rk'
  | 'shimano_spd_2bolt'
  | 'commuter_flat';

export type BalanceTestResult = 'not_tested' | 'balanced' | 'pitched_forward';

export type FlexibilityLevel = 'high' | 'moderate' | 'restricted';

export type SymptomLocation =
  | 'anterior_knee'
  | 'posterior_knee'
  | 'lateral_knee'
  | 'medial_knee'
  | 'lower_back'
  | 'neck_trapezius'
  | 'hands_ulnar'
  | 'hands_median'
  | 'perineal_numbness'
  | 'anterior_hip'
  | 'foot_achilles';

export interface RedFlagState {
  persistentPerinealNumbness: boolean;
  sharpClickingJointPain: boolean;
  radiatingLimbNumbnessOrWeakness: boolean;
  postCrashNeckOrNeuroSymptoms: boolean;
}

export interface LoggedSymptom {
  location: SymptomLocation;
  side: 'left' | 'right' | 'bilateral' | 'central';
  severity: number; // 0-10
  onsetMinutes: number;
}

export interface RiderProfile {
  measurementsConfirmed?: boolean;
  name: string;
  heightCm: number;
  inseamCm: number;
  weightKg: number;
  previousWeightKg?: number;
  sitBoneWidthMm: number;
  femurLengthMm: number;
  tibiaLengthMm: number;
  torsoLengthMm: number;
  humerusLengthMm: number;
  forearmLengthMm: number;
  shoulderWidthMm: number;
  screening: {
    hamstringSlrDeg: number; // >80 high, 60-80 moderate, <60 restricted
    lumbarMobility: FlexibilityLevel;
    thomasTestTightIliopsoas: boolean;
    thomasTestTightRectusFemoris: boolean;
    thomasTestTightTflItb: boolean;
    ankleWbltCm: number; // 12-14 healthy, 6-8 cyclist avg, <6 restricted
  };
  balanceTest: BalanceTestResult;
  symptoms: LoggedSymptom[];
  redFlags: RedFlagState;
}

export interface BikeConfig {
  measurementsConfirmed?: boolean;
  id: string;
  name: string;
  discipline: Discipline;
  crankLengthMm: number;
  seatTubeAngleDeg: number;
  headTubeAngleDeg: number;
  saddleHeightMm: number; // BB to BRP (80mm width point)
  saddleSetbackMm: number; // Horizontal behind BB (positive = behind BB)
  saddleNoseSetbackMm: number; // For UCI compliance
  saddleTiltDeg: number; // negative = nose down
  saddleLengthMm: number;
  saddleRailType: 'round_7x7_alloy' | 'round_7x7_carbon' | 'oval_7x9_carbon';
  seatpostClampType: 'vertical_2bolt' | 'side_1bolt';
  hasCarbonSteerer: boolean;
  spacersBelowStemMm: number;
  spacersAboveStemMm: number;
  stemLengthMm: number;
  stemAngleDeg: number; // e.g., -6 or +6
  cockpitStackMm: number; // BB to bar/pad top
  cockpitReachMm: number; // BB to bar/pad center
  pedalSystem: PedalTypeId;
  cleatForeAftOffsetMm: number; // relative to neutral ball-of-foot (negative = rearward)
  // TTT specifics
  tttRuleset: TTTRuleset;
  extensionTipReachMm: number; // BB to extension tip incl. shifters
  padToTipVerticalDiffMm: number;
  extensionTiltDeg: number;
  armrestLengthMm: number;
  armrestWidthMm: number;
  leadingPadToTipMm: number;
  basebarWidthMm: number;
  // Road specifics
  roadRuleset: RoadRuleset;
  barOuterWidthMm: number;
  hoodInnerWidthMm: number;
  barFlareDropMm: number;
  brakeLeverTiltDeg: number;
  // Gravel Commuter specifics
  cargoMode: CargoMode;
  cargoWeightKg: number;
  tireWidthMm: number;
  tubeless: boolean;
}

export interface Point2D {
  x: number;
  y: number;
  confidence: number; // 0..1
}

export type LandmarkName =
  | 'toe'
  | 'heel'
  | 'ankle'
  | 'knee'
  | 'hip'
  | 'shoulder'
  | 'elbow'
  | 'wrist';

export type PoseFrameLandmarks = Record<LandmarkName, Point2D>;

export interface PoseFrame {
  timestampMs: number;
  landmarks: PoseFrameLandmarks;
  crankAngleDeg?: number; // optional known crank angle in simulator
}

export interface CalibrationQuality {
  estimatedFeet?: boolean;
  valid: boolean;
  fps: number;
  fpsStatus: 'optimal' | 'acceptable' | 'low';
  pedalCircleAspectRatio: number; // rx / ry; 1.0 = square 90 deg
  estimatedYawDeg: number;
  yawStatus: 'pass' | 'warning' | 'reject';
  mmPerPx: number;
  crankRadiusPx: number;
  validFrameRatio: number;
  revolutionsDetected: number;
  cadenceRpm: number;
  warnings: string[];
}

export interface JointAnglesSnapshot {
  kneeFlexionDeg: number; // 180 - interior (0 = straight)
  kneeInteriorDeg: number;
  torsoAngleDeg: number; // above horizontal
  hipAngleDeg: number; // Shoulder-Hip-Knee included
  shoulderAngleDeg: number; // Hip-Shoulder-Elbow included
  shoulderWristAngleDeg: number; // Hip-Shoulder-Wrist secondary over-reach check
  elbowIncludedDeg: number; // Shoulder-Elbow-Wrist included (180 = straight)
  forearmPitchDeg: number; // Elbow->Wrist above horizontal
  footPitchDeg: number; // Heel->Toe vs horizontal (+ = toe down)
}

export interface DynamicKinematicsSummary {
  calibration: CalibrationQuality;
  // Knee metrics
  bdcKneeFlexionRaw2DDeg: number;
  bdcKneeFlexion3DAdjustedDeg: number; // -2.2° 2D-to-3D bias offset
  maxExtensionKneeFlexionDeg: number; // occurs ~164-170° crank angle
  maxExtensionCrankDeg: number;
  tdcKneeFlexionDeg: number;
  // Hip & Torso
  cycleMinHipDeg?: number;
  cycleMaxHipDeg?: number;
  cycleMaxKneeFlexionDeg?: number;
  hipClosedTdcDeg: number;
  hipOpenBdcDeg: number;
  torsoAngleMeanDeg: number;
  // Upper body
  shoulderAngleMeanDeg: number;
  shoulderWristAngleMeanDeg: number;
  elbowIncludedMeanDeg: number;
  forearmPitchMeanDeg: number;
  // Foot / Ankle
  footPitchTdcDeg: number;
  footPitch3OClockDeg: number;
  footPitchBdcDeg: number;
  ankleRomDeg: number;
  // Dynamic stability
  hipVerticalTravelMm: number;
  hipHorizontalTravelMm: number;
  // Time-in-zone & key frames
  bdcFrameIndex: number;
  maxExtFrameIndex: number;
  tdcFrameIndex: number;
  cycleCount: number;
}

export interface TargetRange {
  min: number;
  max: number;
  unit: string;
  label: string;
  evidenceTier: 'Peer-reviewed validated' | 'Commercial 3D & clinical convention' | 'Physics crossover + convention' | 'Practitioner consensus' | 'Wind-tunnel convention + UCI rule';
  modifierNotes: string[];
}

export interface PersonalizedTargets {
  discipline: Discipline;
  bdcKneeFlexion: TargetRange;
  tdcKneeFlexion: TargetRange;
  hipClosedTdc: TargetRange;
  hipOpenBdc: TargetRange;
  torsoAngle: TargetRange;
  shoulderAngle: TargetRange;
  elbowIncluded: TargetRange;
  forearmPitch?: TargetRange;
  footPitchBdc: TargetRange;
  hipVerticalTravelMm: { good: number; acceptable: number; flag: number };
  hipHorizontalTravelMm: { good: number; acceptable: number; flag: number };
  recommendedSaddleWidthMm: number;
  recommendedCrankLengthMm: number;
}

export type MetricStatus = 'optimal' | 'borderline' | 'adjust';

export interface MetricEvaluation {
  id: string;
  label: string;
  measured: number;
  targetMin: number;
  targetMax: number;
  unit: string;
  status: MetricStatus;
  deltaDegOrMm: number;
  evidenceTier: string;
  explanation: string;
}

export interface DiagnosticFinding {
  id: string;
  severity: 'critical' | 'high' | 'moderate' | 'info';
  category: 'lower_body' | 'upper_body' | 'stability' | 'symptom' | 'regulatory' | 'commuter';
  title: string;
  summary: string;
  rootCauses: string[];
  isCompensatedPattern?: boolean;
}

export interface CoupledSideEffect {
  parameter: string;
  deltaText: string;
  reason: string;
}

export interface WrenchInstruction {
  stepNumber: number;
  action: string;
  toolSpec: string;
  torqueSpec: string;
  safetyGuardrail: string;
}

export interface AdjustmentRecommendation {
  id: string;
  hierarchyStep: 1 | 2 | 3 | 4 | 5;
  hierarchyLabel: string;
  priority: 'primary' | 'secondary' | 'upgrade' | 'verification';
  component: 'cleats' | 'saddle_height' | 'saddle_setback' | 'saddle_tilt' | 'saddle_width' | 'cranks' | 'cockpit_stack' | 'cockpit_reach' | 'cockpit_angle' | 'cargo_tires' | 'verify';
  title: string;
  exactDelta: string;
  clampedStepNote?: string;
  whyItMatters: string;
  expectedBenefits: string[];
  tradeOffs: string[];
  coupledEffects: CoupledSideEffect[];
  wrenchSteps: WrenchInstruction[];
  // Optional programmatic bike patch for interactive simulator preview!
  simulatedBikePatch?: Partial<BikeConfig>;
}

export interface RegulatoryCheckItem {
  id: string;
  rule: string;
  measuredText: string;
  limitText: string;
  passed: boolean;
  note?: string;
}

export interface RegulatoryReport {
  rulesetLabel: string;
  applicable: boolean;
  allPassed: boolean;
  items: RegulatoryCheckItem[];
}

export interface AdaptationPhase {
  phase: string;
  days: string;
  volumeGuidance: string;
  intensityGuidance: string;
  checklist: string[];
}

export interface FitAnalysisReport {
  needsConfirmation?: boolean;
  generatedAtIso: string;
  discipline: Discipline;
  overallScore: number; // 0-100
  scoreCapsApplied: string[];
  scoreBreakdown: {
    lowerBody: { score: number; weight: number };
    hipAndBalance: { score: number; weight: number };
    torsoAndAlignment: { score: number; weight: number };
    shoulderAndReach: { score: number; weight: number };
    stability: { score: number; weight: number };
  };
  hardStopAlert: {
    triggered: boolean;
    reasons: string[];
    guidance: string;
  };
  kinematics: DynamicKinematicsSummary;
  targets: PersonalizedTargets;
  metrics: MetricEvaluation[];
  findings: DiagnosticFinding[];
  recommendations: AdjustmentRecommendation[];
  regulatory: RegulatoryReport;
  adaptationPlan: AdaptationPhase[];
  wellnessDisclaimer: string;
  claimsFilterPassed: boolean;
}

export interface EnduranceTelemetrySample {
  elapsedSec: number;
  torsoAngleDeg: number;
  hipClosedDeg: number;
  elbowAngleDeg: number;
  forearmPitchDeg: number;
  headElevationOffsetMm: number; // positive = head lifting up due to cervical fatigue
  inTargetAeroPosition: boolean;
  postureState: 'aero_optimal' | 'aero_drifting' | 'basebar_situp' | 'out_of_saddle';
  confidence: number;
}

export interface EnduranceCheckpointSnapshot {
  id: string;
  elapsedSec: number;
  label: string;
  trigger: 'scheduled_30m' | 'drift_alert' | 'manual';
  torsoAngleDeg: number;
  hipClosedDeg: number;
  elbowAngleDeg: number;
  forearmPitchDeg: number;
  headElevationOffsetMm: number;
  postureState: EnduranceTelemetrySample['postureState'];
  /** Compressed JPEG data URL (~40-75 KB) captured from S21 camera when live */
  imageDataUrl?: string;
  estimatedBytes: number;
}

export interface EnduranceSessionSummary {
  id: string;
  title: string;
  bikeId: string;
  discipline: Discipline;
  startedAtIso: string;
  targetDurationMinutes: number; // e.g., 180 for 70.3, 360 for Ironman
  actualDurationSec: number;
  checkpointIntervalMinutes: number; // Default 30 minutes
  inPositionPercent: number;
  driftingPercent: number;
  sitUpPercent: number;
  outOfSaddlePercent: number;
  sitUpCount: number;
  estimatedAeroPenaltyWattsAvg: number;
  hourlyBreakdown: {
    hourIndex: number;
    label: string;
    inPositionPercent: number;
    meanTorsoDeg: number;
    meanHipClosedDeg: number;
    sitUpCount: number;
  }[];
  checkpoints: EnduranceCheckpointSnapshot[];
  samples: EnduranceTelemetrySample[];
  notes: string;
  isDemo?: boolean;
}

export interface SavedFitSession {
  id: string;
  title: string;
  bikeId: string;
  bikeName: string;
  discipline: Discipline;
  createdAtIso: string;
  overallScore: number;
  report: FitAnalysisReport;
  hasLocalVideo: boolean;
  videoDurationSec?: number;
  driveFileUrl?: string;
  isDemo?: boolean;
}
