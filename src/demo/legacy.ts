import type { BikeConfig, EnduranceSessionSummary, RiderProfile } from '../engine/types';
import { DEMO_RIDE_ID } from './endurance';
import { DEMO_SCENARIOS } from './scenarios';

// Older versions saved scenario objects as the user's profile and garage. Only exclude
// exact matches. A rider may have edited a bike without changing its original ID.
function matchesPreset(value: unknown, preset: unknown): boolean {
  if (value === preset) return true;
  if (!value || !preset || typeof value !== 'object' || typeof preset !== 'object') return false;
  return Array.isArray(value) === Array.isArray(preset)
    && Object.keys(value).length === Object.keys(preset).length
    && Object.entries(preset).every(([key, field]) =>
      Object.hasOwn(value, key) && matchesPreset((value as Record<string, unknown>)[key], field)
    );
}

export function isDemoRider(rider: RiderProfile): boolean {
  return DEMO_SCENARIOS.some((scenario) => matchesPreset(rider, scenario.rider));
}

export function isDemoBike(bike: BikeConfig): boolean {
  return DEMO_SCENARIOS.some((scenario) => bike.id === scenario.bike.id && matchesPreset(bike, scenario.bike));
}

export function isDemoRide(ride: EnduranceSessionSummary): boolean {
  // The original accelerated simulator omitted isDemo from its saved rides.
  return ride.isDemo === true || ride.id === DEMO_RIDE_ID ||
    (ride.isDemo === undefined && /^endurance_\d+$/.test(ride.id) && /^Simulated [136]h Aero Test \(/.test(ride.title));
}
