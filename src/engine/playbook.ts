import {
  cleatShiftHeightCoupling,
  computeGravelTirePressurePsi,
  computeSaddleHeightAdjustmentMm,
  crankLengthChangeEffects,
  saddleForeAftHeightCoupling,
  seatpostExtensionCoupling,
  spacerStackReachCoupling,
  stemFlipDelta,
} from './kinematics';
import type {
  AdaptationPhase,
  AdjustmentRecommendation,
  BikeConfig,
  DiagnosticFinding,
  Discipline,
  DynamicKinematicsSummary,
  PersonalizedTargets,
  RiderProfile,
} from './types';

interface PlaybookInput {
  rider: RiderProfile;
  bike: BikeConfig;
  kinematics: DynamicKinematicsSummary;
  targets: PersonalizedTargets;
  findings: DiagnosticFinding[];
  hardStopTriggered: boolean;
}

export function buildPlaybookAndAdaptation(input: PlaybookInput): {
  recommendations: AdjustmentRecommendation[];
  adaptationPlan: AdaptationPhase[];
} {
  const { rider, bike, kinematics, targets, findings, hardStopTriggered } = input;
  const recommendations: AdjustmentRecommendation[] = [];

  if (hardStopTriggered) {
    return {
      recommendations: [
        {
          id: 'hard_stop_pause',
          hierarchyStep: 1,
          hierarchyLabel: 'Safety Escalation Pause',
          priority: 'primary',
          component: 'verify',
          title: 'Pause Mechanical Tweaks & Consult a Specialist',
          exactDelta: 'Hold current setup',
          whyItMatters:
            'Persistent off-bike numbness, sharp joint pain, or radiating sensory symptoms warrant an in-person clinical or IBFI fitter evaluation before changing bike geometry.',
          expectedBenefits: ['Protects long-term comfort and ensures root biomechanical drivers are evaluated safely.'],
          tradeOffs: ['Short pause before continuing self-guided position iteration.'],
          coupledEffects: [],
          wrenchSteps: [
            {
              stepNumber: 1,
              action: 'Record your current BB-to-saddle BRP height and saddle setback for your physiotherapist or IBFI fitter.',
              toolSpec: 'Tape measure & plumb line',
              torqueSpec: 'No fasteners adjusted',
              safetyGuardrail: 'Do not ride through numbness or sharp joint pain.',
            },
          ],
        },
      ],
      adaptationPlan: buildAdaptationTimeline(bike.discipline),
    };
  }

  const hasFinding = (id: string) => findings.some((f) => f.id === id);
  const railTorque =
    bike.saddleRailType === 'round_7x7_alloy'
      ? '12–16.5 Nm (steel/alloy rails — verify printed spec)'
      : bike.seatpostClampType === 'side_1bolt'
        ? '9–11 Nm (1-bolt side carbon clamp — requires 7×9 mm oval jaws if carbon oval rails)'
        : '6–7 Nm (2-bolt vertical carbon clamp — verify printed spec)';

  const ovalRailWarning =
    bike.saddleRailType === 'oval_7x9_carbon'
      ? bike.seatpostClampType === 'side_1bolt'
        ? 'CRITICAL: 7×9 mm oval carbon rails in a side-clamping post require dedicated oval clamp jaws. Never force round 7×7 jaws onto oval carbon rails.'
        : '7×9 mm oval carbon rails fit most top-and-bottom vertical clamps; stay strictly inside rail limit marks and inspect for cracks.'
      : 'Stay strictly inside the min/max rail clamp marks on the saddle rails.';

  // --- STEP 1: FOOT & CLEAT FOUNDATION ---
  const hasFootOrAchilles =
    hasFinding('symptom_foot_achilles') ||
    kinematics.footPitchBdcDeg > 22 ||
    rider.screening.ankleWbltCm < 6;

  if (!kinematics.calibration.estimatedFeet && hasFootOrAchilles && bike.pedalSystem !== 'commuter_flat') {
    const cleatCoupling = cleatShiftHeightCoupling(6, Math.max(12, kinematics.footPitchBdcDeg));
    recommendations.push({
      id: 'rec_cleat_rearward',
      hierarchyStep: 1,
      hierarchyLabel: 'Step 1 — Foot & Cleat Foundation',
      priority: hasFinding('symptom_foot_achilles') ? 'primary' : 'secondary',
      component: 'cleats',
      title: 'Shift Cleats Rearward 5–8 mm Toward Midfoot',
      exactDelta: '5–8 mm rearward',
      whyItMatters:
        'Moving cleats rearward behind the 1st metatarsal head shortens the foot lever arm, stabilizing ankle pitch and offloading calf and Achilles tension.',
      expectedBenefits: [
        'Reduces gastrocnemius and Achilles workload across long tempo/Ironman efforts',
        'Stabilizes foot platform to curb excessive toe-down pedaling',
      ],
      tradeOffs: [
        'Slightly reduces peak standing sprint snap',
        'Lowers ankle height at BDC, making the saddle feel higher until compensated',
      ],
      coupledEffects: [
        {
          parameter: 'Effective Saddle Height',
          deltaText: `Drop saddle ~${Math.max(2, Math.round(cleatCoupling.recommendedSaddleDropMm))} mm`,
          reason: `A 6 mm rearward cleat move at ${Math.round(kinematics.footPitchBdcDeg)}° toe-down lowers the ankle ~${cleatCoupling.ankleDropMm.toFixed(1)} mm.`,
        },
      ],
      wrenchSteps: [
        {
          stepNumber: 1,
          action: 'Trace current cleat outline onto shoe sole with a paint pen or masking tape so you have a repeatable reference.',
          toolSpec: 'Paint pen / masking tape',
          torqueSpec: 'N/A',
          safetyGuardrail: 'Never change both fore-aft and rotation simultaneously without marking baseline.',
        },
        {
          stepNumber: 2,
          action: 'Loosen cleat bolts half a turn, slide cleat 5–8 mm rearward (target 7–16 mm behind 1st MTP or midway between 1st & 5th MTP), align to natural heel angle, and re-torque.',
          toolSpec: '4 mm hex key + torque wrench',
          torqueSpec: '5.5–6 Nm (Look/SPD-SL typical; check shoe sole limit)',
          safetyGuardrail: 'Verify cleat bolts do not protrude into carbon outsole; use thin thread grease if specified.',
        },
      ],
      simulatedBikePatch: {
        cleatForeAftOffsetMm: bike.cleatForeAftOffsetMm - 6,
      },
    });
  }

  // --- STEP 2: SADDLE HEIGHT, SETBACK, TILT & WIDTH ---
  const targetBdcMid = (targets.bdcKneeFlexion.min + targets.bdcKneeFlexion.max) / 2;
  const saddleCalc = computeSaddleHeightAdjustmentMm(
    rider.femurLengthMm,
    rider.tibiaLengthMm,
    kinematics.bdcKneeFlexion3DAdjustedDeg,
    targetBdcMid
  );

  if (hasFinding('compensated_high_saddle')) {
    const dropMm = -4;
    const coupling = seatpostExtensionCoupling(dropMm, bike.seatTubeAngleDeg);
    recommendations.push({
      id: 'rec_saddle_drop_compensated',
      hierarchyStep: 2,
      hierarchyLabel: 'Step 2 — Saddle Height, Setback & Tilt',
      priority: 'primary',
      component: 'saddle_height',
      title: 'Lower Saddle 4 mm to Eliminate Compensated Reach',
      exactDelta: '-4 mm along seatpost',
      clampedStepNote: 'Clamped to 3–5 mm safe single-iteration step; re-film to confirm ankle pitch relaxes into 5°–20°.',
      whyItMatters:
        'Toe-down pointing (>22°) and pelvic rocking mask an overly high saddle. Dropping 4 mm restores stable pelvic anchoring and efficient power transfer.',
      expectedBenefits: [
        'Reduces hip vertical rocking (<15 mm target) and posterior knee / hamstring tension',
        'Allows natural 5°–20° foot pitch and improves VO2 economy',
      ],
      tradeOffs: [
        'May feel slightly compact for the first 2–3 rides during neuromuscular relearning',
        `Slightly decreases horizontal setback by ${Math.abs(coupling.deltaSetbackMm).toFixed(1)} mm along your ${bike.seatTubeAngleDeg}° seat tube`,
      ],
      coupledEffects: [
        {
          parameter: 'Horizontal Setback Drift',
          deltaText: `${coupling.deltaSetbackMm.toFixed(1)} mm (moves slightly forward)`,
          reason: `ΔSetback = Δs · cos(${bike.seatTubeAngleDeg}°)`,
        },
        {
          parameter: 'Handlebar / Pad Drop',
          deltaText: `${Math.abs(coupling.deltaVerticalMm).toFixed(1)} mm less drop`,
          reason: 'Lowering the saddle slightly opens closed hip angle at TDC.',
        },
      ],
      wrenchSteps: [
        {
          stepNumber: 1,
          action: 'Apply a strip of electrical tape flush with the seatpost collar and mark 4 mm above it with a ruler.',
          toolSpec: 'Metric ruler + electrical tape',
          torqueSpec: 'N/A',
          safetyGuardrail: 'Never eyeball seatpost height changes without a tape reference.',
        },
        {
          stepNumber: 2,
          action: 'Loosen the seatpost frame clamp, lower the post smoothly by 4 mm while keeping the saddle centered over the top tube, and torque with a calibrated torque wrench.',
          toolSpec: '4 mm or 5 mm hex torque wrench',
          torqueSpec: '5–6 Nm (5 Nm typical for carbon posts — override with printed frame spec)',
          safetyGuardrail: 'Confirm minimum insertion mark stays well below the top-tube/seat-tube junction. Use carbon assembly paste if carbon post slips; never over-tighten.',
        },
      ],
      simulatedBikePatch: {
        saddleHeightMm: bike.saddleHeightMm + dropMm,
      },
    });
  } else if (hasFinding('saddle_too_high') || hasFinding('saddle_too_low')) {
    const stepMm = saddleCalc.clampedStepMm || (hasFinding('saddle_too_low') ? 4 : -4);
    const dir = stepMm > 0 ? 'Raise' : 'Lower';
    const coupling = seatpostExtensionCoupling(stepMm, bike.seatTubeAngleDeg);
    recommendations.push({
      id: 'rec_saddle_height',
      hierarchyStep: 2,
      hierarchyLabel: 'Step 2 — Saddle Height, Setback & Tilt',
      priority: 'primary',
      component: 'saddle_height',
      title: `${dir} Saddle ${Math.abs(stepMm)} mm (Target ${targets.bdcKneeFlexion.min}°–${targets.bdcKneeFlexion.max}° BDC Flexion)`,
      exactDelta: `${stepMm > 0 ? '+' : ''}${stepMm} mm along seatpost`,
      clampedStepNote: saddleCalc.requiresMultipleIterations
        ? `Total geometric delta is ${saddleCalc.exactTotalDeltaMm > 0 ? '+' : ''}${saddleCalc.exactTotalDeltaMm.toFixed(1)} mm (sensitivity ${Math.abs(saddleCalc.sensitivityMmPerDeg).toFixed(2)} mm/°). Clamped to ${Math.abs(stepMm)} mm for this iteration — re-film before a second step.`
        : `Two-link inverse-kinematic delta: ${saddleCalc.exactTotalDeltaMm > 0 ? '+' : ''}${saddleCalc.exactTotalDeltaMm.toFixed(1)} mm (${Math.abs(saddleCalc.sensitivityMmPerDeg).toFixed(2)} mm/°).`,
      whyItMatters:
        stepMm > 0
          ? 'Raising a low saddle opens knee flexion into the validated efficiency band and lowers anterior patellar shear.'
          : 'Lowering a high saddle prevents hamstring over-stretching, outer-knee band friction near 30°, and pelvic rocking.',
      expectedBenefits:
        stepMm > 0
          ? [
              'Reduces front-of-knee mechanical compression during seated climbing and commuting',
              'Improves gross pedaling efficiency and VO2 economy',
            ]
          : [
              'Eliminates posterior knee / hamstring over-extension and lateral knee tension',
              'Stabilizes pelvic support for sustained high-power efforts',
            ],
      tradeOffs: [
        `${dir === 'Raise' ? 'Increases' : 'Reduces'} horizontal saddle setback by ${Math.abs(coupling.deltaSetbackMm).toFixed(1)} mm along your ${bike.seatTubeAngleDeg}° seat tube`,
        `${dir === 'Raise' ? 'Increases' : 'Reduces'} effective handlebar drop by ${Math.abs(coupling.deltaVerticalMm).toFixed(1)} mm`,
      ],
      coupledEffects: [
        {
          parameter: 'Horizontal Setback Drift',
          deltaText: `${coupling.deltaSetbackMm > 0 ? '+' : ''}${coupling.deltaSetbackMm.toFixed(1)} mm`,
          reason: `Angled ${bike.seatTubeAngleDeg}° seat tube couples vertical and horizontal travel.`,
        },
        {
          parameter: 'Effective Bar/Pad Drop',
          deltaText: `${coupling.deltaVerticalMm > 0 ? '+' : ''}${coupling.deltaVerticalMm.toFixed(1)} mm`,
          reason: `ΔY = ${stepMm} · sin(${bike.seatTubeAngleDeg}°)`,
        },
      ],
      wrenchSteps: [
        {
          stepNumber: 1,
          action: `Mark current seatpost collar line with electrical tape and measure ${Math.abs(stepMm)} mm ${stepMm > 0 ? 'down on the post' : 'up from the collar'}.`,
          toolSpec: 'Metric ruler + electrical tape',
          torqueSpec: 'N/A',
          safetyGuardrail: 'Confirm minimum insertion depth remains safely inside the frame before raising.',
        },
        {
          stepNumber: 2,
          action: `Loosen frame clamp, ${dir.toLowerCase()} seatpost ${Math.abs(stepMm)} mm, align saddle straight with top tube, and torque evenly.`,
          toolSpec: '4 mm or 5 mm hex torque wrench',
          torqueSpec: '5–6 Nm (5 Nm typical carbon — manufacturer spec overrides)',
          safetyGuardrail: 'Use carbon grip paste on carbon posts; never exceed printed frame clamp torque.',
        },
      ],
      simulatedBikePatch: {
        saddleHeightMm: bike.saddleHeightMm + stepMm,
        saddleSetbackMm: Number((bike.saddleSetbackMm + coupling.deltaSetbackMm).toFixed(1)),
      },
    });
  }

  // Saddle Setback (if Balance Test pitched forward)
  if (rider.balanceTest === 'pitched_forward') {
    const moveBackMm = 10;
    const heightCoupling = saddleForeAftHeightCoupling(
      -moveBackMm,
      bike.saddleHeightMm,
      bike.seatTubeAngleDeg
    );
    recommendations.push({
      id: 'rec_saddle_setback',
      hierarchyStep: 2,
      hierarchyLabel: 'Step 2 — Saddle Height, Setback & Tilt',
      priority: 'primary',
      component: 'saddle_setback',
      title: 'Move Saddle Rearward 10 mm to Restore Weight Balance',
      exactDelta: '+10 mm rearward on rails',
      whyItMatters:
        'Pitching forward during the Balance Test shows excess upper-body weight (>20% BW) loading your hands and locking your elbows.',
      expectedBenefits: [
        'Centers weight distribution (~40/60 front/rear) to relieve ulnar/median hand pressure',
        'Unlocks elbows and reduces upper-trapezius and neck bracing',
      ],
      tradeOffs: [
        'Increases effective BB-to-saddle distance — requires a small compensating saddle drop',
        'Slightly increases reach to the bars unless paired with cockpit tuning',
      ],
      coupledEffects: [
        {
          parameter: 'Compensating Saddle Height',
          deltaText: `${heightCoupling.compensatingRaiseMm.toFixed(1)} mm (drop saddle ~${Math.abs(Math.round(heightCoupling.compensatingRaiseMm))} mm)`,
          reason: `Moving 10 mm rearward on a ${bike.seatTubeAngleDeg}° seat tube increases effective leg reach by ~${Math.abs(heightCoupling.exactEffectiveHeightChangeMm).toFixed(1)} mm.`,
        },
      ],
      wrenchSteps: [
        {
          stepNumber: 1,
          action: 'Check rail scale marks and ensure at least 10 mm of clamping travel remains inside the printed max/min limit lines.',
          toolSpec: 'Visual check + phone digital level',
          torqueSpec: 'N/A',
          safetyGuardrail: ovalRailWarning,
        },
        {
          stepNumber: 2,
          action: 'Loosen saddle rail clamp bolts, slide saddle 10 mm rearward, verify 0° to −1.5° level tilt with a digital inclinometer across the flat sitting zone, and torque bolts alternately.',
          toolSpec: '4/5 mm hex torque wrench + digital level',
          torqueSpec: railTorque,
          safetyGuardrail: 'Drop seatpost ~3 mm after sliding back 10 mm to keep BDC knee flexion constant.',
        },
      ],
      simulatedBikePatch: {
        saddleSetbackMm: bike.saddleSetbackMm + 10,
        saddleNoseSetbackMm: bike.saddleNoseSetbackMm + 10,
        saddleHeightMm: Math.round(bike.saddleHeightMm + heightCoupling.compensatingRaiseMm),
      },
    });
  }

  // Saddle Tilt check
  if (bike.saddleTiltDeg < -3 || bike.saddleTiltDeg > 0.5) {
    const targetTilt = bike.discipline === 'ttt' ? -1.5 : -0.5;
    recommendations.push({
      id: 'rec_saddle_tilt',
      hierarchyStep: 2,
      hierarchyLabel: 'Step 2 — Saddle Height, Setback & Tilt',
      priority: 'secondary',
      component: 'saddle_tilt',
      title: `Set Saddle Tilt to ${targetTilt}° (Neutral Sitting Zone)`,
      exactDelta: `${bike.saddleTiltDeg}° → ${targetTilt}°`,
      whyItMatters:
        bike.saddleTiltDeg < -3
          ? 'Nose-down tilt steeper than −2° to −3° pushes you forward off the saddle (a 10° slope raises triceps load by 23%) and drives hand pressure.'
          : 'Nose-up saddle tilt elevates perineal soft-tissue compression and restricts anterior pelvic tilt.',
      expectedBenefits: [
        'Anchors pelvis firmly during surges without constant forward sliding',
        'Balances sit-bone support while relieving soft-tissue and arm-bracing load',
      ],
      tradeOffs: ['Requires 2–3 rides to verify soft-tissue comfort at full tempo effort.'],
      coupledEffects: [],
      wrenchSteps: [
        {
          stepNumber: 1,
          action: `Place a rigid hardcover book or straightedge across the main sitting zone (not the upturned tail) and use a smartphone level app to dial ${targetTilt}°.`,
          toolSpec: 'Hardcover book + smartphone inclinometer + hex torque wrench',
          torqueSpec: railTorque,
          safetyGuardrail: ovalRailWarning,
        },
      ],
      simulatedBikePatch: {
        saddleTiltDeg: targetTilt,
      },
    });
  }

  // --- STEP 3: CRANK LENGTH AUDIT ---
  if (hasFinding('cranks_too_long') && bike.crankLengthMm > 155) {
    const targetCrank = Math.max(155, bike.crankLengthMm - 7.5);
    const crankFx = crankLengthChangeEffects(bike.crankLengthMm, targetCrank);
    recommendations.push({
      id: 'rec_crank_shorten',
      hierarchyStep: 3,
      hierarchyLabel: 'Step 3 — Crank Length Audit',
      priority: 'upgrade',
      component: 'cranks',
      title: `Shorten Cranks ${bike.crankLengthMm} mm → ${targetCrank} mm`,
      exactDelta: `-${crankFx.deltaCrankMm} mm crank length`,
      whyItMatters:
        'Peer-reviewed biomechanics confirm no meaningful power loss across 165–175 mm cranks, while shorter cranks immediately open top-of-stroke hip and knee clearance.',
      expectedBenefits: [
        `Adds +${crankFx.tdcVerticalClearanceGainMm.toFixed(1)} mm vertical TDC clearance (~+${crankFx.estimatedTdcHipOpenDeg.toFixed(1)}° geometric hip opening; 4°–6° dynamic with improved pelvic tilt)`,
        `Adds +${crankFx.corneringClearanceGainMm.toFixed(1)} mm pedal cornering clearance and lowers lumbar flexion strain`,
      ],
      tradeOffs: [
        `Requires raising saddle 1:1 by +${crankFx.saddleRaiseRequiredMm.toFixed(1)} mm (increasing bar drop unless spacers are added)`,
        `Feels ${crankFx.gearingPercentHarder.toFixed(1)}% harder per gear at identical RPM — spin ~${crankFx.matchedCadenceFrom90Rpm.toFixed(1)} rpm vs 90 rpm to match pedal speed`,
      ],
      coupledEffects: [
        {
          parameter: 'Required Saddle Height Raise',
          deltaText: `+${crankFx.saddleRaiseRequiredMm.toFixed(1)} mm (1:1 with crank reduction)`,
          reason: 'Keeps bottom-of-stroke knee extension unchanged.',
        },
      ],
      wrenchSteps: [
        {
          stepNumber: 1,
          action: `Install ${targetCrank} mm crankset matching your bottom-bracket spindle standard (e.g., Shimano Hollowtech II / SRAM DUB), then immediately raise seatpost +${crankFx.saddleRaiseRequiredMm.toFixed(1)} mm.`,
          toolSpec: 'Crank-specific BB/preload tools + 40–54 Nm torque wrench (or LBS install)',
          torqueSpec: 'Follow crank manufacturer pinch-bolt (12–14 Nm Shimano) or main spindle (40–54 Nm DUB) spec',
          safetyGuardrail: 'Re-index front derailleur height only if chainring tooth count changes; re-film after raising saddle.',
        },
      ],
      simulatedBikePatch: {
        crankLengthMm: targetCrank,
        saddleHeightMm: bike.saddleHeightMm + crankFx.saddleRaiseRequiredMm,
      },
    });
  }

  // --- STEP 4: COCKPIT STACK FIRST, THEN REACH, THEN ANGLE ---
  const needsHigherCockpit =
    hasFinding('excessive_cockpit_drop') ||
    (hasFinding('reach_or_setback_overload') && rider.balanceTest !== 'pitched_forward') ||
    kinematics.torsoAngleMeanDeg < targets.torsoAngle.min - 2;

  if (needsHigherCockpit) {
    const canFlipStem = bike.discipline !== 'ttt' && bike.stemAngleDeg < 0;
    const flip = stemFlipDelta(bike.stemLengthMm, bike.stemAngleDeg, bike.headTubeAngleDeg);
    const spacerAddMm = 10;
    const spacerFx = spacerStackReachCoupling(spacerAddMm, bike.headTubeAngleDeg);
    const carbonSpacerLimitHit =
      bike.hasCarbonSteerer && bike.spacersBelowStemMm + spacerAddMm > 35;

    const canMoveSpacers = !carbonSpacerLimitHit && bike.spacersAboveStemMm >= spacerAddMm;
    const useFlip = canFlipStem && (!canMoveSpacers || flip.deltaStackMm >= 12);

    if (bike.discipline !== 'ttt' && !useFlip && !canMoveSpacers) {
      recommendations.push({
        id: 'rec_cockpit_verify',
        hierarchyStep: 4,
        hierarchyLabel: 'Step 4 — Cockpit Stack, Reach & Angle',
        priority: 'verification',
        component: 'verify',
        title: 'Check available steerer length before raising the bars',
        exactDelta: 'Hold current setup',
        whyItMatters: carbonSpacerLimitHit
          ? 'Moving another 10 mm below the stem would exceed the app’s carbon steerer limit.'
          : 'Your setup has less than 10 mm of spacers available above the stem.',
        expectedBenefits: ['Keeps the stem clamp supported by the steerer.'],
        tradeOffs: ['A different stem or bar may be needed.'],
        coupledEffects: [],
        wrenchSteps: [{
          stepNumber: 1,
          action: 'Have a mechanic check the stem, steerer and permitted spacer stack.',
          toolSpec: 'Manufacturer instructions',
          torqueSpec: 'No fasteners adjusted',
          safetyGuardrail: 'Leave the spacers in place until the manufacturer limits are confirmed.',
        }],
      });
    } else {
      recommendations.push({
        id: 'rec_cockpit_stack',
        hierarchyStep: 4,
        hierarchyLabel: 'Step 4 — Cockpit Stack, Reach & Angle',
        priority: 'primary',
        component: 'cockpit_stack',
        title:
          bike.discipline === 'ttt'
            ? 'Raise Aero Arm Pads +15 mm Before Adjusting Tilt'
            : useFlip
              ? `Flip Existing ${bike.stemLengthMm} mm ${bike.stemAngleDeg}° Stem to +${Math.abs(bike.stemAngleDeg)}° (Zero Cost)`
              : 'Add +10 mm Headset Spacers Under Stem',
        exactDelta:
          bike.discipline === 'ttt'
            ? '+15 mm pad stack'
            : useFlip
              ? `+${flip.deltaStackMm.toFixed(1)} mm stack / ${flip.deltaReachMm.toFixed(1)} mm reach`
              : `+${spacerFx.deltaStackMm.toFixed(1)} mm stack / ${spacerFx.deltaReachMm.toFixed(1)} mm reach`,
        whyItMatters:
          bike.discipline === 'ttt'
            ? 'Raising pads opens your closed hip angle and restores breathing space and surge power—preventing catastrophic base-bar sit-ups (+0.10 m² CdA penalty).'
            : 'Modestly raising bar stack unlocks your elbows (15°–30° bend), reduces cervical extension, and lets you sustain fast aero-hoods (~35 W saved at 45 km/h) comfortably.',
        expectedBenefits:
          bike.discipline === 'ttt'
            ? [
                'Opens closed hip angle at TDC to preserve threshold power',
                'Reduces neck/upper-trapezius fatigue over 3–6 hour Ironman / TTT durations',
              ]
            : [
                'Relieves hypothenar/wrist pressure and upper-trapezius tension',
                'Enables sustainable aero-hoods posture on road or <20° cervical sightlines in commuter traffic',
              ],
        tradeOffs:
          bike.discipline === 'ttt'
            ? ['Slightly raises frontal area unless paired with narrower pads and relaxed head tuck.']
            : ['Raises upright torso slightly (~2°–4°); on road bikes, aero-hoods remain faster than slammed straight-arm hoods.'],
        coupledEffects: [
          {
            parameter: 'Coupled Reach Reduction',
            deltaText:
              bike.discipline === 'ttt'
                ? 'Re-verify pad reach directly under shoulders'
                : useFlip
                  ? `${flip.deltaReachMm.toFixed(1)} mm shorter reach (automatic)`
                  : `${spacerFx.deltaReachMm.toFixed(1)} mm shorter reach (ΔReach = -Δh · cos(${bike.headTubeAngleDeg}°))`,
            reason: 'Raising bars along the head tube or flipping stem positively also shortens reach slightly.',
          },
        ],
        wrenchSteps:
          bike.discipline === 'ttt'
            ? [
                {
                  stepNumber: 1,
                  action: 'Install 15 mm aero-riser pedestals under both arm-pad brackets with matching longer stainless/titanium bolts (minimum 1.5× bolt diameter thread engagement).',
                  toolSpec: '4 mm or 5 mm hex torque wrench',
                  torqueSpec: '5–6 Nm (verify aero bar manufacturer limit)',
                  safetyGuardrail: 'Check UCI pad-to-tip vertical differential limit (100/120/140 mm) if racing UCI rules.',
                },
              ]
            : [
                {
                  stepNumber: 1,
                  action: 'Loosen the two stem steerer clamp bolts first, then unscrew and remove the top-cap preload bolt and cap.',
                  toolSpec: '4 mm or 5 mm hex key',
                  torqueSpec: 'Loosen only',
                  safetyGuardrail: bike.hasCarbonSteerer
                    ? `CARBON STEERER GUARDRAIL: Keep total spacers below stem ≤30–40 mm (currently ${bike.spacersBelowStemMm} mm) and above stem ≤0–5 mm so the internal compression expander plug fully supports the stem clamp. Never use a star nut in carbon.`
                    : 'Ensure steerer tube terminates 0–3 mm below the top cap/spacer lip.',
                },
                {
                  stepNumber: 2,
                  action: useFlip
                    ? 'Remove faceplate carefully (keeping brake cables un-kinked), flip stem to positive rise, re-attach handlebar with equal faceplate gap top and bottom.'
                    : 'Move 10 mm of headset spacers from above the stem to below the stem (if steerer length permits).',
                  toolSpec: '4 mm hex torque wrench',
                  torqueSpec: '5–6 Nm faceplate bolts (cross-pattern, alternate evenly)',
                  safetyGuardrail: 'Always use a calibrated low-range torque wrench on carbon handlebars.',
                },
                {
                  stepNumber: 3,
                  action: 'Reinstall top cap and tighten JUST enough to remove headset play (test by squeezing front brake and rocking bike fore-aft). Align stem straight over front tire, then torque steerer clamp bolts alternately.',
                  toolSpec: '4/5 mm hex torque wrench',
                  torqueSpec: 'Top cap: 1.5–2.0 Nm (max ~4 Nm) | Steerer clamp: 5–6 Nm alternating',
                  safetyGuardrail: 'Never overtighten top cap — it only sets bearing preload, not stem clamping.',
                },
              ],
        simulatedBikePatch:
          bike.discipline === 'ttt'
            ? { cockpitStackMm: bike.cockpitStackMm + 15 }
            : useFlip
              ? {
                  stemAngleDeg: Math.abs(bike.stemAngleDeg),
                  cockpitStackMm: Math.round(bike.cockpitStackMm + flip.deltaStackMm),
                  cockpitReachMm: Math.round(bike.cockpitReachMm + flip.deltaReachMm),
                }
              : {
                  spacersBelowStemMm: bike.spacersBelowStemMm + spacerAddMm,
                  spacersAboveStemMm: bike.spacersAboveStemMm - spacerAddMm,
                  cockpitStackMm: Math.round(bike.cockpitStackMm + spacerFx.deltaStackMm),
                  cockpitReachMm: Math.round(bike.cockpitReachMm + spacerFx.deltaReachMm),
                },
      });
    }
  }

  // TTT Extension Tilt
  if (hasFinding('ttt_forearm_pitch')) {
    const targetTilt = 16;
    recommendations.push({
      id: 'rec_ttt_tilt',
      hierarchyStep: 4,
      hierarchyLabel: 'Step 4 — Cockpit Stack, Reach & Angle',
      priority: 'secondary',
      component: 'cockpit_angle',
      title: `Dial TTT Extension Tilt to ${targetTilt}° (High-Hands Sweet Spot)`,
      exactDelta: `${bike.extensionTiltDeg}° → ${targetTilt}°`,
      whyItMatters:
        '15°–20° upward extension tilt aligns wrists in a neutral handshake posture, closes the chest cavity aerodynamically, and maintains paceline sightlines.',
      expectedBenefits: [
        'Estimated 14–25 W aero savings at 50 km/h vs flat extensions (validate via field/CdA test)',
        'Reduces forearm/wrist fatigue during 3–6 hour Ironman or TTT efforts',
      ],
      tradeOffs: ['Tilts beyond 25° can reduce crosswind stability and forward visibility in pacelines.'],
      coupledEffects: [
        {
          parameter: 'Pad-to-Tip Vertical Diff',
          deltaText: 'Verify ≤100 / 120 / 140 mm under UCI Cat 1/2/3',
          reason: 'Angling extensions upward increases tip height relative to pad center.',
        },
      ],
      wrenchSteps: [
        {
          stepNumber: 1,
          action: `Install angled tilt wedges (${targetTilt}°) beneath armrest/extension cradle in 3°–5° increments and verify both extensions match symmetrically with a digital level.`,
          toolSpec: '4 mm hex torque wrench + digital inclinometer',
          torqueSpec: '5–6 Nm (carbon extensions — check printed spec)',
          safetyGuardrail: 'Keep extension inclination ≤30° for UCI legality.',
        },
      ],
      simulatedBikePatch: {
        extensionTiltDeg: targetTilt,
      },
    });
  }

  // Gravel Commuter Cargo & Tire Compliance
  if (bike.discipline === 'gravel_commuter') {
    const psi = computeGravelTirePressurePsi(
      rider.weightKg,
      bike.cargoWeightKg,
      bike.tireWidthMm,
      bike.tubeless
    );
    if (hasFinding('commuter_heavy_backpack')) {
      recommendations.push({
        id: 'rec_commuter_cargo',
        hierarchyStep: 4,
        hierarchyLabel: 'Step 4 — Commuter Ergonomics & Compliance',
        priority: 'secondary',
        component: 'cargo_tires',
        title: 'Shift Work Cargo to Low-Mounted Rear Panniers & Tune Tire Pressure',
        exactDelta: `Panniers + ${psi.frontPsi} F / ${psi.rearPsi} R psi`,
        whyItMatters:
          'Removing >10% BW backpacks eliminates spinal compression, lowers center of gravity, reduces upper-trap strain, and pairs with 38–45 mm tires for vibration damping.',
        expectedBenefits: [
          'Eliminates backpack shoulder asymmetry, back sweat, and lumbar fatigue',
          `Optimal ${psi.frontPsi} psi front / ${psi.rearPsi} psi rear reduces hand-nerve vibration and rolling oxygen cost`,
        ],
        tradeOffs: ['Requires rear rack and bilaterally balanced panniers cleared behind heel arc.'],
        coupledEffects: [],
        wrenchSteps: [
          {
            stepNumber: 1,
            action: 'Mount rear panniers aft enough to clear your heel through a full 360° crank stroke, balance left/right load evenly, and confirm zero play with a quick "rattle test".',
            toolSpec: '4/5 mm hex key + digital tire pressure gauge',
            torqueSpec: 'Rack eyelet bolts: 5–6 Nm',
            safetyGuardrail: 'Check tire sidewall min/max psi; adjust +3–4 psi per +10 kg added load.',
          },
        ],
        simulatedBikePatch: {
          cargoMode: 'rear_panniers',
        },
      });
    }
  }

  // Always include Step 5 — Re-Film Verification
  recommendations.push({
    id: 'rec_refilm_verify',
    hierarchyStep: 5,
    hierarchyLabel: 'Step 5 — Re-Film & Confirm Trend',
    priority: 'verification',
    component: 'verify',
    title: 'Capture a Fresh 15-Second Verification Clip After One Single Change',
    exactDelta: '1 change → 15 s clip @ ≥60 fps',
    whyItMatters:
      'Monocular 2D video carries ±2°–3° measurement noise, so tracking relative trend across single-variable clips is far more reliable than stacking multiple blind changes.',
    expectedBenefits: [
      'Confirms kinematic movement matches mathematical prediction before moving to the next contact point',
      'Builds a timestamped progression log across your 14–28 day adaptation block',
    ],
    tradeOffs: ['Takes 5 minutes on the trainer per adjustment step.'],
    coupledEffects: [],
    wrenchSteps: [
      {
        stepNumber: 1,
        action: 'Warm up 5–10 minutes at your discipline effort, keep tripod fixed 2.5–4.0 m perpendicular to the bike, and record 15 s (20–25 revolutions) at 1080p 60 fps.',
        toolSpec: 'Smartphone on tripod + front wheel riser block',
        torqueSpec: 'Double-check all adjusted bolts with torque wrench before riding',
        safetyGuardrail: 'Verify pedal-circle aspect ratio ≥0.985 before comparing against previous session.',
      },
    ],
  });

  return {
    recommendations,
    adaptationPlan: buildAdaptationTimeline(bike.discipline),
  };
}

export function buildAdaptationTimeline(discipline: Discipline): AdaptationPhase[] {
  const isTTT = discipline === 'ttt';
  return [
    {
      phase: 'Phase 1 — Early Neural Reset',
      days: 'Days 1–3',
      volumeGuidance: 'Cut weekly volume by 30%–40%; cap rides at ≤60 minutes.',
      intensityGuidance: 'Easy aerobic spinning only; avoid steep climbs, standing surges, and maximal sprints.',
      checklist: [
        'Expect a slightly unfamiliar or "hollow" pedal feel as glutes and hip flexors recruit differently.',
        'Distinguish normal muscular fatigue from sharp joint discomfort (log any joint irritation immediately).',
        ...(isTTT
          ? ['Look forward at road level on the trainer rather than down at a floor screen.']
          : []),
      ],
    },
    {
      phase: 'Phase 2 — Motor Pattern Reinforcement',
      days: 'Days 4–7',
      volumeGuidance: 'Resume moderate endurance ride volume.',
      intensityGuidance: 'Add 20–30 minutes of low-load, high-cadence (90–100 rpm) spinning.',
      checklist: [
        'Focus on smooth bottom-of-stroke transition without exaggerated toe-down pointing.',
        ...(isTTT
          ? ['Accumulate 60%–70% of indoor cycling time in the aero extensions to build neck/shoulder durability.']
          : ['Alternate hand positions every 10–15 min and stand 20–30 s regularly.']),
      ],
    },
    {
      phase: 'Phase 3 — Fatigue Durability Test',
      days: 'Days 8–14',
      volumeGuidance: 'Reintroduce moderate tempo plus one 2–3 hour fatigue test ride.',
      intensityGuidance: 'Hold race/commute pacing late in the ride to surface posture drift.',
      checklist: [
        isTTT
          ? 'Run the 6-Hour Endurance Monitor on your long trainer ride to track aero-hold % and sit-up episodes.'
          : 'Check late-ride hand pressure, lumbar stiffness, and cervical comfort after 90+ minutes.',
        'Note whether initial sensations have settled cleanly.',
      ],
    },
    {
      phase: 'Phase 4 — Structural Maturation & Re-Film',
      days: 'Weeks 3–4',
      volumeGuidance: 'Full training load and race-pace intervals.',
      intensityGuidance: 'Race-specific efforts (70–85% MAP for TTT; tempo/climbs for Road).',
      checklist: [
        'Capture a fresh 15-second verification clip to confirm you have not drifted back into prior compensations.',
        'Re-torque seatpost and stem fasteners after ~200 km of riding.',
      ],
    },
  ];
}
