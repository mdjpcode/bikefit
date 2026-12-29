import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  CloudUpload,
  Download,
  Film,
  Square,
  Upload,
  AlertTriangle,
  FlipHorizontal,
} from 'lucide-react';
import { computeJointAngles } from '../engine/kinematics';
import { analyzeCapture } from '../engine/signalProcessing';
import type { BikeConfig, DynamicKinematicsSummary, PoseFrame } from '../engine/types';
import {
  getPoseLandmarker,
  mapMediaPipeToSagittalLandmarks,
  type PoseFacingDirection,
} from '../services/poseEstimator';
import { downloadBlobLocally } from '../services/storage';
import { isDriveExportConfigured, uploadFileToGoogleDrive } from '../services/googleDrive';
import { ColabGpuPanel } from './ColabGpuPanel';

interface CameraCaptureViewProps {
  bike: BikeConfig;
  onCaptureAnalyzed: (params: {
    frames: PoseFrame[];
    summary: DynamicKinematicsSummary;
    videoBlob: Blob | null;
    durationSec: number;
    title: string;
  }) => void;
}

export const CameraCaptureView: React.FC<CameraCaptureViewProps> = ({
  bike,
  onCaptureAnalyzed,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const importRef = useRef(0);
  const framesRef = useRef<PoseFrame[]>([]);
  const rafRef = useRef<number>(0);

  const [cameraActive, setCameraActive] = useState(false);
  const [poseStatus, setPoseStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [poseError, setPoseError] = useState<string | null>(null);
  const [facing, setFacing] = useState<PoseFacingDirection>('right');
  const [isRecording, setIsRecording] = useState(false);
  const [recordMode, setRecordMode] = useState<'fit_15s' | 'short_ride'>('fit_15s');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [liveKneeDeg, setLiveKneeDeg] = useState<number | null>(null);
  const [liveTorsoDeg, setLiveTorsoDeg] = useState<number | null>(null);
  const [capturedFrameCount, setCapturedFrameCount] = useState(0);
  const [showDriveModal, setShowDriveModal] = useState(false);
  const [driveStatus, setDriveStatus] = useState<string | null>(null);
  const [driveUploading, setDriveUploading] = useState(false);

  const stopEverything = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setIsRecording(false);
  };

  useEffect(() => () => {
    importRef.current++;
    stopEverything();
  }, []);

  useEffect(() => () => {
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
  }, [recordedUrl]);

  const startCamera = async () => {
    setPoseError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 60, min: 30 },
        },
        audio: false,
      });
      if (!videoRef.current || streamRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      if (streamRef.current !== stream) return;
      setCameraActive(true);

      setPoseStatus('loading');
      try {
        await getPoseLandmarker();
        setPoseStatus('ready');
      } catch (err) {
        setPoseStatus('error');
        setPoseError(
          err instanceof Error
            ? `Pose model could not load (${err.message}). Camera video recording still works locally.`
            : 'Pose model unavailable offline. Video recording still works locally.'
        );
      }
    } catch (err) {
      stopEverything();
      setPoseError(
        err instanceof Error
          ? `Camera access failed: ${err.message}. You can upload a pre-recorded video below or use the Interactive Demo Lab.`
          : 'Camera unavailable on this device.'
      );
    }
  };

  // Live Pose Overlay Loop when camera is active
  useEffect(() => {
    if (!cameraActive) return;
    let active = true;

    const loop = async () => {
      if (!active) return;
      const video = videoRef.current;
      const canvas = overlayRef.current;
      if (video && canvas && video.readyState >= 2) {
        if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
          canvas.width = video.videoWidth || 1280;
          canvas.height = video.videoHeight || 720;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          // Subtle horizontal level reference line
          ctx.strokeStyle = 'rgba(255,255,255,0.22)';
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.moveTo(0, canvas.height * 0.65);
          ctx.lineTo(canvas.width, canvas.height * 0.65);
          ctx.stroke();
          ctx.setLineDash([]);

          if (poseStatus === 'ready') {
            try {
              const landmarker = await getPoseLandmarker();
              const res = landmarker.detectForVideo(video, performance.now());
              const firstPose = res.landmarks?.[0];
              if (firstPose) {
                const mapped = mapMediaPipeToSagittalLandmarks(
                  firstPose,
                  canvas.width,
                  canvas.height,
                  facing
                );
                if (mapped) {
                  const ang = computeJointAngles(mapped);
                  setLiveKneeDeg(Math.round(ang.kneeFlexionDeg));
                  setLiveTorsoDeg(Math.round(ang.torsoAngleDeg));
                  if (isRecording) {
                    framesRef.current.push({
                      timestampMs: performance.now(),
                      landmarks: mapped,
                    });
                    setCapturedFrameCount(framesRef.current.length);
                  }
                  // Draw skeleton overlay on video
                  const toPx = (pt: { x: number; y: number }) => ({
                    x: facing === 'right' ? pt.x : canvas.width - pt.x,
                    y: canvas.height - pt.y,
                  });
                  const pts = {
                    hip: toPx(mapped.hip),
                    knee: toPx(mapped.knee),
                    ankle: toPx(mapped.ankle),
                    toe: toPx(mapped.toe),
                    shoulder: toPx(mapped.shoulder),
                    elbow: toPx(mapped.elbow),
                    wrist: toPx(mapped.wrist),
                  };
                  ctx.strokeStyle = '#34d399';
                  ctx.lineWidth = 4;
                  ctx.beginPath();
                  ctx.moveTo(pts.hip.x, pts.hip.y);
                  ctx.lineTo(pts.knee.x, pts.knee.y);
                  ctx.lineTo(pts.ankle.x, pts.ankle.y);
                  ctx.lineTo(pts.toe.x, pts.toe.y);
                  ctx.stroke();

                  ctx.strokeStyle = '#f59e0b';
                  ctx.beginPath();
                  ctx.moveTo(pts.hip.x, pts.hip.y);
                  ctx.lineTo(pts.shoulder.x, pts.shoulder.y);
                  ctx.lineTo(pts.elbow.x, pts.elbow.y);
                  ctx.lineTo(pts.wrist.x, pts.wrist.y);
                  ctx.stroke();
                }
              }
            } catch {
              // skip frame on transient inference error
            }
          }
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      active = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, [cameraActive, poseStatus, facing, isRecording]);

  // Recording timer & 15s auto-stop in fit_15s mode
  useEffect(() => {
    if (!isRecording) return;
    const start = Date.now();
    const id = window.setInterval(() => {
      const sec = Math.floor((Date.now() - start) / 1000);
      setElapsedSec(sec);
      if (recordMode === 'fit_15s' && sec >= 15) {
        stopRecording();
      }
    }, 250);
    return () => clearInterval(id);
  }, [isRecording, recordMode]);

  const startRecording = () => {
    if (!streamRef.current) return;
    framesRef.current = [];
    const chunks: Blob[] = [];
    const started = performance.now();
    setPoseError(null);
    setCapturedFrameCount(0);
    setElapsedSec(0);
    setDriveStatus(null);

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : '';

    const recorder = mimeType
      ? new MediaRecorder(streamRef.current, { mimeType, videoBitsPerSecond: 4_500_000 })
      : new MediaRecorder(streamRef.current);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = () => {
      if (recorder !== recorderRef.current || !videoRef.current) return;
      const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'video/webm' });
      setRecordedBlob(blob);
      setRecordedUrl(URL.createObjectURL(blob));

      if (framesRef.current.length < 15) {
        setPoseError('Too few tracked frames for a fit. You can still replay or download the clip.');
        return;
      }
      try {
        onCaptureAnalyzed({
          ...analyzeCapture(framesRef.current, bike.crankLengthMm),
          videoBlob: blob,
          durationSec: Math.max(1, Math.round((performance.now() - started) / 1000)),
          title: `${bike.name} — Live Capture (${new Date().toLocaleDateString()})`,
        });
      } catch (err) {
        setPoseError(err instanceof Error ? err.message : 'Could not analyze this recording.');
      }
    };

    recorderRef.current = recorder;
    recorder.start(500);
    setIsRecording(true);
  };

  const stopRecording = () => {
    setIsRecording(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleVideoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPoseError(null);
    stopEverything();
    const request = ++importRef.current;
    setRecordedBlob(file);
    const url = URL.createObjectURL(file);
    setRecordedUrl(url);

    // Sample frames from uploaded video using an offscreen video element
    try {
      setPoseStatus('loading');
      const landmarker = await getPoseLandmarker();
      if (request !== importRef.current) return;
      setPoseStatus('ready');

      const offVideo = document.createElement('video');
      offVideo.src = url;
      offVideo.muted = true;
      offVideo.playsInline = true;
      await new Promise<void>((res, rej) => {
        offVideo.onloadedmetadata = () => res();
        offVideo.onerror = () => rej(new Error('Could not decode video file.'));
      });

      const sampleDuration = Math.min(offVideo.duration || 10, 15);
      const stepSec = 1 / 30;
      const collected: PoseFrame[] = [];
      for (let t = 0; t < sampleDuration; t += stepSec) {
        offVideo.currentTime = t;
        await new Promise<void>((res) => {
          offVideo.onseeked = () => res();
        });
        if (request !== importRef.current) return;
        // The cached VIDEO landmarker requires increasing timestamps across clips.
        const res = landmarker.detectForVideo(offVideo, performance.now());
        const firstPose = res.landmarks?.[0];
        if (firstPose) {
          const mapped = mapMediaPipeToSagittalLandmarks(
            firstPose,
            offVideo.videoWidth,
            offVideo.videoHeight,
            facing
          );
          if (mapped) {
            collected.push({ timestampMs: Math.round(t * 1000), landmarks: mapped });
          }
        }
      }

      if (collected.length >= 12) {
        onCaptureAnalyzed({
          ...analyzeCapture(collected, bike.crankLengthMm),
          videoBlob: file,
          durationSec: Math.round(offVideo.duration || sampleDuration),
          title: `${bike.name} — ${file.name}`,
        });
      } else {
        setPoseError(
          'Could not detect enough full-body side-view frames in that clip. Ensure the full rider and bicycle fill the landscape frame.'
        );
      }
    } catch (err) {
      if (request !== importRef.current) return;
      setPoseError(
        err instanceof Error
          ? err.message
          : 'Could not run pose analysis on uploaded clip. Video is still saved for playback.'
      );
    }
  };

  const handleConfirmDriveUpload = async () => {
    if (!recordedBlob) return;
    setShowDriveModal(false);
    setDriveUploading(true);
    setDriveStatus(null);
    try {
      const filename = `velofit-${bike.discipline}-${new Date().toISOString().slice(0, 16).replace(/:/g, '-')}.webm`;
      const result = await uploadFileToGoogleDrive({
        blob: recordedBlob,
        filename,
        mimeType: recordedBlob.type || 'video/webm',
        description: `Bike fit short clip for ${bike.name}`,
      });
      setDriveStatus(`Uploaded to Google Drive: ${result.webViewLink}`);
    } catch (err) {
      setDriveStatus(err instanceof Error ? err.message : 'Google Drive upload failed.');
    } finally {
      setDriveUploading(false);
    }
  };

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1>Camera Capture &amp; Short-Clip Recorder</h1>
          <p>
            Recording for <strong>{bike.name}</strong> with {bike.crankLengthMm} mm cranks.
            Check your measurements in Rider &amp; Garage and Fit Lab before filming or importing a clip.
          </p>
        </div>
        <div className="row-wrap">
          <button
            type="button"
            className="btn"
            onClick={() => setFacing((f) => (f === 'right' ? 'left' : 'right'))}
          >
            <FlipHorizontal size={15} /> Rider Facing: {facing === 'right' ? 'Right →' : '← Left'}
          </button>
          <label className="btn btn-dark" style={{ cursor: 'pointer' }}>
            <Upload size={15} /> Analyze Video File
            <input
              type="file"
              accept="video/*"
              disabled={isRecording}
              onChange={handleVideoFileUpload}
              style={{ display: 'none' }}
            />
          </label>
        </div>
      </div>

      {poseError && (
        <div className="alert alert-warn" role="alert">
          <AlertTriangle size={18} style={{ flexShrink: 0 }} />
          <div>{poseError}</div>
        </div>
      )}

      <div className="grid-2">
        {/* Live Camera Viewfinder */}
        <div className="stack-md">
          <div className="viewfinder-frame">
            <div style={{ position: 'relative', aspectRatio: '16 / 9', background: '#0f1318' }}>
              <video
                ref={videoRef}
                playsInline
                muted
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: cameraActive ? 'block' : 'none' }}
              />
              <canvas
                ref={overlayRef}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  pointerEvents: 'none',
                }}
              />
              {!cameraActive && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 12,
                    color: '#cbd5e1',
                    padding: 24,
                    textAlign: 'center',
                  }}
                >
                  <Camera size={38} />
                  <div style={{ fontWeight: 700, fontSize: 16 }}>
                    Ready for Samsung S21 Rear Camera (1080p / 60 fps)
                  </div>
                  <div style={{ fontSize: 13, maxWidth: 420, color: '#94a3b8' }}>
                    Mount phone on tripod 2.5–4.0 m perpendicular to the indoor trainer, leveled at saddle height.
                  </div>
                  <button type="button" className="btn btn-primary" onClick={startCamera}>
                    <Camera size={15} /> Enable Rear Camera
                  </button>
                </div>
              )}

              {cameraActive && (
                <div
                  style={{
                    position: 'absolute',
                    top: 10,
                    left: 10,
                    display: 'flex',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <span className="badge badge-primary mono">
                    Pose: {poseStatus === 'ready' ? 'Live WebGL' : poseStatus}
                  </span>
                  {liveKneeDeg !== null && (
                    <span className="badge badge-optimal mono">Knee {liveKneeDeg}°</span>
                  )}
                  {liveTorsoDeg !== null && (
                    <span className="badge badge-warn mono">Torso {liveTorsoDeg}°</span>
                  )}
                  {isRecording && (
                    <span className="badge badge-danger mono">
                      REC {elapsedSec}s {recordMode === 'fit_15s' ? '/ 15s' : ''} ({capturedFrameCount} f)
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="viewfinder-toolbar">
              <div className="row-wrap">
                <button
                  type="button"
                  className={`hud-btn ${recordMode === 'fit_15s' ? 'active' : ''}`}
                  onClick={() => setRecordMode('fit_15s')}
                >
                  15s Fit Clip (Auto-Stop)
                </button>
                <button
                  type="button"
                  className={`hud-btn ${recordMode === 'short_ride' ? 'active' : ''}`}
                  onClick={() => setRecordMode('short_ride')}
                >
                  Short Ride Video (Replay)
                </button>
              </div>
              <div className="row-wrap">
                {cameraActive && !isRecording && (
                  <button type="button" className="btn btn-danger btn-sm" onClick={startRecording}>
                    <Film size={14} /> Start Recording
                  </button>
                )}
                {isRecording && (
                  <button type="button" className="btn btn-dark btn-sm" onClick={stopRecording}>
                    <Square size={14} /> Stop &amp; Analyze
                  </button>
                )}
                {cameraActive && (
                  <button type="button" className="hud-btn" onClick={stopEverything}>
                    Close Camera
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Recorded Video Playback & Local / Drive Export */}
          {recordedUrl && recordedBlob && (
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Recorded Clip Replay &amp; Export</h2>
                  <p className="card-subtitle">
                    Size: {(recordedBlob.size / (1024 * 1024)).toFixed(1)} MB · Stored locally in device cache
                  </p>
                </div>
                <div className="row-wrap">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      downloadBlobLocally(
                        recordedBlob,
                        `velofit-${bike.discipline}-${Date.now()}.webm`
                      )
                    }
                  >
                    <Download size={14} /> Save to S21
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={driveUploading}
                    onClick={() => setShowDriveModal(true)}
                  >
                    <CloudUpload size={14} /> {driveUploading ? 'Uploading…' : 'Save to Google Drive'}
                  </button>
                </div>
              </div>
              <video
                src={recordedUrl}
                controls
                playsInline
                style={{ width: '100%', borderRadius: 8, background: '#000' }}
              />
              {driveStatus && (
                <div className="alert alert-info" style={{ marginTop: 10 }}>
                  <div>{driveStatus}</div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Acquisition Optical Rules Checklist */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Optical Accuracy Gate Checklist</h2>
              <p className="card-subtitle">
                Prevents 2D parallax magnification (+4.2% to +8.7%), camera yaw skew, and 30 fps phase miss.
              </p>
            </div>
          </div>

          <div className="stack-sm">
            {[
              {
                title: '1. Level Bike on Indoor Trainer',
                detail:
                  'Place a front-wheel riser block matching rear trainer axle height so torso & saddle angles reference true horizontal.',
              },
              {
                title: '2. Perpendicular Tripod at 2.5–4.0 m',
                detail:
                  'Use the main 1× lens (never ultra-wide), leveled 70–100 cm high. Clips with pedal-circle aspect ratio <0.985 (>10° yaw) are auto-flagged.',
              },
              {
                title: '3. Crank-Length Scale Calibration',
                detail: `Scale calibrates from your ${bike.crankLengthMm} mm crank circle (co-planar with your near leg) rather than wheelbase.`,
              },
              {
                title: '4. ≥60 fps (120 fps Preferred) + Fitted Kit',
                detail:
                  'At 90 rpm, 60 fps halves phase error to 9°/frame. Wear fitted cycling kit (or tucked commuter top) under even front lighting.',
              },
              {
                title: '5. Warm Up 5–10 min at Discipline Workload',
                detail:
                  'Film at 70–85% MAP for TTT, steady tempo for Road, or normal cruising load with actual shoes/pedals for Gravel Commuter.',
              },
            ].map((item) => (
              <div
                key={item.title}
                style={{
                  display: 'flex',
                  gap: 10,
                  padding: '9px 11px',
                  borderRadius: 8,
                  background: 'var(--bg-subtle)',
                }}
              >
                <CheckCircle2 size={17} color="var(--status-optimal)" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{item.title}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    {item.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Free Google Colab ViTPose T4 GPU Pipeline Integration */}
      <ColabGpuPanel
        bike={bike}
        recordedBlob={recordedBlob}
        onColabPoseLoaded={onCaptureAnalyzed}
      />

      {/* Explicit Confirmation Modal before Google Drive upload */}
      {showDriveModal && recordedBlob && (
        <div className="modal-backdrop">
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="drive-modal-title">
            <h3 id="drive-modal-title" style={{ margin: '0 0 8px' }}>
              Upload Video Clip to Google Drive?
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              <strong>Action:</strong> Upload 1 recorded cycling clip (
              {(recordedBlob.size / (1024 * 1024)).toFixed(1)} MB) to your Google Drive using
              app-created file access only.
            </p>
            {!isDriveExportConfigured() && (
              <div className="alert alert-warn" style={{ marginBottom: 14, fontSize: 12.5 }}>
                <div>
                  Set <code>VITE_GOOGLE_CLIENT_ID</code> in <code>.env</code> to enable direct Drive
                  uploads, or click <strong>Save to S21</strong> to download the clip directly onto your phone.
                </div>
              </div>
            )}
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setShowDriveModal(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirmDriveUpload}
              >
                Confirm Upload
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
