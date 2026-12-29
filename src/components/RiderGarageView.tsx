import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bike,
  Calculator,
  CheckCircle2,
  Download,
  Film,
  History,
  Plus,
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
  Discipline,
  EnduranceSessionSummary,
  FlexibilityLevel,
  PedalTypeId,
  RiderProfile,
  SavedFitSession,
  SymptomLocation,
} from '../engine/types';
import { MeasurementFields } from './MeasurementFields';
import { Modal } from './Modal';
import { NumericInput } from './NumericInput';

type GarageTab = 'bikes' | 'body' | 'tools' | 'history';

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
  onAddBike: (discipline: Discipline) => void;
  onDeleteBike: (bikeId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onImportSyncBundle: (bundle: VeloFitSyncBundle) => Promise<void>;
}

const SYMPTOM_OPTIONS: { id: SymptomLocation; label: string }[] = [
  { id: 'anterior_knee', label: 'Front of knee / kneecap' },
  { id: 'posterior_knee', label: 'Back of knee' },
  { id: 'lateral_knee', label: 'Outside of knee' },
  { id: 'medial_knee', label: 'Inside of knee' },
  { id: 'lower_back', label: 'Lower back' },
  { id: 'neck_trapezius', label: 'Neck & upper shoulders' },
  { id: 'hands_ulnar', label: 'Hands: ring & pinky fingers' },
  { id: 'hands_median', label: 'Hands: thumb, index & middle fingers' },
  { id: 'perineal_numbness', label: 'Saddle / perineal numbness' },
  { id: 'anterior_hip', label: 'Front of hip / groin pinching' },
  { id: 'foot_achilles', label: 'Foot hot spots / Achilles strain' },
];

const DISCIPLINE_LABEL: Record<Discipline, string> = {
  road_race: 'Road Race',
  road_endurance: 'Road Endurance',
  ttt: 'Time Trial / Tri',
  gravel_commuter: 'Gravel / Commuter',
};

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
  onAddBike,
  onDeleteBike,
  onDeleteSession,
  onImportSyncBundle,
}) => {
  const [subTab, setSubTab] = useState<GarageTab>('bikes');
  const [swapTargetPedal, setSwapTargetPedal] = useState<PedalTypeId>('shimano_spd_2bolt');

  React.useEffect(() => {
    if (!reviewMeasurements) return;
    setSubTab('bikes');
    requestAnimationFrame(() => {
      const panel = document.querySelector<HTMLDetailsElement>('#measurements');
      if (panel) {
        panel.open = true;
        panel.querySelector('summary')?.focus();
        panel.scrollIntoView({ behavior: 'smooth' });
      }
    });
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
          <h1>Garage &amp; Profile</h1>
          <p>
            Manage your bikes, body profile, comfort notes, fit calculators, and saved history.
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="workspace-tabs" role="tablist" aria-label="Garage sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'bikes'}
          className={`workspace-tab ${subTab === 'bikes' ? 'active' : ''}`}
          onClick={() => setSubTab('bikes')}
        >
          <Bike size={15} />
          <span>My Bikes ({bikes.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'body'}
          className={`workspace-tab ${subTab === 'body' ? 'active' : ''}`}
          onClick={() => setSubTab('body')}
        >
          <UserCheck size={15} />
          <span>Body &amp; Comfort</span>
          {rider.symptoms.length > 0 && <span className="tab-count">{rider.symptoms.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'tools'}
          className={`workspace-tab ${subTab === 'tools' ? 'active' : ''}`}
          onClick={() => setSubTab('tools')}
        >
          <Calculator size={15} />
          <span>Calculators</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'history'}
          className={`workspace-tab ${subTab === 'history' ? 'active' : ''}`}
          onClick={() => setSubTab('history')}
        >
          <History size={15} />
          <span>History &amp; Sync</span>
          {savedSessions.length > 0 && <span className="tab-count">{savedSessions.length}</span>}
        </button>
      </div>

      {/* SUB-TAB 1: BIKES & SPECS */}
      {subTab === 'bikes' && (
        <div className="stack-md">
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <h2 className="card-title">
                  <Bike size={16} /> Your bikes
                </h2>
                <p className="card-subtitle">
                  Select a bike to inspect or update. Add extra bikes anytime.
                </p>
              </div>
              <div className="row-wrap">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onAddBike('road_race')}
                >
                  <Plus size={14} /> Road
                </button>
                <button type="button" className="btn btn-sm" onClick={() => onAddBike('ttt')}>
                  <Plus size={14} /> TT / Tri
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onAddBike('gravel_commuter')}
                >
                  <Plus size={14} /> Gravel
                </button>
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
                    <div
                      className="row-wrap"
                      style={{ justifyContent: 'space-between', width: '100%' }}
                    >
                      <span className="badge badge-primary">{DISCIPLINE_LABEL[b.discipline]}</span>
                      <span
                        className={`badge ${b.measurementsConfirmed ? 'badge-optimal' : 'badge-warn'}`}
                      >
                        {b.measurementsConfirmed ? (
                          <>
                            <CheckCircle2 size={11} /> Confirmed
                          </>
                        ) : (
                          'Needs check'
                        )}
                      </span>
                    </div>
                    <div className="scenario-btn-title">{b.name}</div>
                    <div className="scenario-btn-sub mono">
                      Saddle {b.saddleHeightMm} mm · Cranks {b.crankLengthMm} mm
                    </div>
                  </button>
                );
              })}
            </div>

            <div
              className="row-wrap"
              style={{ marginTop: 14, justifyContent: 'space-between', alignItems: 'flex-end' }}
            >
              <label className="field-group" style={{ flex: 1, minWidth: 220 }}>
                <span className="field-label">Selected bike name</span>
                <input
                  className="input"
                  value={bike.name}
                  onChange={(e) => onUpdateBike({ name: e.target.value })}
                />
              </label>
              {bikes.length > 1 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    if (window.confirm(`Remove "${bike.name}" from your garage?`)) {
                      onDeleteBike(bike.id);
                    }
                  }}
                >
                  <Trash2 size={14} /> Remove bike
                </button>
              )}
            </div>
          </div>

          <MeasurementFields
            key={bike.id}
            section="bike"
            rider={rider}
            bike={bike}
            onUpdateRider={onUpdateRider}
            onUpdateBike={onUpdateBike}
          />
        </div>
      )}

      {/* SUB-TAB 2: BODY & COMFORT */}
      {subTab === 'body' && (
        <div className="stack-md">
          <div className="grid-2 grid-2-equal" style={{ alignItems: 'start' }}>
            {/* Body & Off-Bike Mobility */}
            <div className="card stack-sm">
              <div className="card-header" style={{ marginBottom: 4 }}>
                <div>
                  <h2 className="card-title">
                    <UserCheck size={16} /> Body &amp; Flexibility Profile
                  </h2>
                  <p className="card-subtitle">
                    Tailors your target joint angle windows to your proportions and mobility.
                  </p>
                </div>
              </div>

              <label className="field-group">
                <span className="field-label">Rider name</span>
                <input
                  className="input"
                  value={rider.name}
                  placeholder="Your name"
                  onChange={(e) => onUpdateRider({ ...rider, name: e.target.value })}
                />
              </label>

              <div className="grid-2 grid-2-equal" style={{ gap: 12 }}>
                <div className="field-group">
                  <label className="field-label" htmlFor="r-height">
                    <span>Height</span>
                    <span className="mono">{rider.heightCm} cm</span>
                  </label>
                  <NumericInput
                    id="r-height"
                    className="input mono"
                    min={130}
                    max={220}
                    value={rider.heightCm}
                    onCommit={(heightCm) => onUpdateRider({ ...rider, heightCm })}
                  />
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="r-inseam">
                    <span>Barefoot inseam</span>
                    <span className="mono">{rider.inseamCm} cm</span>
                  </label>
                  <NumericInput
                    id="r-inseam"
                    className="input mono"
                    min={60}
                    max={110}
                    value={rider.inseamCm}
                    onCommit={(inseamCm) => onUpdateRider({ ...rider, inseamCm })}
                  />
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="r-weight">
                    <span>Body weight</span>
                    <span className="mono">{rider.weightKg} kg</span>
                  </label>
                  <NumericInput
                    id="r-weight"
                    className="input mono"
                    min={35}
                    max={180}
                    value={rider.weightKg}
                    onCommit={(weightKg) => onUpdateRider({ ...rider, weightKg })}
                  />
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="r-sitbone">
                    <span>Sit-bone width</span>
                    <span className="mono">{rider.sitBoneWidthMm} mm</span>
                  </label>
                  <NumericInput
                    id="r-sitbone"
                    className="input mono"
                    min={80}
                    max={180}
                    value={rider.sitBoneWidthMm}
                    onCommit={(sitBoneWidthMm) => onUpdateRider({ ...rider, sitBoneWidthMm })}
                  />
                </div>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="r-slr">
                  <span>Hamstring flexibility (lying leg raise)</span>
                  <span className="mono">
                    {rider.screening.hamstringSlrDeg}° (
                    {rider.screening.hamstringSlrDeg > 80
                      ? 'High'
                      : rider.screening.hamstringSlrDeg >= 60
                        ? 'Moderate'
                        : 'Tight'})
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

              <div className="grid-2 grid-2-equal" style={{ gap: 12, alignItems: 'end' }}>
                <div className="field-group">
                  <label className="field-label" htmlFor="r-lumbar">
                    <span>Standing forward reach</span>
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
                    <option value="high">High (fingers / palms reach floor)</option>
                    <option value="moderate">Moderate (mid-shin to ankle)</option>
                    <option value="restricted">Tight (knees only)</option>
                  </select>
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="r-wblt">
                    <span>Ankle wall lunge (toe to wall)</span>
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
                <span className="field-label">Tight hip flexors or outer thigh?</span>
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
                    Front hip (iliopsoas)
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
                    Upper quad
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
                    Outer thigh / ITB
                  </label>
                </div>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="r-balance">
                  <span>Hands-off trainer balance check</span>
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
                  <option value="balanced">Balanced (can hover hands above bars briefly)</option>
                  <option value="pitched_forward">
                    Fall forward immediately (saddle likely too far forward)
                  </option>
                </select>
              </div>
            </div>

            {/* Discomfort & Safety Flags */}
            <div className="card stack-sm">
              <div className="card-header" style={{ marginBottom: 4 }}>
                <div>
                  <h2 className="card-title">
                    <Activity size={16} /> Discomfort &amp; Safety Check
                  </h2>
                  <p className="card-subtitle">
                    Log any recurring aches so recommendations prioritize comfort. Never ride
                    through numbness.
                  </p>
                </div>
              </div>

              <div className="grid-2 grid-2-equal" style={{ gap: 10 }}>
                <label className="field-group">
                  <span className="field-label">Where do you feel it?</span>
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
                </label>

                <label className="field-group">
                  <span className="field-label">Side</span>
                  <select
                    aria-label="Symptom side"
                    className="select"
                    value={side}
                    onChange={(e) => setSide(e.target.value as typeof side)}
                  >
                    <option value="bilateral">Both sides</option>
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                    <option value="central">Center</option>
                  </select>
                </label>
              </div>

              <div className="grid-2 grid-2-equal" style={{ gap: 12 }}>
                <div className="field-group">
                  <label className="field-label" htmlFor="sym-sev">
                    <span>Severity</span>
                    <span className="mono">{newSymptomSeverity} / 10</span>
                  </label>
                  <input
                    id="sym-sev"
                    type="range"
                    min={1}
                    max={10}
                    value={newSymptomSeverity}
                    onChange={(e) => setNewSymptomSeverity(Number(e.target.value))}
                  />
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="sym-onset">
                    <span>Starts after</span>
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
              </div>

              <button type="button" className="btn btn-dark btn-sm" onClick={addSymptom}>
                Log discomfort ({newSymptomSeverity}/10)
              </button>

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

              <div
                style={{
                  marginTop: 8,
                  padding: 12,
                  borderRadius: 12,
                  background: 'var(--md-sys-color-error-container)',
                  color: 'var(--md-sys-color-on-error-container)',
                }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: 12.5,
                    marginBottom: 6,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <AlertTriangle size={14} /> Safety Stop Flags (Pauses Automated Tweaks)
                </div>
                <div className="stack-sm" style={{ gap: 6, fontSize: 12.5 }}>
                  <label className="row-wrap" style={{ gap: 7, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={rider.redFlags.persistentPerinealNumbness}
                      onChange={(e) =>
                        onUpdateRider({
                          ...rider,
                          redFlags: {
                            ...rider.redFlags,
                            persistentPerinealNumbness: e.target.checked,
                          },
                        })
                      }
                    />
                    Saddle numbness lasting hours off the bike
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
                    Sharp, stabbing, or clicking joint pain lasting &gt;2 weeks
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
                    Radiating tingling, numbness, or limb weakness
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
                    Post-crash neck pain or sudden severe headache with dizziness
                  </label>
                </div>
              </div>
            </div>
          </div>

          <MeasurementFields
            section="body"
            rider={rider}
            bike={bike}
            onUpdateRider={onUpdateRider}
            onUpdateBike={onUpdateBike}
          />
        </div>
      )}

      {/* SUB-TAB 3: CALCULATORS */}
      {subTab === 'tools' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <Calculator size={16} /> Fit &amp; Component Calculators
              </h2>
              <p className="card-subtitle">
                Calculated for <strong>{bike.name}</strong> ({DISCIPLINE_LABEL[bike.discipline]}).
              </p>
            </div>
          </div>

          <div className="grid-3">
            <div className="kpi-box">
              <div className="kpi-label">Min Usable Saddle Width</div>
              <div className="kpi-value mono">{saddleWidthRec.minUsableWidthMm} mm</div>
              <div className="kpi-meta">{saddleWidthRec.note}</div>
              <div className="kpi-meta" style={{ marginTop: 8 }}>
                Starting bounds: LeMond saddle{' '}
                <span className="mono">{staticBounds.lemondSaddleHeightMm} mm</span> · Crank{' '}
                <span className="mono">{staticBounds.recommendedCrankMm} mm</span>
                {staticBounds.empfieldTT && (
                  <>
                    <br />
                    TT check: Cockpit{' '}
                    <span className="mono">{staticBounds.empfieldTT.cockpitLengthCm} cm</span> ·
                    Pad drop <span className="mono">{staticBounds.empfieldTT.padDropCm} cm</span>
                  </>
                )}
              </div>
            </div>

            <div className="kpi-box">
              <div className="kpi-label">Pedal Swap Saddle Offset</div>
              <div className="stack-sm" style={{ marginTop: 8, gap: 8 }}>
                <label className="field-group" style={{ gap: 4 }}>
                  <span className="field-label">Current pedal</span>
                  <select
                    className="select"
                    value={bike.pedalSystem}
                    onChange={(e) => onUpdateBike({ pedalSystem: e.target.value as PedalTypeId })}
                  >
                    {Object.values(PEDAL_STACK_TABLE).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.totalStackMm} mm)
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field-group" style={{ gap: 4 }}>
                  <span className="field-label">Swap to</span>
                  <select
                    className="select"
                    value={swapTargetPedal}
                    onChange={(e) => setSwapTargetPedal(e.target.value as PedalTypeId)}
                  >
                    {Object.values(PEDAL_STACK_TABLE).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.totalStackMm} mm)
                      </option>
                    ))}
                  </select>
                </label>
                <div
                  className="mono"
                  style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--accent-primary)' }}
                >
                  {bike.measurementsConfirmed
                    ? `Adjust saddle: ${pedalDeltaMm > 0 ? '+' : ''}${pedalDeltaMm} mm`
                    : 'Confirm bike specs first to unlock offset.'}
                </div>
              </div>
            </div>

            <div className="kpi-box">
              <div className="kpi-label">Gravel / Road Tire Pressure</div>
              <div className="kpi-value mono">
                {bike.measurementsConfirmed && rider.measurementsConfirmed
                  ? `${gravelPsi.frontPsi} F / ${gravelPsi.rearPsi} R psi`
                  : 'Confirm setup first'}
              </div>
              <div className="kpi-meta">{gravelPsi.note}</div>
              <div className="row-wrap" style={{ marginTop: 8 }}>
                <select
                  className="select"
                  aria-label="Tire width"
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
      )}

      {/* SUB-TAB 4: HISTORY & SYNC */}
      {subTab === 'history' && (
        <div className="stack-md">
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">
                  <History size={16} /> Saved Fit History
                </h2>
                <p className="card-subtitle">
                  Track your progress across captures stored locally in this browser.
                </p>
              </div>
            </div>
            {savedSessions.length === 0 ? (
              <div style={{ fontSize: 13.5, color: 'var(--ink-muted)' }}>
                No saved captures yet. Record or upload a side-view clip in the Capture tab to start
                building your fit log.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Session</th>
                      <th>Discipline</th>
                      <th>Score</th>
                      <th>Bottom Knee</th>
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
                          <span className="badge badge-neutral">
                            {DISCIPLINE_LABEL[s.discipline]}
                          </span>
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

          <DeviceSyncCard
            rider={rider}
            bikes={bikes}
            fitSessions={savedSessions}
            enduranceSessions={enduranceSessions}
            onImportSyncBundle={onImportSyncBundle}
          />
        </div>
      )}

      {/* Local Video Replay Modal */}
      <Modal
        open={Boolean(replayModal)}
        onClose={closeReplayModal}
        ariaLabelledBy="replay-title"
        maxWidth={680}
      >
        {replayModal && (
          <>
            <div className="card-header">
              <h3 id="replay-title" className="card-title">
                {replayModal.title}
              </h3>
              <div className="row-wrap">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    downloadBlobLocally(replayModal.blob, `velofit-replay-${Date.now()}.webm`)
                  }
                >
                  <Download size={13} /> Download
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={closeReplayModal}>
                  Close
                </button>
              </div>
            </div>
            <video
              src={replayModal.url}
              controls
              playsInline
              style={{ width: '100%', borderRadius: 8, background: '#000' }}
            />
          </>
        )}
      </Modal>
    </div>
  );
};
