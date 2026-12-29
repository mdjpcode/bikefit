import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, Crosshair } from 'lucide-react';
import { computeJointAngles } from '../engine/kinematics';
import type { BikeConfig, LandmarkName, PoseFrame, PoseFrameLandmarks } from '../engine/types';

interface KinematicCanvasProps {
  estimatedFeet?: boolean;
  frames: PoseFrame[];
  bike: BikeConfig;
  bdcFrameIndex: number;
  maxExtFrameIndex: number;
  tdcFrameIndex: number;
  onManualLandmarksChange?: (updated: PoseFrameLandmarks) => void;
}

const LANDMARK_LABELS: Record<LandmarkName, string> = {
  toe: 'Toe (5th MTP)',
  heel: 'Heel',
  ankle: 'Ankle',
  knee: 'Knee',
  hip: 'Hip',
  shoulder: 'Shoulder',
  elbow: 'Elbow',
  wrist: 'Wrist',
};

const DRAGGABLE_ORDER: LandmarkName[] = [
  'hip',
  'knee',
  'ankle',
  'toe',
  'heel',
  'shoulder',
  'elbow',
  'wrist',
];

export const KinematicCanvas: React.FC<KinematicCanvasProps> = ({
  estimatedFeet,
  frames,
  bike,
  bdcFrameIndex,
  maxExtFrameIndex,
  tdcFrameIndex,
  onManualLandmarksChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [frameIdx, setFrameIdx] = useState(0);
  const [draggingKey, setDraggingKey] = useState<LandmarkName | null>(null);
  const [manualOverride, setManualOverride] = useState<PoseFrameLandmarks | null>(null);

  // Reset manual override whenever frames or bike change
  useEffect(() => {
    setManualOverride(null);
    setFrameIdx((prev) => (frames.length ? prev % frames.length : 0));
  }, [frames, bike.id]);

  // Smooth 60 fps playback loop
  useEffect(() => {
    if (!isPlaying || frames.length < 2) return;
    let rafId = 0;
    let lastTime = performance.now();
    const tick = (now: number) => {
      if (now - lastTime >= 16) {
        setFrameIdx((idx) => (idx + 1) % frames.length);
        lastTime = now;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, frames.length]);

  const activeFrame = frames[frameIdx] || frames[0];
  const displayLandmarks: PoseFrameLandmarks | null = useMemo(() => {
    if (manualOverride) return manualOverride;
    return activeFrame ? activeFrame.landmarks : null;
  }, [manualOverride, activeFrame]);

  const liveAngles = useMemo(
    () => (displayLandmarks ? computeJointAngles(displayLandmarks) : null),
    [displayLandmarks]
  );

  // Coordinate transform: mm (BB origin 0,0) -> canvas px
  const CANVAS_W = 760;
  const CANVAS_H = 440;
  const SCALE = 0.255; // px per mm (fits upright Gravel Commuter + TTT cleanly)
  const ORIGIN_X = 335;
  const ORIGIN_Y = 332;

  const toCanvas = (xMm: number, yMm: number) => ({
    cx: ORIGIN_X + xMm * SCALE,
    cy: ORIGIN_Y - yMm * SCALE,
  });

  const fromCanvas = (cx: number, cy: number) => ({
    x: (cx - ORIGIN_X) / SCALE,
    y: (ORIGIN_Y - cy) / SCALE,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !displayLandmarks) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Clean dark optical studio floor & datum lines
    ctx.fillStyle = '#0f1318';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    const floorY = ORIGIN_Y + 285 * SCALE;
    ctx.strokeStyle = '#252e3a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(20, floorY);
    ctx.lineTo(CANVAS_W - 20, floorY);
    ctx.stroke();

    // BB plumb vertical & horizontal datum reference lines
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ORIGIN_X, 24);
    ctx.lineTo(ORIGIN_X, floorY);
    ctx.moveTo(40, ORIGIN_Y);
    ctx.lineTo(CANVAS_W - 40, ORIGIN_Y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw bicycle wheels (700c ~340 mm radius)
    const wheelR = 340 * SCALE;
    const rearHub = toCanvas(-415, 65);
    const frontHub = toCanvas(590, 65);
    ctx.strokeStyle = '#2e3a4a';
    ctx.lineWidth = 7;
    for (const hub of [rearHub, frontHub]) {
      ctx.beginPath();
      ctx.arc(hub.cx, hub.cy, wheelR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#526074';
      ctx.beginPath();
      ctx.arc(hub.cx, hub.cy, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw bicycle frame geometry from BikeConfig
    const bb = toCanvas(0, 0);
    const saddleY = Math.sqrt(
      Math.max(10000, bike.saddleHeightMm ** 2 - bike.saddleSetbackMm ** 2)
    );
    const saddlePt = toCanvas(-bike.saddleSetbackMm, saddleY);
    const seatCluster = toCanvas(-bike.saddleSetbackMm * 0.72, saddleY * 0.72);
    const headTop = toCanvas(bike.cockpitReachMm - 95, bike.cockpitStackMm - 45);
    const headBottom = toCanvas(bike.cockpitReachMm - 60, bike.cockpitStackMm - 185);
    const barPt = toCanvas(bike.cockpitReachMm, bike.cockpitStackMm);

    ctx.strokeStyle = '#526278';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    // Seat tube
    ctx.moveTo(bb.cx, bb.cy);
    ctx.lineTo(saddlePt.cx, saddlePt.cy);
    // Down tube
    ctx.moveTo(bb.cx, bb.cy);
    ctx.lineTo(headBottom.cx, headBottom.cy);
    // Head tube & fork
    ctx.moveTo(headTop.cx, headTop.cy);
    ctx.lineTo(headBottom.cx, headBottom.cy);
    ctx.lineTo(frontHub.cx, frontHub.cy);
    // Top tube
    ctx.moveTo(seatCluster.cx, seatCluster.cy);
    ctx.lineTo(headTop.cx, headTop.cy);
    // Chainstay & seatstay
    ctx.moveTo(bb.cx, bb.cy);
    ctx.lineTo(rearHub.cx, rearHub.cy);
    ctx.lineTo(seatCluster.cx, seatCluster.cy);
    // Stem to cockpit
    ctx.moveTo(headTop.cx, headTop.cy);
    ctx.lineTo(barPt.cx, barPt.cy);
    ctx.stroke();

    // Saddle graphic
    ctx.strokeStyle = '#9aa8ba';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(saddlePt.cx - 26, saddlePt.cy);
    ctx.lineTo(saddlePt.cx + 22, saddlePt.cy);
    ctx.stroke();

    // Cockpit extensions or drop bars
    if (bike.discipline === 'ttt') {
      const extRad = (bike.extensionTiltDeg * Math.PI) / 180;
      const extEndX = barPt.cx + 76 * Math.cos(extRad);
      const extEndY = barPt.cy - 76 * Math.sin(extRad);
      ctx.strokeStyle = '#9aa8ba';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(barPt.cx - 10, barPt.cy + 4);
      ctx.lineTo(barPt.cx + 12, barPt.cy + 4);
      ctx.moveTo(barPt.cx, barPt.cy);
      ctx.lineTo(extEndX, extEndY);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#9aa8ba';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(barPt.cx, barPt.cy + 16, 16, -Math.PI / 2, Math.PI * 0.65);
      ctx.stroke();
    }

    // Pedal circle (calibrated crank radius)
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(bb.cx, bb.cy, bike.crankLengthMm * SCALE, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Crank arm from BB to Toe/Pedal
    const pToe = toCanvas(displayLandmarks.toe.x, displayLandmarks.toe.y);
    const pHeel = toCanvas(displayLandmarks.heel.x, displayLandmarks.heel.y);
    const pAnkle = toCanvas(displayLandmarks.ankle.x, displayLandmarks.ankle.y);
    const pKnee = toCanvas(displayLandmarks.knee.x, displayLandmarks.knee.y);
    const pHip = toCanvas(displayLandmarks.hip.x, displayLandmarks.hip.y);
    const pShoulder = toCanvas(displayLandmarks.shoulder.x, displayLandmarks.shoulder.y);
    const pElbow = toCanvas(displayLandmarks.elbow.x, displayLandmarks.elbow.y);
    const pWrist = toCanvas(displayLandmarks.wrist.x, displayLandmarks.wrist.y);

    ctx.strokeStyle = '#7c8ea4';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(bb.cx, bb.cy);
    ctx.lineTo(pToe.cx, pToe.cy);
    ctx.stroke();

    // Draw rider skeleton segments
    const drawSegment = (
      a: { cx: number; cy: number },
      b: { cx: number; cy: number },
      color: string,
      width = 5
    ) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.cx, a.cy);
      ctx.lineTo(b.cx, b.cy);
      ctx.stroke();
    };

    // Foot shoe triangle
    drawSegment(pHeel, pToe, '#38bdf8', 3.5);
    drawSegment(pAnkle, pToe, '#38bdf8', 3);
    drawSegment(pAnkle, pHeel, '#38bdf8', 3);

    // Leg segments
    drawSegment(pHip, pKnee, '#34d399', 6);
    drawSegment(pKnee, pAnkle, '#34d399', 5.5);

    // Torso & arm segments
    drawSegment(pHip, pShoulder, '#f59e0b', 6.5);
    drawSegment(pShoulder, pElbow, '#60a5fa', 5);
    drawSegment(pElbow, pWrist, '#60a5fa', 4.5);

    // Rider helmet silhouette above shoulder
    const headX = pShoulder.cx + (bike.discipline === 'ttt' ? 28 : 16);
    const headY = pShoulder.cy - (bike.discipline === 'ttt' ? 18 : 30);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.16)';
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(
      headX,
      headY,
      bike.discipline === 'ttt' ? 24 : 17,
      15,
      bike.discipline === 'ttt' ? 0.15 : 0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.stroke();

    // Draw joint nodes
    const pts: Record<LandmarkName, { cx: number; cy: number }> = {
      toe: pToe,
      heel: pHeel,
      ankle: pAnkle,
      knee: pKnee,
      hip: pHip,
      shoulder: pShoulder,
      elbow: pElbow,
      wrist: pWrist,
    };

    for (const key of DRAGGABLE_ORDER) {
      const pt = pts[key];
      const active = draggingKey === key;
      ctx.fillStyle = active ? '#fbbf24' : '#ffffff';
      ctx.strokeStyle = '#0f1318';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pt.cx, pt.cy, active ? 7.5 : 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Live angle telemetry overlays directly on canvas
    if (liveAngles) {
      const drawTag = (x: number, y: number, text: string, color: string) => {
        ctx.font = '600 11.5px "JetBrains Mono", monospace';
        const w = ctx.measureText(text).width + 12;
        ctx.fillStyle = 'rgba(15, 19, 24, 0.86)';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(x, y - 15, w, 21, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(text, x + 6, y - 1);
      };

      drawTag(pKnee.cx + 12, pKnee.cy + 4, `Knee ${Math.round(liveAngles.kneeFlexionDeg)}° flex`, '#34d399');
      drawTag(pHip.cx - 108, pHip.cy - 10, `Hip ${Math.round(liveAngles.hipAngleDeg)}°`, '#f59e0b');
      drawTag(pShoulder.cx - 35, pShoulder.cy - 44, `Torso ${Math.round(liveAngles.torsoAngleDeg)}°`, '#f59e0b');
      drawTag(pElbow.cx + 10, pElbow.cy + 20, `Elbow ${Math.round(liveAngles.elbowIncludedDeg)}°`, '#60a5fa');
      if (bike.discipline === 'ttt') {
        drawTag(pWrist.cx - 25, pWrist.cy - 14, `Arm +${Math.round(liveAngles.forearmPitchDeg)}°`, '#38bdf8');
      }
      if (!estimatedFeet) drawTag(pHeel.cx - 95, pHeel.cy + 18, `Foot ${Math.round(liveAngles.footPitchDeg)}°`, '#38bdf8');
    }

    // Corner HUD status
    ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    const crankTxt =
      typeof activeFrame?.crankAngleDeg === 'number'
        ? `CRANK ${Math.round(activeFrame.crankAngleDeg)}°`
        : `FRAME ${frameIdx + 1}/${frames.length}`;
    ctx.fillText(
      `${crankTxt}  •  BB ORIGIN (0,0)  •  CRANK ${bike.crankLengthMm}mm${
        manualOverride ? '  •  MANUAL PIN OVERRIDE' : ''
      }`,
      14,
      22
    );
  }, [estimatedFeet, displayLandmarks, liveAngles, bike, draggingKey, activeFrame, frameIdx, frames.length, manualOverride]);

  const getPointerCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = CANVAS_W / rect.width;
    const scaleY = CANVAS_H / rect.height;
    return {
      cx: (e.clientX - rect.left) * scaleX,
      cy: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!displayLandmarks) return;
    const pos = getPointerCanvasCoords(e);
    if (!pos) return;
    for (const key of DRAGGABLE_ORDER) {
      const pt = toCanvas(displayLandmarks[key].x, displayLandmarks[key].y);
      if (Math.hypot(pt.cx - pos.cx, pt.cy - pos.cy) <= 18) {
        setIsPlaying(false);
        setDraggingKey(key);
        (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
        return;
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingKey || !displayLandmarks) return;
    const pos = getPointerCanvasCoords(e);
    if (!pos) return;
    const bio = fromCanvas(pos.cx, pos.cy);
    const updated: PoseFrameLandmarks = {
      ...displayLandmarks,
      [draggingKey]: { x: bio.x, y: bio.y, confidence: 1.0 },
    };
    setManualOverride(updated);
    onManualLandmarksChange?.(updated);
  };

  const handlePointerUp = () => {
    setDraggingKey(null);
  };

  const jumpToFrame = (idx: number) => {
    setIsPlaying(false);
    setManualOverride(null);
    setFrameIdx(Math.max(0, Math.min(frames.length - 1, idx)));
  };

  return (
    <div className="viewfinder-frame">
      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          width: '100%',
          height: 'auto',
          display: 'block',
          touchAction: 'none',
          cursor: draggingKey ? 'grabbing' : 'grab',
        }}
        aria-label="Interactive biomechanical cycling skeleton viewfinder"
      />
      <div className="viewfinder-toolbar">
        <div className="row-wrap">
          <button
            type="button"
            className={`hud-btn ${isPlaying ? 'active' : ''}`}
            onClick={() => {
              setManualOverride(null);
              setIsPlaying((p) => !p);
            }}
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            className={`hud-btn ${!isPlaying && frameIdx === bdcFrameIndex ? 'active' : ''}`}
            onClick={() => jumpToFrame(bdcFrameIndex)}
          >
            BDC (6:00)
          </button>
          <button
            type="button"
            className={`hud-btn ${!isPlaying && frameIdx === maxExtFrameIndex ? 'active' : ''}`}
            onClick={() => jumpToFrame(maxExtFrameIndex)}
          >
            Max Ext (~166°)
          </button>
          <button
            type="button"
            className={`hud-btn ${!isPlaying && frameIdx === tdcFrameIndex ? 'active' : ''}`}
            onClick={() => jumpToFrame(tdcFrameIndex)}
          >
            TDC (12:00)
          </button>
          {manualOverride && (
            <button
              type="button"
              className="hud-btn"
              onClick={() => setManualOverride(null)}
            >
              <RotateCcw size={13} /> Reset Pins
            </button>
          )}
        </div>
        <div style={{ fontSize: 11.5, color: '#98a3b3', display: 'flex', alignItems: 'center', gap: 5 }}>
          <Crosshair size={13} />
          {draggingKey
            ? `Adjusting ${LANDMARK_LABELS[draggingKey]}`
            : 'Drag any white joint pin to verify landmarks'}
        </div>
      </div>
    </div>
  );
};
