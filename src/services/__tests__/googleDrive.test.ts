import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it('finds authorized pose and sync files by suffix across Drive pages', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client');
  vi.stubGlobal('window', { google: { accounts: { oauth2: {
    initTokenClient: ({ callback }: { callback: (value: unknown) => void }) => ({
      requestAccessToken: () => callback({ access_token: 'test' }),
    }),
  } } } });
  const fetchPage = vi.fn(async (url: string) => {
    const query = new URL(url).searchParams;
    expect(query.get('q')).not.toContain('contains');
    return Response.json(query.get('pageToken') === 'two' ? {
      files: [{ id: '1', name: 'ride.velofit-pose.json' }, { id: '2', name: 'backup.velofit.json' }],
    } : { nextPageToken: 'two', files: [{ name: 'ride.velofit-pose.json.old' }] });
  });
  vi.stubGlobal('fetch', fetchPage);
  const drive = await import('../googleDrive');
  expect((await drive.listDriveColabPoseFiles()).map(f => f.id)).toEqual(['1']);
  expect((await drive.listDriveSyncFiles()).map(f => f.id)).toEqual(['2']);
  expect(fetchPage).toHaveBeenCalledTimes(4);
});
