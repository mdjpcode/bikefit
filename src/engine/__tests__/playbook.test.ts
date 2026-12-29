import { describe, expect, it } from 'vitest';
import { STARTER_GARAGE, STARTER_RIDER } from '../../services/defaults';
import { runFitAnalysis } from '../diagnostics';
import { runSimulatedKinematics } from '../simulator';
import type { BikeConfig } from '../types';

const road = STARTER_GARAGE[1];

function cockpitChange(overrides: Partial<BikeConfig>) {
  const bike = { ...road, stemAngleDeg: 6, ...overrides };
  const { summary } = runSimulatedKinematics(STARTER_RIDER, bike);
  const report = runFitAnalysis(STARTER_RIDER, bike, { ...summary, torsoAngleMeanDeg: 20 });
  return report.recommendations.find((rec) => rec.id.startsWith('rec_cockpit_'));
}

describe('Cockpit adjustments', () => {
  it('withholds unsupported spacer moves even when the stem cannot flip', () => {
    expect(cockpitChange({ spacersAboveStemMm: 5 })?.id).toBe('rec_cockpit_verify');
    expect(cockpitChange({ spacersAboveStemMm: 10, spacersBelowStemMm: 35 })?.id)
      .toBe('rec_cockpit_verify');
  });

  it('moves spacers in the preview without increasing steerer length', () => {
    const rec = cockpitChange({ spacersAboveStemMm: 15, spacersBelowStemMm: 20 });
    expect(rec?.simulatedBikePatch).toMatchObject({ spacersAboveStemMm: 5, spacersBelowStemMm: 30 });
  });

  it('does not apply a road hood reach test to a TT extension', () => {
    const bike = STARTER_GARAGE[0];
    const { summary } = runSimulatedKinematics(STARTER_RIDER, bike);
    const report = runFitAnalysis(STARTER_RIDER, bike, { ...summary, shoulderWristAngleMeanDeg: 110 });
    expect(report.findings.some((f) => f.id === 'reach_or_setback_overload')).toBe(false);
  });
});

it('clears backpack guidance when cargo moves to a rear rack', () => {
  const bike = { ...STARTER_GARAGE[2], cargoMode: 'heavy_backpack' as const, cargoWeightKg: 8 };
  const { summary } = runSimulatedKinematics(STARTER_RIDER, bike);
  const backpack = runFitAnalysis(STARTER_RIDER, bike, summary);
  const rack = runFitAnalysis(STARTER_RIDER, { ...bike, cargoMode: 'rear_panniers' }, summary);
  expect(backpack.targets.torsoAngle.min).toBeGreaterThan(rack.targets.torsoAngle.min);
  expect(backpack.findings.some((f) => f.id === 'commuter_heavy_backpack')).toBe(true);
  expect(rack.findings.some((f) => f.id === 'commuter_heavy_backpack')).toBe(false);
});
