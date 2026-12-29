import React, { useState } from 'react';
import {
  CloudDownload,
  CloudUpload,
  Cpu,
  ExternalLink,
  FileJson,
} from 'lucide-react';
import { analyzeCapture } from '../engine/signalProcessing';
import type { BikeConfig, DynamicKinematicsSummary, PoseFrame } from '../engine/types';
import { COLAB_NOTEBOOK_URL, parseColabPoseJson } from '../services/colabPoseImport';
import {
  downloadDriveFileText,
  isDriveExportConfigured,
  listDriveColabPoseFiles,
  uploadClipToColabInbox,
  type DriveSyncFileItem,
} from '../services/googleDrive';

interface ColabGpuPanelProps {
  bike: BikeConfig;
  recordedBlob: Blob | null;
  onColabPoseLoaded: (params: {
    frames: PoseFrame[];
    summary: DynamicKinematicsSummary;
    videoBlob: Blob | null;
    durationSec: number;
    title: string;
  }) => void;
}

export const ColabGpuPanel: React.FC<ColabGpuPanelProps> = ({
  bike,
  recordedBlob,
  onColabPoseLoaded,
}) => {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drivePoseFiles, setDrivePoseFiles] = useState<DriveSyncFileItem[]>([]);
  const [showInboxConfirm, setShowInboxConfirm] = useState(false);

  const processExportText = (rawText: string, sourceLabel: string) => {
    const colabData = parseColabPoseJson(rawText);
    const capture = analyzeCapture(colabData.frames, bike.crankLengthMm, colabData.footLandmarks);
    const durationSec = Math.max(
      1,
      Math.round(
        (colabData.frames[colabData.frames.length - 1].timestampMs -
          colabData.frames[0].timestampMs) /
          1000
      )
    );
    setStatusMsg(
      `Loaded ${colabData.frames.length} ViTPose GPU frames (${colabData.fps} fps, ${colabData.model}) from ${sourceLabel}. Opening Wrench Playbook…`
    );
    onColabPoseLoaded({
      ...capture,
      // A separately imported pose file may belong to a completely different clip.
      videoBlob: null,
      durationSec,
      title: `${bike.name} — ViTPose GPU (${colabData.sourceClip})`,
    });
  };

  const handleLocalJsonImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusMsg(null);
    try {
      const text = await file.text();
      processExportText(text, file.name);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not parse Colab pose JSON.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmSendInbox = async () => {
    if (!recordedBlob) return;
    setShowInboxConfirm(false);
    setBusy(true);
    setStatusMsg(null);
    try {
      const ext = recordedBlob.type.includes('mp4') ? 'mp4' : 'webm';
      const filename = `velofit-${bike.discipline}-${new Date().toISOString().slice(0, 16).replace(/:/g, '-')}.${ext}`;
      await uploadClipToColabInbox({
        blob: recordedBlob,
        filename,
        mimeType: recordedBlob.type || 'video/webm',
      });
      setStatusMsg(
        `Uploaded "${filename}" to My Drive/VeloFit/inbox. Click "Open Colab GPU Pipeline" and press Run All to process with ViTPose.`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Upload to Drive inbox failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFetchDriveResults = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const files = await listDriveColabPoseFiles();
      setDrivePoseFiles(files);
      if (files.length === 0) {
        setStatusMsg(
          'No .velofit-pose.json files found in Google Drive yet. Drive access is limited to app-authorized files. Download the processed JSON from Colab or Drive and import it from disk.'
        );
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not list Colab results from Drive.');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadDrivePose = async (item: DriveSyncFileItem) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const text = await downloadDriveFileText(item.id);
      processExportText(text, item.name);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not load Colab pose JSON from Drive.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <div>
          <h2 className="card-title">
            <Cpu size={16} /> Studio-Grade GPU Pose Pipeline (Free Google Colab + ViTPose)
          </h2>
          <p className="card-subtitle">
            For hidden TTT arm-cup elbows, dark kit, commuter clothing, or 120 fps S21 clips: run
            ViTPose on a free Colab T4 GPU and import the exact tracks straight into the 5-layer engine.
          </p>
        </div>
        <span className="badge badge-optimal mono">£0 Free T4 GPU</span>
      </div>

      <div className="grid-3" style={{ marginBottom: 14 }}>
        <div className="kpi-box">
          <div className="kpi-label">1. Queue 15s Clip</div>
          <div style={{ fontSize: 12.5, marginTop: 4, color: 'var(--ink-secondary)' }}>
            Send your recorded clip to <span className="mono">My Drive/VeloFit/inbox</span> (or upload inside Colab).
          </div>
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!recordedBlob || busy}
              onClick={() => setShowInboxConfirm(true)}
            >
              <CloudUpload size={14} /> {recordedBlob ? 'Send Clip to Drive Inbox' : 'Record / Load Clip First'}
            </button>
          </div>
        </div>

        <div className="kpi-box">
          <div className="kpi-label">2. Run ViTPose on Colab T4</div>
          <div style={{ fontSize: 12.5, marginTop: 4, color: 'var(--ink-secondary)' }}>
            Opens the ready-made notebook directly from GitHub. Select <strong>T4 GPU → Run all</strong> (~25 s).
          </div>
          <div style={{ marginTop: 10 }}>
            <a
              href={COLAB_NOTEBOOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary btn-sm"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={14} /> Open Colab GPU Pipeline
            </a>
          </div>
        </div>

        <div className="kpi-box">
          <div className="kpi-label">3. Import GPU Pose JSON</div>
          <div style={{ fontSize: 12.5, marginTop: 4, color: 'var(--ink-secondary)' }}>
            Pull processed <span className="mono">.velofit-pose.json</span> from Drive or load from disk.
          </div>
          <div className="row-wrap" style={{ marginTop: 10 }}>
            <label className="btn btn-dark btn-sm" style={{ cursor: 'pointer' }}>
              <FileJson size={14} /> Import JSON
              <input
                type="file"
                accept=".json,.velofit-pose.json,application/json"
                onChange={(e) => void handleLocalJsonImport(e)}
                style={{ display: 'none' }}
              />
            </label>
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={() => void handleFetchDriveResults()}
            >
              <CloudDownload size={14} /> Pull from Drive
            </button>
          </div>
        </div>
      </div>

      {statusMsg && (
        <div className="alert alert-info">
          <div>{statusMsg}</div>
        </div>
      )}

      {drivePoseFiles.length > 0 && (
        <div style={{ marginTop: 12, overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Colab ViTPose Export</th>
                <th>Processed</th>
                <th>Size</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {drivePoseFiles.map((f) => (
                <tr key={f.id}>
                  <td style={{ fontWeight: 600 }}>{f.name}</td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    {f.modifiedTime ? new Date(f.modifiedTime).toLocaleString() : '—'}
                  </td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    {(f.sizeBytes / 1024).toFixed(0)} KB
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={() => void handleLoadDrivePose(f)}
                    >
                      Run 5-Layer Analysis
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showInboxConfirm && recordedBlob && (
        <div className="modal-backdrop">
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="colab-inbox-title">
            <h3 id="colab-inbox-title" style={{ margin: '0 0 8px' }}>
              Upload Clip to Google Drive Colab Inbox?
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              <strong>Action:</strong> Upload 1 video clip (
              {(recordedBlob.size / (1024 * 1024)).toFixed(1)} MB) into{' '}
              <code>My Drive/VeloFit/inbox</code> so the Colab ViTPose notebook automatically
              processes it on Run All.
            </p>
            {!isDriveExportConfigured() && (
              <div className="alert alert-warn" style={{ marginBottom: 14, fontSize: 12.5 }}>
                <div>
                  Set <code>VITE_GOOGLE_CLIENT_ID</code> in <code>.env</code> for 1-click Drive
                  inbox upload, or open Colab and upload your clip directly inside Step 3.
                </div>
              </div>
            )}
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setShowInboxConfirm(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleConfirmSendInbox()}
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
