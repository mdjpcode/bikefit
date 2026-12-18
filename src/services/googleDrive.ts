/**
 * Optional client-side Google Drive export service using Google Identity Services (GIS).
 * Follows least-privilege `drive.file` scope and strict in-memory token caching (no localStorage).
 */

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient(config: {
            client_id: string;
            scope: string;
            callback: (resp: {
              access_token?: string;
              expires_in?: number;
              error?: string;
              error_description?: string;
            }) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }): {
            requestAccessToken(options?: { prompt?: string }): void;
          };
          revoke(token: string, done?: () => void): void;
        };
      };
    };
  }
}

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || '';

let cachedAccessToken: string | null = null;
let tokenExpiryTime = 0;

export function isDriveExportConfigured(): boolean {
  return Boolean(CLIENT_ID && !CLIENT_ID.includes('YOUR_CLIENT_ID'));
}

export function clearDriveAccessToken(): void {
  cachedAccessToken = null;
  tokenExpiryTime = 0;
}

export function getCachedDriveToken(): string | null {
  if (cachedAccessToken && Date.now() < tokenExpiryTime) {
    return cachedAccessToken;
  }
  return null;
}

export async function requestDriveAccessToken(): Promise<string> {
  const existing = getCachedDriveToken();
  if (existing) return existing;

  if (!isDriveExportConfigured()) {
    throw new Error(
      'Google Drive backup requires setting VITE_GOOGLE_CLIENT_ID in .env (local device download works immediately without this).'
    );
  }

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services script is still loading. Please try again in a moment.');
  }

  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Authorization cancelled'));
          return;
        }
        cachedAccessToken = resp.access_token;
        // 5-minute safety buffer before expiry
        tokenExpiryTime = Date.now() + Math.max(60, (resp.expires_in ?? 3600) - 300) * 1000;
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err.message || err.type || 'Google Drive sign-in popup was blocked or closed.'));
      },
    });
    client.requestAccessToken({ prompt: '' });
  });
}

/**
 * Upload a short video clip or 6-hour telemetry JSON/CSV report to the user's Google Drive
 * using multipart upload (`drive.file` scope — accesses only files created by this app).
 */
export async function uploadFileToGoogleDrive(params: {
  blob: Blob;
  filename: string;
  mimeType: string;
  description?: string;
}): Promise<{ id: string; webViewLink: string }> {
  const token = await requestDriveAccessToken();

  const metadata = {
    name: params.filename,
    mimeType: params.mimeType,
    description: params.description || 'Exported from VeloFit Studio',
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', params.blob, params.filename);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: form,
    }
  );

  if (res.status === 401) {
    clearDriveAccessToken();
    throw new Error('Google Drive authorization expired (401). Please authorize again.');
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive upload failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = (await res.json()) as { id: string; webViewLink?: string };
  return {
    id: data.id,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
  };
}

export interface DriveSyncFileItem {
  id: string;
  name: string;
  modifiedTime: string;
  sizeBytes: number;
  webViewLink?: string;
}

/**
 * List sync bundles and telemetry files created by VeloFit Studio in the user's Google Drive
 * (uses `drive.file` scope — only sees files created by this app).
 */
export async function listDriveSyncFiles(): Promise<DriveSyncFileItem[]> {
  const token = await requestDriveAccessToken();
  const q = encodeURIComponent("name contains 'velofit-' and trashed = false");
  const fields = encodeURIComponent('files(id,name,modifiedTime,size,webViewLink)');
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&pageSize=20&fields=${fields}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (res.status === 401) {
    clearDriveAccessToken();
    throw new Error('Google Drive authorization expired (401). Please authorize again.');
  }
  if (!res.ok) {
    throw new Error(`Could not list Google Drive files (${res.status}).`);
  }
  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      modifiedTime?: string;
      size?: string;
      webViewLink?: string;
    }>;
  };
  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    modifiedTime: f.modifiedTime || '',
    sizeBytes: Number(f.size || 0),
    webViewLink: f.webViewLink,
  }));
}

/**
 * Download an app-created JSON sync bundle or Colab pose export from Google Drive.
 */
export async function downloadDriveFileText(fileId: string): Promise<string> {
  const token = await requestDriveAccessToken();
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (res.status === 401) {
    clearDriveAccessToken();
    throw new Error('Google Drive authorization expired (401). Please authorize again.');
  }
  if (!res.ok) {
    throw new Error(`Could not download Google Drive file (${res.status}).`);
  }
  return res.text();
}

async function ensureDriveFolder(name: string, parentId?: string): Promise<string> {
  const token = await requestDriveAccessToken();
  const parentFilter = parentId ? ` and '${parentId}' in parents` : '';
  const q = encodeURIComponent(
    `mimeType = 'application/vnd.google-apps.folder' and name = '${name.replace(/'/g, "\\'")}' and trashed = false${parentFilter}`
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=1&fields=files(id)`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (searchRes.ok) {
    const found = (await searchRes.json()) as { files?: Array<{ id: string }> };
    if (found.files && found.files[0]?.id) return found.files[0].id;
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Could not create Drive folder "${name}" (${createRes.status}).`);
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

/**
 * Upload a short 15s fit clip directly into `My Drive/VeloFit/inbox/` so the Colab ViTPose
 * notebook picks it up automatically on Run All.
 */
export async function uploadClipToColabInbox(params: {
  blob: Blob;
  filename: string;
  mimeType: string;
}): Promise<{ id: string; webViewLink: string }> {
  const token = await requestDriveAccessToken();
  const rootId = await ensureDriveFolder('VeloFit');
  const inboxId = await ensureDriveFolder('inbox', rootId);

  const metadata = {
    name: params.filename,
    mimeType: params.mimeType,
    parents: [inboxId],
    description: 'Queued for VeloFit Studio Colab ViTPose GPU pipeline',
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', params.blob, params.filename);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    }
  );
  if (res.status === 401) {
    clearDriveAccessToken();
    throw new Error('Google Drive authorization expired (401). Please authorize again.');
  }
  if (!res.ok) {
    throw new Error(`Upload to VeloFit/inbox failed (${res.status}).`);
  }
  const data = (await res.json()) as { id: string; webViewLink?: string };
  return {
    id: data.id,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
  };
}

/**
 * List `.velofit-pose.json` files produced by the Colab ViTPose notebook in Google Drive.
 */
export async function listDriveColabPoseFiles(): Promise<DriveSyncFileItem[]> {
  const token = await requestDriveAccessToken();
  const q = encodeURIComponent("name contains '.velofit-pose.json' and trashed = false");
  const fields = encodeURIComponent('files(id,name,modifiedTime,size,webViewLink)');
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&pageSize=20&fields=${fields}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (res.status === 401) {
    clearDriveAccessToken();
    throw new Error('Google Drive authorization expired (401). Please authorize again.');
  }
  if (!res.ok) {
    throw new Error(`Could not list Colab pose files (${res.status}).`);
  }
  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      modifiedTime?: string;
      size?: string;
      webViewLink?: string;
    }>;
  };
  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    modifiedTime: f.modifiedTime || '',
    sizeBytes: Number(f.size || 0),
    webViewLink: f.webViewLink,
  }));
}
