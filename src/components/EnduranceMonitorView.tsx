import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  Camera,
  CloudUpload,
  Columns2,
  Download,
  Moon,
  Play,
  Square,
  Sun,
  Timer,
  Zap,
} from 'lucide-react';
import { computeJointAngles } from '../engine/kinematics';
import { summarizeEnduranceSamples } from '../engine/simulator';
import type {
  BikeConfig,
  EnduranceCheckpointSnapshot,
  EnduranceSessionSummary,
  EnduranceTelemetrySample,
} from '../engine/types';
import { getPoseLandmarker, mapMediaPipeToSagittalLandmarks } from '../services/poseEstimator';
import { acquireWakeLock, releaseWakeLock } from '../services/wakeLock';
import { downloadBlobLocally } from '../services/storage';
import { isDriveExportConfigured, uploadFileToGoogleDrive } from '../services/googleDrive';
import { CheckpointVisual } from './CheckpointVisual';

interface EnduranceMonitorViewProps {
  bike: BikeConfig;
  sessions: EnduranceSessionSummary[];
  onSaveEnduranceSession: (session: EnduranceSessionSummary) => void;
}

function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

function formatShortLabel(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export const EnduranceMonitorView: React.FC<EnduranceMonitorViewProps> = ({
  bike,
  sessions,
  onSaveEnduranceSession,
}) => {
  const [selectedSessionId, setSelectedSessionId] = useState<string>(
    sessions[0]?.id || 'demo_ironman_6h'
  );
  const [targetMinutes, setTargetMinutes] = useState<number>(360); // 6 hours Ironman default
  const [batterySaverHud, setBatterySaverHud] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [mode, setMode] = useState<'idle' | 'sim_live' | 'camera_live'>('idle');
  const [liveSamples, setLiveSamples] = useState<EnduranceTelemetrySample[]>([]);
  const [liveCheckpoints, setLiveCheckpoints] = useState<EnduranceCheckpointSnapshot[]>([]);
  const [baselineCpId, setBaselineCpId] = useState<string | null>(null);
  const [compareCpId, setCompareCpId] = useState<string | null>(null);
  const [liveStatusMsg, setLiveStatusMsg] = useState<string | null>(null);
  const [showDriveModal, setShowDriveModal] = useState(false);
  const [driveFeedback, setDriveFeedback] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastCheckpointSecRef = useRef<number>(0);

  const activeSession: EnduranceSessionSummary = useMemo(() => {
    if (mode !== 'idle' && liveSamples.length > 0) {
      return summarizeEnduranceSamples({
        id: 'live_in_progress',
        title:
          mode === 'sim_live'
            ? `Live 6h Ironman Simulator (${targetMinutes} min target)`
            : `Live Endurance Telemetry — ${bike.name}`,
        bikeId: bike.id,
        discipline: bike.discipline,
        startedAtIso: new Date().toISOString(),
        targetDurationMinutes: targetMinutes,
        checkpointIntervalMinutes: 30,
        checkpoints: liveCheckpoints.length > 0 ? liveCheckpoints : undefined,
        samples: liveSamples,
        notes: 'Telemetry-only recording with 30-minute still-frame checkpoints (zero video stored).',
      });
    }
    return sessions.find((s) => s.id === selectedSessionId) || sessions[0];
  }, [mode, liveSamples, liveCheckpoints, sessions, selectedSessionId, targetMinutes, bike]);

  const latestSample = activeSession?.samples[activeSession.samples.length - 1];
  const checkpoints = activeSession?.checkpoints || [];
  const baselineCp =
    checkpoints.find((c) => c.id === baselineCpId) || checkpoints[0] || null;
  const compareCp =
    checkpoints.find((c) => c.id === compareCpId) ||
    checkpoints.find((c) => c.trigger === 'drift_alert') ||
    checkpoints[Math.max(0, checkpoints.length - 2)] ||
    checkpoints[checkpoints.length - 1] ||
    null;

  const stopLiveMonitor = (save: boolean) => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    void releaseWakeLock();
    setWakeLockActive(false);

    if (save && liveSamples.length >= 2) {
      const saved = summarizeEnduranceSamples({
        id: `endurance_${Date.now()}`,
        title:
          mode === 'sim_live'
            ? `Simulated ${Math.round(targetMinutes / 60)}h Aero Test (${new Date().toLocaleDateString()})`
            : `${bike.name} Endurance Telemetry (${new Date().toLocaleDateString()})`,
        bikeId: bike.id,
        discipline: bike.discipline,
        startedAtIso: new Date().toISOString(),
        targetDurationMinutes: targetMinutes,
        checkpointIntervalMinutes: 30,
        checkpoints: liveCheckpoints.length > 0 ? liveCheckpoints : undefined,
        samples: liveSamples,
        notes: 'Recorded in Telemetry-Only mode with automatic 30-minute checkpoints (zero video bloat).',
      });
      onSaveEnduranceSession(saved);
      setSelectedSessionId(saved.id);
    }
    setMode('idle');
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      void releaseWakeLock();
    };
  }, []);

  // Accelerated 6-Hour Demo Simulator (advances 3 minutes of ride telemetry every 180 ms)
  const startAcceleratedSimulator = async () => {
    setLiveSamples([]);
    setLiveStatusMsg('Running accelerated Ironman 6h telemetry simulation (180× speed, zero video)...');
    setMode('sim_live');
    const locked = await acquireWakeLock();
    setWakeLockActive(locked);

    let simMin = 0;
    timerRef.current = window.setInterval(() => {
      simMin += 3;
      const progress = simMin / Math.max(60, targetMinutes);
      const isSitUp =
        (simMin % 48 >= 45 && simMin > 25) || (progress > 0.65 && simMin % 21 >= 18);
      const isStand = simMin % 39 === 0 && simMin > 0;
      const torso = isStand
        ? 37
        : isSitUp
          ? 30 + (Math.random() - 0.5) * 2
          : 15 + progress * 4.2 + (Math.random() - 0.5) * 1.1;
      const state: EnduranceTelemetrySample['postureState'] = isStand
        ? 'out_of_saddle'
        : isSitUp
          ? 'basebar_situp'
          : torso > 18.5
            ? 'aero_drifting'
            : 'aero_optimal';

      const sample: EnduranceTelemetrySample = {
        elapsedSec: simMin * 60,
        torsoAngleDeg: Number(torso.toFixed(1)),
        hipClosedDeg: Number((46 + progress * 2.5 + (isSitUp ? 11 : 0)).toFixed(1)),
        elbowAngleDeg: isSitUp ? 148 : 94,
        forearmPitchDeg: isSitUp ? -4 : 16,
        headElevationOffsetMm: isSitUp ? 92 : Math.round(5 + progress * 26),
        inTargetAeroPosition: state === 'aero_optimal',
        postureState: state,
        confidence: 0.95,
      };

      setLiveSamples((prev) => [...prev, sample]);

      if (simMin >= targetMinutes) {
        if (timerRef.current) clearInterval(timerRef.current);
        timerRef.current = null;
        setLiveStatusMsg('Simulation complete — click Stop & Save Session to store in history.');
      }
    }, 180);
  };

  const captureCameraCheckpointJpeg = (
    video: HTMLVideoElement,
    sample: EnduranceTelemetrySample,
    trigger: EnduranceCheckpointSnapshot['trigger']
  ): EnduranceCheckpointSnapshot => {
    const off = document.createElement('canvas');
    off.width = 640;
    off.height = 360;
    const ctx = off.getContext('2d');
    let imageDataUrl: string | undefined;
    if (ctx) {
      ctx.drawImage(video, 0, 0, off.width, off.height);
      ctx.fillStyle = 'rgba(15, 19, 24, 0.78)';
      ctx.fillRect(0, off.height - 32, off.width, 32);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 13px monospace';
      ctx.fillText(
        `${formatShortLabel(sample.elapsedSec)}  ·  TORSO ${sample.torsoAngleDeg}°  ·  HIP ${sample.hipClosedDeg}°  ·  ${sample.postureState.toUpperCase()}`,
        12,
        off.height - 11
      );
      imageDataUrl = off.toDataURL('image/jpeg', 0.72);
    }
    return {
      id: `cp_live_${sample.elapsedSec}_${Date.now()}`,
      elapsedSec: sample.elapsedSec,
      label:
        trigger === 'drift_alert'
          ? `${formatShortLabel(sample.elapsedSec)} (Sit-Up)`
          : formatShortLabel(sample.elapsedSec),
      trigger,
      torsoAngleDeg: sample.torsoAngleDeg,
      hipClosedDeg: sample.hipClosedDeg,
      elbowAngleDeg: sample.elbowAngleDeg,
      forearmPitchDeg: sample.forearmPitchDeg,
      headElevationOffsetMm: sample.headElevationOffsetMm,
      postureState: sample.postureState,
      imageDataUrl,
      estimatedBytes: imageDataUrl ? Math.round((imageDataUrl.length * 3) / 4) : 58_000,
    };
  };

  // Real Samsung S21 1 Hz Telemetry-Only Live Monitor (no MediaRecorder — 30-min JPEG checkpoints only!)
  const startRealCameraTelemetry = async () => {
    setLiveStatusMsg(null);
    setLiveSamples([]);
    setLiveCheckpoints([]);
    lastCheckpointSecRef.current = 0;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 640 }, // low-power resolution for 6-hour battery endurance
          height: { ideal: 360 },
          frameRate: { ideal: 15 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const locked = await acquireWakeLock();
      setWakeLockActive(locked);
      const landmarker = await getPoseLandmarker();
      setMode('camera_live');
      setLiveStatusMsg(
        'Live 1 Hz Telemetry-Only monitoring active — auto-capturing 1 compressed JPEG checkpoint every 30 minutes (0 MB video).'
      );

      const startMs = Date.now();
      timerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;
        const res = landmarker.detectForVideo(video, performance.now());
        const firstPose = res.landmarks?.[0];
        if (!firstPose) return;
        const mapped = mapMediaPipeToSagittalLandmarks(
          firstPose,
          video.videoWidth,
          video.videoHeight,
          'right'
        );
        if (!mapped) return;
        const ang = computeJointAngles(mapped);
        const torsoMax = bike.discipline === 'ttt' ? 21 : 46;
        const sitUpThreshold = bike.discipline === 'ttt' ? 27 : 56;
        const state: EnduranceTelemetrySample['postureState'] =
          ang.torsoAngleDeg >= sitUpThreshold
            ? 'basebar_situp'
            : ang.torsoAngleDeg > torsoMax
              ? 'aero_drifting'
              : 'aero_optimal';

        const elapsedSec = Math.floor((Date.now() - startMs) / 1000);
        const sample: EnduranceTelemetrySample = {
          elapsedSec,
          torsoAngleDeg: Number(ang.torsoAngleDeg.toFixed(1)),
          hipClosedDeg: Number(ang.hipAngleDeg.toFixed(1)),
          elbowAngleDeg: Number(ang.elbowIncludedDeg.toFixed(1)),
          forearmPitchDeg: Number(ang.forearmPitchDeg.toFixed(1)),
          headElevationOffsetMm: Math.max(0, Math.round((ang.torsoAngleDeg - 15) * 6)),
          inTargetAeroPosition: state === 'aero_optimal',
          postureState: state,
          confidence: Number(mapped.shoulder.confidence.toFixed(2)),
        };
        setLiveSamples((prev) => [...prev, sample]);

        // Auto-capture a lightweight still checkpoint every 30 minutes (1800 seconds)
        if (elapsedSec - lastCheckpointSecRef.current >= 1800) {
          lastCheckpointSecRef.current = elapsedSec;
          const snap = captureCameraCheckpointJpeg(video, sample, 'scheduled_30m');
          setLiveCheckpoints((prev) => [...prev, snap]);
        }
      }, 1000);
    } catch (err) {
      setLiveStatusMsg(
        err instanceof Error
          ? `Camera unavailable (${err.message}). Use the 6-Hour Ironman Demo Simulator below to test endurance analytics & 30-minute checkpoints.`
          : 'Camera unavailable.'
      );
    }
  };

  const buildCsvBlob = (session: EnduranceSessionSummary) => {
    const header = 'elapsed_sec,torso_deg,hip_closed_deg,elbow_deg,forearm_pitch_deg,posture_state';
    const rows = session.samples.map(
      (s) =>
        `${s.elapsedSec},${s.torsoAngleDeg},${s.hipClosedDeg},${s.elbowAngleDeg},${s.forearmPitchDeg},${s.postureState}`
    );
    return new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
  };

  const handleConfirmDriveUpload = async () => {
    setShowDriveModal(false);
    setDriveFeedback(null);
    try {
      const blob = new Blob([JSON.stringify(activeSession, null, 2)], {
        type: 'application/json',
      });
      const res = await uploadFileToGoogleDrive({
        blob,
        filename: `velofit-endurance-${activeSession.id}.json`,
        mimeType: 'application/json',
        description: `6-hour endurance aero telemetry report (${activeSession.inPositionPercent}% in aero)`,
      });
      setDriveFeedback(`Telemetry saved to Google Drive: ${res.webViewLink}`);
    } catch (err) {
      setDriveFeedback(err instanceof Error ? err.message : 'Google Drive upload failed.');
    }
  };

  // Approximate storage size of telemetry vs raw 1080p video
  const telemetryKb = Math.max(
    1,
    Math.round((JSON.stringify(activeSession?.samples || []).length / 1024) * 10) / 10
  );

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1>6-Hour Ironman &amp; 70.3 Endurance Position Monitor</h1>
          <p>
            Track how long you hold aero position over 3–6 hour indoor trainer rides without storing
            gigabytes of video. Samples posture telemetry at 1 Hz with Screen Wake Lock and an OLED
            battery-saver HUD for your Samsung S21.
          </p>
        </div>
        <div className="row-wrap">
          <button
            type="button"
            className="btn"
            onClick={() => setBatterySaverHud((v) => !v)}
          >
            {batterySaverHud ? <Sun size={15} /> : <Moon size={15} />}
            {batterySaverHud ? 'Standard View' : 'OLED Battery-Saver HUD'}
          </button>
          {mode === 'idle' ? (
            <>
              <button type="button" className="btn btn-primary" onClick={startAcceleratedSimulator}>
                <Play size={15} /> Run 6h Demo Simulator
              </button>
              <button type="button" className="btn btn-dark" onClick={startRealCameraTelemetry}>
                <Timer size={15} /> Start Live S21 Monitor
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-danger" onClick={() => stopLiveMonitor(true)}>
              <Square size={15} /> Stop &amp; Save Session
            </button>
          )}
        </div>
      </div>

      {/* Hidden low-power video element for live camera 1 Hz telemetry */}
      <video ref={videoRef} playsInline muted style={{ display: 'none' }} />

      {/* Session & Race Target Controls */}
      <div className="card">
        <div className="grid-3">
          <div className="field-group">
            <label className="field-label" htmlFor="endurance-race-preset">
              <span>Target Race Duration</span>
            </label>
            <select
              id="endurance-race-preset"
              className="select"
              value={targetMinutes}
              onChange={(e) => setTargetMinutes(Number(e.target.value))}
              disabled={mode !== 'idle'}
            >
              <option value={60}>TTT / 40 km Race Simulation (1h 00m)</option>
              <option value={180}>Half Ironman 70.3 Bike Split (3h 00m)</option>
              <option value={360}>Full Ironman 140.6 Bike Split (6h 00m)</option>
            </select>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="endurance-session-picker">
              <span>Inspect Saved / Demo Session</span>
            </label>
            <select
              id="endurance-session-picker"
              className="select"
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              disabled={mode !== 'idle'}
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.inPositionPercent}% in aero)
                </option>
              ))}
            </select>
          </div>

          <div className="kpi-box" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <div className="kpi-label">Storage Footprint (Telemetry-Only)</div>
            <div className="mono" style={{ fontWeight: 700, fontSize: 15, marginTop: 2 }}>
              {telemetryKb} KB saved{' '}
              <span style={{ color: 'var(--status-optimal)', fontSize: 12 }}>
                (vs ~58 GB for 6h video)
              </span>
            </div>
            <div className="kpi-meta" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <BatteryCharging size={13} />
              {wakeLockActive ? 'Screen Wake Lock Active' : 'Wake Lock activates on start'}
            </div>
          </div>
        </div>
        {liveStatusMsg && (
          <div className="alert alert-info" style={{ marginTop: 12 }}>
            <Activity size={16} style={{ flexShrink: 0 }} />
            <div>{liveStatusMsg}</div>
          </div>
        )}
      </div>

      {/* OLED Battery-Saver HUD or Standard KPI Strip */}
      {batterySaverHud ? (
        <div className="oled-hud">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
            <span className="mono" style={{ color: '#94a3b8', fontSize: 13 }}>
              OLED BATTERY-SAVER HUD · ZERO VIDEO RECORDING
            </span>
            <span
              className={`badge ${
                latestSample?.postureState === 'aero_optimal'
                  ? 'badge-optimal'
                  : latestSample?.postureState === 'aero_drifting'
                    ? 'badge-warn'
                    : 'badge-danger'
              }`}
              style={{ fontSize: 13, padding: '5px 11px' }}
            >
              {latestSample?.postureState === 'aero_optimal'
                ? 'IN AERO POSITION'
                : latestSample?.postureState === 'aero_drifting'
                  ? 'POSTURE DRIFTING'
                  : 'OUT OF AERO (SIT-UP)'}
            </span>
          </div>
          <div className="grid-4">
            <div>
              <div className="kpi-label" style={{ color: '#8895a7' }}>Elapsed</div>
              <div className="kpi-value mono" style={{ fontSize: 28 }}>
                {formatDuration(activeSession.actualDurationSec)}
              </div>
            </div>
            <div>
              <div className="kpi-label" style={{ color: '#8895a7' }}>Time in Aero</div>
              <div className="kpi-value mono" style={{ fontSize: 28, color: '#34d399' }}>
                {activeSession.inPositionPercent}%
              </div>
            </div>
            <div>
              <div className="kpi-label" style={{ color: '#8895a7' }}>Live Torso</div>
              <div className="kpi-value mono" style={{ fontSize: 28 }}>
                {latestSample ? `${latestSample.torsoAngleDeg}°` : '—'}
              </div>
            </div>
            <div>
              <div className="kpi-label" style={{ color: '#8895a7' }}>Base-Bar Sit-Ups</div>
              <div className="kpi-value mono" style={{ fontSize: 28, color: '#fbbf24' }}>
                {activeSession.sitUpCount}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid-4">
          <div className="card">
            <div className="kpi-label">Time in Target Aero</div>
            <div className="kpi-value mono" style={{ color: 'var(--status-optimal)' }}>
              {activeSession.inPositionPercent}%
            </div>
            <div className="kpi-meta">
              Duration: {formatDuration(activeSession.actualDurationSec)}
            </div>
          </div>
          <div className="card">
            <div className="kpi-label">Posture Drift (Head/Torso)</div>
            <div className="kpi-value mono" style={{ color: 'var(--status-warn)' }}>
              {activeSession.driftingPercent}%
            </div>
            <div className="kpi-meta">Torso creeping above aero window</div>
          </div>
          <div className="card">
            <div className="kpi-label">Base-Bar Sit-Ups</div>
            <div className="kpi-value mono" style={{ color: 'var(--status-danger)' }}>
              {activeSession.sitUpCount} bouts ({activeSession.sitUpPercent}%)
            </div>
            <div className="kpi-meta">Raises CdA ~0.23 → 0.33 m²</div>
          </div>
          <div className="card">
            <div className="kpi-label">Avg Aero Cost of Drift</div>
            <div className="kpi-value mono">
              <Zap size={18} style={{ verticalAlign: 'middle', marginRight: 4 }} />+
              {activeSession.estimatedAeroPenaltyWattsAvg} W
            </div>
            <div className="kpi-meta">Estimated drag penalty vs held aero</div>
          </div>
        </div>
      )}

      {/* 6-Hour Posture Timeline & Torso Drift Chart (Crisp SVG) */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Multi-Hour Aero Hold &amp; Torso Drift Timeline</h2>
            <p className="card-subtitle">
              Green = held target aero · Amber = gradual cervical/torso drift · Red = base-bar sit-up (+0.10 m² CdA)
            </p>
          </div>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                downloadBlobLocally(
                  buildCsvBlob(activeSession),
                  `velofit-endurance-${activeSession.id}.csv`
                )
              }
            >
              <Download size={14} /> Export CSV
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setShowDriveModal(true)}
            >
              <CloudUpload size={14} /> Save to Google Drive
            </button>
          </div>
        </div>

        {/* Color-coded timeline strip */}
        <div
          style={{
            display: 'flex',
            height: 22,
            borderRadius: 6,
            overflow: 'hidden',
            background: 'var(--bg-subtle)',
            marginBottom: 14,
          }}
          aria-label="Timeline of aero posture state across ride duration"
        >
          {activeSession.samples.map((s, idx) => {
            const bg =
              s.postureState === 'aero_optimal'
                ? '#0d8a52'
                : s.postureState === 'aero_drifting'
                  ? '#d98a12'
                  : s.postureState === 'out_of_saddle'
                    ? '#1b56d6'
                    : '#c8322b';
            return (
              <div
                key={idx}
                style={{ flex: 1, background: bg }}
                title={`${formatDuration(s.elapsedSec)} — ${s.postureState} (Torso ${s.torsoAngleDeg}°)`}
              />
            );
          })}
        </div>

        {/* SVG Torso Pitch Curve */}
        <svg
          viewBox="0 0 800 175"
          style={{ width: '100%', height: 'auto', display: 'block', background: '#fafaf7', borderRadius: 8, border: '1px solid var(--border-subtle)' }}
          role="img"
          aria-label="Torso angle drift over ride duration"
        >
          {/* Target 10-20° Aero Band */}
          <rect x="44" y={150 - 20 * 3} width="740" height={10 * 3} fill="rgba(13, 138, 82, 0.13)" />
          <rect x="598" y="8" width="184" height="19" rx="4" fill="#e6f5ee" />
          <text x="606" y="21" fontSize="10" fontWeight="600" fill="#0d8a52" fontFamily="JetBrains Mono, monospace">
            TARGET AERO BAND: 10°–20°
          </text>

          {/* Horizontal Y grid */}
          {[10, 20, 30, 40].map((deg) => {
            const y = 150 - deg * 3;
            return (
              <g key={deg}>
                <line x1="44" y1={y} x2="784" y2={y} stroke="#e2e2da" strokeWidth="1" />
                <text x="8" y={y + 4} fontSize="10.5" fill="#707887" fontFamily="JetBrains Mono, monospace">
                  {deg}°
                </text>
              </g>
            );
          })}

          {/* Torso Angle Polyline */}
          {activeSession.samples.length > 1 && (
            <polyline
              fill="none"
              stroke="#141619"
              strokeWidth="2"
              points={activeSession.samples
                .map((s, i) => {
                  const x = 44 + (i / (activeSession.samples.length - 1)) * 740;
                  const y = Math.max(12, Math.min(155, 150 - s.torsoAngleDeg * 3));
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ')}
            />
          )}
        </svg>

        {driveFeedback && (
          <div className="alert alert-info" style={{ marginTop: 12 }}>
            <div>{driveFeedback}</div>
          </div>
        )}
      </div>

      {/* 30-Minute Still-Frame Checkpoints & Side-by-Side Comparison */}
      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 className="card-title">
              <Columns2 size={16} /> 30-Minute Still-Frame Checkpoints &amp; Drift Compare
            </h2>
            <p className="card-subtitle">
              Captures 1 lightweight annotated frame every 30 minutes (plus late-ride sit-up alerts) —{' '}
              <span className="mono">
                {checkpoints.length} snapshots (~
                {(checkpoints.reduce((s, c) => s + c.estimatedBytes, 0) / 1024).toFixed(0)} KB total
                vs ~58 GB for 6h video)
              </span>
              .
            </p>
          </div>
          {mode === 'camera_live' && videoRef.current && latestSample && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                if (videoRef.current && latestSample) {
                  const snap = captureCameraCheckpointJpeg(
                    videoRef.current,
                    latestSample,
                    'manual'
                  );
                  setLiveCheckpoints((prev) => [...prev, snap]);
                }
              }}
            >
              <Camera size={14} /> Snapshot Now
            </button>
          )}
        </div>

        {baselineCp && compareCp ? (
          <div className="stack-md">
            <div className="grid-2 grid-2-equal" style={{ gap: 14 }}>
              <div>
                <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <span style={{ fontWeight: 700, fontSize: 13 }}>
                    Baseline Checkpoint ({baselineCp.label})
                  </span>
                  <span className="badge badge-optimal mono">Fresh Reference</span>
                </div>
                <CheckpointVisual checkpoint={baselineCp} />
              </div>

              <div>
                <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <span style={{ fontWeight: 700, fontSize: 13 }}>
                    Comparison Checkpoint ({compareCp.label})
                  </span>
                  <span
                    className={`badge mono ${
                      compareCp.torsoAngleDeg - baselineCp.torsoAngleDeg <= 2
                        ? 'badge-optimal'
                        : compareCp.torsoAngleDeg - baselineCp.torsoAngleDeg <= 5
                          ? 'badge-warn'
                          : 'badge-danger'
                    }`}
                  >
                    Torso {compareCp.torsoAngleDeg - baselineCp.torsoAngleDeg >= 0 ? '+' : ''}
                    {(compareCp.torsoAngleDeg - baselineCp.torsoAngleDeg).toFixed(1)}° · Head{' '}
                    {compareCp.headElevationOffsetMm - baselineCp.headElevationOffsetMm >= 0
                      ? '+'
                      : ''}
                    {compareCp.headElevationOffsetMm - baselineCp.headElevationOffsetMm} mm
                  </span>
                </div>
                <CheckpointVisual checkpoint={compareCp} baseline={baselineCp} />
              </div>
            </div>

            {/* Interactive 30-Minute Timeline Filmstrip */}
            <div>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-muted)', marginBottom: 8 }}>
                Click any 30-minute checkpoint to compare against {baselineCp.label}:
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(128px, 1fr))',
                  gap: 8,
                }}
              >
                {checkpoints.map((cp) => {
                  const isCompare = cp.id === compareCp.id;
                  const isBase = cp.id === baselineCp.id;
                  const dotColor =
                    cp.postureState === 'aero_optimal'
                      ? 'var(--status-optimal)'
                      : cp.postureState === 'aero_drifting'
                        ? 'var(--status-warn)'
                        : 'var(--status-danger)';
                  return (
                    <button
                      key={cp.id}
                      type="button"
                      onClick={() => setCompareCpId(cp.id)}
                      onDoubleClick={() => setBaselineCpId(cp.id)}
                      style={{
                        textAlign: 'left',
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: isCompare
                          ? '2px solid var(--accent-primary)'
                          : isBase
                            ? '2px solid var(--status-optimal)'
                            : '1px solid var(--border-subtle)',
                        background: isCompare ? 'var(--accent-primary-soft)' : 'var(--bg-subtle)',
                        cursor: 'pointer',
                      }}
                    >
                      <div className="row-wrap" style={{ justifyContent: 'space-between', gap: 4 }}>
                        <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>
                          {cp.label}
                        </span>
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: dotColor,
                            display: 'inline-block',
                          }}
                        />
                      </div>
                      <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
                        Torso {cp.torsoAngleDeg}°
                      </div>
                      <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                        {isBase
                          ? 'Baseline'
                          : isCompare
                            ? 'Comparing'
                            : cp.trigger === 'drift_alert'
                              ? 'Auto Sit-Up'
                              : '30m Auto'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 13.5, color: 'var(--ink-muted)' }}>
            Checkpoints appear automatically every 30 minutes during an endurance session.
          </div>
        )}
      </div>

      {/* Hour-by-Hour Fatigue Drift Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Hour-by-Hour Aero Durability Breakdown</h2>
            <p className="card-subtitle">
              Identify the exact hour when cervical or lumbar fatigue triggers sit-ups so you can raise pad stack 5–10 mm or build aero-volume durability.
            </p>
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Segment</th>
                <th>Held in Aero</th>
                <th>Mean Torso Pitch</th>
                <th>Mean Closed Hip</th>
                <th>Sit-Up Bouts</th>
                <th>Coaching Takeaway</th>
              </tr>
            </thead>
            <tbody>
              {activeSession.hourlyBreakdown.map((row) => (
                <tr key={row.hourIndex}>
                  <td style={{ fontWeight: 700 }}>{row.label}</td>
                  <td className="mono">
                    <span
                      className={`badge ${
                        row.inPositionPercent >= 85
                          ? 'badge-optimal'
                          : row.inPositionPercent >= 65
                            ? 'badge-warn'
                            : 'badge-danger'
                      }`}
                    >
                      {row.inPositionPercent}%
                    </span>
                  </td>
                  <td className="mono">{row.meanTorsoDeg}°</td>
                  <td className="mono">{row.meanHipClosedDeg}°</td>
                  <td className="mono">{row.sitUpCount}</td>
                  <td style={{ color: 'var(--ink-secondary)' }}>
                    {row.inPositionPercent >= 85
                      ? 'Strong sustainable aero hold.'
                      : row.inPositionPercent >= 65
                        ? 'Mild late-ride drift — check shoulder shrug & hydration cues.'
                        : 'High sit-up rate — test +5–10 mm pad stack or 60–70% aero volume block.'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showDriveModal && (
        <div className="modal-backdrop">
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="endurance-drive-title">
            <h3 id="endurance-drive-title" style={{ margin: '0 0 8px' }}>
              Save Endurance Telemetry to Google Drive?
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              <strong>Action:</strong> Upload 1 JSON endurance report (
              <strong>{activeSession.title}</strong>, {telemetryKb} KB) to your Google Drive.
            </p>
            {!isDriveExportConfigured() && (
              <div className="alert alert-warn" style={{ marginBottom: 14, fontSize: 12.5 }}>
                <div>
                  Set <code>VITE_GOOGLE_CLIENT_ID</code> in <code>.env</code> for direct Drive export, or
                  use <strong>Export CSV</strong> to save locally right now.
                </div>
              </div>
            )}
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setShowDriveModal(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={handleConfirmDriveUpload}>
                Confirm Upload
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
