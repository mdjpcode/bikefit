import React from 'react';
import type { EnduranceCheckpointSnapshot } from '../engine/types';

interface CheckpointVisualProps {
  checkpoint: EnduranceCheckpointSnapshot;
  baseline?: EnduranceCheckpointSnapshot;
  compact?: boolean;
}

function buildSkeletonCoords(cp: EnduranceCheckpointSnapshot) {
  // Normalized 320x185 SVG studio viewport (BB at 130, 138)
  const bbX = 132;
  const bbY = 138;
  const hipX = 104;
  const hipY = 74;

  const torsoRad = (cp.torsoAngleDeg * Math.PI) / 180;
  const torsoLen = 78;
  const shX = hipX + torsoLen * Math.cos(torsoRad);
  const shY = hipY - torsoLen * Math.sin(torsoRad);

  const isUpright = cp.postureState === 'basebar_situp' || cp.postureState === 'out_of_saddle';
  const padX = isUpright ? shX + 38 : 206;
  const padY = isUpright ? shY + 26 : 86;

  const elbowX = isUpright ? (shX + padX) / 2 + 4 : padX;
  const elbowY = isUpright ? (shY + padY) / 2 + 12 : padY;

  const extRad = (cp.forearmPitchDeg * Math.PI) / 180;
  const wristX = isUpright ? padX + 18 : elbowX + 36 * Math.cos(extRad);
  const wristY = isUpright ? padY + 2 : elbowY - 36 * Math.sin(extRad);

  // Head position reflects cervical lift offset (headElevationOffsetMm), clamped inside viewport
  const headLiftPx = Math.min(24, cp.headElevationOffsetMm * 0.22);
  const headX = shX + (isUpright ? 12 : 20);
  const headY = Math.max(32, shY - (isUpright ? 16 : 9) - headLiftPx * 0.45);

  // Pedal at BDC for consistent posture reference
  const kneeX = 134;
  const kneeY = 112;
  const ankleX = 122;
  const ankleY = 152;

  return { bbX, bbY, hipX, hipY, shX, shY, elbowX, elbowY, wristX, wristY, headX, headY, kneeX, kneeY, ankleX, ankleY };
}

export const CheckpointVisual: React.FC<CheckpointVisualProps> = ({
  checkpoint,
  baseline,
  compact = false,
}) => {
  if (checkpoint.imageDataUrl) {
    return (
      <div style={{ position: 'relative', borderRadius: 8, overflow: 'hidden', background: '#0f1318' }}>
        <img
          src={checkpoint.imageDataUrl}
          alt={`Endurance checkpoint at ${checkpoint.label}`}
          style={{ width: '100%', height: 'auto', display: 'block' }}
        />
        <div
          className="mono"
          style={{
            position: 'absolute',
            bottom: 6,
            left: 8,
            background: 'rgba(15,19,24,0.82)',
            color: '#f8fafc',
            padding: '2px 7px',
            borderRadius: 4,
            fontSize: 11,
          }}
        >
          {checkpoint.label} · Torso {checkpoint.torsoAngleDeg}° · Hip {checkpoint.hipClosedDeg}°
        </div>
      </div>
    );
  }

  const c = buildSkeletonCoords(checkpoint);
  const b = baseline && baseline.id !== checkpoint.id ? buildSkeletonCoords(baseline) : null;
  const stateColor =
    checkpoint.postureState === 'aero_optimal'
      ? '#34d399'
      : checkpoint.postureState === 'aero_drifting'
        ? '#fbbf24'
        : '#f87171';

  const stateLabel =
    checkpoint.postureState === 'aero_optimal'
      ? 'OPTIMAL AERO'
      : checkpoint.postureState === 'aero_drifting'
        ? 'DRIFTING'
        : checkpoint.postureState === 'out_of_saddle'
          ? 'OUT OF SADDLE'
          : 'BASE-BAR SIT-UP';

  return (
    <svg
      viewBox="0 0 320 185"
      style={{
        width: '100%',
        height: 'auto',
        display: 'block',
        background: '#0f1318',
        borderRadius: 8,
        border: '1px solid #252e3a',
      }}
      role="img"
      aria-label={`Posture checkpoint at ${checkpoint.label}, torso ${checkpoint.torsoAngleDeg} degrees`}
    >
      {/* Floor & subtle bike silhouette */}
      <line x1="16" y1="168" x2="304" y2="168" stroke="#252e3a" strokeWidth="1.5" />
      <circle cx="72" cy="134" r="32" fill="none" stroke="#263140" strokeWidth="4" />
      <circle cx="232" cy="134" r="32" fill="none" stroke="#263140" strokeWidth="4" />
      <path
        d={`M ${c.bbX} ${c.bbY} L 104 82 M ${c.bbX} ${c.bbY} L 210 105 L 232 134 M 104 94 L 204 94 M ${c.bbX} ${c.bbY} L 72 134 L 104 94 M 204 94 L 208 86 L 242 78`}
        fill="none"
        stroke="#415064"
        strokeWidth="2.5"
        strokeLinecap="round"
      />

      {/* Baseline 0h 30m Ghost Overlay (dashed cyan) */}
      {b && (
        <g opacity="0.45" stroke="#38bdf8" strokeDasharray="3 3" strokeWidth="2.5" fill="none">
          <line x1={b.hipX} y1={b.hipY} x2={b.shX} y2={b.shY} />
          <line x1={b.shX} y1={b.shY} x2={b.elbowX} y2={b.elbowY} />
          <line x1={b.elbowX} y1={b.elbowY} x2={b.wristX} y2={b.wristY} />
          <ellipse cx={b.headX} cy={b.headY} rx="12" ry="8" />
        </g>
      )}

      {/* Active Checkpoint Rider Skeleton */}
      <line x1={c.hipX} y1={c.hipY} x2={c.kneeX} y2={c.kneeY} stroke="#34d399" strokeWidth="3.5" strokeLinecap="round" />
      <line x1={c.kneeX} y1={c.kneeY} x2={c.ankleX} y2={c.ankleY} stroke="#34d399" strokeWidth="3" strokeLinecap="round" />
      <line x1={c.hipX} y1={c.hipY} x2={c.shX} y2={c.shY} stroke={stateColor} strokeWidth="4" strokeLinecap="round" />
      <line x1={c.shX} y1={c.shY} x2={c.elbowX} y2={c.elbowY} stroke="#60a5fa" strokeWidth="3" strokeLinecap="round" />
      <line x1={c.elbowX} y1={c.elbowY} x2={c.wristX} y2={c.wristY} stroke="#60a5fa" strokeWidth="3" strokeLinecap="round" />
      <ellipse
        cx={c.headX}
        cy={c.headY}
        rx="13"
        ry="8.5"
        fill="rgba(226,232,240,0.18)"
        stroke={stateColor}
        strokeWidth="1.4"
      />

      {/* Joint Nodes */}
      {[
        [c.hipX, c.hipY],
        [c.shX, c.shY],
        [c.elbowX, c.elbowY],
        [c.wristX, c.wristY],
        [c.kneeX, c.kneeY],
      ].map(([x, y], idx) => (
        <circle key={idx} cx={x} cy={y} r="3" fill="#ffffff" stroke="#0f1318" strokeWidth="1.2" />
      ))}

      {/* Top HUD Stamp */}
      <text x="12" y="16" fill="#f8fafc" fontSize={compact ? '10.5' : '11.5'} fontWeight="700" fontFamily="Inter, system-ui, sans-serif">
        {checkpoint.label}
      </text>
      {b && !compact && (
        <text x="160" y="16" textAnchor="middle" fill="#38bdf8" fontSize="9.5" fontWeight="600" fontFamily="Inter, system-ui, sans-serif">
          DASHED = {baseline?.label}
        </text>
      )}
      <text
        x="308"
        y="16"
        textAnchor="end"
        fill={stateColor}
        fontSize={compact ? '9.5' : '10.5'}
        fontWeight="700"
        fontFamily="Inter, system-ui, sans-serif"
      >
        {stateLabel}
      </text>

      {/* Bottom Telemetry Strip */}
      <text x="12" y="179" fill="#94a3b8" fontSize="9.5" fontFamily="Inter, system-ui, sans-serif">
        TORSO {checkpoint.torsoAngleDeg}° · HIP {checkpoint.hipClosedDeg}° · EST. HEAD +{checkpoint.headElevationOffsetMm}mm
      </text>
    </svg>
  );
};
