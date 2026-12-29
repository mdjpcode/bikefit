import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Activity,
  Bike,
  Camera,
  ChevronDown,
  Layers,
  Ruler,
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
import { WrenchGuideView } from './WrenchGuideView';

function GeometrySlider(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const percent =
    ((Number(props.value) - Number(props.min)) / (Number(props.max) - Number(props.min))) * 100;
  return <input {...props} style={{ '--value': percent + '%' } as React.CSSProperties} />;
}

const FRIENDLY_METRIC_NAMES: Record<string, { title: string; hint: string }> = {
  bdc_knee_flexion: {
    title: 'Knee bend (bottom of stroke)',
    hint: 'BDC · 3D-adjusted',
  },
  tdc_knee_flexion: {
    title: 'Knee bend (top of stroke)',
    hint: 'TDC peak flexion',
  },
  hip_closed_tdc: {
    title: 'Hip clearance (top of stroke)',
    hint: 'Closed hip angle',
  },
  torso_angle: {
    title: 'Back / torso angle',
    hint: 'Above horizontal',
  },
  shoulder_angle: {
    title: 'Shoulder reach angle',
    hint: 'Hip–shoulder–elbow',
  },
  elbow_included: {
    title: 'Elbow bend',
    hint: '180° = locked straight',
  },
  forearm_pitch: {
    title: 'Forearm tilt',
    hint: 'Aero extension angle',
  },
  foot_pitch_bdc: {
    title: 'Ankle / foot angle',
    hint: '+ = toe pointed down',
  },
};

export interface PreviewDiffItem {
  label: string;
  before: string;
  after: string;
  delta: string;
}

interface FitLabViewProps {
  bikes: BikeConfig[];
  onSelectBike: (id: string) => void;
  onCapture: () => void;
  onOpenQuickSetup: () => void;
  activeScenarioId?: string;
  onSelectScenario: (scenario: DemoScenario | null) => void;
  source: 'Demo' | 'Capture' | 'Simulation';
  bike: BikeConfig;
  frames: PoseFrame[];
  report: FitAnalysisReport;
  baselineScore?: number;
  previewDiffs: PreviewDiffItem[];
  hasCapture: boolean;
  justCapturedTitle?: string | null;
  onDismissJustCaptured?: () => void;
  onUpdateBike: (patch: Partial<BikeConfig>) => void;
  onResetScenario: () => void;
  onApplyTopFixes: () => void;
  onSaveBike?: () => void;
}

export const FitLabView: React.FC<FitLabViewProps> = ({
  bikes,
  onSelectBike,
  onCapture,
  onOpenQuickSetup,
  activeScenarioId,
  onSelectScenario,
  bike,
  frames,
  report,
  baselineScore,
  previewDiffs,
  hasCapture,
  justCapturedTitle,
  onDismissJustCaptured,
  onUpdateBike,
  onResetScenario,
  onApplyTopFixes,
  onSaveBike,
  source,
}) => {
  const [manualPins, setManualPins] = useState<PoseFrameLandmarks | null>(null);
  const [subView, setSubView] = useState<'tune' | 'wrench'>('tune');
  const stageTopRef = useRef<HTMLDivElement>(null);
  const workspaceTabsRef = useRef<HTMLDivElement>(null);
  const isDemo = source === 'Demo';

  const manualAngles = useMemo(
    () => (manualPins ? computeJointAngles(manualPins) : null),
    [manualPins]
  );

  const { calibration } = report.kinematics;
  const scoreTone =
    report.overallScore >= 85 ? 'optimal' : report.overallScore >= 70 ? 'warn' : 'danger';
  const topRecommendation = report.recommendations[0];
  const hasApplicableFix = report.recommendations.some((r) => Boolean(r.simulatedBikePatch));
  const isPreviewing = !isDemo && previewDiffs.length > 0;
  const scoreDelta =
    isPreviewing && baselineScore !== undefined ? report.overallScore - baselineScore : null;

  const setupDone = !report.needsConfirmation;
  const hasWrenchActions = report.recommendations.length > 0;

  const plainVerdict = useMemo(() => {
    if (report.hardStopAlert.triggered) {
      return 'Automated adjustments are paused because of a logged safety flag. Review the guidance below before changing your bike.';
    }
    if (report.needsConfirmation) {
      return 'Quickly confirm your height, inseam, and bike specs (~1 min) to unlock tailored millimetre adjustments.';
    }
    if (calibration.estimatedFeet) {
      return 'Foot tracking was estimated in this clip — check your angles below or re-film with clear shoe visibility.';
    }
    if (topRecommendation) {
      return `${topRecommendation.title} (${topRecommendation.exactDelta}) is your #1 highest-impact change.`;
    }
    if (report.findings.length > 0) {
      return report.findings[0].summary;
    }
    return 'All tracked joint angles sit within your personalized target window.';
  }, [report, calibration.estimatedFeet, topRecommendation]);

  const jumpToWrench = () => {
    setSubView('wrench');
    requestAnimationFrame(() => {
      workspaceTabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const previewPatchAndShow = (patch: Partial<BikeConfig>) => {
    setManualPins(null);
    onUpdateBike(patch);
    stageTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="stack-md lab" ref={stageTopRef}>
      {/* Compact Header with Bike Switcher & ONE Primary CTA */}
      <div className="page-header lab-header">
        <div className="lab-title">
          <h1>{isDemo ? 'Demo Example' : 'Fit Studio'}</h1>
          {!isDemo && (
            <label className="bike-switch" title="Switch active bike">
              <Bike size={18} />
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
            <Layers size={15} />
            {isDemo ? 'Exit demo' : 'Try demo'}
          </button>
          <button
            type="button"
            className="btn"
            title="Download full fit report as JSON"
            onClick={() =>
              downloadBlobLocally(
                new Blob([JSON.stringify({ source, bike, report }, null, 2)], {
                  type: 'application/json',
                }),
                `velofit-${source.toLowerCase()}-${Date.now()}.json`
              )
            }
          >
            <Download size={15} /> Export
          </button>
          {!isDemo && (
            <button type="button" className="btn btn-primary" onClick={onCapture}>
              <Camera size={16} /> {hasCapture ? 'New capture' : 'Capture video'}
            </button>
          )}
        </div>
      </div>

      {/* Guided 3-Step Journey Strip (hidden in Demo mode) */}
      {!isDemo && (
        <div className="workflow-strip" aria-label="Fit workflow progress">
          <button
            type="button"
            className={`workflow-pill ${setupDone ? 'done' : 'current'}`}
            onClick={onOpenQuickSetup}
          >
            <span className="pill-num">{setupDone ? <CheckCircle2 size={14} /> : '1'}</span>
            <div>
              <strong>{setupDone ? 'Setup confirmed' : 'Confirm setup'}</strong>
              <small>{setupDone ? 'Edit body or bike specs' : '~1 min to unlock wrench steps'}</small>
            </div>
          </button>
          <button
            type="button"
            className={`workflow-pill ${hasCapture ? 'done' : setupDone ? 'current' : ''}`}
            onClick={onCapture}
          >
            <span className="pill-num">{hasCapture ? <CheckCircle2 size={14} /> : '2'}</span>
            <div>
              <strong>{hasCapture ? 'Video captured' : 'Capture side video'}</strong>
              <small>
                {hasCapture ? 'Record another after changes' : 'Or explore simulation below'}
              </small>
            </div>
          </button>
          <button
            type="button"
            className={`workflow-pill ${setupDone && hasCapture ? 'current' : ''}`}
            onClick={jumpToWrench}
          >
            <span className="pill-num">3</span>
            <div>
              <strong>
                Wrench plan
                {hasWrenchActions ? ` (${report.recommendations.length})` : ''}
              </strong>
              <small>
                {setupDone
                  ? hasWrenchActions
                    ? 'Step-by-step mm & torque guide'
                    : 'No changes needed right now'
                  : 'Unlocks after step 1'}
              </small>
            </div>
          </button>
        </div>
      )}

      {/* Just Captured Success Banner */}
      {!isDemo && justCapturedTitle && (
        <div className="alert alert-optimal review-alert" role="status">
          <div className="row-wrap">
            <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
            <div>
              <strong>Clip analyzed:</strong> {justCapturedTitle}. Your tracked pose is loaded below.
            </div>
          </div>
          {onDismissJustCaptured && (
            <button type="button" className="btn btn-sm" onClick={onDismissJustCaptured}>
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Demo Banner & Scenario Selector */}
      {isDemo && (
        <>
          <div className="alert alert-info">
            <div>
              <strong>Demo mode:</strong> Explore realistic bike-fit examples safely. Nothing here
              touches your garage or history.
            </div>
          </div>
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
                  <div
                    className="row-wrap"
                    style={{ justifyContent: 'space-between', width: '100%' }}
                  >
                    <span className="badge badge-primary">{sc.badge}</span>
                    {active && <span className="badge badge-neutral">Active</span>}
                  </div>
                  <div className="scenario-btn-title">{sc.name}</div>
                  <div className="scenario-btn-sub">{sc.subtitle}</div>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Sticky Before -> After Preview Banner */}
      {isPreviewing && (
        <div className="preview-diff-bar" role="status">
          <div className="preview-diff-info">
            <div className="row-wrap" style={{ gap: 8 }}>
              <span className="badge badge-primary">What-if preview</span>
              {scoreDelta !== null && scoreDelta !== 0 && (
                <span className={`badge ${scoreDelta > 0 ? 'badge-optimal' : 'badge-warn'} mono`}>
                  Score {baselineScore} → {report.overallScore} ({scoreDelta > 0 ? '+' : ''}
                  {scoreDelta})
                </span>
              )}
              {hasCapture && (
                <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  Simulated from your tweak (Discard returns to your capture)
                </span>
              )}
            </div>
            <div className="preview-diff-chips">
              {previewDiffs.map((d) => (
                <span key={d.label} className="diff-chip mono">
                  {d.label}: {d.before} → <strong>{d.after}</strong> ({d.delta})
                </span>
              ))}
            </div>
          </div>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setManualPins(null);
                onResetScenario();
              }}
            >
              <RotateCcw size={14} /> Discard
            </button>
            {onSaveBike && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onSaveBike}>
                <Save size={14} /> Save to {bike.name}
              </button>
            )}
          </div>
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

      {/* Main Hero: Motion Canvas + Score & Next Best Action */}
      <div className="lab-layout">
        <div className="lab-column">
          <div className="motion-panel">
            <KinematicCanvas
              source={isPreviewing ? 'Preview' : source}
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
                  <strong>Pin protractor readout (does not alter report):</strong> Knee{' '}
                  <span className="mono">{Math.round(manualAngles.kneeFlexionDeg)}° bend</span> ·
                  Hip <span className="mono">{Math.round(manualAngles.hipAngleDeg)}°</span> · Torso{' '}
                  <span className="mono">{Math.round(manualAngles.torsoAngleDeg)}°</span> · Elbow{' '}
                  <span className="mono">{Math.round(manualAngles.elbowIncludedDeg)}°</span>
                </div>
              </div>
            )}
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
                <div style={{ minWidth: 0 }}>
                  <h2>Fit score</h2>
                  <span>
                    {isDemo
                      ? bike.name
                      : isPreviewing
                        ? 'What-if preview'
                        : source === 'Capture'
                          ? 'From your video capture'
                          : 'Simulated from bike specs'}
                  </span>
                  <p className="verdict-copy">{plainVerdict}</p>
                </div>
              </div>

              <div className="score-stats">
                <div>
                  <span>Cadence</span>
                  <b>
                    {calibration.cadenceRpm} <small>rpm</small>
                  </b>
                </div>
                <div title="Vertical hip movement during pedaling (under 15 mm is steady)">
                  <span>Hip bounce</span>
                  <b>
                    {report.kinematics.hipVerticalTravelMm} <small>mm</small>
                  </b>
                </div>
                <div>
                  <span>Event rules</span>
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
                        : 'Check'}
                  </b>
                </div>
              </div>

              {/* Contextual Primary Action inside Score Card */}
              <div className="row-wrap" style={{ marginBottom: 10 }}>
                {report.needsConfirmation && !isDemo ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                    onClick={onOpenQuickSetup}
                  >
                    <Ruler size={15} /> Confirm setup to unlock wrench plan
                  </button>
                ) : hasApplicableFix ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ flex: 1 }}
                      onClick={() => {
                        setManualPins(null);
                        onApplyTopFixes();
                      }}
                    >
                      <Sparkles size={15} /> Preview #1 fix
                    </button>
                    <button type="button" className="btn" onClick={jumpToWrench}>
                      <Wrench size={15} /> Wrench steps
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    style={{ width: '100%' }}
                    onClick={jumpToWrench}
                  >
                    <Wrench size={15} /> View wrench &amp; adaptation plan <ArrowRight size={14} />
                  </button>
                )}
              </div>

              <details className="calibration">
                <summary>
                  Tracking &amp; calibration details <ChevronDown size={15} />
                </summary>
                <p>
                  {calibration.fps} fps · Pedal circle ratio {calibration.pedalCircleAspectRatio} ·
                  Camera yaw {calibration.estimatedYawDeg}° · {report.kinematics.cycleCount} full
                  strokes
                </p>
                <p>Steady hips stay under 15 mm vertical bounce; 40 mm+ flags excess rocking.</p>
                <p>{report.regulatory.rulesetLabel}</p>
              </details>
            </div>

            {report.kinematics.calibration.warnings.map((warning) => (
              <div className="alert alert-warn" key={warning}>
                {warning}
              </div>
            ))}

            {report.scoreCapsApplied.length > 0 && (
              <div className="alert alert-warn" style={{ padding: '10px 12px' }}>
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <div style={{ fontSize: 12.5 }}>
                  {report.scoreCapsApplied.map((cap) => (
                    <div key={cap}>{cap}</div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Unified Sub-Workspace Switcher: Tune & Angles vs Wrench Plan */}
      <div className="workspace-tabs" ref={workspaceTabsRef} role="tablist" aria-label="Fit studio sections">
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'tune'}
          className={`workspace-tab ${subView === 'tune' ? 'active' : ''}`}
          onClick={() => setSubView('tune')}
        >
          <Sliders size={15} />
          <span>Tune &amp; Joint Angles</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'wrench'}
          className={`workspace-tab ${subView === 'wrench' ? 'active' : ''}`}
          onClick={() => setSubView('wrench')}
        >
          <Wrench size={15} />
          <span>Wrench Plan</span>
          {hasWrenchActions && <span className="tab-count">{report.recommendations.length}</span>}
        </button>
      </div>

      {subView === 'tune' ? (
        <div className="grid-2 grid-2-equal" style={{ alignItems: 'start' }}>
          {/* Interactive What-If Geometry Sliders */}
          <div className="card geometry">
            <div className="card-header">
              <div>
                <h2 className="card-title">
                  <Sliders size={16} /> What-if bike tweaks
                </h2>
                <p className="card-subtitle">
                  {isDemo
                    ? 'Drag sliders to see how changes affect this example.'
                    : 'Drag any slider to preview changes live on the skeleton above.'}
                </p>
              </div>
              {(isDemo || isPreviewing) && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setManualPins(null);
                    onResetScenario();
                  }}
                >
                  <RotateCcw size={13} /> Reset
                </button>
              )}
            </div>

            <div className="stack-md" style={{ gap: 18, marginTop: 14 }}>
              <div className="field-group">
                <label className="field-label" htmlFor="sim-saddle-h">
                  <span>Saddle height (crank axle to saddle top)</span>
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
                  <span>Saddle setback (horizontal behind crank)</span>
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
                  <span>{bike.discipline === 'ttt' ? 'Arm pad height (stack)' : 'Handlebar height (stack)'}</span>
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
                  <span>{bike.discipline === 'ttt' ? 'Arm pad reach' : 'Handlebar reach'}</span>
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

              <div className="grid-2 grid-2-equal" style={{ gap: 12 }}>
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
                      <option value="uk_ctt">UK CTT (England &amp; Wales)</option>
                      <option value="uci_cat1">UCI 2026 Cat 1 (&lt;180 cm)</option>
                      <option value="uci_cat2">UCI 2026 Cat 2 (180–189.9 cm)</option>
                      <option value="uci_cat3">UCI 2026 Cat 3 (≥190 cm)</option>
                      <option value="uci_default">UCI 2026 Default</option>
                    </select>
                  </div>
                )}
              </div>

              {bike.discipline === 'ttt' && (
                <div className="field-group">
                  <label className="field-label" htmlFor="sim-ext-tilt">
                    <span>Extension upward tilt</span>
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

              {bike.discipline === 'gravel_commuter' && (
                <div className="grid-2 grid-2-equal" style={{ gap: 12 }}>
                  <div className="field-group">
                    <label className="field-label" htmlFor="sim-cargo">
                      <span>Commuter / gravel cargo</span>
                    </label>
                    <select
                      id="sim-cargo"
                      className="select"
                      value={bike.cargoMode}
                      onChange={(e) =>
                        onUpdateBike({
                          cargoMode: e.target.value as BikeConfig['cargoMode'],
                          cargoWeightKg:
                            e.target.value === 'unloaded_light' ? 0 : bike.cargoWeightKg,
                        })
                      }
                    >
                      <option value="unloaded_light">Unloaded / light</option>
                      <option value="heavy_backpack">Backpack (heavy ≥10% BW)</option>
                      <option value="rear_panniers">Rear rack panniers</option>
                    </select>
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="cargo-weight">
                      <span>Cargo weight (kg)</span>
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
                </div>
              )}
            </div>
          </div>

          {/* Plain-English Joint Angles Card */}
          <div className="card joint-card">
            <div className="card-header">
              <div>
                <h2 className="card-title">
                  <Activity size={18} /> Joint angles
                </h2>
                <p className="card-subtitle">
                  Green band = your target window (±2.5° tolerance). Click any row to learn why it
                  matters.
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
                const friendly = FRIENDLY_METRIC_NAMES[m.id];

                return (
                  <details key={m.id} className="metric-row">
                    <summary>
                      <div className="metric-row-top">
                        <div>
                          <span className="metric-name">{friendly ? friendly.title : m.label}</span>
                          {friendly && (
                            <span
                              style={{
                                marginLeft: 6,
                                fontSize: 11.5,
                                color: 'var(--ink-muted)',
                                fontWeight: 500,
                              }}
                            >
                              {friendly.hint}
                            </span>
                          )}
                        </div>
                        <div className="row-wrap">
                          <span className="metric-reading mono">
                            {Math.round(m.measured)}
                            {m.unit}
                          </span>
                          <span className={`badge ${badgeCls}`}>
                            {m.status === 'optimal'
                              ? 'In target'
                              : m.status === 'borderline'
                                ? 'Near target'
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
                      {m.explanation} · <em>{m.evidenceTier}</em>
                    </p>
                  </details>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <WrenchGuideView
          embedded
          onReview={onOpenQuickSetup}
          bike={bike}
          report={report}
          source={source}
          onApplySimulatedPatch={previewPatchAndShow}
        />
      )}
    </div>
  );
};
