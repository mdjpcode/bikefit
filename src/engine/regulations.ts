import type { BikeConfig, RegulatoryCheckItem, RegulatoryReport, TTTRuleset } from './types';

const TTT_RULESET_META: Record<
  TTTRuleset,
  {
    label: string;
    minSetbackMm: number;
    maxSetbackMm?: number;
    maxExtReachMm: number;
    maxPadToTipDiffMm: number;
    maxArmrestTiltDeg: number;
    maxArmrestSizeMm: number;
    minLeadingPadToTipMm: number;
    maxSaddleTiltDeg: number;
    minBasebarWidthMm: number;
    maxBasebarWidthMm?: number;
    unrestricted?: boolean;
    attestationNote?: string;
  }
> = {
  uci_cat1: {
    label: 'UCI 2026 TT Category 1 (< 180.0 cm)',
    minSetbackMm: 50,
    maxExtReachMm: 800,
    maxPadToTipDiffMm: 100,
    maxArmrestTiltDeg: 30,
    maxArmrestSizeMm: 125,
    minLeadingPadToTipMm: 180,
    maxSaddleTiltDeg: 9,
    minBasebarWidthMm: 350,
  },
  uci_cat2: {
    label: 'UCI 2026 TT Category 2 (180.0–189.9 cm)',
    minSetbackMm: 50,
    maxExtReachMm: 830,
    maxPadToTipDiffMm: 120,
    maxArmrestTiltDeg: 30,
    maxArmrestSizeMm: 125,
    minLeadingPadToTipMm: 180,
    maxSaddleTiltDeg: 9,
    minBasebarWidthMm: 350,
    attestationNote:
      'Requires doctor-signed height attestation uploaded to UCI ≥15 days before competition + top-tube Cat 2 label.',
  },
  uci_cat3: {
    label: 'UCI 2026 TT Category 3 (≥ 190.0 cm)',
    minSetbackMm: 50,
    maxExtReachMm: 850,
    maxPadToTipDiffMm: 140,
    maxArmrestTiltDeg: 30,
    maxArmrestSizeMm: 125,
    minLeadingPadToTipMm: 180,
    maxSaddleTiltDeg: 9,
    minBasebarWidthMm: 350,
    attestationNote:
      'Requires doctor-signed height attestation uploaded to UCI ≥15 days before competition + top-tube Cat 3 label.',
  },
  uci_default: {
    label: 'UCI 2026 TT Default (Morphological Setback < 50 mm)',
    minSetbackMm: 0,
    maxExtReachMm: 750,
    maxPadToTipDiffMm: 100,
    maxArmrestTiltDeg: 30,
    maxArmrestSizeMm: 125,
    minLeadingPadToTipMm: 180,
    maxSaddleTiltDeg: 9,
    minBasebarWidthMm: 350,
    attestationNote:
      'Only one morphological exemption permitted: combining <50 mm setback with extended reach is prohibited.',
  },
  ironman_wt: {
    label: 'World Triathlon / IRONMAN 2026 (Draft-Illegal)',
    minSetbackMm: -50,
    maxSetbackMm: 150,
    maxExtReachMm: 9999,
    maxPadToTipDiffMm: 9999,
    maxArmrestTiltDeg: 90,
    maxArmrestSizeMm: 999,
    minLeadingPadToTipMm: 0,
    maxSaddleTiltDeg: 15,
    minBasebarWidthMm: 0,
    maxBasebarWidthMm: 500,
  },
  uk_ctt: {
    label: 'UK CTT (England & Wales Club / Open TT)',
    minSetbackMm: -999,
    maxExtReachMm: 9999,
    maxPadToTipDiffMm: 9999,
    maxArmrestTiltDeg: 90,
    maxArmrestSizeMm: 999,
    minLeadingPadToTipMm: 0,
    maxSaddleTiltDeg: 25,
    minBasebarWidthMm: 0,
    unrestricted: true,
  },
};

export function evaluateRegulatoryCompliance(bike: BikeConfig): RegulatoryReport {
  if (bike.discipline === 'ttt') {
    const spec = TTT_RULESET_META[bike.tttRuleset];
    if (spec.unrestricted) {
      return {
        rulesetLabel: spec.label,
        applicable: true,
        allPassed: true,
        items: [
          {
            id: 'ctt_exempt',
            rule: 'Dimensional Jig Exemption',
            measuredText: 'Unrestricted',
            limitText: 'Safe roadworthy setup',
            passed: true,
            note: 'England & Wales club/open CTT events are exempt from UCI jig limits (National Championships & Scotland SCU enforce UCI rules).',
          },
        ],
      };
    }

    if (bike.tttRuleset === 'ironman_wt') {
      const items: RegulatoryCheckItem[] = [
        {
          id: 'im_setback',
          rule: 'Saddle Nose Position vs BB',
          measuredText: `${bike.saddleNoseSetbackMm >= 0 ? '+' : ''}${bike.saddleNoseSetbackMm} mm`,
          limitText: '-50 mm ahead to +150 mm behind BB',
          passed: bike.saddleNoseSetbackMm >= -50 && bike.saddleNoseSetbackMm <= 150,
        },
        {
          id: 'im_basebar',
          rule: 'Basebar Max Width',
          measuredText: `${bike.basebarWidthMm} mm`,
          limitText: '≤ 500 mm wide (bar ends plugged)',
          passed: bike.basebarWidthMm <= 500,
        },
        {
          id: 'im_extensions',
          rule: 'Extensions Past Front Wheel',
          measuredText: `${bike.extensionTipReachMm} mm BB-to-tip`,
          limitText: 'Must not extend past front wheel leading edge',
          passed: bike.extensionTipReachMm <= 920,
          note: 'Verify visually against front tire leading edge; bento box height ≤ 100 mm.',
        },
      ];
      return {
        rulesetLabel: spec.label,
        applicable: true,
        allPassed: items.every((i) => i.passed),
        items,
      };
    }

    // UCI 2026 TT checks
    const items: RegulatoryCheckItem[] = [
      {
        id: 'uci_setback',
        rule: 'Saddle Nose Setback (BB → Nose)',
        measuredText: `${bike.saddleNoseSetbackMm} mm`,
        limitText: `≥ ${spec.minSetbackMm} mm behind BB`,
        passed: bike.saddleNoseSetbackMm >= spec.minSetbackMm,
        note: spec.attestationNote,
      },
      {
        id: 'uci_reach',
        rule: 'Max Extension Reach (BB → Tip incl. Shifters)',
        measuredText: `${bike.extensionTipReachMm} mm`,
        limitText: `≤ ${spec.maxExtReachMm} mm`,
        passed: bike.extensionTipReachMm <= spec.maxExtReachMm,
      },
      {
        id: 'uci_pad_tip_diff',
        rule: 'Pad-to-Tip Vertical Difference',
        measuredText: `${bike.padToTipVerticalDiffMm} mm`,
        limitText: `≤ ${spec.maxPadToTipDiffMm} mm`,
        passed: bike.padToTipVerticalDiffMm <= spec.maxPadToTipDiffMm,
      },
      {
        id: 'uci_tilt',
        rule: 'Max Armrest / Extension Inclination',
        measuredText: `${bike.extensionTiltDeg}°`,
        limitText: `≤ ${spec.maxArmrestTiltDeg}°`,
        passed: bike.extensionTiltDeg <= spec.maxArmrestTiltDeg,
      },
      {
        id: 'uci_armrest_dim',
        rule: 'Armrest Pad Dimensions (2-Piece)',
        measuredText: `${bike.armrestLengthMm} × ${bike.armrestWidthMm} mm`,
        limitText: `≤ ${spec.maxArmrestSizeMm} × ${spec.maxArmrestSizeMm} mm`,
        passed:
          bike.armrestLengthMm <= spec.maxArmrestSizeMm &&
          bike.armrestWidthMm <= spec.maxArmrestSizeMm,
      },
      {
        id: 'uci_leading_pad',
        rule: 'Leading Pad Edge → Extension Tip',
        measuredText: `${bike.leadingPadToTipMm} mm`,
        limitText: `≥ ${spec.minLeadingPadToTipMm} mm`,
        passed: bike.leadingPadToTipMm >= spec.minLeadingPadToTipMm,
      },
      {
        id: 'uci_saddle_tilt',
        rule: 'Saddle Tilt & Length',
        measuredText: `${bike.saddleTiltDeg}° / ${bike.saddleLengthMm} mm`,
        limitText: `±${spec.maxSaddleTiltDeg}° max; 240–300 mm (±5 mm)`,
        passed:
          Math.abs(bike.saddleTiltDeg) <= spec.maxSaddleTiltDeg &&
          bike.saddleLengthMm >= 235 &&
          bike.saddleLengthMm <= 305,
      },
      {
        id: 'uci_basebar',
        rule: 'Basebar Outer Width',
        measuredText: `${bike.basebarWidthMm} mm`,
        limitText: `≥ ${spec.minBasebarWidthMm} mm`,
        passed: bike.basebarWidthMm >= spec.minBasebarWidthMm,
      },
    ];

    return {
      rulesetLabel: spec.label,
      applicable: true,
      allPassed: items.every((i) => i.passed),
      items,
    };
  }

  if (
    (bike.discipline === 'road_race' || bike.discipline === 'road_endurance') &&
    bike.roadRuleset === 'uci_mass_start'
  ) {
    const items: RegulatoryCheckItem[] = [
      {
        id: 'uci_road_bar_outer',
        rule: 'Handlebar Outer Width (incl. Tape)',
        measuredText: `${bike.barOuterWidthMm} mm`,
        limitText: '≥ 400 mm outside-to-outside',
        passed: bike.barOuterWidthMm >= 400,
      },
      {
        id: 'uci_road_hood_inner',
        rule: 'Inner Width Between Brake Hoods',
        measuredText: `${bike.hoodInnerWidthMm} mm`,
        limitText: '≥ 280 mm (revised Sept 2025)',
        passed: bike.hoodInnerWidthMm >= 280,
      },
      {
        id: 'uci_road_flare',
        rule: 'Lateral Flare Drop Box per Side',
        measuredText: `${bike.barFlareDropMm} mm`,
        limitText: '≤ 65 mm per side',
        passed: bike.barFlareDropMm <= 65,
      },
      {
        id: 'uci_road_lever_tilt',
        rule: 'Inward Brake-Lever Tilt',
        measuredText: `${bike.brakeLeverTiltDeg}°`,
        limitText: '≤ 10° from vertical',
        passed: bike.brakeLeverTiltDeg <= 10,
      },
      {
        id: 'uci_road_setback',
        rule: 'Saddle Nose Setback',
        measuredText: `${bike.saddleNoseSetbackMm} mm`,
        limitText: '≥ 0 mm behind BB',
        passed: bike.saddleNoseSetbackMm >= 0,
      },
    ];
    return {
      rulesetLabel: 'UCI 2026 Mass-Start Road Rules (Effective 1 Jan 2026)',
      applicable: true,
      allPassed: items.every((i) => i.passed),
      items,
    };
  }

  return {
    rulesetLabel:
      bike.discipline === 'gravel_commuter'
        ? 'Open Commuter / Gravel Ergonomics (No Race Jig)'
        : 'Open Road Ergonomics (Non-UCI)',
    applicable: false,
    allPassed: true,
    items: [
      {
        id: 'open_bar_fit',
        rule: 'Anatomical Bar Width Guidance',
        measuredText: `${bike.barOuterWidthMm} mm`,
        limitText:
          bike.discipline === 'gravel_commuter'
            ? 'Shoulder width + 20 mm (12°–16° flare for traffic filtering)'
            : 'Match anatomical shoulder width',
        passed: true,
      },
    ],
  };
}
