import { describe, expect, it } from 'vitest';
import { buildDemoIronmanEnduranceSession, simulateEnduranceSample } from '../../demo/endurance';
import { summarizeEnduranceSamples } from '../endurance';

describe('Endurance readings', () => {
  it('marks the example ride and matches its advertised duration', () => {
    const ride = buildDemoIronmanEnduranceSession();
    expect(ride.isDemo).toBe(true);
    expect(ride.actualDurationSec).toBe(342 * 60);
  });

  it('ends a six-hour simulation in hour six and counts a sit-up across hours once', () => {
    const samples = [60, 63, 360].map((minute) => ({
      ...simulateEnduranceSample(minute, 360),
      postureState: 'basebar_situp' as const,
    }));
    const ride = summarizeEnduranceSamples({
      ...buildDemoIronmanEnduranceSession(),
      samples,
      checkpoints: undefined,
    });
    expect(ride.hourlyBreakdown.map((row) => row.hourIndex)).toEqual([1, 2, 6]);
    expect(ride.hourlyBreakdown.map((row) => row.sitUpCount)).toEqual([1, 0, 0]);
    expect(ride.sitUpCount).toBe(1);
  });

  it('keeps an empty list of camera checkpoints separate from generated ones', () => {
    const session = summarizeEnduranceSamples({
      ...buildDemoIronmanEnduranceSession(),
      isDemo: false,
      checkpoints: [],
    });
    expect(session.checkpoints).toEqual([]);
  });
});
