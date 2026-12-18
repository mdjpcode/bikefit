import React, { useState } from 'react';
import {
  CloudDownload,
  CloudUpload,
  Download,
  Laptop,
  Smartphone,
  Upload,
} from 'lucide-react';
import type {
  BikeConfig,
  EnduranceSessionSummary,
  RiderProfile,
  SavedFitSession,
} from '../engine/types';
import {
  buildSyncBundleBlob,
  createSyncBundle,
  downloadSyncBundle,
  parseSyncBundleText,
  type VeloFitSyncBundle,
} from '../services/syncBundle';
import {
  downloadDriveFileText,
  isDriveExportConfigured,
  listDriveSyncFiles,
  uploadFileToGoogleDrive,
  type DriveSyncFileItem,
} from '../services/googleDrive';

interface DeviceSyncCardProps {
  rider: RiderProfile;
  bikes: BikeConfig[];
  fitSessions: SavedFitSession[];
  enduranceSessions: EnduranceSessionSummary[];
  onImportSyncBundle: (bundle: VeloFitSyncBundle) => Promise<void>;
}

export const DeviceSyncCard: React.FC<DeviceSyncCardProps> = ({
  rider,
  bikes,
  fitSessions,
  enduranceSessions,
  onImportSyncBundle,
}) => {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveSyncFileItem[]>([]);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [showUploadConfirm, setShowUploadConfirm] = useState(false);

  const handleExportLocal = () => {
    const bundle = createSyncBundle({ rider, bikes, fitSessions, enduranceSessions });
    downloadSyncBundle(bundle);
    setStatusMsg(
      `Exported sync bundle (${bundle.fitSessions.length} fit sessions, ${bundle.enduranceSessions.length} endurance rides + 30-min checkpoints). Open it on your desktop browser via "Import .velofit.json".`
    );
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const bundle = await parseSyncBundleText(text);
      await onImportSyncBundle(bundle);
      setStatusMsg(
        `Imported from ${bundle.sourceDevice}: ${bundle.fitSessions.length} fit sessions and ${bundle.enduranceSessions.length} endurance rides loaded into this browser.`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not parse sync bundle file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmDriveUpload = async () => {
    setShowUploadConfirm(false);
    setLoadingDrive(true);
    setStatusMsg(null);
    try {
      const bundle = createSyncBundle({ rider, bikes, fitSessions, enduranceSessions });
      const blob = buildSyncBundleBlob(bundle);
      const filename = `velofit-sync-${new Date().toISOString().slice(0, 16).replace(/:/g, '-')}.velofit.json`;
      const res = await uploadFileToGoogleDrive({
        blob,
        filename,
        mimeType: 'application/json',
        description: 'VeloFit Studio S21 <-> Desktop Sync Bundle (fit reports, bikes & 30-min endurance checkpoints)',
      });
      setStatusMsg(`Synced to Google Drive: ${filename} (${res.webViewLink})`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Google Drive sync upload failed.');
    } finally {
      setLoadingDrive(false);
    }
  };

  const handleBrowseDrive = async () => {
    setLoadingDrive(true);
    setStatusMsg(null);
    try {
      const files = await listDriveSyncFiles();
      setDriveFiles(files);
      if (files.length === 0) {
        setStatusMsg('No VeloFit sync bundles found in Google Drive yet. Export from your S21 first.');
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not list Google Drive sync files.');
    } finally {
      setLoadingDrive(false);
    }
  };

  const handleLoadDriveFile = async (item: DriveSyncFileItem) => {
    setLoadingDrive(true);
    try {
      const text = await downloadDriveFileText(item.id);
      const bundle = await parseSyncBundleText(text);
      await onImportSyncBundle(bundle);
      setStatusMsg(
        `Loaded "${item.name}" from Google Drive (${bundle.fitSessions.length} fit sessions, ${bundle.enduranceSessions.length} endurance rides).`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not load file from Google Drive.');
    } finally {
      setLoadingDrive(false);
    }
  };

  return (
    <div className="card">
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <div>
          <h2 className="card-title">
            <Smartphone size={16} /> <Laptop size={16} /> Samsung S21 ↔ Desktop Browser Sync
          </h2>
          <p className="card-subtitle">
            Film and run 6-hour telemetry on your Samsung S21, then view all fit reports, hourly drift
            charts, and 30-minute checkpoints on your big desktop monitor.
          </p>
        </div>
      </div>

      <div className="row-wrap" style={{ gap: 10 }}>
        <button type="button" className="btn btn-dark btn-sm" onClick={handleExportLocal}>
          <Download size={14} /> Export S21 Sync Bundle (.velofit.json)
        </button>

        <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
          <Upload size={14} /> Import .velofit.json on Desktop
          <input
            type="file"
            accept=".json,.velofit.json,application/json"
            onChange={(e) => void handleImportFile(e)}
            style={{ display: 'none' }}
          />
        </label>

        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={loadingDrive}
          onClick={() => setShowUploadConfirm(true)}
        >
          <CloudUpload size={14} /> Save Bundle to Google Drive
        </button>

        <button
          type="button"
          className="btn btn-sm"
          disabled={loadingDrive}
          onClick={() => void handleBrowseDrive()}
        >
          <CloudDownload size={14} /> Load from Google Drive
        </button>
      </div>

      {statusMsg && (
        <div className="alert alert-info" style={{ marginTop: 12 }}>
          <div>{statusMsg}</div>
        </div>
      )}

      {driveFiles.length > 0 && (
        <div style={{ marginTop: 12, overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Google Drive Sync File</th>
                <th>Modified</th>
                <th>Size</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {driveFiles.map((f) => (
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
                      disabled={loadingDrive}
                      onClick={() => void handleLoadDriveFile(f)}
                    >
                      Load on Desktop
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showUploadConfirm && (
        <div className="modal-backdrop">
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="sync-drive-title">
            <h3 id="sync-drive-title" style={{ margin: '0 0 8px' }}>
              Upload Sync Bundle to Google Drive?
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              <strong>Action:</strong> Upload 1 compact sync bundle containing your rider screening,
              bike garage ({bikes.length} bikes), {fitSessions.length} fit sessions, and endurance
              30-minute checkpoints so you can open them on your desktop browser.
            </p>
            {!isDriveExportConfigured() && (
              <div className="alert alert-warn" style={{ marginBottom: 14, fontSize: 12.5 }}>
                <div>
                  Set <code>VITE_GOOGLE_CLIENT_ID</code> in <code>.env</code> for direct Google Drive
                  sync, or use <strong>Export S21 Sync Bundle (.velofit.json)</strong> to transfer right away.
                </div>
              </div>
            )}
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setShowUploadConfirm(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void handleConfirmDriveUpload()}>
                Confirm Upload
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
