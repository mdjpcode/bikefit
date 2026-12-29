import type { RiderProfile, BikeConfig } from '../engine/types';

type NumericFields<T> = Partial<Record<{
  [K in keyof T]-?: NonNullable<T[K]> extends number ? K : never
}[keyof T], string>>;

const body = {
  previousWeightKg: 'Previous weight (kg, optional)',
  femurLengthMm: 'Femur', tibiaLengthMm: 'Tibia', torsoLengthMm: 'Torso',
  humerusLengthMm: 'Upper arm', forearmLengthMm: 'Forearm', shoulderWidthMm: 'Shoulder width',
} satisfies NumericFields<RiderProfile>;

const geometry = {
  seatTubeAngleDeg: 'Seat tube angle', headTubeAngleDeg: 'Head tube angle',
  saddleNoseSetbackMm: 'Saddle nose setback', saddleTiltDeg: 'Saddle tilt',
  saddleLengthMm: 'Saddle length', cleatForeAftOffsetMm: 'Cleat fore/aft offset',
  spacersBelowStemMm: 'Spacers below stem', spacersAboveStemMm: 'Spacers above stem',
  stemLengthMm: 'Stem length', stemAngleDeg: 'Stem angle',
  extensionTipReachMm: 'Extension tip reach', padToTipVerticalDiffMm: 'Pad to tip vertical difference',
  armrestLengthMm: 'Armrest length', armrestWidthMm: 'Armrest width',
  leadingPadToTipMm: 'Leading pad to tip', basebarWidthMm: 'Basebar width',
  barOuterWidthMm: 'Outside bar width', hoodInnerWidthMm: 'Inside hood width',
  barFlareDropMm: 'Bar flare drop', brakeLeverTiltDeg: 'Brake lever tilt',
} satisfies NumericFields<BikeConfig>;

const choices = {
  discipline: ['ttt', 'road_race', 'road_endurance', 'gravel_commuter'],
  saddleRailType: ['round_7x7_alloy', 'round_7x7_carbon', 'oval_7x9_carbon'],
  seatpostClampType: ['vertical_2bolt', 'side_1bolt'],
  roadRuleset: ['open', 'uci_mass_start'],
} satisfies { [K in keyof BikeConfig]?: BikeConfig[K][] };

function numbers<T extends RiderProfile | BikeConfig>(
  fields: NumericFields<T>, data: T, update: (patch: Partial<T>) => void
) {
  return Object.keys(fields).map(key => {
    const value = data[key as keyof T] as number | undefined;
    const optional = key === 'previousWeightKg';
    const min = /Length|Width|Weight|TubeAngle/.test(key) ? 1 : key.startsWith('spacers') ? 0 : -200;
    return <label className="field-group" key={key + String(value)}>
      <span className="field-label">{fields[key as keyof typeof fields]}{optional ? '' : key.endsWith('Deg') ? ' (°)' : ' (mm)'}</span>
      <input type="number" className="input" defaultValue={value} step="any" min={min}
        max={key.endsWith('Deg') ? 90 : 2000} required={!optional}
        onBlur={e => {
          const input = e.currentTarget;
          if (!input.checkValidity()) {
            input.value = String(value ?? '');
            return;
          }
          const next = input.value === '' ? undefined : input.valueAsNumber;
          if (next !== value) update({ [key]: next } as Partial<T>);
        }} />
    </label>;
  });
}

export function MeasurementFields({ rider, bike, onUpdateRider, onUpdateBike }: {
  rider: RiderProfile; bike: BikeConfig;
  onUpdateRider: (r: RiderProfile) => void;
  onUpdateBike: (patch: Partial<BikeConfig>) => void;
}) {
  const confirmed = rider.measurementsConfirmed && bike.measurementsConfirmed;
  return <details className="card" id="measurements">
    <summary style={{ cursor: 'pointer' }}><strong>Body measurements &amp; component specifications</strong>
      {' · '}{confirmed ? 'Confirmed' : 'Estimates until confirmed'}</summary>
    <p>Check these values against your measurements and manufacturer specifications. Height and inseam do not update limb lengths. Review crank, saddle and cockpit settings in Fit Lab.</p>
    <div className="grid-2 grid-2-equal">
      {numbers(body, rider, patch => onUpdateRider({ ...rider, ...patch }))}
      {(Object.keys(choices) as (keyof typeof choices)[]).map(key =>
        <label className="field-group" key={key}>
          <span className="field-label">{{ discipline: 'Discipline', saddleRailType: 'Saddle rails',
              seatpostClampType: 'Seatpost clamp', roadRuleset: 'Road rules' }[key]}</span>
          <select className="select" value={bike[key]} onChange={e => onUpdateBike({ [key]: e.target.value })}>
            {choices[key].map(v => <option key={v} value={v}>{v.replaceAll('_', ' ')}</option>)}
          </select>
        </label>)}
      {numbers(geometry, bike, onUpdateBike)}
    </div>
    <p><label><input type="checkbox" checked={bike.hasCarbonSteerer}
      onChange={e => onUpdateBike({ hasCarbonSteerer: e.target.checked })} /> Carbon steerer</label></p>
    <p><label><input type="checkbox" checked={!!rider.measurementsConfirmed}
      onChange={e => onUpdateRider({ ...rider, measurementsConfirmed: e.target.checked })} /> I checked my body measurements</label></p>
    <label><input type="checkbox" checked={!!bike.measurementsConfirmed}
      onChange={e => onUpdateBike({ measurementsConfirmed: e.target.checked })} /> I checked this bike’s dimensions, components and manufacturer limits</label>
  </details>;
}
