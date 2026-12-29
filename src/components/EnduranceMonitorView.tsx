import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  Camera,
  CloudUpload,
  Columns2,
  Download,
  Layers,
  Moon,
  Play,
  Square,
  Sun,
  Timer,
  Zap,
} from 'lucide-react';
import { computeJointAngles } from '../engine/kinematics';
import { chartSamples, summarizeEnduranceSamples } from '../engine/endurance';
import {
  buildDemoIronmanEnduranceSession,
  DEMO_RIDE_BIKE,
  simulateEnduranceSample,
} from '../demo/endurance';
import type {
  BikeConfig,
  EnduranceCheckpointSnapshot,
  EnduranceSessionSummary,
  EnduranceTelemetrySample,
} from '../engine/types';
import { getPoseLandmarker, mapMediaPipeToSagittalLandmarks } from '../services/poseEstimator';
import { acquireWakeLock, releaseWakeLock } from '../services/wakeLock';
import {
  downloadBlobLocally,
  loadMonitorDraft,
  writeMonitorDraft,
  type MonitorDraft,
} from '../services/storage';
import { isDriveExportConfigured, uploadFileToGoogleDrive } from '../services/googleDrive';
import { CheckpointVisual } from './CheckpointVisual';
import { Modal } from './Modal';

interface EnduranceMonitorViewProps {
  bike: BikeConfig;
  sessions: EnduranceSessionSummary[];
  onSaveEnduranceSession: (session: EnduranceSessionSummary) => Promise<void>;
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
  const [selectedSessionId, setSelectedSessionId] = useState(sessions[0]?.id);
  const [demoRide, setDemoRide] = useState<EnduranceSessionSummary | null>(null);
  const [startedAtIso, setStartedAtIso] = useState('');
  const [targetMinutes, setTargetMinutes] = useState<number>(360);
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

  const [facing, setFacing] = useState<'left' | 'right'>('right');
  const [draft, setDraft] = useState<MonitorDraft>();
  const [busy, setBusy] = useState(true);
  const pending = useRef<MonitorDraft | undefined>(undefined);
  const runRef = useRef(0);

  const batch = mode === 'camera_live' ? Math.ceil(liveSamples.length / 10) : liveSamples.length;
  const aggregate = useMemo((): EnduranceSessionSummary | undefined => {
    if (mode === 'idle') {
      return demoRide ?? sessions.find((s) => s.id === selectedSessionId) ?? sessions[0];
    }
    if (!liveSamples.length) return undefined;
    const isDemo = mode === 'sim_live';
    return summarizeEnduranceSamples({
      id: isDemo ? 'demo_simulator' : 'live_in_progress',
      title: isDemo ? `Demo · ${targetMinutes} min aero test` : `${bike.name} Long Ride`,
      ...(isDemo ? DEMO_RIDE_BIKE : { bikeId: bike.id, discipline: bike.discipline }),
      startedAtIso,
      targetDurationMinutes: targetMinutes,
      checkpoints: isDemo ? undefined : liveCheckpoints,
      samples: liveSamples,
      notes: isDemo ? 'Simulated ride' : 'Telemetry with 30-minute checkpoints.',
      isDemo,
    });
  }, [
    mode,
    demoRide,
    batch,
    liveCheckpoints,
    sessions,
    selectedSessionId,
    targetMinutes,
    bike,
    startedAtIso,
  ]);

  const activeSession =
    mode === 'camera_live' && aggregate
      ? {
          ...aggregate,
          samples: liveSamples,
          actualDurationSec: liveSamples[liveSamples.length - 1].elapsedSec,
        }
      : aggregate;

  const latestSample = activeSession?.samples[activeSession.samples.length - 1];
  const checkpoints = activeSession?.checkpoints || [];
  const baselineCp = checkpoints.find((c) => c.id === baselineCpId) || checkpoints[0] || null;
  const compareCp =
    checkpoints.find((c) => c.id === compareCpId) ||
    checkpoints.find((c) => c.trigger === 'drift_alert') ||
    checkpoints[Math.max(0, checkpoints.length - 2)] ||
    checkpoints[checkpoints.length - 1] ||
    null;

  const releaseMonitor = () => {
    runRef.current++;
    if (timerRef.current !== null) clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void releaseWakeLock();
  };

  const storageFailure = () =>
    setLiveStatusMsg('Could not save ride data. Check available browser storage.');
  const flush = () => {
    if (pending.current) void writeMonitorDraft(pending.current).catch(storageFailure);
  };

  useEffect(() => {
    let mounted = true;
    loadMonitorDraft()
      .then((saved) => {
        if (!mounted) return;
        setDraft(saved);
        if (saved) setFacing(saved.facing);
      })
      .catch(storageFailure)
      .finally(() => {
        if (mounted) setBusy(false);
      });
    const hide = () => {
      if (document.hidden) flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hide);
    return () => {
      mounted = false;
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hide);
      flush();
      releaseMonitor();
    };
  }, []);

  useEffect(() => {
    if (mode !== 'camera_live' || !activeSession) return;
    const count = activeSession.samples.length;
    const newPhoto = pending.current?.session.checkpoints.length !== liveCheckpoints.length;
    pending.current = { session: activeSession, facing };
    if (count === 1 || count % 15 === 0 || newPhoto) flush();
  }, [mode, liveSamples, liveCheckpoints]);

  const finish = async (ride: MonitorDraft) => {
    setBusy(true);
    const saved = summarizeEnduranceSamples({
      ...ride.session,
      id: `endurance_${Date.now()}`,
      title: `${ride.session.title} (${new Date(ride.session.startedAtIso).toLocaleDateString()})`,
    });
    try {
      await onSaveEnduranceSession(saved);
      setDraft(undefined);
      setSelectedSessionId(saved.id);
      setDemoRide(null);
      setLiveStatusMsg(null);
    } catch {
      setDraft(ride);
      storageFailure();
    } finally {
      setBusy(false);
    }
  };

  const stopLiveMonitor = () => {
    releaseMonitor();
    setWakeLockActive(false);
    setMode('idle');
    setLiveStatusMsg(null);
    if (mode === 'sim_live') {
      setDemoRide(activeSession ?? null);
    } else if (pending.current) {
      const ride = pending.current;
      pending.current = undefined;
      if (ride.session.samples.length >= 2) void finish(ride);
      else {
        setDraft(ride);
        setLiveStatusMsg('Ride paused. Resume to collect at least two readings.');
      }
    }
  };

  const beginMonitor = (nextMode: 'camera_live' | 'sim_live') => {
    setMode(nextMode);
    setDemoRide(null);
    setStartedAtIso(new Date().toISOString());
    setLiveSamples([]);
    setLiveCheckpoints([]);
    setBaselineCpId(null);
    setCompareCpId(null);
    setDriveFeedback(null);
    lastCheckpointSecRef.current = 0;
    return ++runRef.current;
  };

  const startAcceleratedSimulator = () => {
    beginMonitor('sim_live');
    setLiveStatusMsg(null);
    let simMin = 0;
    timerRef.current = window.setInterval(() => {
      simMin += 3;
      const sample = simulateEnduranceSample(simMin, targetMinutes);
      setLiveSamples((prev) => [...prev, sample]);
      if (simMin >= targetMinutes) {
        if (timerRef.current !== null) clearInterval(timerRef.current);
        timerRef.current = null;
        setLiveStatusMsg('Simulation complete. Stop the demo to review the results.');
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

  const startRealCameraTelemetry = async () => {
    const previous = draft?.session;
    const run = beginMonitor('camera_live');
    if (previous) {
      setTargetMinutes(previous.targetDurationMinutes);
      setLiveSamples(previous.samples);
      setLiveCheckpoints(previous.checkpoints);
      setStartedAtIso(previous.startedAtIso);
      lastCheckpointSecRef.current = Math.floor(previous.actualDurationSec / 1800) * 1800;
    }
    setLiveStatusMsg('Starting camera…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 640 },
          height: { ideal: 360 },
          frameRate: { ideal: 15 },
        },
        audio: false,
      });
      if (run !== runRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      if (run !== runRef.current) return;
      const landmarker = await getPoseLandmarker();
      if (run !== runRef.current) return;
      const locked = await acquireWakeLock();
      if (run !== runRef.current) return;
      setWakeLockActive(locked);
      setLiveStatusMsg(
        'Live monitoring active — checking posture once per second and saving a lightweight photo every 30 minutes (no video recorded).'
      );

      const startMs = Date.now();
      if (!previous) setStartedAtIso(new Date(startMs).toISOString());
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
          facing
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

        const elapsedSec =
          (previous?.actualDurationSec ?? 0) + Math.floor((Date.now() - startMs) / 1000);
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

        if (elapsedSec - lastCheckpointSecRef.current >= 1800) {
          lastCheckpointSecRef.current = elapsedSec;
          const snap = captureCameraCheckpointJpeg(video, sample, 'scheduled_30m');
          setLiveCheckpoints((prev) => [...prev, snap]);
        }
      }, 1000);
    } catch (err) {
      if (run !== runRef.current) return;
      pending.current = undefined;
      releaseMonitor();
      setMode('idle');
      setLiveStatusMsg(
        err instanceof Error
          ? `Camera unavailable (${err.message}). Try the 6-hour demo ride to explore posture drift analytics.`
          : 'Camera unavailable.'
      );
    }
  };

  const buildCsvBlob = (session: EnduranceSessionSummary) => {
    const header =
      'elapsed_sec,torso_deg,hip_closed_deg,elbow_deg,forearm_pitch_deg,posture_state';
    const rows = session.samples.map(
      (s) =>
        `${s.elapsedSec},${s.torsoAngleDeg},${s.hipClosedDeg},${s.elbowAngleDeg},${s.forearmPitchDeg},${s.postureState}`
    );
    return new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
  };

  const handleConfirmDriveUpload = async () => {
    setShowDriveModal(false);
    if (!activeSession || activeSession.isDemo) return;
    setDriveFeedback(null);
    try {
      const blob = new Blob([JSON.stringify(activeSession, null, 2)], {
        type: 'application/json',
      });
      const res = await uploadFileToGoogleDrive({
        blob,
        filename: `velofit-endurance-${activeSession.id}.json`,
        mimeType: 'application/json',
        description: `Endurance aero telemetry report (${activeSession.inPositionPercent}% in aero)`,
      });
      setDriveFeedback(`Telemetry saved to Google Drive: ${res.webViewLink}`);
    } catch (err) {
      setDriveFeedback(err instanceof Error ? err.message : 'Google Drive upload failed.');
    }
  };

  const chart = useMemo(() => chartSamples(activeSession?.samples ?? []), [activeSession?.samples]);
  const telemetryKb = Math.max(
    1,
    Math.round(
      (((JSON.stringify(latestSample ?? {}).length + 1) * (activeSession?.samples.length ?? 0)) /
        1024) *
        10
    ) / 10
  );

  const toggleSampleDemo = () => {
    setDemoRide(demoRide ? null : buildDemoIronmanEnduranceSession());
    setBaselineCpId(null);
    setCompareCpId(null);
    setDriveFeedback(null);
    setLiveStatusMsg(null);
  };

  const controls = (
    <>
      <div className="page-header">
        <div>
          <h1>Long Ride Monitor</h1>
          <p>
            Track how well you hold your aero position over 1–6 hours on the trainer using
            lightweight posture readings and 30-minute snapshots (zero video storage).
          </p>
        </div>
        <div className="row-wrap">
          {mode === 'idle' ? (
            <>
              <button type="button" className="btn" onClick={toggleSampleDemo}>
                <Layers size={15} /> {demoRide ? 'Exit demo' : 'View 6h demo'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={startRealCameraTelemetry}
                disabled={
                  busy ||
                  (!!draft &&
                    (draft.session.bikeId !== bike.id || draft.session.discipline !== bike.discipline))
                }
              >
                <Timer size={15} /> {draft ? 'Resume ride' : 'Start live monitor'}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-danger" onClick={stopLiveMonitor}>
              <Square size={15} /> {mode === 'sim_live' ? 'Stop demo' : 'Stop & save ride'}
            </button>
          )}
        </div>
      </div>

      {/* Paused draft recovery bar */}
      {mode === 'idle' && draft && (
        <div className="alert alert-warn review-alert">
          <div>
            <strong>Paused ride:</strong> {draft.session.title} ·{' '}
            {formatDuration(draft.session.actualDurationSec)}
            {(draft.session.bikeId !== bike.id || draft.session.discipline !== bike.discipline) &&
              ' — Switch back to the original bike in Fit Studio or Garage to resume.'}
          </div>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy || draft.session.samples.length < 2}
              onClick={() => void finish(draft)}
            >
              Save readings
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm('Discard the paused ride and all its checkpoints?')) return;
                setBusy(true);
                try {
                  await writeMonitorDraft();
                  setDraft(undefined);
                } catch {
                  storageFailure();
                } finally {
                  setBusy(false);
                }
              }}
            >
              Discard
            </button>
          </div>
        </div>
      )}

      <video ref={videoRef} playsInline muted style={{ display: 'none' }} />

      {/* Compact Session Controls */}
      <div className="card">
        <div className="grid-3">
          <div className="field-group">
            <label className="field-label" htmlFor="endurance-race-preset">
              <span>Ride duration goal</span>
            </label>
            <select
              id="endurance-race-preset"
              className="select"
              value={targetMinutes}
              onChange={(e) => setTargetMinutes(Number(e.target.value))}
              disabled={mode !== 'idle'}
            >
              <option value={60}>40 km Time Trial (1h)</option>
              <option value={180}>Half Ironman 70.3 (3h)</option>
              <option value={360}>Full Ironman 140.6 (6h)</option>
            </select>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="endurance-session-picker">
              <span>Saved rides</span>
            </label>
            <select
              id="endurance-session-picker"
              className="select"
              value={selectedSessionId ?? ''}
              onChange={(e) => {
                setDemoRide(null);
                setSelectedSessionId(e.target.value);
                setBaselineCpId(null);
                setCompareCpId(null);
                setDriveFeedback(null);
              }}
              disabled={mode !== 'idle' || !sessions.length || !!demoRide}
            >
              {!sessions.length && <option value="">No saved rides yet</option>}
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.inPositionPercent}% in aero)
                </option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="endurance-facing">
              <span>Camera orientation</span>
            </label>
            <select
              id="endurance-facing"
              className="select"
              value={facing}
              onChange={(e) => setFacing(e.target.value as typeof facing)}
              disabled={mode !== 'idle'}
            >
              <option value="right">Rider faces right →</option>
              <option value="left">← Rider faces left</option>
            </select>
          </div>
        </div>

        <div
          className="row-wrap"
          style={{
            justifyContent: 'space-between',
            marginTop: 12,
            paddingTop: 12,
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <div className="row-wrap" style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
            <BatteryCharging size={14} />
            <span>
              {wakeLockActive
                ? 'Screen Wake Lock active'
                : 'Screen stays awake automatically while monitoring'}
            </span>
            {activeSession && (
              <span className="badge badge-neutral mono">{telemetryKb} KB footprint</span>
            )}
          </div>
          <div className="row-wrap">
            {mode === 'idle' && (
              <button type="button" className="btn btn-sm" onClick={startAcceleratedSimulator}>
                <Play size={13} /> Run fast-forward demo
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setBatterySaverHud((v) => !v)}
            >
              {batterySaverHud ? <Sun size={14} /> : <Moon size={14} />}
              {batterySaverHud ? 'Standard view' : 'OLED dark HUD'}
            </button>
          </div>
        </div>

        {liveStatusMsg && (
          <div className="alert alert-info" style={{ marginTop: 12 }}>
            <Activity size={16} style={{ flexShrink: 0 }} />
            <div>{liveStatusMsg}</div>
          </div>
        )}
      </div>
    </>
  );

  if (!activeSession) {
    return (
      <div className="stack-md">
        {controls}
        <div className="card ride-empty" role="status">
          <Activity size={32} />
          <h2>
            {draft
              ? 'Ride paused'
              : mode === 'idle'
                ? `Ready to monitor ${bike.name}`
                : 'Looking for rider…'}
          </h2>
          <p style={{ maxWidth: 460, margin: '0 auto 16px' }}>
            {mode === 'idle'
              ? draft
                ? 'Resume your live ride or save the readings collected so far.'
                : 'Best for indoor trainer sessions on a TT or triathlon bike. Start live monitoring or open the 6-hour demo to see how fatigue drift is tracked.'
              : 'Waiting for the first tracked posture sample…'}
          </p>
          {mode === 'idle' && !draft && (
            <button type="button" className="btn" onClick={toggleSampleDemo}>
              <Layers size={15} /> Explore 6-hour demo ride
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="stack-md">
      {controls}
      {activeSession.isDemo && (
        <div className="alert alert-info" role="status">
          <div>
            <strong>Demo ride:</strong> {activeSession.title}. Temporary example — stays separate
            from your saved rides.
          </div>
        </div>
      )}

      {batterySaverHud ? (
        <div className="oled-hud">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 18,
            }}
          >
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
              <div className="kpi-label">Elapsed</div>
              <div className="kpi-value mono">{formatDuration(activeSession.actualDurationSec)}</div>
            </div>
            <div>
              <div className="kpi-label">Time in Aero</div>
              <div className="kpi-value mono" style={{ color: '#34d399' }}>
                {activeSession.inPositionPercent}%
              </div>
            </div>
            <div>
              <div className="kpi-label">Live Torso</div>
              <div className="kpi-value mono">
                {latestSample ? `${latestSample.torsoAngleDeg}°` : '—'}
              </div>
            </div>
            <div>
              <div className="kpi-label">Sit-Ups</div>
              <div className="kpi-value mono" style={{ color: '#fbbf24' }}>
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
            <div className="kpi-label">Posture Drift</div>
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
            <div className="kpi-meta">Adds significant wind drag</div>
          </div>
          <div className="card">
            <div className="kpi-label">Avg Aero Cost</div>
            <div className="kpi-value mono">
              <Zap size={18} style={{ verticalAlign: 'middle', marginRight: 4 }} />+
              {activeSession.estimatedAeroPenaltyWattsAvg} W
            </div>
            <div className="kpi-meta">Estimated drag penalty vs held aero</div>
          </div>
        </div>
      )}

      {/* Posture Timeline & Torso Drift Chart */}
      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 className="card-title">Aero Hold &amp; Torso Drift Timeline</h2>
            <p className="card-subtitle">
              Green = target window · Amber = gradual drift · Red = sitting up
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
              disabled={activeSession.isDemo}
              onClick={() => setShowDriveModal(true)}
            >
              <CloudUpload size={14} /> Save to Drive
            </button>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            height: 22,
            borderRadius: 6,
            overflow: 'hidden',
            background: 'var(--bg-subtle)',
            marginBottom: 12,
          }}
          aria-label="Timeline of aero posture state across ride duration"
        >
          {chart.map((s, idx) => {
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

        {(() => {
          const isTT = activeSession.discipline === 'ttt';
          const bandMin = isTT ? 10 : 32;
          const bandMax = isTT ? 20 : 46;
          const axisMin = isTT ? 0 : 20;
          const axisMax = isTT ? 45 : 65;
          const ticks = isTT ? [10, 20, 30, 40] : [25, 35, 45, 55];
          const toY = (deg: number) =>
            154 - ((Math.max(axisMin, Math.min(axisMax, deg)) - axisMin) / (axisMax - axisMin)) * 138;
          const totalSec = activeSession.actualDurationSec || 1;
          const xTicks = [0, 0.25, 0.5, 0.75, 1];

          return (
            <>
              <div
                className="row-wrap"
                style={{ justifyContent: 'space-between', marginBottom: 8, fontSize: 12 }}
              >
                <span style={{ color: 'var(--ink-secondary)' }}>Torso angle over ride duration</span>
                <span className="badge badge-optimal mono">
                  Target band: {bandMin}°–{bandMax}°
                </span>
              </div>
              <svg
                viewBox="0 0 800 186"
                style={{
                  width: '100%',
                  height: 'auto',
                  display: 'block',
                  background: 'var(--md-sys-color-surface-container-low)',
                  borderRadius: 10,
                  border: '1px solid var(--md-sys-color-outline-variant)',
                }}
                role="img"
                aria-label="Torso angle drift over ride duration"
              >
                <rect
                  x="44"
                  y={toY(bandMax)}
                  width="740"
                  height={Math.max(4, toY(bandMin) - toY(bandMax))}
                  fill="rgba(0, 107, 84, 0.14)"
                />

                {ticks.map((deg) => {
                  const y = toY(deg);
                  return (
                    <g key={deg}>
                      <line
                        x1="44"
                        y1={y}
                        x2="784"
                        y2={y}
                        stroke="#c4c6d0"
                        strokeOpacity="0.55"
                        strokeWidth="1"
                      />
                      <text
                        x="8"
                        y={y + 4}
                        fontSize="11"
                        fill="#44474f"
                        fontFamily="Inter, system-ui, sans-serif"
                      >
                        {deg}°
                      </text>
                    </g>
                  );
                })}

                {xTicks.map((frac) => {
                  const x = 44 + frac * 740;
                  const anchor = frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle';
                  return (
                    <text
                      key={frac}
                      x={x}
                      y="176"
                      textAnchor={anchor}
                      fontSize="11"
                      fill="#44474f"
                      fontFamily="Inter, system-ui, sans-serif"
                    >
                      {formatShortLabel(Math.round(totalSec * frac))}
                    </text>
                  );
                })}

                {activeSession.samples.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#191b23"
                    strokeWidth="2.2"
                    points={chart
                      .map((s, i) => {
                        const x = 44 + (i / Math.max(1, chart.length - 1)) * 740;
                        const y = toY(s.torsoAngleDeg);
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ')}
                  />
                )}
              </svg>
            </>
          );
        })()}

        {driveFeedback && (
          <div className="alert alert-info" style={{ marginTop: 12 }}>
            <div>{driveFeedback}</div>
          </div>
        )}
      </div>

      {/* 30-Minute Still-Frame Checkpoints */}
      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 className="card-title">
              <Columns2 size={16} /> 30-Minute Posture Checkpoints
            </h2>
            <p className="card-subtitle">
              Compare your fresh start against late-ride fatigue —{' '}
              <span className="mono">
                {checkpoints.length} snapshots (~
                {(checkpoints.reduce((s, c) => s + c.estimatedBytes, 0) / 1024).toFixed(0)} KB total)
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
              <Camera size={14} /> Snapshot now
            </button>
          )}
        </div>

        {baselineCp && compareCp ? (
          <div className="stack-md">
            <div className="grid-2 grid-2-equal" style={{ gap: 14 }}>
              <div>
                <div
                  className="row-wrap"
                  style={{ justifyContent: 'space-between', marginBottom: 6 }}
                >
                  <span style={{ fontWeight: 700, fontSize: 13 }}>
                    Baseline ({baselineCp.label})
                  </span>
                  <span className="badge badge-optimal mono">Fresh start</span>
                </div>
                <CheckpointVisual checkpoint={baselineCp} />
              </div>

              <div>
                <div
                  className="row-wrap"
                  style={{ justifyContent: 'space-between', marginBottom: 6 }}
                >
                  <span style={{ fontWeight: 700, fontSize: 13 }}>
                    Comparison ({compareCp.label})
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

            <div className="grid-2 grid-2-equal" style={{ gap: 10 }}>
              <label className="field-group">
                <span className="field-label">Baseline checkpoint</span>
                <select
                  className="select"
                  value={baselineCp.id}
                  onChange={(e) => setBaselineCpId(e.target.value)}
                >
                  {checkpoints.map((cp) => (
                    <option key={cp.id} value={cp.id}>
                      {cp.label} — Torso {cp.torsoAngleDeg}°
                    </option>
                  ))}
                </select>
              </label>

              <label className="field-group">
                <span className="field-label">Comparison checkpoint</span>
                <select
                  className="select"
                  value={compareCp.id}
                  onChange={(e) => setCompareCpId(e.target.value)}
                >
                  {checkpoints.map((cp) => (
                    <option key={cp.id} value={cp.id}>
                      {cp.label} — Torso {cp.torsoAngleDeg}°
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--ink-muted)',
                  marginBottom: 8,
                }}
              >
                Or tap any checkpoint card below to compare against {baselineCp.label}:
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
                      <div
                        className="mono"
                        style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 3 }}
                      >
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
            Checkpoints appear automatically every 30 minutes during a live session.
          </div>
        )}
      </div>

      {/* Hour-by-Hour Table (Desktop) & Cards (Mobile) */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Hour-by-Hour Durability</h2>
            <p className="card-subtitle">
              Spot when fatigue triggers sit-ups so you know whether to raise pad stack 5–10 mm or
              build aero time.
            </p>
          </div>
        </div>
        <div className="durability-table-desktop" style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Segment</th>
                <th>Held in Aero</th>
                <th>Mean Torso</th>
                <th>Mean Closed Hip</th>
                <th>Sit-Ups</th>
                <th>Takeaway</th>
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
                        ? 'Mild late-ride drift — check shoulder shrug & hydration.'
                        : 'High sit-up rate — test +5–10 mm pad stack or build aero endurance.'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="durability-cards-mobile">
          {activeSession.hourlyBreakdown.map((row) => (
            <div key={row.hourIndex} className="durability-card">
              <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                <strong style={{ fontSize: 14 }}>{row.label}</strong>
                <span
                  className={`badge mono ${
                    row.inPositionPercent >= 85
                      ? 'badge-optimal'
                      : row.inPositionPercent >= 65
                        ? 'badge-warn'
                        : 'badge-danger'
                  }`}
                >
                  {row.inPositionPercent}% in aero
                </span>
              </div>
              <div className="durability-card-metrics mono">
                <div>
                  <span>Mean Torso</span>
                  <strong>{row.meanTorsoDeg}°</strong>
                </div>
                <div>
                  <span>Closed Hip</span>
                  <strong>{row.meanHipClosedDeg}°</strong>
                </div>
                <div>
                  <span>Sit-Ups</span>
                  <strong>{row.sitUpCount}</strong>
                </div>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                {row.inPositionPercent >= 85
                  ? 'Strong sustainable aero hold.'
                  : row.inPositionPercent >= 65
                    ? 'Mild late-ride drift — check shoulder shrug & hydration.'
                    : 'High sit-up rate — test +5–10 mm pad stack or build aero endurance.'}
              </div>
            </div>
          ))}
        </div>
      </div>

      <Modal
        open={showDriveModal && !activeSession.isDemo}
        onClose={() => setShowDriveModal(false)}
        ariaLabelledBy="endurance-drive-title"
      >
        <h3 id="endurance-drive-title" style={{ margin: '0 0 8px' }}>
          Save Long Ride Telemetry to Google Drive?
        </h3>
        <p style={{ margin: '0 0 12px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
          <strong>Action:</strong> Upload 1 JSON endurance report (
          <strong>{activeSession.title}</strong>, {telemetryKb} KB) to your Google Drive.
        </p>
        {!isDriveExportConfigured() && (
          <div className="alert alert-warn" style={{ marginBottom: 14, fontSize: 12.5 }}>
            <div>
              Set <code>VITE_GOOGLE_CLIENT_ID</code> in <code>.env</code> for direct Drive export,
              or use <strong>Export CSV</strong> to save locally right now.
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
      </Modal>
    </div>
  );
};
