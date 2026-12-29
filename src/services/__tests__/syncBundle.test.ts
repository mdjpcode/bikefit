import { describe, expect, it } from 'vitest';
import { buildDemoIronmanEnduranceSession } from '../../demo/endurance';
import { DEMO_SCENARIOS } from '../../demo/scenarios';
import { runFitAnalysis } from '../../engine/diagnostics';
import { runSimulatedKinematics } from '../../engine/simulator';
import type { SavedFitSession } from '../../engine/types';
import { STARTER_GARAGE, STARTER_RIDER } from '../defaults';
import { createSyncBundle, parseSyncBundleText } from '../syncBundle';

const bike = STARTER_GARAGE[0];
const demo = DEMO_SCENARIOS[0];
const demoRide = buildDemoIronmanEnduranceSession();
const report = runFitAnalysis(STARTER_RIDER, bike, runSimulatedKinematics(STARTER_RIDER, bike).summary);
const capture: SavedFitSession = {
  id: 'cap_1',
  title: 'Personal capture',
  bikeId: bike.id,
  bikeName: bike.name,
  discipline: bike.discipline,
  createdAtIso: report.generatedAtIso,
  overallScore: report.overallScore,
  report,
  hasLocalVideo: true,
};
const ride = { ...demoRide, id: 'endurance_1', title: 'Trainer ride', isDemo: undefined };
const mixed = {
  schema: 'velofit-sync-v1',
  rider: demo.rider,
  bikes: [bike, ...DEMO_SCENARIOS.map((scenario) => scenario.bike)],
  fitSessions: [capture, { ...capture, id: 'fit_2', isDemo: true }],
  enduranceSessions: [
    demoRide,
    { ...ride, id: 'endurance_123', title: 'Simulated 6h Aero Test (12/8/2026)' },
    { ...ride, id: 'endurance_124', isDemo: true },
    ride,
  ],
};

describe('Personal sync data', () => {
  it('starts with independent garage IDs and no example symptoms or prior weigh-in', () => {
    const demoIds = DEMO_SCENARIOS.map((s) => s.bike.id);
    for (const starter of STARTER_GARAGE) expect(demoIds).not.toContain(starter.id);
    expect(STARTER_RIDER.symptoms).toEqual([]);
    expect(STARTER_RIDER.previousWeightKg).toBeUndefined();
  });

  it.each(['export', 'import'])('excludes demos on %s and keeps real sessions', async (direction) => {
    const bundle = direction === 'export'
      ? createSyncBundle(mixed)
      : await parseSyncBundleText(JSON.stringify(mixed));
    expect(bundle.rider).toBeUndefined();
    expect(bundle.bikes).toEqual([bike]);
    expect(bundle.fitSessions).toEqual([{ ...capture, hasLocalVideo: false }]);
    expect(bundle.enduranceSessions).toEqual([ride]);
    expect(capture.hasLocalVideo).toBe(true);
  });

  it('preserves edited legacy bikes, riders and captures using an old bike ID', async () => {
    const personal = {
      rider: { ...demo.rider, heightCm: 188 },
      bikes: [{ ...demo.bike, saddleHeightMm: 735 }],
      fitSessions: [{ ...capture, bikeId: demo.bike.id, hasLocalVideo: false }],
      enduranceSessions: [],
    };
    const parsed = await parseSyncBundleText(JSON.stringify(createSyncBundle(personal)));
    expect(parsed).toMatchObject(personal);
  });

  it.each([
    { rider: { name: 'Incomplete' } },
    { bikes: [{ ...bike, discipline: 'unknown' }] },
    { bikes: [bike, bike] },
    { fitSessions: [{ id: 'cap_123', report: {} }] },
    { enduranceSessions: [{ id: 'endurance_1', samples: [] }] },
  ])('rejects incomplete settings or history before import', async (bad) => {
    await expect(parseSyncBundleText(JSON.stringify({ ...mixed, ...bad }))).rejects.toThrow();
  });
});
