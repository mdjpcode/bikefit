import type { RiderProfile, BikeConfig } from '../engine/types';

type NumericFields<T> = Partial<Record<{
  [K in keyof T]-?: NonNullable<T[K]> extends number ? K : never
}[keyof T], string>>;

const bodyFields = {
  previousWeightKg: 'Previous weight (kg, optional)',
  femurLengthMm: 'Thigh / femur length',
  tibiaLengthMm: 'Lower leg / tibia length',
  torsoLengthMm: 'Torso length',
  humerusLengthMm: 'Upper arm length',
  forearmLengthMm: 'Forearm length',
  shoulderWidthMm: 'Shoulder width',
} satisfies NumericFields<RiderProfile>;

const coreBikeGeometry = {
  saddleHeightMm: 'Saddle height (BB to saddle top)',
  saddleSetbackMm: 'Saddle setback (behind BB)',
  saddleNoseSetbackMm: 'Saddle nose behind BB',
  saddleTiltDeg: 'Saddle tilt (negative = nose down)',
  saddleLengthMm: 'Saddle length',
  cockpitStackMm: 'Handlebar / pad stack',
  cockpitReachMm: 'Cockpit reach',
  stemLengthMm: 'Stem length',
  stemAngleDeg: 'Stem angle',
  spacersBelowStemMm: 'Spacers below stem',
  spacersAboveStemMm: 'Spacers above stem',
  cleatForeAftOffsetMm: 'Cleat fore/aft offset',
  seatTubeAngleDeg: 'Seat tube angle',
  headTubeAngleDeg: 'Head tube angle',
} satisfies NumericFields<BikeConfig>;

const tttGeometry = {
  extensionTipReachMm: 'Extension tip reach (from BB)',
  padToTipVerticalDiffMm: 'Pad to tip height difference',
  armrestLengthMm: 'Armrest pad length',
  armrestWidthMm: 'Armrest width',
  leadingPadToTipMm: 'Leading pad edge to tip',
  basebarWidthMm: 'Basebar width',
} satisfies NumericFields<BikeConfig>;

const roadGeometry = {
  barOuterWidthMm: 'Outside handlebar width',
  hoodInnerWidthMm: 'Inside hood width',
  barFlareDropMm: 'Handlebar flare drop',
  brakeLeverTiltDeg: 'Brake lever inward tilt',
} satisfies NumericFields<BikeConfig>;

const CHOICE_LABELS: Record<string, string> = {
  ttt: 'Time Trial / Triathlon',
  road_race: 'Road Race',
  road_endurance: 'Road Endurance',
  gravel_commuter: 'Gravel / Commuter',
  round_7x7_alloy: 'Round 7×7 mm (alloy / steel)',
  round_7x7_carbon: 'Round 7×7 mm (carbon)',
  oval_7x9_carbon: 'Oval 7×9 mm (carbon)',
  vertical_2bolt: '2-bolt vertical clamp',
  side_1bolt: '1-bolt side clamp',
  open: 'Open / non-UCI events',
  uci_mass_start: 'UCI 2026 mass-start rules',
};

function renderNumberFields<T extends RiderProfile | BikeConfig>(
  fields: NumericFields<T>,
  data: T,
  update: (patch: Partial<T>) => void
) {
  return Object.keys(fields).map((key) => {
    const value = data[key as keyof T] as number | undefined;
    const optional = key === 'previousWeightKg';
    const min = /Length|Width|Weight|TubeAngle/.test(key) ? 1 : key.startsWith('spacers') ? 0 : -200;
    return (
      <label className="field-group" key={key + String(value)}>
        <span className="field-label">
          {fields[key as keyof typeof fields]}
          {optional ? '' : key.endsWith('Deg') ? ' (°)' : ' (mm)'}
        </span>
        <input
          type="number"
          className="input mono"
          defaultValue={value}
          step="any"
          min={min}
          max={key.endsWith('Deg') ? 90 : 2000}
          required={!optional}
          onBlur={(e) => {
            const input = e.currentTarget;
            if (!input.checkValidity()) {
              input.value = String(value ?? '');
              return;
            }
            const next = input.value === '' ? undefined : input.valueAsNumber;
            if (next !== value) update({ [key]: next } as Partial<T>);
          }}
        />
      </label>
    );
  });
}

export function MeasurementFields({
  rider,
  bike,
  onUpdateRider,
  onUpdateBike,
  section = 'all',
}: {
  rider: RiderProfile;
  bike: BikeConfig;
  onUpdateRider: (r: RiderProfile) => void;
  onUpdateBike: (patch: Partial<BikeConfig>) => void;
  section?: 'all' | 'bike' | 'body';
}) {
  const confirmed = rider.measurementsConfirmed && bike.measurementsConfirmed;
  const isTT = bike.discipline === 'ttt';
  const isRoad = bike.discipline === 'road_race' || bike.discipline === 'road_endurance';

  if (section === 'body') {
    return (
      <details className="card" id="body-measurements">
        <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 15 }}>
          Advanced limb measurements · {rider.measurementsConfirmed ? 'Confirmed' : 'Estimated'}
        </summary>
        <p className="card-subtitle" style={{ marginBottom: 14 }}>
          Optional segment overrides for the biomechanical model. Height and inseam above do not overwrite manual edits here unless you use Quick Setup.
        </p>
        <div className="grid-2 grid-2-equal" style={{ gap: 12 }}>
          {renderNumberFields(bodyFields, rider, (patch) => onUpdateRider({ ...rider, ...patch }))}
        </div>
        <label className="setup-confirm-box" style={{ marginTop: 14 }}>
          <input
            type="checkbox"
            checked={Boolean(rider.measurementsConfirmed)}
            onChange={(e) => onUpdateRider({ ...rider, measurementsConfirmed: e.target.checked })}
          />
          <span>I’ve checked my body measurements</span>
        </label>
      </details>
    );
  }

  return (
    <details className="card" id="measurements" open={!bike.measurementsConfirmed}>
      <summary style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span>
          <strong>Bike dimensions &amp; hardware specs</strong>
          <span style={{ color: 'var(--ink-muted)', fontWeight: 500 }}>
            {' '}· Only showing fields for {CHOICE_LABELS[bike.discipline]}
          </span>
        </span>
        <span className={`badge ${confirmed ? 'badge-optimal' : 'badge-warn'}`}>
          {bike.measurementsConfirmed ? 'Bike confirmed' : 'Needs confirmation'}
        </span>
      </summary>

      <p className="card-subtitle" style={{ margin: '10px 0 14px' }}>
        Verify your bike’s contact points and hardware limits so torque and millimetre guidance stays safe for your exact parts.
      </p>

      <div className="grid-2 grid-2-equal" style={{ gap: 12 }}>
        <label className="field-group">
          <span className="field-label">Bike discipline</span>
          <select
            className="select"
            value={bike.discipline}
            onChange={(e) => onUpdateBike({ discipline: e.target.value as BikeConfig['discipline'] })}
          >
            {(['road_race', 'road_endurance', 'ttt', 'gravel_commuter'] as const).map((v) => (
              <option key={v} value={v}>
                {CHOICE_LABELS[v]}
              </option>
            ))}
          </select>
        </label>

        <label className="field-group">
          <span className="field-label">Crank length</span>
          <select
            className="select"
            value={bike.crankLengthMm}
            onChange={(e) => onUpdateBike({ crankLengthMm: Number(e.target.value) })}
          >
            {[155, 160, 162.5, 165, 167.5, 170, 172.5, 175].map((len) => (
              <option key={len} value={len}>
                {len} mm
              </option>
            ))}
          </select>
        </label>

        <label className="field-group">
          <span className="field-label">Saddle rails</span>
          <select
            className="select"
            value={bike.saddleRailType}
            onChange={(e) =>
              onUpdateBike({ saddleRailType: e.target.value as BikeConfig['saddleRailType'] })
            }
          >
            {(['round_7x7_alloy', 'round_7x7_carbon', 'oval_7x9_carbon'] as const).map((v) => (
              <option key={v} value={v}>
                {CHOICE_LABELS[v]}
              </option>
            ))}
          </select>
        </label>

        <label className="field-group">
          <span className="field-label">Seatpost clamp type</span>
          <select
            className="select"
            value={bike.seatpostClampType}
            onChange={(e) =>
              onUpdateBike({
                seatpostClampType: e.target.value as BikeConfig['seatpostClampType'],
              })
            }
          >
            {(['vertical_2bolt', 'side_1bolt'] as const).map((v) => (
              <option key={v} value={v}>
                {CHOICE_LABELS[v]}
              </option>
            ))}
          </select>
        </label>

        {isRoad && (
          <label className="field-group">
            <span className="field-label">Road event rules</span>
            <select
              className="select"
              value={bike.roadRuleset}
              onChange={(e) =>
                onUpdateBike({ roadRuleset: e.target.value as BikeConfig['roadRuleset'] })
              }
            >
              {(['open', 'uci_mass_start'] as const).map((v) => (
                <option key={v} value={v}>
                  {CHOICE_LABELS[v]}
                </option>
              ))}
            </select>
          </label>
        )}

        {renderNumberFields(coreBikeGeometry, bike, onUpdateBike)}
        {isTT && renderNumberFields(tttGeometry, bike, onUpdateBike)}
        {isRoad && renderNumberFields(roadGeometry, bike, onUpdateBike)}
      </div>

      <div className="stack-sm" style={{ marginTop: 14 }}>
        <label className="row-wrap" style={{ fontSize: 13.5, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={bike.hasCarbonSteerer}
            onChange={(e) => onUpdateBike({ hasCarbonSteerer: e.target.checked })}
          />
          <span>Carbon fork steerer (enables carbon torque &amp; spacer guardrails)</span>
        </label>

        <div className="grid-2 grid-2-equal" style={{ gap: 10 }}>
          <label className="setup-confirm-box">
            <input
              type="checkbox"
              checked={Boolean(rider.measurementsConfirmed)}
              onChange={(e) => onUpdateRider({ ...rider, measurementsConfirmed: e.target.checked })}
            />
            <span>I checked my body measurements</span>
          </label>
          <label className="setup-confirm-box">
            <input
              type="checkbox"
              checked={Boolean(bike.measurementsConfirmed)}
              onChange={(e) => onUpdateBike({ measurementsConfirmed: e.target.checked })}
            />
            <span>I checked this bike’s dimensions, components, and torque limits</span>
          </label>
        </div>
      </div>
    </details>
  );
}
