import React, { useEffect, useRef, useState } from 'react';
import { Bike, CheckCircle2, ChevronDown, Ruler, ShieldCheck, UserRound, X } from 'lucide-react';
import type { BikeConfig, Discipline, RiderProfile } from '../engine/types';

interface QuickSetupModalProps {
  open: boolean;
  onClose: () => void;
  rider: RiderProfile;
  bike: BikeConfig;
  bikes: BikeConfig[];
  onSelectBike: (id: string) => void;
  onUpdateRider: (next: RiderProfile) => void;
  onUpdateBike: (patch: Partial<BikeConfig>) => void;
  onOpenFullGarage: () => void;
}

const DISCIPLINE_LABEL: Record<Discipline, string> = {
  road_race: 'Road Race',
  road_endurance: 'Road Endurance',
  ttt: 'Time Trial / Tri',
  gravel_commuter: 'Gravel / Commuter',
};

export const QuickSetupModal: React.FC<QuickSetupModalProps> = ({
  open,
  onClose,
  rider,
  bike,
  bikes,
  onSelectBike,
  onUpdateRider,
  onUpdateBike,
  onOpenFullGarage,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [showAdvancedLimbs, setShowAdvancedLimbs] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setStep(rider.measurementsConfirmed && !bike.measurementsConfirmed ? 2 : 1);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, rider.measurementsConfirmed, bike.measurementsConfirmed]);

  const estimateLimbsFromBody = (heightCm: number, inseamCm: number) => ({
    femurLengthMm: Math.round(inseamCm * 5.3),
    tibiaLengthMm: Math.round(inseamCm * 5.12),
    torsoLengthMm: Math.round(heightCm * 3.03),
    humerusLengthMm: Math.round(heightCm * 1.83),
    forearmLengthMm: Math.round(heightCm * 1.57),
  });

  const handleConfirmAll = () => {
    onUpdateRider({ ...rider, measurementsConfirmed: true });
    onUpdateBike({ measurementsConfirmed: true });
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="modal-card setup-modal"
      aria-labelledby="quick-setup-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="card-header" style={{ marginBottom: 10 }}>
        <div>
          <span className="badge badge-primary" style={{ marginBottom: 6 }}>
            Quick Setup · Step {step} of 2
          </span>
          <h2 id="quick-setup-title" className="card-title" style={{ fontSize: 20 }}>
            {step === 1 ? 'Your Body Basics' : `Check ${bike.name}`}
          </h2>
          <p className="card-subtitle">
            {step === 1
              ? 'Confirming your core measurements unlocks exact millimetre adjustments and torque steps.'
              : 'Verify the key contact points on your bike so recommendations match your real hardware.'}
          </p>
        </div>
        <button type="button" className="btn btn-sm" aria-label="Close setup" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <div className="setup-step-tabs" role="tablist" aria-label="Setup steps">
        <button
          type="button"
          role="tab"
          aria-selected={step === 1}
          className={`setup-tab ${step === 1 ? 'active' : ''}`}
          onClick={() => setStep(1)}
        >
          <UserRound size={15} />
          <span>1. Rider</span>
          {rider.measurementsConfirmed && <CheckCircle2 size={14} className="optimal" />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={step === 2}
          className={`setup-tab ${step === 2 ? 'active' : ''}`}
          onClick={() => setStep(2)}
        >
          <Bike size={15} />
          <span>2. Bike</span>
          {bike.measurementsConfirmed && <CheckCircle2 size={14} className="optimal" />}
        </button>
      </div>

      <div className="setup-body">
        {step === 1 ? (
          <div className="stack-sm">
            <div className="grid-2 grid-2-equal" style={{ gap: 12 }}>
              <label className="field-group">
                <span className="field-label">
                  <span>Height</span>
                  <span className="mono">{rider.heightCm} cm</span>
                </span>
                <input
                  type="number"
                  className="input mono"
                  min={130}
                  max={220}
                  value={rider.heightCm}
                  onChange={(e) => {
                    const nextHeight = Number(e.target.value) || 175;
                    onUpdateRider({
                      ...rider,
                      heightCm: nextHeight,
                      ...estimateLimbsFromBody(nextHeight, rider.inseamCm),
                    });
                  }}
                />
              </label>

              <label className="field-group">
                <span className="field-label">
                  <span>Cycling inseam (barefoot)</span>
                  <span className="mono">{rider.inseamCm} cm</span>
                </span>
                <input
                  type="number"
                  className="input mono"
                  min={60}
                  max={110}
                  value={rider.inseamCm}
                  onChange={(e) => {
                    const nextInseam = Number(e.target.value) || 82;
                    onUpdateRider({
                      ...rider,
                      inseamCm: nextInseam,
                      ...estimateLimbsFromBody(rider.heightCm, nextInseam),
                    });
                  }}
                />
              </label>

              <label className="field-group">
                <span className="field-label">
                  <span>Weight</span>
                  <span className="mono">{rider.weightKg} kg</span>
                </span>
                <input
                  type="number"
                  className="input mono"
                  min={35}
                  max={180}
                  value={rider.weightKg}
                  onChange={(e) =>
                    onUpdateRider({ ...rider, weightKg: Number(e.target.value) || 70 })
                  }
                />
              </label>

              <label className="field-group">
                <span className="field-label">
                  <span>Sit-bone width (optional)</span>
                  <span className="mono">{rider.sitBoneWidthMm} mm</span>
                </span>
                <input
                  type="number"
                  className="input mono"
                  min={80}
                  max={180}
                  value={rider.sitBoneWidthMm}
                  onChange={(e) =>
                    onUpdateRider({ ...rider, sitBoneWidthMm: Number(e.target.value) || 120 })
                  }
                />
              </label>
            </div>

            <div className="setup-hint">
              <Ruler size={15} />
              <span>
                <strong>Inseam tip:</strong> Stand barefoot against a wall, pull a hardcover book
                snugly up like a saddle, and measure from the top edge to the floor. Limb lengths
                auto-estimate from your height &amp; inseam.
              </span>
            </div>

            <details
              className="setup-advanced"
              open={showAdvancedLimbs}
              onToggle={(e) => setShowAdvancedLimbs(e.currentTarget.open)}
            >
              <summary>
                Fine-tune limb lengths (auto-estimated) <ChevronDown size={14} />
              </summary>
              <div className="grid-2 grid-2-equal" style={{ gap: 10, marginTop: 10 }}>
                {(
                  [
                    ['femurLengthMm', 'Thigh (femur)'],
                    ['tibiaLengthMm', 'Lower leg (tibia)'],
                    ['torsoLengthMm', 'Torso'],
                    ['humerusLengthMm', 'Upper arm'],
                    ['forearmLengthMm', 'Forearm'],
                    ['shoulderWidthMm', 'Shoulder width'],
                  ] as const
                ).map(([key, label]) => (
                  <label className="field-group" key={key}>
                    <span className="field-label">
                      <span>{label}</span>
                      <span className="mono">{rider[key]} mm</span>
                    </span>
                    <input
                      type="number"
                      className="input mono"
                      min={150}
                      max={800}
                      value={rider[key]}
                      onChange={(e) =>
                        onUpdateRider({ ...rider, [key]: Number(e.target.value) || rider[key] })
                      }
                    />
                  </label>
                ))}
              </div>
            </details>

            <label className="setup-confirm-box">
              <input
                type="checkbox"
                checked={Boolean(rider.measurementsConfirmed)}
                onChange={(e) =>
                  onUpdateRider({ ...rider, measurementsConfirmed: e.target.checked })
                }
              />
              <span>I’ve checked my height, inseam, and body measurements.</span>
            </label>
          </div>
        ) : (
          <div className="stack-sm">
            <div className="grid-2 grid-2-equal" style={{ gap: 10 }}>
              <label className="field-group">
                <span className="field-label">Active bike</span>
                <select
                  className="select"
                  value={bike.id}
                  onChange={(e) => onSelectBike(e.target.value)}
                >
                  {bikes.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({DISCIPLINE_LABEL[b.discipline]})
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
                  {[155, 160, 165, 167.5, 170, 172.5, 175].map((len) => (
                    <option key={len} value={len}>
                      {len} mm
                    </option>
                  ))}
                </select>
              </label>

              <label className="field-group">
                <span className="field-label">
                  <span>Saddle height (BB to top)</span>
                  <span className="mono">{bike.saddleHeightMm} mm</span>
                </span>
                <input
                  type="number"
                  className="input mono"
                  min={550}
                  max={900}
                  value={bike.saddleHeightMm}
                  onChange={(e) =>
                    onUpdateBike({ saddleHeightMm: Number(e.target.value) || bike.saddleHeightMm })
                  }
                />
              </label>

              <label className="field-group">
                <span className="field-label">
                  <span>Saddle setback (behind BB)</span>
                  <span className="mono">{bike.saddleSetbackMm} mm</span>
                </span>
                <input
                  type="number"
                  className="input mono"
                  min={40}
                  max={260}
                  value={bike.saddleSetbackMm}
                  onChange={(e) =>
                    onUpdateBike({
                      saddleSetbackMm: Number(e.target.value) || bike.saddleSetbackMm,
                    })
                  }
                />
              </label>

              <label className="field-group">
                <span className="field-label">
                  <span>{bike.discipline === 'ttt' ? 'Arm pad stack' : 'Handlebar stack'}</span>
                  <span className="mono">{bike.cockpitStackMm} mm</span>
                </span>
                <input
                  type="number"
                  className="input mono"
                  min={480}
                  max={780}
                  value={bike.cockpitStackMm}
                  onChange={(e) =>
                    onUpdateBike({ cockpitStackMm: Number(e.target.value) || bike.cockpitStackMm })
                  }
                />
              </label>

              <label className="field-group">
                <span className="field-label">
                  <span>{bike.discipline === 'ttt' ? 'Arm pad reach' : 'Cockpit reach'}</span>
                  <span className="mono">{bike.cockpitReachMm} mm</span>
                </span>
                <input
                  type="number"
                  className="input mono"
                  min={360}
                  max={650}
                  value={bike.cockpitReachMm}
                  onChange={(e) =>
                    onUpdateBike({ cockpitReachMm: Number(e.target.value) || bike.cockpitReachMm })
                  }
                />
              </label>

              <label className="field-group">
                <span className="field-label">Saddle rails</span>
                <select
                  className="select"
                  value={bike.saddleRailType}
                  onChange={(e) =>
                    onUpdateBike({
                      saddleRailType: e.target.value as BikeConfig['saddleRailType'],
                    })
                  }
                >
                  <option value="round_7x7_alloy">Round 7×7 mm (alloy / steel)</option>
                  <option value="round_7x7_carbon">Round 7×7 mm (carbon)</option>
                  <option value="oval_7x9_carbon">Oval 7×9 mm (carbon)</option>
                </select>
              </label>

              <label className="field-group">
                <span className="field-label">Spacers below stem (mm)</span>
                <input
                  type="number"
                  className="input mono"
                  min={0}
                  max={60}
                  value={bike.spacersBelowStemMm}
                  onChange={(e) =>
                    onUpdateBike({ spacersBelowStemMm: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </label>
            </div>

            <label className="row-wrap" style={{ fontSize: 13, cursor: 'pointer', padding: '2px 0' }}>
              <input
                type="checkbox"
                checked={bike.hasCarbonSteerer}
                onChange={(e) => onUpdateBike({ hasCarbonSteerer: e.target.checked })}
              />
              <span>Carbon fork steerer (enables carbon torque &amp; spacer guardrails)</span>
            </label>

            <div className="setup-hint">
              <ShieldCheck size={15} />
              <span>
                <strong>Where to measure:</strong> Saddle height runs from the crank axle center
                along the seat tube to the top of the saddle (~80 mm wide sit-bone point).
              </span>
            </div>

            <label className="setup-confirm-box">
              <input
                type="checkbox"
                checked={Boolean(bike.measurementsConfirmed)}
                onChange={(e) => onUpdateBike({ measurementsConfirmed: e.target.checked })}
              />
              <span>
                I’ve checked this bike’s dimensions, components, and will follow printed
                manufacturer torque limits.
              </span>
            </label>
          </div>
        )}
      </div>

      <div className="setup-footer">
        {step === 1 ? (
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                onClose();
                onOpenFullGarage();
              }}
            >
              Open full Garage
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (!rider.measurementsConfirmed) {
                  onUpdateRider({ ...rider, measurementsConfirmed: true });
                }
                setStep(2);
              }}
            >
              Next: Bike specs →
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={() => setStep(1)}>
              ← Back
            </button>
            <div className="row-wrap">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  onClose();
                  onOpenFullGarage();
                }}
              >
                All specs
              </button>
              <button type="button" className="btn btn-primary" onClick={handleConfirmAll}>
                <CheckCircle2 size={15} /> Confirm &amp; Unlock Fit Plan
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
};
