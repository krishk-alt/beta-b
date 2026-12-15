import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { app, safeStorage, shell } from 'electron';
import type { LocalDatabase } from './db';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 15 * 60 * 1000; // Check every 15 minutes

export interface BackupStatus {
  connected: boolean;
  googleClientIdConfigured: boolean;
  dbPath: string;
  currentHash: string;
  lastBackedUpHash: string | null;
  hasUnsyncedChanges: boolean;
  lastBackupAt: string | null;
  nextScheduledCheckAt: string;
  lastStatusMessage: string;
  localSnapshotDir: string;
}

interface StoredBackupState {
  connected: boolean;
  googleClientId: string | null;
  googleClientSecret: string | null;
  encryptedRefreshToken: string | null;
  plainRefreshToken: string | null;
  lastBackupAt: string | null;
  lastBackedUpHash: string | null;
  lastStatusMessage: string;
  driveFolderId: string | null;
  driveFileId: string | null;
}

export class GoogleDriveBackupManager {
  private readonly statePath: string;
  private readonly localSnapshotDir: string;
  private state: StoredBackupState;
  private timer: NodeJS.Timeout | null = null;
  private nextCheckAt: number = Date.now() + CHECK_INTERVAL_MS;

  constructor(private readonly db: LocalDatabase) {
    const userDataDir = app.getPath('userData');
    this.statePath = path.join(userDataDir, 'gdrive-backup-state.json');
    this.localSnapshotDir = path.join(userDataDir, 'backups');
    fs.mkdirSync(this.localSnapshotDir, { recursive: true });
    this.state = this.loadState();
  }

  private loadState(): StoredBackupState {
    if (fs.existsSync(this.statePath)) {
      try {
        return JSON.parse(fs.readFileSync(this.statePath, 'utf8')) as StoredBackupState;
      } catch {
        // Fall through to default
      }
    }
    return {
      connected: false,
      googleClientId: process.env.VITE_GOOGLE_CLIENT_ID ?? null,
      googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? null,
      encryptedRefreshToken: null,
      plainRefreshToken: null,
      lastBackupAt: null,
      lastBackedUpHash: null,
      lastStatusMessage: 'Auto-backup armed (24h change-only). Connect Google Drive to enable cloud sync.',
      driveFolderId: null,
      driveFileId: null,
    };
  }

  private saveState(): void {
    fs.writeFileSync(this.statePath, JSON.stringify(this.state, null, 2));
  }

  private saveRefreshToken(token: string): void {
    if (safeStorage.isEncryptionAvailable()) {
      this.state.encryptedRefreshToken = safeStorage.encryptString(token).toString('base64');
      this.state.plainRefreshToken = null;
    } else {
      this.state.plainRefreshToken = token;
      this.state.encryptedRefreshToken = null;
    }
  }

  private getRefreshToken(): string | null {
    if (this.state.encryptedRefreshToken && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(this.state.encryptedRefreshToken, 'base64'));
    }
    return this.state.plainRefreshToken;
  }

  public getStatus(): BackupStatus {
    const currentHash = this.db.getDatabaseHash();
    return {
      connected: this.state.connected,
      googleClientIdConfigured: Boolean(this.state.googleClientId),
      dbPath: this.db.dbPath,
      currentHash,
      lastBackedUpHash: this.state.lastBackedUpHash,
      hasUnsyncedChanges: currentHash !== this.state.lastBackedUpHash,
      lastBackupAt: this.state.lastBackupAt,
      nextScheduledCheckAt: new Date(this.nextCheckAt).toISOString(),
      lastStatusMessage: this.state.lastStatusMessage,
      localSnapshotDir: this.localSnapshotDir,
    };
  }

  public startScheduler(): void {
    // Check 10s after boot, then every 15 minutes
    setTimeout(() => {
      void this.runScheduledCheck();
    }, 10_000);

    this.timer = setInterval(() => {
      this.nextCheckAt = Date.now() + CHECK_INTERVAL_MS;
      void this.runScheduledCheck();
    }, CHECK_INTERVAL_MS);
  }

  public stopScheduler(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public async runScheduledCheck(): Promise<BackupStatus> {
    const currentHash = this.db.getDatabaseHash();
    if (currentHash === this.state.lastBackedUpHash) {
      this.state.lastStatusMessage = `Checked ${new Date().toLocaleTimeString()} — no database changes detected; backup skipped.`;
      this.saveState();
      return this.getStatus();
    }

    const lastMs = this.state.lastBackupAt ? new Date(this.state.lastBackupAt).getTime() : 0;
    if (Date.now() - lastMs < TWENTY_FOUR_HOURS_MS && this.state.lastBackupAt !== null) {
      return this.getStatus();
    }

    return this.performBackup(false);
  }

  public async performBackup(forceIfUnchanged = false): Promise<BackupStatus> {
    const currentHash = this.db.getDatabaseHash();
    if (!forceIfUnchanged && currentHash === this.state.lastBackedUpHash) {
      this.state.lastStatusMessage = 'No database changes detected since last backup — skipped.';
      this.saveState();
      return this.getStatus();
    }

    // 1. Always write a local encrypted rolling snapshot in Application Support/BETA-B/backups
    const dbBytes = this.db.getDatabaseBytes();
    if (dbBytes.length === 0) {
      this.state.lastStatusMessage = 'Database not initialized yet — backup skipped.';
      this.saveState();
      return this.getStatus();
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const snapshotPath = path.join(this.localSnapshotDir, `beta-b-${stamp}.db.enc`);
    fs.writeFileSync(snapshotPath, dbBytes, { mode: 0o600 });
    this.pruneOldSnapshots();

    // 2. Upload to Google Drive if connected
    const refreshToken = this.getRefreshToken();
    if (this.state.connected && refreshToken && this.state.googleClientId) {
      try {
        const accessToken = await this.refreshAccessToken(
          this.state.googleClientId,
          this.state.googleClientSecret,
          refreshToken
        );
        await this.uploadToGoogleDrive(accessToken, dbBytes);
        this.state.lastBackupAt = new Date().toISOString();
        this.state.lastBackedUpHash = currentHash;
        this.state.lastStatusMessage = `Backed up encrypted DB to Google Drive ("BETA-B Backups/beta-b-backup.db.enc") at ${new Date().toLocaleTimeString()}.`;
      } catch (err) {
        this.state.lastStatusMessage = `Local snapshot saved, but Google Drive upload failed: ${String(err)}`;
      }
    } else {
      this.state.lastBackupAt = new Date().toISOString();
      this.state.lastBackedUpHash = currentHash;
      this.state.lastStatusMessage = `Local snapshot saved (${path.basename(snapshotPath)}). Connect Google Drive for cloud sync.`;
    }

    this.saveState();
    return this.getStatus();
  }

  private pruneOldSnapshots(): void {
    const files = fs
      .readdirSync(this.localSnapshotDir)
      .filter((f) => f.startsWith('beta-b-') && (f.endsWith('.db') || f.endsWith('.db.enc')))
      .sort()
      .reverse();
    for (const stale of files.slice(7)) {
      fs.unlinkSync(path.join(this.localSnapshotDir, stale));
    }
  }

  public async connectGoogleDrive(clientId: string, clientSecret?: string): Promise<BackupStatus> {
    const trimmedId = clientId.trim();
    if (!trimmedId) {
      throw new Error('Google OAuth Client ID is required.');
    }

    this.state.googleClientId = trimmedId;
    this.state.googleClientSecret = clientSecret?.trim() || null;

    const code = await this.runLoopbackOAuth(trimmedId);
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: trimmedId,
        ...(this.state.googleClientSecret ? { client_secret: this.state.googleClientSecret } : {}),
        redirect_uri: this.lastRedirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const tokenJson = (await tokenRes.json()) as {
      refresh_token?: string;
      access_token?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.refresh_token) {
      throw new Error(tokenJson.error_description ?? 'Failed to obtain Google Drive refresh token.');
    }

    this.saveRefreshToken(tokenJson.refresh_token);
    this.state.connected = true;
    this.state.lastStatusMessage = 'Google Drive connected. Running initial backup...';
    this.saveState();

    return this.performBackup(true);
  }

  public disconnectGoogleDrive(): BackupStatus {
    this.state.connected = false;
    this.state.encryptedRefreshToken = null;
    this.state.plainRefreshToken = null;
    this.state.lastStatusMessage = 'Google Drive disconnected. Local snapshots remain active.';
    this.saveState();
    return this.getStatus();
  }

  private lastRedirectUri = '';

  private runLoopbackOAuth(clientId: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
        const code = reqUrl.searchParams.get('code');
        const err = reqUrl.searchParams.get('error');

        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(
          code
            ? '<h2>BETA-B Connected to Google Drive</h2><p>You may close this tab and return to BETA-B.</p>'
            : `<h2>Authorization Cancelled</h2><p>${err ?? 'Unknown error'}</p>`
        );
        server.close();

        if (code) resolve(code);
        else reject(new Error(err ?? 'OAuth cancelled'));
      });

      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (!addr || typeof addr === 'string') {
          reject(new Error('Failed to bind local OAuth callback port'));
          return;
        }
        this.lastRedirectUri = `http://127.0.0.1:${addr.port}`;
        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', clientId);
        authUrl.searchParams.set('redirect_uri', this.lastRedirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', 'https://www.googleapis.com/auth/drive.file');
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent');
        void shell.openExternal(authUrl.toString());
      });
    });
  }

  private async refreshAccessToken(
    clientId: string,
    clientSecret: string | null,
    refreshToken: string
  ): Promise<string> {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        ...(clientSecret ? { client_secret: clientSecret } : {}),
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    const json = (await res.json()) as { access_token?: string; error_description?: string };
    if (!res.ok || !json.access_token) {
      throw new Error(json.error_description ?? 'Token refresh failed');
    }
    return json.access_token;
  }

  private async ensureBackupFolder(accessToken: string): Promise<string> {
    if (this.state.driveFolderId) return this.state.driveFolderId;

    const searchRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
        "name='BETA-B Backups' and mimeType='application/vnd.google-apps.folder' and trashed=false"
      )}&fields=files(id,name)`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const searchJson = (await searchRes.json()) as { files?: Array<{ id: string }> };
    if (searchJson.files?.[0]?.id) {
      this.state.driveFolderId = searchJson.files[0].id;
      return this.state.driveFolderId;
    }

    const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'BETA-B Backups',
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });
    const created = (await createRes.json()) as { id: string };
    this.state.driveFolderId = created.id;
    return created.id;
  }

  private async uploadToGoogleDrive(accessToken: string, dbBytes: Buffer): Promise<void> {
    const folderId = await this.ensureBackupFolder(accessToken);
    const boundary = `betab-${Date.now()}`;
    const metadata = JSON.stringify(
      this.state.driveFileId
        ? { name: 'beta-b-backup.db.enc' }
        : { name: 'beta-b-backup.db.enc', parents: [folderId] }
    );

    const head = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`
    );
    const tail = Buffer.from(`\r\n--${boundary}--`);
    const multipartBody = Buffer.concat([head, dbBytes, tail]);

    const url = this.state.driveFileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${this.state.driveFileId}?uploadType=multipart`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';

    const uploadRes = await fetch(url, {
      method: this.state.driveFileId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    });

    if (!uploadRes.ok) {
      throw new Error(`Drive upload HTTP ${uploadRes.status}`);
    }
    const uploaded = (await uploadRes.json()) as { id: string };
    this.state.driveFileId = uploaded.id;
  }
}
