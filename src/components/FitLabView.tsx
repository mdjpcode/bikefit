import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Activity,
  Bike,
  Camera,
  ChevronDown,
  Layers,
  Lightbulb,
  Ruler,
  Info,
  ArrowRight,
  CheckCircle2,
  Download,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { DEMO_SCENARIOS, type DemoScenario } from '../demo/scenarios';
import { downloadBlobLocally } from '../services/storage';
import { computeJointAngles } from '../engine/kinematics';
import type {
  BikeConfig,
  FitAnalysisReport,
  PoseFrame,
  PoseFrameLandmarks,
  TTTRuleset,
} from '../engine/types';
import { KinematicCanvas } from './KinematicCanvas';

function GeometrySlider(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const percent =
    ((Number(props.value) - Number(props.min)) / (Number(props.max) - Number(props.min))) * 100;
  return <input {...props} style={{ '--value': percent + '%' } as React.CSSProperties} />;
}

interface FitLabViewProps {
  bikes: BikeConfig[];
  onSelectBike: (id: string) => void;
  onCapture: () => void;
  onReview: () => void;
  activeScenarioId?: string;
  onSelectScenario: (scenario: DemoScenario | null) => void;
  source: 'Demo' | 'Capture' | 'Simulation';
  bike: BikeConfig;
  frames: PoseFrame[];
  report: FitAnalysisReport;
  onUpdateBike: (patch: Partial<BikeConfig>) => void;
  onResetScenario: () => void;
  onApplyTopFixes: () => void;
  onSaveBike?: () => void;
  onGoToWrenchGuide: () => void;
}

export const FitLabView: React.FC<FitLabViewProps> = ({
  bikes,
  onSelectBike,
  onCapture,
  onReview,
  activeScenarioId,
  onSelectScenario,
  bike,
  frames,
  report,
  onUpdateBike,
  onResetScenario,
  onApplyTopFixes,
  onSaveBike,
  source,
  onGoToWrenchGuide,
}) => {
  const [manualPins, setManualPins] = useState<PoseFrameLandmarks | null>(null);
  const isDemo = source === 'Demo';

  const manualAngles = useMemo(() => (manualPins ? computeJointAngles(manualPins) : null), [manualPins]);

  const { calibration } = report.kinematics;
  const scoreTone =
    report.overallScore >= 85 ? 'optimal' : report.overallScore >= 70 ? 'warn' : 'danger';
  const hasApplicableFix = report.recommendations.some((r) => Boolean(r.simulatedBikePatch));

  return (
    <div className="stack-md lab">
      <div className="page-header lab-header">
        <div className="lab-title">
          <h1>{isDemo ? 'Demo lab' : 'Fit Lab'}</h1>
          {!isDemo && (
            <label className="bike-switch">
              <Bike size={19} />
              <span>{bike.name}</span>
              <ChevronDown size={15} />
              <select
                aria-label="Current bike"
                value={bike.id}
                onChange={(e) => onSelectBike(e.target.value)}
              >
                {bikes.map((b) => (
                  <option value={b.id} key={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="row-wrap lab-actions">
          <button
            type="button"
            className="btn"
            onClick={() => onSelectScenario(isDemo ? null : DEMO_SCENARIOS[0])}
          >
            <Layers size={16} />
            {isDemo ? 'Return to My Fit' : 'Demos'}
          </button>
          {(isDemo || onSaveBike || manualPins) && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setManualPins(null);
                onResetScenario();
              }}
            >
              <RotateCcw size={15} /> Reset
            </button>
          )}
          {hasApplicableFix && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setManualPins(null);
                onApplyTopFixes();
              }}
            >
              <Sparkles size={15} /> Preview adjustment
            </button>
          )}
          <button
            type="button"
            className="btn"
            onClick={() =>
              downloadBlobLocally(
                new Blob([JSON.stringify({ source, bike, report }, null, 2)], {
                  type: 'application/json',
                }),
                `velofit-${source.toLowerCase()}-${Date.now()}.json`
              )
            }
          >
            <Download size={16} /> Export
          </button>
          {!isDemo && (
            <button className="btn btn-primary" onClick={onCapture}>
              <Camera size={17} /> New capture
            </button>
          )}
        </div>
      </div>
      {isDemo && (
        <div className="alert alert-info">
          Demo data stays separate from your garage, history and sync.
        </div>
      )}
      {isDemo && (
        <div className="scenario-grid" role="tablist" aria-label="Demo scenarios">
          {DEMO_SCENARIOS.map((sc) => {
            const active = sc.id === activeScenarioId;
            return (
              <button
                key={sc.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`scenario-btn ${active ? 'active' : ''}`}
                onClick={() => {
                  setManualPins(null);
                  onSelectScenario(sc);
                }}
              >
                <div className="row-wrap" style={{ justifyContent: 'space-between', width: '100%' }}>
                  <span className="badge badge-primary">{sc.badge}</span>
                  {active && <span className="badge badge-neutral">Active</span>}
                </div>
                <div className="scenario-btn-title">{sc.name}</div>
                <div className="scenario-btn-sub">{sc.subtitle}</div>
              </button>
            );
          })}
        </div>
      )}

      {report.hardStopAlert.triggered && (
        <div className="alert alert-danger" role="alert">
          <AlertTriangle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Safety Escalation Active — Automated Adjustments Paused</strong>
            <div style={{ marginTop: 4 }}>{report.hardStopAlert.guidance}</div>
          </div>
        </div>
      )}

      {/* Main Split: Kinematic Canvas + Live Metric Gauges */}
      <div className="lab-layout">
        <div className="lab-column">
          <div className="motion-panel">
            <KinematicCanvas
              source={source}
              estimatedFeet={report.kinematics.calibration.estimatedFeet}
              frames={frames}
              bike={bike}
              bdcFrameIndex={report.kinematics.bdcFrameIndex}
              maxExtFrameIndex={report.kinematics.maxExtFrameIndex}
              tdcFrameIndex={report.kinematics.tdcFrameIndex}
              onManualLandmarksChange={setManualPins}
            />

            {manualAngles && (
              <div className="alert alert-info">
                <div>
                  <strong>Manual Pin Verification Active:</strong> Knee{' '}
                  <span className="mono">{Math.round(manualAngles.kneeFlexionDeg)}° flex</span> · Hip{' '}
                  <span className="mono">{Math.round(manualAngles.hipAngleDeg)}°</span> · Torso{' '}
                  <span className="mono">{Math.round(manualAngles.torsoAngleDeg)}°</span> · Elbow{' '}
                  <span className="mono">{Math.round(manualAngles.elbowIncludedDeg)}°</span>
                </div>
              </div>
            )}
          </div>
          <div className="card geometry">
            <div className="card-header">
              <div>
                <h2 className="card-title">
                  <Sliders size={16} /> Bike geometry
                </h2>
                <p className="card-subtitle">
                  {isDemo
                    ? 'Adjustments affect this example only.'
                    : onSaveBike
                      ? 'Save before leaving Fit Lab or Adjustments to keep your changes.'
                      : 'Preview changes here. Save to keep them in your garage.'}
                </p>
              </div>
              <span className="badge badge-neutral mono" title="Seat tube angle and head tube angle">
                STA {bike.seatTubeAngleDeg}° · HTA {bike.headTubeAngleDeg}°
              </span>
            </div>

            {onSaveBike && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={onSaveBike}
                style={{ marginBottom: 14 }}
              >
                <Save size={15} /> Save Changes to Garage
              </button>
            )}
            <div className="grid-2 grid-2-equal">
              <div className="field-group">
                <label className="field-label" htmlFor="sim-saddle-h">
                  <span>Saddle height</span>
                  <span className="mono">{bike.saddleHeightMm} mm</span>
                </label>
                <GeometrySlider
                  id="sim-saddle-h"
                  type="range"
                  min={660}
                  max={820}
                  step={1}
                  value={bike.saddleHeightMm}
                  onChange={(e) => onUpdateBike({ saddleHeightMm: Number(e.target.value) })}
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="sim-saddle-sb">
                  <span>Saddle setback</span>
                  <span className="mono">{bike.saddleSetbackMm} mm</span>
                </label>
                <GeometrySlider
                  id="sim-saddle-sb"
                  type="range"
                  min={95}
                  max={235}
                  step={1}
                  value={bike.saddleSetbackMm}
                  onChange={(e) => onUpdateBike({ saddleSetbackMm: Number(e.target.value) })}
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="sim-stack">
                  <span>{bike.discipline === 'ttt' ? 'Arm pad stack' : 'Handlebar stack'}</span>
                  <span className="mono">{bike.cockpitStackMm} mm</span>
                </label>
                <GeometrySlider
                  id="sim-stack"
                  type="range"
                  min={530}
                  max={730}
                  step={5}
                  value={bike.cockpitStackMm}
                  onChange={(e) => onUpdateBike({ cockpitStackMm: Number(e.target.value) })}
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="sim-reach">
                  <span>{bike.discipline === 'ttt' ? 'Arm pad reach' : 'Cockpit reach'}</span>
                  <span className="mono">{bike.cockpitReachMm} mm</span>
                </label>
                <GeometrySlider
                  id="sim-reach"
                  type="range"
                  min={420}
                  max={600}
                  step={5}
                  value={bike.cockpitReachMm}
                  onChange={(e) => onUpdateBike({ cockpitReachMm: Number(e.target.value) })}
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="sim-crank">
                  <span>Crank length</span>
                  <span className="mono">{bike.crankLengthMm} mm</span>
                </label>
                <select
                  id="sim-crank"
                  className="select"
                  value={bike.crankLengthMm}
                  onChange={(e) => onUpdateBike({ crankLengthMm: Number(e.target.value) })}
                >
                  {[155, 160, 165, 167.5, 170, 172.5, 175].map((len) => (
                    <option key={len} value={len}>
                      {len} mm
                    </option>
                  ))}
                </select>
              </div>

              {bike.discipline === 'ttt' && (
                <div className="field-group">
                  <label className="field-label" htmlFor="sim-ext-tilt">
                    <span>Extension tilt</span>
                    <span className="mono">+{bike.extensionTiltDeg}°</span>
                  </label>
                  <GeometrySlider
                    id="sim-ext-tilt"
                    type="range"
                    min={0}
                    max={30}
                    step={1}
                    value={bike.extensionTiltDeg}
                    onChange={(e) => onUpdateBike({ extensionTiltDeg: Number(e.target.value) })}
                  />
                </div>
              )}

              {bike.discipline === 'ttt' && (
                <div className="field-group">
                  <label className="field-label" htmlFor="sim-ttt-rule">
                    <span>2026 TT rules</span>
                  </label>
                  <select
                    id="sim-ttt-rule"
                    className="select"
                    value={bike.tttRuleset}
                    onChange={(e) => onUpdateBike({ tttRuleset: e.target.value as TTTRuleset })}
                  >
                    <option value="ironman_wt">IRONMAN / World Triathlon 2026</option>
                    <option value="uk_ctt">UK CTT (England &amp; Wales Club/Open)</option>
                    <option value="uci_cat1">UCI 2026 Cat 1 (&lt;180 cm)</option>
                    <option value="uci_cat2">UCI 2026 Cat 2 (180–189.9 cm)</option>
                    <option value="uci_cat3">UCI 2026 Cat 3 (≥190 cm)</option>
                    <option value="uci_default">UCI 2026 Default (Setback &lt;50 mm)</option>
                  </select>
                </div>
              )}

              {bike.discipline === 'gravel_commuter' && (
                <div className="field-group">
                  <label className="field-label" htmlFor="sim-cargo">
                    <span>Cargo</span>
                  </label>
                  <select
                    id="sim-cargo"
                    className="select"
                    value={bike.cargoMode}
                    onChange={(e) =>
                      onUpdateBike({
                        cargoMode: e.target.value as BikeConfig['cargoMode'],
                        cargoWeightKg: e.target.value === 'unloaded_light' ? 0 : bike.cargoWeightKg,
                      })
                    }
                  >
                    <option value="unloaded_light">Unloaded / Light (&lt;10% BW)</option>
                    <option value="heavy_backpack">Backpack (heavy at ≥10% body weight)</option>
                    <option value="rear_panniers">Balanced Rear Rack Panniers</option>
                  </select>
                  <label className="field-label" htmlFor="cargo-weight">
                    Cargo weight (kg)
                  </label>
                  <input
                    id="cargo-weight"
                    className="input mono"
                    type="number"
                    min={0}
                    step={0.5}
                    value={bike.cargoWeightKg}
                    onChange={(e) =>
                      onUpdateBike({ cargoWeightKg: Math.max(0, Number(e.target.value)) })
                    }
                  />
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="lab-column">
          <div className="stack-md summary-panel">
            <div className="card score-card">
              <div className="score-intro">
                <div className={'dial ' + scoreTone}>
                  <svg viewBox="0 0 100 100" aria-hidden="true">
                    <circle cx="50" cy="50" r="45" stroke="var(--bg-subtle)" />
                    <circle
                      cx="50"
                      cy="50"
                      r="45"
                      pathLength="100"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeDasharray={`${report.overallScore} 100`}
                    />
                  </svg>
                  <strong>{report.overallScore}</strong>
                  <small>/ 100</small>
                </div>
                <div>
                  <h2>Fit score</h2>
                  <span>
                    {source === 'Demo'
                      ? bike.name
                      : source === 'Capture'
                        ? 'Last capture'
                        : 'Simulation'}
                    {report.needsConfirmation && ' · Unconfirmed'}
                  </span>
                  {report.needsConfirmation && (
                    <button className="review-link" onClick={onReview}>
                      <Ruler size={15} /> Review measurements <ArrowRight size={14} />
                    </button>
                  )}
                </div>
              </div>
              <div className="score-stats">
                <div>
                  <span>Cadence</span>
                  <b>
                    {calibration.cadenceRpm} <small>rpm</small>
                  </b>
                </div>
                <div title="Vertical hip movement">
                  <span>Hip travel</span>
                  <b>
                    {report.kinematics.hipVerticalTravelMm} <small>mm</small>
                  </b>
                </div>
                <div>
                  <span>2026 rules</span>
                  <b className={report.regulatory.allPassed ? 'optimal' : 'warn'}>
                    {report.regulatory.allPassed ? (
                      <CheckCircle2 size={16} />
                    ) : (
                      <AlertTriangle size={16} />
                    )}
                    {!report.regulatory.applicable
                      ? 'Open'
                      : report.regulatory.allPassed
                        ? 'Pass'
                        : 'Review'}
                  </b>
                </div>
              </div>
              <details className="calibration">
                <summary>
                  Analysis details <ChevronDown size={15} />
                </summary>
                <p>
                  {calibration.fps} fps · Aspect {calibration.pedalCircleAspectRatio} · Yaw{' '}
                  {calibration.estimatedYawDeg}° · {report.kinematics.cycleCount} full strokes
                </p>
                <p>Hip travel target below 15 mm. Flag at 40 mm or more.</p>
                <p>{report.regulatory.rulesetLabel}</p>
                <p>Drag a joint to check its angle. Manual changes leave your score unchanged.</p>
              </details>
            </div>
            {report.kinematics.calibration.warnings.map((warning) => (
              <div className="alert alert-warn" key={warning}>
                {warning}
              </div>
            ))}
            {report.scoreCapsApplied.length > 0 && (
              <div className="alert alert-warn" style={{ marginBottom: 12, padding: '9px 12px' }}>
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <div style={{ fontSize: 12.5 }}>
                  {report.scoreCapsApplied.map((cap) => (
                    <div key={cap}>{cap}</div>
                  ))}
                </div>
              </div>
            )}

            <div className="card insights">
              <h2 className="card-title">
                <Lightbulb size={19} /> Fit insights
              </h2>
              <div className="stack-sm">
                {report.findings.length === 0 ? (
                  <div
                    className={
                      report.needsConfirmation || calibration.estimatedFeet
                        ? 'alert alert-info'
                        : 'alert alert-optimal'
                    }
                  >
                    {report.needsConfirmation || calibration.estimatedFeet ? (
                      <Info size={18} style={{ flexShrink: 0 }} />
                    ) : (
                      <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
                    )}
                    <div>
                      <strong>
                        {report.needsConfirmation || calibration.estimatedFeet
                          ? 'Preliminary result'
                          : 'Position looks balanced'}
                      </strong>
                      <div>
                        {report.needsConfirmation
                          ? 'Confirm your rider and bike measurements before relying on this score.'
                          : calibration.estimatedFeet
                            ? 'Foot tracking is unverified. Adjustment guidance is paused.'
                            : 'No priority issues were flagged for this position.'}
                      </div>
                    </div>
                  </div>
                ) : (
                  report.findings.slice(0, 3).map((f) => (
                    <div
                      key={f.id}
                      className={`alert ${
                        f.severity === 'critical' || f.severity === 'high'
                          ? 'alert-danger'
                          : f.severity === 'moderate'
                            ? 'alert-warn'
                            : 'alert-info'
                      }`}
                      style={{ padding: '10px 12px' }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>{f.title}</div>
                        <div style={{ fontSize: 12.5, marginTop: 2 }}>{f.summary}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <button type="button" className="btn guide-btn" onClick={onGoToWrenchGuide}>
                View adjustments
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
          <div className="card joint-card">
            <div className="card-header">
              <div>
                <h2 className="card-title">
                  <Activity size={18} /> Joint angles
                </h2>
                <p className="card-subtitle">Green marks your target range. Tolerance is ±2.5°.</p>
              </div>
            </div>

            <div>
              {report.metrics.map((m) => {
                const spanMin = Math.min(m.targetMin - 20, m.measured - 5);
                const spanMax = Math.max(m.targetMax + 20, m.measured + 5);
                const total = Math.max(1, spanMax - spanMin);
                const leftPct = ((m.targetMin - spanMin) / total) * 100;
                const widthPct = ((m.targetMax - m.targetMin) / total) * 100;
                const pinPct = ((m.measured - spanMin) / total) * 100;
                const pinColor =
                  m.status === 'optimal'
                    ? 'var(--status-optimal)'
                    : m.status === 'borderline'
                      ? 'var(--status-warn)'
                      : 'var(--status-danger)';
                const badgeCls =
                  m.status === 'optimal'
                    ? 'badge-optimal'
                    : m.status === 'borderline'
                      ? 'badge-warn'
                      : 'badge-danger';

                return (
                  <details key={m.id} className="metric-row">
                    <summary>
                      <div className="metric-row-top">
                        <span className="metric-name">{m.label}</span>
                        <div className="row-wrap">
                          <span className="metric-reading mono">
                            {Math.round(m.measured)}
                            {m.unit}
                          </span>
                          <span className={`badge ${badgeCls}`}>
                            {m.status === 'optimal'
                              ? 'In Zone'
                              : m.status === 'borderline'
                                ? 'Deadband'
                                : `${m.deltaDegOrMm > 0 ? '+' : ''}${Math.round(m.deltaDegOrMm)}°`}
                          </span>
                        </div>
                      </div>
                      <div className="metric-bar-track">
                        <div
                          className="metric-bar-zone"
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        />
                        <div
                          className="metric-bar-pin"
                          style={{ left: `${pinPct}%`, background: pinColor }}
                        />
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 11.5,
                          color: 'var(--ink-muted)',
                        }}
                      >
                        <span className="mono">
                          Target: {m.targetMin}–{m.targetMax}
                          {m.unit}
                        </span>
                        <ChevronDown size={14} />
                      </div>
                    </summary>
                    <p className="card-subtitle">
                      {m.explanation} · {m.evidenceTier}
                    </p>
                  </details>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
