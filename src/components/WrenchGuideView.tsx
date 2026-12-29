import React from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Play,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { BikeConfig, FitAnalysisReport } from '../engine/types';

interface WrenchGuideViewProps {
  onReview: () => void;
  bike: BikeConfig;
  report: FitAnalysisReport;
  source: 'Demo' | 'Capture' | 'Simulation';
  onApplySimulatedPatch: (patch: Partial<BikeConfig>) => void;
  embedded?: boolean;
}

const TORQUE_REFERENCE = [
  {
    component: 'Seatpost Frame Clamp',
    range: '5–6 Nm (5 Nm typical carbon)',
    guardrail:
      'Keep minimum insertion line well below top-tube/seat-tube junction. Use carbon assembly paste if carbon post slips; never over-tighten.',
  },
  {
    component: 'Saddle Rail Clamp (2-Bolt Carbon)',
    range: '6–7 Nm',
    guardrail:
      'Vertical top/bottom clamps usually fit 7×7 mm round & 7×9 mm oval rails. Stay inside printed rail marks.',
  },
  {
    component: 'Saddle Rail Clamp (1-Bolt Side Carbon)',
    range: '9–11 Nm',
    guardrail:
      'Side-clamping posts REQUIRE dedicated 7×9 mm or 7×10 mm oval jaws for oval carbon rails. Never ride cracked/scored rails.',
  },
  {
    component: 'Saddle Rail Clamp (Steel / Alloy Rails)',
    range: '12–16.5 Nm',
    guardrail: 'Check manufacturer torque printed on clamp head; alternate bolts evenly.',
  },
  {
    component: 'Stem Steerer & Faceplate Bolts',
    range: '5–6 Nm',
    guardrail:
      'Use a calibrated low-range torque wrench on all carbon bars and steerers. Tighten faceplate in cross-pattern.',
  },
  {
    component: 'Headset Preload Top Cap',
    range: '1.5–2.0 Nm (max ~4 Nm)',
    guardrail:
      'Only tighten enough to remove bearing play. Carbon steerer: ≤30–40 mm spacers below stem, ≤0–5 mm above stem, internal expander plug must span stem clamp (never use a star nut).',
  },
  {
    component: 'Shifter Clamps & Cleat Bolts',
    range: '6–8 Nm (shifters) / 5.5–6 Nm (cleats)',
    guardrail: 'Respect carbon bar torque caps; grease metal threads lightly where specified.',
  },
];

export const WrenchGuideView: React.FC<WrenchGuideViewProps> = ({
  bike,
  report,
  source,
  onReview,
  onApplySimulatedPatch,
  embedded = false,
}) => {
  return (
    <div className="stack-md">
      {!embedded && (
        <div className="page-header">
          <div>
            <h1>Wrench Plan</h1>
            <p>
              <strong>
                {source} · {bike.name}
              </strong>
              . Make one change at a time, then re-check with a quick 15-second clip.
            </p>
          </div>
        </div>
      )}

      {report.needsConfirmation && (
        <div className="alert alert-warn review-alert">
          <div>
            <strong>Unlock exact wrench &amp; torque steps:</strong> Confirm your height, inseam,
            and {bike.name} specs first (~1 min) so millimetre changes match your real parts.
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={onReview}>
            Complete quick setup
          </button>
        </div>
      )}

      {source === 'Capture' &&
        report.kinematics.calibration.warnings.map((warning) => (
          <div className="alert alert-warn" key={warning}>
            {warning}
          </div>
        ))}

      {report.hardStopAlert.triggered && (
        <div className="alert alert-danger" role="alert">
          <ShieldAlert size={22} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Safety Escalation Active — Automated Tweaks Paused</strong>
            <ul style={{ margin: '6px 0', paddingLeft: 18 }}>
              {report.hardStopAlert.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <div>{report.hardStopAlert.guidance}</div>
          </div>
        </div>
      )}

      {/* Prioritized Adjustment Recommendations */}
      {report.recommendations.length > 0 ? (
        <div className="stack-md">
          {report.recommendations.map((rec, index) => (
            <div key={rec.id} className="card">
              <div className="card-header" style={{ flexWrap: 'wrap' }}>
                <div>
                  <div className="row-wrap" style={{ marginBottom: 5 }}>
                    <span
                      className={`badge ${
                        rec.priority === 'primary'
                          ? 'badge-danger'
                          : rec.priority === 'upgrade'
                            ? 'badge-primary'
                            : rec.priority === 'secondary'
                              ? 'badge-warn'
                              : 'badge-neutral'
                      }`}
                    >
                      {index === 0 ? 'Start here · ' : ''}
                      {rec.hierarchyLabel}
                    </span>
                    <span className="badge badge-neutral mono">{rec.exactDelta}</span>
                  </div>
                  <h2 className="card-title" style={{ fontSize: 17 }}>
                    <Wrench size={16} /> {rec.title}
                  </h2>
                </div>

                {rec.simulatedBikePatch && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onApplySimulatedPatch(rec.simulatedBikePatch!)}
                  >
                    <Play size={13} /> Preview on skeleton
                  </button>
                )}
              </div>

              <p style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--ink-secondary)' }}>
                {rec.whyItMatters}
              </p>

              {rec.clampedStepNote && (
                <div
                  className="alert alert-info"
                  style={{ marginBottom: 14, padding: '9px 12px', fontSize: 13 }}
                >
                  <div>
                    <strong>Gradual step limit:</strong> {rec.clampedStepNote}
                  </div>
                </div>
              )}

              <div className="grid-2 grid-2-equal" style={{ gap: 12, marginBottom: 14 }}>
                <div
                  style={{
                    background: 'var(--status-optimal-soft)',
                    borderRadius: 10,
                    padding: '11px 13px',
                  }}
                >
                  <div
                    style={{
                      fontWeight: 700,
                      fontSize: 12,
                      color: 'var(--status-optimal)',
                      marginBottom: 5,
                    }}
                  >
                    WHAT THIS IMPROVES
                  </div>
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: 18,
                      fontSize: 13,
                      color: 'var(--md-sys-color-on-tertiary-container)',
                    }}
                  >
                    {rec.expectedBenefits.map((b) => (
                      <li key={b} style={{ marginBottom: 4 }}>
                        {b}
                      </li>
                    ))}
                  </ul>
                </div>

                <div
                  style={{
                    background: 'var(--status-warn-soft)',
                    borderRadius: 10,
                    padding: '11px 13px',
                  }}
                >
                  <div
                    style={{
                      fontWeight: 700,
                      fontSize: 12,
                      color: 'var(--status-warn)',
                      marginBottom: 5,
                    }}
                  >
                    WATCH OUT FOR
                  </div>
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: 18,
                      fontSize: 13,
                      color: 'var(--md-sys-color-on-warning-container)',
                    }}
                  >
                    {rec.tradeOffs.map((t) => (
                      <li key={t} style={{ marginBottom: 4 }}>
                        {t}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {rec.coupledEffects.length > 0 && (
                <div style={{ marginBottom: 14 }}>
                  <div
                    style={{
                      fontWeight: 700,
                      fontSize: 12,
                      color: 'var(--ink-muted)',
                      marginBottom: 6,
                      textTransform: 'uppercase',
                    }}
                  >
                    Related geometry shifts
                  </div>
                  <div className="grid-2 grid-2-equal" style={{ gap: 10 }}>
                    {rec.coupledEffects.map((ce) => (
                      <div key={ce.parameter} className="kpi-box">
                        <div style={{ fontWeight: 700, fontSize: 13 }}>{ce.parameter}</div>
                        <div
                          className="mono"
                          style={{
                            fontSize: 13.5,
                            color: 'var(--accent-primary)',
                            fontWeight: 700,
                            marginTop: 2,
                          }}
                        >
                          {ce.deltaText}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                          {ce.reason}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Exact Hands-On Wrench Instructions */}
              <details open={index === 0} className="wrench-steps-drawer">
                <summary>
                  <span>
                    Step-by-step wrench &amp; torque guide ({rec.wrenchSteps.length}{' '}
                    {rec.wrenchSteps.length === 1 ? 'step' : 'steps'})
                  </span>
                  <ChevronDown size={15} />
                </summary>
                <div className="stack-sm" style={{ marginTop: 10 }}>
                  {rec.wrenchSteps.map((step) => (
                    <div
                      key={step.stepNumber}
                      style={{
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 10,
                        padding: '11px 13px',
                        background: 'var(--md-sys-color-surface-container-low)',
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                        Step {step.stepNumber}: {step.action}
                      </div>
                      <div
                        className="row-wrap"
                        style={{
                          marginTop: 6,
                          fontSize: 12,
                          color: 'var(--ink-secondary)',
                          gap: 14,
                        }}
                      >
                        <span>
                          <strong>Tools:</strong> {step.toolSpec}
                        </span>
                        <span className="mono">
                          <strong>Torque:</strong> {step.torqueSpec}
                        </span>
                      </div>
                      <div
                        style={{
                          marginTop: 6,
                          fontSize: 12,
                          color: 'var(--md-sys-color-on-error-container)',
                          display: 'flex',
                          gap: 6,
                          alignItems: 'flex-start',
                        }}
                      >
                        <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                        <span>{step.safetyGuardrail}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            </div>
          ))}
        </div>
      ) : (
        !report.needsConfirmation &&
        !report.hardStopAlert.triggered && (
          <div className="alert alert-optimal">
            <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
            <div>
              <strong>No wrench changes needed right now.</strong>{' '}
              {report.kinematics.calibration.estimatedFeet
                ? 'Foot tracking was estimated in this clip, so mechanical adjustments are paused.'
                : 'Your key angles are balanced for this bike. Ride and re-check if comfort changes.'}
            </div>
          </div>
        )
      )}

      {/* Collapsible Reference Sections so Wrench Plan stays crisp */}
      {report.regulatory.applicable && (
        <details className="card reference-drawer" open={!report.regulatory.allPassed}>
          <summary>
            <span className="card-title" style={{ fontSize: 16 }}>
              <ShieldCheck size={16} /> 2026 Event Rules Check · {report.regulatory.rulesetLabel}
            </span>
            <div className="row-wrap">
              <span
                className={`badge ${report.regulatory.allPassed ? 'badge-optimal' : 'badge-danger'}`}
              >
                {report.regulatory.allPassed ? 'All Passed' : 'Needs Adjustment'}
              </span>
              <ChevronDown size={16} />
            </div>
          </summary>

          <div style={{ overflowX: 'auto', marginTop: 14 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Current Bike</th>
                  <th>2026 Limit</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {report.regulatory.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.rule}</div>
                      {item.note && (
                        <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                          {item.note}
                        </div>
                      )}
                    </td>
                    <td className="mono">{item.measuredText}</td>
                    <td className="mono">{item.limitText}</td>
                    <td>
                      {item.passed ? (
                        <span className="badge badge-optimal">
                          <CheckCircle2 size={12} /> Pass
                        </span>
                      ) : (
                        <span className="badge badge-danger">
                          <XCircle size={12} /> Adjust
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {!report.needsConfirmation && !report.kinematics.calibration.estimatedFeet && (
        <details className="card reference-drawer">
          <summary>
            <span className="card-title" style={{ fontSize: 16 }}>
              <Wrench size={16} /> Carbon Safety &amp; Torque Reference
            </span>
            <ChevronDown size={16} />
          </summary>
          <p className="card-subtitle" style={{ margin: '10px 0 12px' }}>
            Always follow torque limits printed directly on your frame, seatpost, or stem — they
            override these generic ranges.
          </p>
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Component / Fastener</th>
                  <th>Typical Torque</th>
                  <th>Safety Guardrail</th>
                </tr>
              </thead>
              <tbody>
                {TORQUE_REFERENCE.map((row) => (
                  <tr key={row.component}>
                    <td style={{ fontWeight: 700 }}>{row.component}</td>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                      {row.range}
                    </td>
                    <td style={{ color: 'var(--ink-secondary)' }}>{row.guardrail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      <details className="card reference-drawer">
        <summary>
          <span className="card-title" style={{ fontSize: 16 }}>
            <CalendarClock size={16} /> 14–28 Day Adaptation Plan
          </span>
          <ChevronDown size={16} />
        </summary>
        <p className="card-subtitle" style={{ margin: '10px 0 14px' }}>
          Even a better fit can feel strange for the first few rides while your muscles adapt. Ease
          in gradually after any change.
        </p>
        <div className="grid-2 grid-2-equal" style={{ gap: 12 }}>
          {report.adaptationPlan.map((phase) => (
            <div
              key={phase.days}
              style={{
                border: '1px solid var(--border-subtle)',
                borderRadius: 10,
                padding: '13px 14px',
              }}
            >
              <div
                className="row-wrap"
                style={{ justifyContent: 'space-between', marginBottom: 6 }}
              >
                <strong style={{ fontSize: 14 }}>{phase.phase}</strong>
                <span className="badge badge-primary mono">{phase.days}</span>
              </div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>
                <strong>Volume:</strong> {phase.volumeGuidance}
              </div>
              <div style={{ fontSize: 13, marginBottom: 8, color: 'var(--ink-secondary)' }}>
                <strong>Intensity:</strong> {phase.intensityGuidance}
              </div>
              <ul
                style={{
                  margin: 0,
                  paddingLeft: 18,
                  fontSize: 12.5,
                  color: 'var(--ink-secondary)',
                }}
              >
                {phase.checklist.map((item) => (
                  <li key={item} style={{ marginBottom: 3 }}>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
};
