import React from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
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
    guardrail: 'Use a calibrated low-range torque wrench on all carbon bars and steerers. Tighten faceplate in cross-pattern.',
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
}) => {
  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1>Adjustments</h1>
          <p>
            <strong>{source} · {bike.name}</strong>. Make one change at a time and check it with a new 15-second clip.
          </p>
        </div>
        <span
          className={`badge mono ${
            report.overallScore >= 85
              ? 'badge-optimal'
              : report.overallScore >= 70
                ? 'badge-warn'
                : 'badge-danger'
          }`}
          style={{ fontSize: 15, padding: '7px 14px' }}
        >
          Fit Score: {report.overallScore} / 100
        </span>
      </div>

      {report.needsConfirmation && (
        <div className="alert alert-warn review-alert">
          <div>These estimates are unconfirmed. Check your measurements and bike components to unlock adjustments.</div>
          <button className="btn" onClick={onReview}>Review measurements</button>
        </div>
      )}
      {source === 'Capture' && report.kinematics.calibration.warnings.map((warning) => (
        <div className="alert alert-warn" key={warning}>{warning}</div>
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
      <div className="stack-md">
        {report.recommendations.map((rec) => (
          <div key={rec.id} className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <div className="row-wrap" style={{ marginBottom: 4 }}>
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
                  <Play size={13} /> Preview Change in Fit Lab
                </button>
              )}
            </div>

            <p style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--ink-secondary)' }}>
              {rec.whyItMatters}
            </p>

            {rec.clampedStepNote && (
              <div className="alert alert-info" style={{ marginBottom: 14, padding: '9px 12px', fontSize: 13 }}>
                <div>
                  <strong>Safe Iteration Step Math:</strong> {rec.clampedStepNote}
                </div>
              </div>
            )}

            <div className="grid-2 grid-2-equal" style={{ gap: 14, marginBottom: 14 }}>
              <div style={{ background: 'var(--status-optimal-soft)', borderRadius: 10, padding: '12px 14px' }}>
                <div style={{ fontWeight: 700, fontSize: 12.5, color: 'var(--status-optimal)', marginBottom: 6 }}>
                  EXPECTED BENEFITS
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#0c4a2d' }}>
                  {rec.expectedBenefits.map((b) => (
                    <li key={b} style={{ marginBottom: 4 }}>{b}</li>
                  ))}
                </ul>
              </div>

              <div style={{ background: 'var(--status-warn-soft)', borderRadius: 10, padding: '12px 14px' }}>
                <div style={{ fontWeight: 700, fontSize: 12.5, color: 'var(--status-warn)', marginBottom: 6 }}>
                  TRADE-OFFS &amp; SECONDARY EFFECTS
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#6b4005' }}>
                  {rec.tradeOffs.map((t) => (
                    <li key={t} style={{ marginBottom: 4 }}>{t}</li>
                  ))}
                </ul>
              </div>
            </div>

            {rec.coupledEffects.length > 0 && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--ink-muted)', marginBottom: 6, textTransform: 'uppercase' }}>
                  Coupled Geometry Drift Compensation
                </div>
                <div className="grid-2 grid-2-equal" style={{ gap: 10 }}>
                  {rec.coupledEffects.map((ce) => (
                    <div key={ce.parameter} className="kpi-box">
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{ce.parameter}</div>
                      <div className="mono" style={{ fontSize: 13.5, color: 'var(--accent-primary)', fontWeight: 700, marginTop: 2 }}>
                        {ce.deltaText}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>{ce.reason}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Exact Hands-On Wrench Instructions */}
            <div>
              <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--ink-muted)', marginBottom: 8, textTransform: 'uppercase' }}>
                Exact Hands-On Adjustment Steps
              </div>
              <div className="stack-sm">
                {rec.wrenchSteps.map((step) => (
                  <div
                    key={step.stepNumber}
                    style={{
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 10,
                      padding: '11px 13px',
                      background: '#fafaf7',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                      Step {step.stepNumber}: {step.action}
                    </div>
                    <div
                      className="row-wrap"
                      style={{ marginTop: 6, fontSize: 12, color: 'var(--ink-secondary)', gap: 14 }}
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
                        color: '#7c1b16',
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
            </div>
          </div>
        ))}
      </div>

      {/* 2026 Regulatory Compliance Card */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <ShieldCheck size={16} /> 2026 Regulatory Compliance Check
            </h2>
            <p className="card-subtitle">{report.regulatory.rulesetLabel}</p>
          </div>
          <span className={`badge ${report.regulatory.allPassed ? 'badge-optimal' : 'badge-danger'}`}>
            {report.regulatory.allPassed ? 'All Checks Passed' : 'Violation Flagged'}
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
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
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>{item.note}</div>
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
      </div>

      {!report.needsConfirmation && !report.kinematics.calibration.estimatedFeet && <>
      <p>Always follow the manufacturer’s torque and installation limits for your exact parts. Check event rules with the organizer.</p>
      {/* Carbon Torque & Mechanical Safety Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Carbon Compatibility &amp; Torque Reference</h2>
            <p className="card-subtitle">
              Manufacturer torque values printed directly on your frame, post, or stem ALWAYS override generic ranges.
            </p>
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Component / Fastener</th>
                <th>Typical Torque</th>
                <th>Mandatory Safety Guardrail</th>
              </tr>
            </thead>
            <tbody>
              {TORQUE_REFERENCE.map((row) => (
                <tr key={row.component}>
                  <td style={{ fontWeight: 700 }}>{row.component}</td>
                  <td className="mono" style={{ whiteSpace: 'nowrap' }}>{row.range}</td>
                  <td style={{ color: 'var(--ink-secondary)' }}>{row.guardrail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      </>}
      {/* 14-28 Day Neuromuscular Adaptation Schedule */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <CalendarClock size={16} /> 14–28 Day Neuromuscular Adaptation Timeline
            </h2>
            <p className="card-subtitle">
              Even an optimal fit feels unfamiliar initially while motor patterns and muscle recruitment rewire.
            </p>
          </div>
        </div>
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
              <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <strong style={{ fontSize: 14 }}>{phase.phase}</strong>
                <span className="badge badge-primary mono">{phase.days}</span>
              </div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>
                <strong>Volume:</strong> {phase.volumeGuidance}
              </div>
              <div style={{ fontSize: 13, marginBottom: 8, color: 'var(--ink-secondary)' }}>
                <strong>Intensity:</strong> {phase.intensityGuidance}
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                {phase.checklist.map((item) => (
                  <li key={item} style={{ marginBottom: 3 }}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
