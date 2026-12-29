import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Wrench,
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

interface FitLabViewProps {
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

  const manualAngles = useMemo(
    () => (manualPins ? computeJointAngles(manualPins) : null),
    [manualPins]
  );

  const scoreTone =
    report.overallScore >= 85
      ? 'badge-optimal'
      : report.overallScore >= 70
        ? 'badge-warn'
        : 'badge-danger';

  const hasApplicableFix = report.recommendations.some((r) => Boolean(r.simulatedBikePatch));

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1>{isDemo ? 'Interactive Bike Fit Demo Lab' : `Fit Lab · ${bike.name}`}</h1>
          <p>
            {isDemo
              ? 'Explore sample riders and bikes. Demo changes stay out of your garage, history and sync.'
              : source === 'Capture'
                ? 'Showing your last capture. Moving a slider previews a simulation. Reset to return to the capture.'
                : 'Simulated angles from your rider and bike settings. Check the starting measurements in Rider & Garage before recording a fit.'}
          </p>
        </div>
        <div className="row-wrap">
          <button
            type="button"
            className="btn btn-dark"
            onClick={() => onSelectScenario(isDemo ? null : DEMO_SCENARIOS[0])}
          >
            {isDemo ? 'Return to My Fit' : 'Explore Demo Scenarios'}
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
              <RotateCcw size={15} /> Reset Baseline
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
              <Sparkles size={15} /> Preview First Adjustment
            </button>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => downloadBlobLocally(
              new Blob([JSON.stringify({ source, bike, report }, null, 2)], { type: 'application/json' }),
              `velofit-${source.toLowerCase()}-${Date.now()}.json`
            )}
          >
            <Download size={15} /> Download {isDemo ? 'Demo' : 'Fit'} Snapshot
          </button>
        </div>
      </div>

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
      <div className="grid-2">
        <div className="stack-md">
          <KinematicCanvas estimatedFeet={report.kinematics.calibration.estimatedFeet}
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

          {/* Interactive Live Millimeter Adjustment Sandbox */}
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">
                  <Sliders size={16} /> Live Geometry Sandbox — {bike.name}
                </h2>
                <p className="card-subtitle">
                  {isDemo
                    ? 'Adjustments affect this example only.'
                    : 'Changes are temporary until saved. Leaving the lab and playbook discards the preview.'}
                </p>
              </div>
              <span className="badge badge-neutral mono">
                STA {bike.seatTubeAngleDeg}° · HTA {bike.headTubeAngleDeg}°
              </span>
            </div>

            {onSaveBike && (
              <button type="button" className="btn btn-primary" onClick={onSaveBike} style={{ marginBottom: 14 }}>
                <Save size={15} /> Save Changes to Garage
              </button>
            )}
            <div className="grid-2 grid-2-equal" style={{ gap: 14 }}>
              <div className="field-group">
                <label className="field-label" htmlFor="sim-saddle-h">
                  <span>Saddle Height (BB → BRP)</span>
                  <span className="mono">{bike.saddleHeightMm} mm</span>
                </label>
                <input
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
                  <span>Saddle Setback (Horizontal)</span>
                  <span className="mono">{bike.saddleSetbackMm} mm</span>
                </label>
                <input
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
                  <span>{bike.discipline === 'ttt' ? 'Arm Pad Stack' : 'Handlebar Stack'}</span>
                  <span className="mono">{bike.cockpitStackMm} mm</span>
                </label>
                <input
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
                  <span>{bike.discipline === 'ttt' ? 'Arm Pad Reach' : 'Cockpit Reach'}</span>
                  <span className="mono">{bike.cockpitReachMm} mm</span>
                </label>
                <input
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
                  <span>Crank Length</span>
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
                    <span>TTT Extension Tilt</span>
                    <span className="mono">+{bike.extensionTiltDeg}°</span>
                  </label>
                  <input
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
                    <span>2026 TTT Rulebook</span>
                  </label>
                  <select
                    id="sim-ttt-rule"
                    className="select"
                    value={bike.tttRuleset}
                    onChange={(e) =>
                      onUpdateBike({ tttRuleset: e.target.value as TTTRuleset })
                    }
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
                    <span>Commuter Cargo Toggle</span>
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
                  <label className="field-label" htmlFor="cargo-weight">Cargo weight (kg)</label>
                  <input
                    id="cargo-weight"
                    className="input mono"
                    type="number"
                    min={0}
                    step={0.5}
                    value={bike.cargoWeightKg}
                    onChange={(e) => onUpdateBike({ cargoWeightKg: Math.max(0, Number(e.target.value)) })}
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Fit Score, Priority Findings & Angle Gauges */}
        <div className="stack-md">
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Multi-Objective Position Score</h2>
                <p className="card-subtitle">
                  Calibration: {report.kinematics.calibration.fps} fps · Aspect{' '}
                  {report.kinematics.calibration.pedalCircleAspectRatio} (Yaw{' '}
                  {report.kinematics.calibration.estimatedYawDeg}°) ·{' '}
                  {report.kinematics.calibration.cadenceRpm} rpm
                </p>
              </div>
              <span className={`badge ${scoreTone} mono`} style={{ fontSize: 16, padding: '6px 12px' }}>
                {report.overallScore} / 100
              </span>
            </div>

            {report.kinematics.calibration.warnings.map((warning) => (
              <div className="alert alert-warn" key={warning}>{warning}</div>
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

            <div className="grid-4" style={{ gridTemplateColumns: 'repeat(2, 1fr)', marginBottom: 14 }}>
              <div className="kpi-box">
                <div className="kpi-label">Hip Vertical Rock</div>
                <div className="kpi-value mono">{report.kinematics.hipVerticalTravelMm} mm</div>
                <div className="kpi-meta">Optimal &lt;15 mm · Flag ≥40 mm</div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">2026 Ruleset</div>
                <div className="kpi-value" style={{ fontSize: 15, marginTop: 6 }}>
                  {report.regulatory.allPassed ? (
                    <span style={{ color: 'var(--status-optimal)' }}>Compliant</span>
                  ) : (
                    <span style={{ color: 'var(--status-danger)' }}>Action Needed</span>
                  )}
                </div>
                <div className="kpi-meta">{report.regulatory.rulesetLabel}</div>
              </div>
            </div>

            {/* Priority Findings Summary */}
            <div className="stack-sm" style={{ marginBottom: 14 }}>
              {report.findings.length === 0 ? (
                <div className="alert alert-optimal">
                  <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
                  <div>
                    <strong>Position Well Balanced:</strong> All primary dynamic joint angles and
                    stability indicators sit inside your personalized tolerance bands.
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

            <button
              type="button"
              className="btn btn-dark"
              style={{ width: '100%' }}
              onClick={onGoToWrenchGuide}
            >
              <Wrench size={15} /> Open Full Wrench Playbook, Benefits &amp; Torque Guide
              <ArrowRight size={15} />
            </button>
          </div>

          {/* Joint Angle Breakdown Card */}
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Dynamic Joint Angles (±2.5° Deadband)</h2>
                <p className="card-subtitle">
                  Green band = personalized target window shifted for your screening &amp; discipline.
                </p>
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
                  <div key={m.id} className="metric-row">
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
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--ink-muted)' }}>
                      <span className="mono">
                        Target: {m.targetMin}–{m.targetMax}
                        {m.unit}
                      </span>
                      <span>{m.evidenceTier}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
