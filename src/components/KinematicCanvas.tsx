import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Maximize2,
  Minimize2,
  Eye,
  EyeOff,
  ScanLine,
  Crosshair,
} from 'lucide-react';
import { drawBike, drawPose } from './studioDrawing';
import { computeJointAngles } from '../engine/kinematics';
import type { BikeConfig, LandmarkName, PoseFrame, PoseFrameLandmarks } from '../engine/types';

interface KinematicCanvasProps {
  source: string;
  estimatedFeet?: boolean;
  frames: PoseFrame[];
  bike: BikeConfig;
  bdcFrameIndex: number;
  maxExtFrameIndex: number;
  tdcFrameIndex: number;
  onManualLandmarksChange?: (updated: PoseFrameLandmarks | null) => void;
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
  source,
  estimatedFeet,
  frames,
  bike,
  bdcFrameIndex,
  maxExtFrameIndex,
  tdcFrameIndex,
  onManualLandmarksChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(
    () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const [expanded, setExpanded] = useState(false);
  const [labels, setLabels] = useState(true);
  const [pinMode, setPinMode] = useState(false);
  const player = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const changed = () => setExpanded(document.fullscreenElement === player.current);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);

  const resetPins = () => {
    setManualOverride(null);
    onManualLandmarksChange?.(null);
  };

  const [frameIdx, setFrameIdx] = useState(0);
  const [draggingKey, setDraggingKey] = useState<LandmarkName | null>(null);
  const [manualOverride, setManualOverride] = useState<PoseFrameLandmarks | null>(null);

  // Reset manual override whenever frames or bike change
  useEffect(() => {
    resetPins();
    setFrameIdx((prev) => (frames.length ? prev % frames.length : 0));
  }, [frames, bike.id]);

  // Advance at the recording rate, independently of the display refresh rate.
  useEffect(() => {
    if (!isPlaying || frames.length < 2) return;
    let rafId = 0;
    const interval =
      (frames[frames.length - 1].timestampMs - frames[0].timestampMs) / (frames.length - 1) ||
      1000 / 60;
    let lastTime = performance.now();
    const tick = (now: number) => {
      const steps = Math.floor((now - lastTime) / interval);
      if (steps > 0) {
        setFrameIdx((idx) => (idx + steps) % frames.length);
        lastTime += steps * interval;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, frames]);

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
  const CANVAS_H = 430;
  const ORIGIN_X = 356;
  const ORIGIN_Y = 330;
  // Leave room above the highest shoulder for the helmet in upright positions.
  const SCALE = useMemo(() => {
    const top = frames.reduce((y, frame) => Math.max(y, frame.landmarks.shoulder.y), 1);
    return Math.min(0.267, (ORIGIN_Y - 62) / top);
  }, [frames]);

  const toCanvas = (xMm: number, yMm: number) => ({
    cx: ORIGIN_X + xMm * SCALE,
    cy: ORIGIN_Y - yMm * SCALE,
  });

  const fromCanvas = (cx: number, cy: number) => ({
    x: (cx - ORIGIN_X) / SCALE,
    y: (ORIGIN_Y - cy) / SCALE,
  });

  const tags = useMemo(() => {
    if (!liveAngles || !displayLandmarks || !labels) return [];
    const tag = (label: string, value: number, joint: LandmarkName, y: number, right = false) => ({
      label,
      value,
      joint,
      y,
      right,
    });
    return [
      tag('Torso', liveAngles.torsoAngleDeg, 'shoulder', 94),
      tag('Hip', liveAngles.hipAngleDeg, 'hip', 167),
      tag('Elbow', liveAngles.elbowIncludedDeg, 'elbow', 167, true),
      tag('Knee', liveAngles.kneeFlexionDeg, 'knee', 283, true),
      ...(bike.discipline === 'ttt'
        ? [tag('Forearm', liveAngles.forearmPitchDeg, 'wrist', 94, true)]
        : []),
      ...(estimatedFeet ? [] : [tag('Foot', liveAngles.footPitchDeg, 'heel', 302)]),
    ];
  }, [liveAngles, displayLandmarks, labels, estimatedFeet, bike.discipline]);

  // Cache the stationary geometry separately from the animated landmarks.
  const backdrop = useMemo(() => {
    const layer = document.createElement('canvas');
    layer.width = CANVAS_W * 2;
    layer.height = CANVAS_H * 2;
    const ctx = layer.getContext('2d')!;
    ctx.scale(2, 2);
    drawBike(ctx, bike, toCanvas, SCALE);
    return layer;
  }, [bike, SCALE]);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || !displayLandmarks) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.drawImage(backdrop, 0, 0, CANVAS_W, CANVAS_H);
    const pose = {} as Record<LandmarkName, ReturnType<typeof toCanvas>>;
    for (const joint of DRAGGABLE_ORDER) {
      const { x, y } = displayLandmarks[joint];
      pose[joint] = toCanvas(x, y);
    }
    drawPose(ctx, pose, toCanvas(0, 0), draggingKey);
    ctx.strokeStyle = 'rgba(145,207,255,.68)';
    ctx.fillStyle = '#91cfff';
    ctx.lineWidth = 1.1;
    for (const { right, joint, y } of tags) {
      const { cx, cy } = pose[joint];
      const anchorX = right ? 675 : 85;
      const dx = right ? 1 : -1;
      const avail = Math.max(0, (anchorX - cx) * dx);
      const kink = Math.min(avail * 0.72, Math.abs(cy - y));
      const midX = cx + dx * (kink + Math.min(10, avail * 0.25));
      ctx.beginPath();
      ctx.moveTo(cx + dx * 6, cy);
      ctx.lineTo(midX, y);
      ctx.lineTo(anchorX, y);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(anchorX, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [backdrop, displayLandmarks, draggingKey, tags]);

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
    if (!pinMode || !displayLandmarks) return;
    const pos = getPointerCanvasCoords(e);
    if (!pos) return;
    for (const key of DRAGGABLE_ORDER) {
      const pt = toCanvas(displayLandmarks[key].x, displayLandmarks[key].y);
      if (Math.hypot(pt.cx - pos.cx, pt.cy - pos.cy) <= 22) {
        setIsPlaying(false);
        setDraggingKey(key);
        (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
        return;
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pinMode || !draggingKey || !displayLandmarks) return;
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
    resetPins();
    setFrameIdx(Math.max(0, Math.min(frames.length - 1, idx)));
  };

  const togglePinMode = () => {
    if (pinMode) {
      setPinMode(false);
      resetPins();
    } else {
      setIsPlaying(false);
      setPinMode(true);
    }
  };

  return (
    <div className="viewfinder-frame motion-player" ref={player}>
      <div className="motion-stage">
        <div className="stage-tools">
          <div className="stage-source">
            <ScanLine size={17} />
            {draggingKey
              ? `Checking ${LANDMARK_LABELS[draggingKey]}`
              : pinMode
                ? 'Pin protractor (drag any joint)'
                : 'Motion view'}
            <span>
              <i />
              {source}
            </span>
          </div>
          <div className="row-wrap">
            <button
              type="button"
              className={pinMode ? 'tool-pill active' : 'tool-pill'}
              aria-pressed={pinMode}
              title="Drag joint pins to inspect custom angles without changing your fit report"
              onClick={togglePinMode}
            >
              <Crosshair size={14} />
              <span>{pinMode ? 'Done checking' : 'Pin check'}</span>
            </button>
            <button
              type="button"
              aria-label="Show angles"
              aria-pressed={labels}
              title="Toggle angle callouts"
              onClick={() => setLabels(!labels)}
            >
              {labels ? <Eye size={17} /> : <EyeOff size={17} />}
            </button>
            {document.fullscreenEnabled && (
              <button
                type="button"
                aria-label={expanded ? 'Exit full screen' : 'Full screen'}
                onClick={() =>
                  expanded ? document.exitFullscreen() : player.current?.requestFullscreen()
                }
              >
                {expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
              </button>
            )}
          </div>
        </div>
        <div className="motion-image">
          {tags.map(({ label, value, y, right }) => (
            <div
              key={label}
              className={'angle-tag' + (right ? ' right' : '')}
              style={{ top: (100 * y) / CANVAS_H + '%' }}
            >
              {label} <b>{Math.round(value)}°</b>
            </div>
          ))}
          <canvas
            ref={canvasRef}
            width={CANVAS_W * 2}
            height={CANVAS_H * 2}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              width: '100%',
              height: 'auto',
              display: 'block',
              touchAction: pinMode ? 'none' : 'pan-y',
              cursor: pinMode ? (draggingKey ? 'grabbing' : 'grab') : 'default',
            }}
            aria-label="Interactive biomechanical cycling skeleton viewfinder"
          />
        </div>
      </div>
      <div className="playback">
        <button
          type="button"
          className="play-toggle"
          aria-label={isPlaying ? 'Pause' : 'Play'}
          onClick={() => {
            resetPins();
            setPinMode(false);
            setIsPlaying(!isPlaying);
          }}
        >
          {isPlaying ? (
            <Pause size={15} fill="currentColor" />
          ) : (
            <Play size={15} fill="currentColor" />
          )}
        </button>
        <input
          type="range"
          className="scrubber"
          aria-label="Pedal stroke frame"
          min={0}
          max={frames.length - 1}
          value={frameIdx}
          onChange={(e) => jumpToFrame(Number(e.target.value))}
          style={
            {
              '--progress': (100 * frameIdx) / Math.max(1, frames.length - 1) + '%',
            } as React.CSSProperties
          }
        />
        <span className="frame-count">
          {frameIdx + 1} <span>/ {frames.length}</span>
        </span>
        <div className="frame-stops">
          {(
            [
              ['Top', tdcFrameIndex, 'Top of stroke (TDC — closed hip check)'],
              ['Bottom', bdcFrameIndex, 'Bottom of stroke (BDC — knee bend check)'],
              ['Max reach', maxExtFrameIndex, 'Peak leg extension (~5:30 clock position)'],
            ] as const
          ).map(([text, index, title]) => (
            <button
              type="button"
              key={text}
              title={title}
              aria-label={title}
              aria-pressed={!isPlaying && frameIdx === index}
              onClick={() => jumpToFrame(index)}
            >
              {text}
            </button>
          ))}
          {manualOverride && (
            <button type="button" aria-label="Reset pins" title="Reset pins" onClick={resetPins}>
              <RotateCcw size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
