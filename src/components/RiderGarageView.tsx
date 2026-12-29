import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bike,
  Calculator,
  Download,
  Film,
  History,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  computeGravelTirePressurePsi,
  computeRecommendedSaddleWidthMm,
  computeStaticStartingBounds,
  PEDAL_STACK_TABLE,
  pedalSwapSaddleOffsetMm,
} from '../engine/kinematics';
import { downloadBlobLocally, getSessionVideoBlob } from '../services/storage';
import type { VeloFitSyncBundle } from '../services/syncBundle';
import { DeviceSyncCard } from './DeviceSyncCard';
import type {
  BalanceTestResult,
  BikeConfig,
  EnduranceSessionSummary,
  FlexibilityLevel,
  PedalTypeId,
  RiderProfile,
  SavedFitSession,
  SymptomLocation,
} from '../engine/types';

import { MeasurementFields } from './MeasurementFields';

interface RiderGarageViewProps {
  reviewMeasurements: boolean;
  rider: RiderProfile;
  bike: BikeConfig;
  bikes: BikeConfig[];
  savedSessions: SavedFitSession[];
  enduranceSessions: EnduranceSessionSummary[];
  onUpdateRider: (next: RiderProfile) => void;
  onSelectBike: (bikeId: string) => void;
  onUpdateBike: (patch: Partial<BikeConfig>) => void;
  onDeleteSession: (sessionId: string) => void;
  onImportSyncBundle: (bundle: VeloFitSyncBundle) => Promise<void>;
}

const SYMPTOM_OPTIONS: { id: SymptomLocation; label: string }[] = [
  { id: 'anterior_knee', label: 'Anterior Knee (front / kneecap)' },
  { id: 'posterior_knee', label: 'Posterior Knee (back of knee)' },
  { id: 'lateral_knee', label: 'Lateral Knee (outside condyle)' },
  { id: 'medial_knee', label: 'Medial Knee (inside knee)' },
  { id: 'lower_back', label: 'Lower Back (lumbar spine)' },
  { id: 'neck_trapezius', label: 'Neck & Upper Trapezius' },
  { id: 'hands_ulnar', label: 'Hands: Ring & Pinky Fingers (Ulnar)' },
  { id: 'hands_median', label: 'Hands: Thumb, Index, Middle (Median)' },
  { id: 'perineal_numbness', label: 'Saddle / Perineal Numbness' },
  { id: 'anterior_hip', label: 'Anterior Hip / Groin Pinching' },
  { id: 'foot_achilles', label: 'Foot Hot Spots / Achilles Strain' },
];

export const RiderGarageView: React.FC<RiderGarageViewProps> = ({
  reviewMeasurements,
  rider,
  bike,
  bikes,
  savedSessions,
  enduranceSessions,
  onUpdateRider,
  onSelectBike,
  onUpdateBike,
  onDeleteSession,
  onImportSyncBundle,
}) => {
  const [swapTargetPedal, setSwapTargetPedal] = useState<PedalTypeId>('shimano_spd_2bolt');
  React.useEffect(() => {
    if (!reviewMeasurements) return;
    const panel = document.querySelector<HTMLDetailsElement>('#measurements');
    if (panel) {
      panel.open = true;
      panel.querySelector('summary')?.focus();
      panel.scrollIntoView();
    }
  }, [reviewMeasurements]);

  const [side, setSide] = useState<RiderProfile['symptoms'][number]['side']>('bilateral');
  const [newSymptomLoc, setNewSymptomLoc] = useState<SymptomLocation>('anterior_knee');
  const [newSymptomSeverity, setNewSymptomSeverity] = useState(4);
  const [newSymptomOnset, setNewSymptomOnset] = useState(45);
  const [replayModal, setReplayModal] = useState<{
    title: string;
    url: string;
    blob: Blob;
  } | null>(null);

  const openSessionVideo = async (session: SavedFitSession) => {
    const blob = await getSessionVideoBlob(session.id);
    if (!blob) return;
    if (replayModal?.url) URL.revokeObjectURL(replayModal.url);
    setReplayModal({
      title: session.title,
      url: URL.createObjectURL(blob),
      blob,
    });
  };

  const closeReplayModal = () => {
    if (replayModal?.url) URL.revokeObjectURL(replayModal.url);
    setReplayModal(null);
  };

  const saddleWidthRec = useMemo(
    () => computeRecommendedSaddleWidthMm(rider.sitBoneWidthMm, bike.discipline),
    [rider.sitBoneWidthMm, bike.discipline]
  );

  const staticBounds = useMemo(
    () =>
      computeStaticStartingBounds(
        rider.heightCm,
        rider.inseamCm,
        bike.crankLengthMm,
        bike.discipline
      ),
    [rider.heightCm, rider.inseamCm, bike.crankLengthMm, bike.discipline]
  );

  const gravelPsi = useMemo(
    () =>
      computeGravelTirePressurePsi(
        rider.weightKg,
        bike.cargoWeightKg,
        bike.tireWidthMm,
        bike.tubeless
      ),
    [rider.weightKg, bike.cargoWeightKg, bike.tireWidthMm, bike.tubeless]
  );

  const pedalDeltaMm = useMemo(
    () => pedalSwapSaddleOffsetMm(bike.pedalSystem, swapTargetPedal),
    [bike.pedalSystem, swapTargetPedal]
  );

  const addSymptom = () => {
    const filtered = rider.symptoms.filter((s) => s.location !== newSymptomLoc);
    onUpdateRider({
      ...rider,
      symptoms: [
        ...filtered,
        {
          location: newSymptomLoc,
          side,
          severity: newSymptomSeverity,
          onsetMinutes: newSymptomOnset,
        },
      ],
    });
  };

  const removeSymptom = (loc: SymptomLocation) => {
    onUpdateRider({
      ...rider,
      symptoms: rider.symptoms.filter((s) => s.location !== loc),
    });
  };

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1>Rider &amp; Garage</h1>
          <p>
            Select a bike, verify your measurements and log any discomfort to personalize your fit.
          </p>
        </div>
      </div>

      {/* Bike Garage Selector */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Bike size={16} /> Your bikes
            </h2>
            <p className="card-subtitle">
              Check the starting measurements and edit geometry in Fit Lab. All coordinates reference the bottom bracket and saddle 80 mm BRP.
            </p>
          </div>
        </div>
        <div className="grid-3">
          {bikes.map((b) => {
            const active = b.id === bike.id;
            return (
              <button
                key={b.id}
                type="button"
                className={`scenario-btn ${active ? 'active' : ''}`}
                onClick={() => onSelectBike(b.id)}
              >
                <div className="row-wrap" style={{ justifyContent: 'space-between', width: '100%' }}>
                  <span className="badge badge-primary">{b.discipline.replace('_', ' ').toUpperCase()}</span>
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                    {b.crankLengthMm} mm cranks
                  </span>
                </div>
                <div className="scenario-btn-title">{b.name}</div>
                <div className="scenario-btn-sub mono">
                  H {b.saddleHeightMm} · SB {b.saddleSetbackMm} · Stack {b.cockpitStackMm} · Reach {b.cockpitReachMm}
                </div>
              </button>
            );
          })}
        </div>
        <div className="grid-2 grid-2-equal" style={{ marginTop: 14 }}>
          <label className="field-group">
            <span className="field-label">Rider name</span>
            <input className="input" value={rider.name} placeholder="Your name"
              onChange={(e) => onUpdateRider({ ...rider, name: e.target.value })} />
          </label>
          <label className="field-group">
            <span className="field-label">Bike name</span>
            <input className="input" value={bike.name}
              onChange={(e) => onUpdateBike({ name: e.target.value })} />
          </label>
        </div>
      </div>

      <MeasurementFields key={bike.id} rider={rider} bike={bike} onUpdateRider={onUpdateRider} onUpdateBike={onUpdateBike} />
      <div className="grid-2 grid-2-equal">
        {/* Layer 2: Off-Bike Physical Screening & Anthropometry */}
        <div className="card stack-sm">
          <div className="card-header" style={{ marginBottom: 4 }}>
            <div>
              <h2 className="card-title">
                <UserCheck size={16} /> Off-Bike Physical Screening
              </h2>
              <p className="card-subtitle">
                Shifts your kinematic windows automatically based on mobility &amp; proportions.
              </p>
            </div>
          </div>

          <div className="grid-2 grid-2-equal" style={{ gap: 12 }}>
            <div className="field-group">
              <label className="field-label" htmlFor="r-height">
                <span>Height</span>
                <span className="mono">{rider.heightCm} cm</span>
              </label>
              <input
                id="r-height"
                className="input mono"
                type="number"
                value={rider.heightCm}
                onChange={(e) => onUpdateRider({ ...rider, heightCm: Number(e.target.value) || 175 })}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="r-inseam">
                <span>Cycling Inseam</span>
                <span className="mono">{rider.inseamCm} cm</span>
              </label>
              <input
                id="r-inseam"
                className="input mono"
                type="number"
                value={rider.inseamCm}
                onChange={(e) => onUpdateRider({ ...rider, inseamCm: Number(e.target.value) || 82 })}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="r-weight">
                <span>Body Weight</span>
                <span className="mono">{rider.weightKg} kg</span>
              </label>
              <input
                id="r-weight"
                className="input mono"
                type="number"
                value={rider.weightKg}
                onChange={(e) => onUpdateRider({ ...rider, weightKg: Number(e.target.value) || 74 })}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="r-sitbone">
                <span>Sit-Bone Width (Cardboard)</span>
                <span className="mono">{rider.sitBoneWidthMm} mm</span>
              </label>
              <input
                id="r-sitbone"
                className="input mono"
                type="number"
                value={rider.sitBoneWidthMm}
                onChange={(e) =>
                  onUpdateRider({ ...rider, sitBoneWidthMm: Number(e.target.value) || 120 })
                }
              />
            </div>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="r-slr">
              <span>Hamstring Flexibility (Active Straight-Leg Raise)</span>
              <span className="mono">
                {rider.screening.hamstringSlrDeg}° (
                {rider.screening.hamstringSlrDeg > 80
                  ? 'High'
                  : rider.screening.hamstringSlrDeg >= 60
                    ? 'Moderate'
                    : 'Restricted'})
              </span>
            </label>
            <input
              id="r-slr"
              type="range"
              min={40}
              max={95}
              value={rider.screening.hamstringSlrDeg}
              onChange={(e) =>
                onUpdateRider({
                  ...rider,
                  screening: { ...rider.screening, hamstringSlrDeg: Number(e.target.value) },
                })
              }
            />
          </div>

          <div className="grid-2 grid-2-equal" style={{ gap: 12 }}>
            <div className="field-group">
              <label className="field-label" htmlFor="r-lumbar">
                <span>Lumbar Forward Fold</span>
              </label>
              <select
                id="r-lumbar"
                className="select"
                value={rider.screening.lumbarMobility}
                onChange={(e) =>
                  onUpdateRider({
                    ...rider,
                    screening: {
                      ...rider.screening,
                      lumbarMobility: e.target.value as FlexibilityLevel,
                    },
                  })
                }
              >
                <option value="high">High (palms/fingers to floor)</option>
                <option value="moderate">Moderate (mid-shin to ankle)</option>
                <option value="restricted">Restricted (knees only)</option>
              </select>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="r-wblt">
                <span>Ankle WBLT (Wall Lunge)</span>
                <span className="mono">{rider.screening.ankleWbltCm} cm</span>
              </label>
              <input
                id="r-wblt"
                type="range"
                min={2}
                max={16}
                value={rider.screening.ankleWbltCm}
                onChange={(e) =>
                  onUpdateRider({
                    ...rider,
                    screening: { ...rider.screening, ankleWbltCm: Number(e.target.value) },
                  })
                }
              />
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">Modified Thomas Test (Supine Hip Flexors)</span>
            <div className="row-wrap" style={{ gap: 14, fontSize: 13 }}>
              <label className="row-wrap" style={{ gap: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rider.screening.thomasTestTightIliopsoas}
                  onChange={(e) =>
                    onUpdateRider({
                      ...rider,
                      screening: {
                        ...rider.screening,
                        thomasTestTightIliopsoas: e.target.checked,
                      },
                    })
                  }
                />
                Tight Iliopsoas
              </label>
              <label className="row-wrap" style={{ gap: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rider.screening.thomasTestTightRectusFemoris}
                  onChange={(e) =>
                    onUpdateRider({
                      ...rider,
                      screening: {
                        ...rider.screening,
                        thomasTestTightRectusFemoris: e.target.checked,
                      },
                    })
                  }
                />
                Tight Rectus Femoris
              </label>
              <label className="row-wrap" style={{ gap: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rider.screening.thomasTestTightTflItb}
                  onChange={(e) =>
                    onUpdateRider({
                      ...rider,
                      screening: {
                        ...rider.screening,
                        thomasTestTightTflItb: e.target.checked,
                      },
                    })
                  }
                />
                Tight TFL / ITB
              </label>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="r-balance">
              <span>Steve Hogg On-Trainer Balance Test (Hands-Off Check)</span>
            </label>
            <select
              id="r-balance"
              className="select"
              value={rider.balanceTest}
              onChange={(e) =>
                onUpdateRider({ ...rider, balanceTest: e.target.value as BalanceTestResult })
              }
            >
              <option value="not_tested">Not tested yet</option>
              <option value="balanced">Balanced (held torso smoothly without pitching forward)</option>
              <option value="pitched_forward">
                Pitched forward immediately (confirms insufficient saddle setback)
              </option>
            </select>
          </div>
        </div>

        {/* Symptom Tie-Breaker & Safety Hard-Stop */}
        <div className="card stack-sm">
          <div className="card-header" style={{ marginBottom: 4 }}>
            <div>
              <h2 className="card-title">
                <Activity size={16} /> Discomfort Tie-Breaker &amp; Safety Escalation
              </h2>
              <p className="card-subtitle">
                Breaks ties when joint angles sit near zone borders. Never ride through numbness.
              </p>
            </div>
          </div>

          <div className="grid-3" style={{ gap: 8 }}>
            <select
              className="select"
              aria-label="Discomfort location"
              value={newSymptomLoc}
              onChange={(e) => setNewSymptomLoc(e.target.value as SymptomLocation)}
            >
              {SYMPTOM_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <input
              className="input mono"
              type="number"
              min={1}
              max={10}
              value={newSymptomSeverity}
              onChange={(e) => setNewSymptomSeverity(Number(e.target.value))}
              aria-label="Severity 1 to 10"
              placeholder="Severity (1-10)"
            />
            <select aria-label="Symptom side" className="select" value={side}
              onChange={e => setSide(e.target.value as typeof side)}>
              {['bilateral', 'left', 'right', 'central'].map(s => <option key={s}>{s}</option>)}
            </select>
            <button type="button" className="btn btn-dark" onClick={addSymptom}>
              Log Tag ({newSymptomSeverity}/10)
            </button>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="sym-onset">
              <span>Typical Onset Time</span>
              <span className="mono">{newSymptomOnset} min</span>
            </label>
            <input
              id="sym-onset"
              type="range"
              min={5}
              max={240}
              step={5}
              value={newSymptomOnset}
              onChange={(e) => setNewSymptomOnset(Number(e.target.value))}
            />
          </div>

          {rider.symptoms.length > 0 && (
            <div className="row-wrap">
              {rider.symptoms.map((s) => (
                <span key={s.location} className="badge badge-warn">
                  {SYMPTOM_OPTIONS.find((o) => o.id === s.location)?.label}: {s.severity}/10 @{' '}
                  {s.onsetMinutes}m · {s.side}
                  <button
                    type="button"
                    onClick={() => removeSymptom(s.location)}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      cursor: 'pointer',
                      fontWeight: 800,
                      marginLeft: 4,
                      color: 'inherit',
                    }}
                    aria-label={`Remove ${s.location}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Hard-Stop Clinical Red-Flag Toggles */}
          <div
            style={{
              marginTop: 6,
              padding: 12,
              borderRadius: 10,
              background: 'var(--status-danger-soft)',
              border: '1px solid #efb9b6',
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 12.5, color: '#7c1b16', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} /> Hard-Stop Escalation Flags (Pauses Auto-Tweaks)
            </div>
            <div className="stack-sm" style={{ gap: 6, fontSize: 12.5, color: '#7c1b16' }}>
              <label className="row-wrap" style={{ gap: 7, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rider.redFlags.persistentPerinealNumbness}
                  onChange={(e) =>
                    onUpdateRider({
                      ...rider,
                      redFlags: { ...rider.redFlags, persistentPerinealNumbness: e.target.checked },
                    })
                  }
                />
                Perineal numbness persisting hours off the bike or sitting pain off the bike
              </label>
              <label className="row-wrap" style={{ gap: 7, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rider.redFlags.sharpClickingJointPain}
                  onChange={(e) =>
                    onUpdateRider({
                      ...rider,
                      redFlags: { ...rider.redFlags, sharpClickingJointPain: e.target.checked },
                    })
                  }
                />
                Sharp, stabbing, or clicking joint pain worsening beyond 2 weeks
              </label>
              <label className="row-wrap" style={{ gap: 7, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rider.redFlags.radiatingLimbNumbnessOrWeakness}
                  onChange={(e) =>
                    onUpdateRider({
                      ...rider,
                      redFlags: {
                        ...rider.redFlags,
                        radiatingLimbNumbnessOrWeakness: e.target.checked,
                      },
                    })
                  }
                />
                Radiating numbness, tingling, or limb weakness/clumsiness
              </label>
              <label className="row-wrap" style={{ gap: 7, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rider.redFlags.postCrashNeckOrNeuroSymptoms}
                  onChange={(e) =>
                    onUpdateRider({
                      ...rider,
                      redFlags: {
                        ...rider.redFlags,
                        postCrashNeckOrNeuroSymptoms: e.target.checked,
                      },
                    })
                  }
                />
                Post-crash neck tenderness or sudden severe neck/head pain with dizziness
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Specialized Bike-Fit Calculators */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Calculator size={16} /> Precision Transfer &amp; Compliance Calculators
            </h2>
            <p className="card-subtitle">
              SQlab usable saddle width, 14-system pedal stack swapper, static starting bounds, and gravel tire compliance.
            </p>
          </div>
        </div>

        <div className="grid-3">
          {/* SQlab Saddle Width */}
          <div className="kpi-box">
            <div className="kpi-label">Min Usable Saddle Width (SQlab Rule)</div>
            <div className="kpi-value mono">{saddleWidthRec.minUsableWidthMm} mm</div>
            <div className="kpi-meta">{saddleWidthRec.note}</div>
            <div className="kpi-meta" style={{ marginTop: 6 }}>
              Static Starting Bounds: LeMond{' '}
              <span className="mono">{staticBounds.lemondSaddleHeightMm} mm</span> · Recommended
              crank <span className="mono">{staticBounds.recommendedCrankMm} mm</span>
              {staticBounds.empfieldTT && (
                <>
                  <br />
                  Empfield TT Check: Cockpit{' '}
                  <span className="mono">{staticBounds.empfieldTT.cockpitLengthCm} cm</span> · Pad
                  Drop <span className="mono">{staticBounds.empfieldTT.padDropCm} cm</span>
                </>
              )}
            </div>
          </div>

          {/* Pedal Stack Swapper */}
          <div className="kpi-box">
            <div className="kpi-label">Pedal System Stack Offset (1:1 Saddle)</div>
            <div className="stack-sm" style={{ marginTop: 6, gap: 6 }}>
              <select
                className="select"
                aria-label="Current pedal system"
                value={bike.pedalSystem}
                onChange={(e) => onUpdateBike({ pedalSystem: e.target.value as PedalTypeId })}
              >
                {Object.values(PEDAL_STACK_TABLE).map((p) => (
                  <option key={p.id} value={p.id}>
                    Current: {p.name} ({p.totalStackMm} mm)
                  </option>
                ))}
              </select>
              <select
                className="select"
                aria-label="Target pedal system"
                value={swapTargetPedal}
                onChange={(e) => setSwapTargetPedal(e.target.value as PedalTypeId)}
              >
                {Object.values(PEDAL_STACK_TABLE).map((p) => (
                  <option key={p.id} value={p.id}>
                    Swap to: {p.name} ({p.totalStackMm} mm)
                  </option>
                ))}
              </select>
              <div className="mono" style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--accent-primary)' }}>
                {bike.measurementsConfirmed
                  ? `Saddle Height Offset: ${pedalDeltaMm > 0 ? '+' : ''}${pedalDeltaMm} mm`
                  : 'Confirm your components to calculate the saddle offset.'}
              </div>
            </div>
          </div>

          {/* Gravel Tire Compliance */}
          <div className="kpi-box">
            <div className="kpi-label">Gravel Commuter Tire Compliance</div>
            <div className="kpi-value mono">
              {bike.measurementsConfirmed && rider.measurementsConfirmed
                ? `${gravelPsi.frontPsi} F / ${gravelPsi.rearPsi} R psi`
                : 'Check measurements first'}
            </div>
            <div className="kpi-meta">{gravelPsi.note}</div>
            <div className="row-wrap" style={{ marginTop: 8 }}>
              <select
                className="select"
                style={{ width: 'auto', padding: '5px 8px', fontSize: 12 }}
                value={bike.tireWidthMm}
                onChange={(e) => onUpdateBike({ tireWidthMm: Number(e.target.value) })}
              >
                {[28, 32, 38, 40, 43, 45].map((w) => (
                  <option key={w} value={w}>
                    {w} mm tire
                  </option>
                ))}
              </select>
              <label className="row-wrap" style={{ gap: 5, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={bike.tubeless}
                  onChange={(e) => onUpdateBike({ tubeless: e.target.checked })}
                />
                Tubeless
              </label>
            </div>
          </div>
        </div>
      </div>

      <DeviceSyncCard
        rider={rider}
        bikes={bikes}
        fitSessions={savedSessions}
        enduranceSessions={enduranceSessions}
        onImportSyncBundle={onImportSyncBundle}
      />

      {/* Saved Fit Session History */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <History size={16} /> Saved Fit Session Progression
            </h2>
            <p className="card-subtitle">
              Track relative trends across iterative single-change clips stored locally on your device.
            </p>
          </div>
        </div>
        {savedSessions.length === 0 ? (
          <div style={{ fontSize: 13.5, color: 'var(--ink-muted)' }}>
            No saved sessions yet. Record a clip or import a pose file in Capture to start your log.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Discipline</th>
                  <th>Score</th>
                  <th>BDC Knee</th>
                  <th>Closed Hip</th>
                  <th>Torso</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {savedSessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div style={{ fontWeight: 700 }}>{s.title}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                        {new Date(s.createdAtIso).toLocaleString()}
                        {s.hasLocalVideo ? ' · Video saved' : ''}
                      </div>
                    </td>
                    <td>
                      <span className="badge badge-neutral">{s.discipline.replace('_', ' ')}</span>
                    </td>
                    <td className="mono" style={{ fontWeight: 700 }}>
                      {s.overallScore}/100
                    </td>
                    <td className="mono">{s.report.kinematics.bdcKneeFlexion3DAdjustedDeg}°</td>
                    <td className="mono">{s.report.kinematics.hipClosedTdcDeg}°</td>
                    <td className="mono">{s.report.kinematics.torsoAngleMeanDeg}°</td>
                    <td>
                      <div className="row-wrap">
                        {s.hasLocalVideo && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => void openSessionVideo(s)}
                          >
                            <Film size={13} /> Replay
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onDeleteSession(s.id)}
                          aria-label={`Delete ${s.title}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {replayModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 680 }} role="dialog" aria-modal="true">
            <div className="card-header">
              <h3 style={{ margin: 0 }}>{replayModal.title}</h3>
              <button type="button" className="btn btn-sm" onClick={closeReplayModal}>
                Close
              </button>
            </div>
            <video
              src={replayModal.url}
              controls
              playsInline
              style={{ width: '100%', borderRadius: 8, background: '#000', marginBottom: 12 }}
            />
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  downloadBlobLocally(
                    replayModal.blob,
                    `${replayModal.title.replace(/[^a-z0-9_-]+/gi, '_')}.webm`
                  )
                }
              >
                <Download size={14} /> Download to Device
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
