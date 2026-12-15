import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface AuthMeta {
  adminUsername: string;
  saltHex: string;
  verifierHex: string;
  createdAt: string;
}

const SCRYPT_KEYLEN = 32;
const SCRYPT_OPTS: crypto.ScryptOptions = { N: 16384, r: 8, p: 1 };
const GCM_MAGIC = Buffer.from('BETAB1', 'ascii'); // 6-byte header

export function deriveMasterKey(password: string, saltHex: string): Buffer {
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), SCRYPT_KEYLEN, SCRYPT_OPTS);
}

export function deriveVerifier(masterKey: Buffer): string {
  return crypto.createHmac('sha256', masterKey).update('beta-b-admin-verifier-v1').digest('hex');
}

export function encryptBuffer(plaintext: Buffer, masterKey: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([GCM_MAGIC, iv, tag, ciphertext]);
}

export function decryptBuffer(payload: Buffer, masterKey: Buffer): Buffer {
  if (payload.length < 6 + 12 + 16 || !payload.subarray(0, 6).equals(GCM_MAGIC)) {
    throw new Error('Invalid encrypted file header.');
  }
  const iv = payload.subarray(6, 18);
  const tag = payload.subarray(18, 34);
  const ciphertext = payload.subarray(34);
  const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export class AuthStore {
  private readonly metaPath: string;

  constructor(userDataDir: string) {
    fs.mkdirSync(userDataDir, { recursive: true });
    this.metaPath = path.join(userDataDir, 'auth-meta.json');
  }

  public isConfigured(): boolean {
    return fs.existsSync(this.metaPath);
  }

  public getAdminUsername(): string | null {
    if (!fs.existsSync(this.metaPath)) return null;
    try {
      const meta = JSON.parse(fs.readFileSync(this.metaPath, 'utf8')) as AuthMeta;
      return meta.adminUsername;
    } catch {
      return null;
    }
  }

  public setupAdmin(username: string, password: string): Buffer {
    const cleanUser = username.trim();
    if (!cleanUser) throw new Error('Admin username is required.');
    if (password.length < 8) throw new Error('Password must be at least 8 characters.');

    const saltHex = crypto.randomBytes(16).toString('hex');
    const masterKey = deriveMasterKey(password, saltHex);
    const verifierHex = deriveVerifier(masterKey);

    const meta: AuthMeta = {
      adminUsername: cleanUser,
      saltHex,
      verifierHex,
      createdAt: new Date().toISOString(),
    };
    fs.writeFileSync(this.metaPath, JSON.stringify(meta, null, 2), { mode: 0o600 });
    return masterKey;
  }

  public verifyAdmin(username: string, password: string): Buffer {
    if (!fs.existsSync(this.metaPath)) {
      throw new Error('Admin account not configured.');
    }
    const meta = JSON.parse(fs.readFileSync(this.metaPath, 'utf8')) as AuthMeta;
    if (username.trim().toLowerCase() !== meta.adminUsername.toLowerCase()) {
      throw new Error('Invalid admin username or password.');
    }
    const candidateKey = deriveMasterKey(password, meta.saltHex);
    const candidateVerifier = Buffer.from(deriveVerifier(candidateKey), 'hex');
    const storedVerifier = Buffer.from(meta.verifierHex, 'hex');

    if (
      candidateVerifier.length !== storedVerifier.length ||
      !crypto.timingSafeEqual(candidateVerifier, storedVerifier)
    ) {
      candidateKey.fill(0);
      throw new Error('Invalid admin username or password.');
    }
    return candidateKey;
  }

  public rotatePassword(currentPassword: string, newPassword: string): { oldKey: Buffer; newKey: Buffer } {
    if (!fs.existsSync(this.metaPath)) throw new Error('Admin account not configured.');
    if (newPassword.length < 8) throw new Error('New password must be at least 8 characters.');

    const meta = JSON.parse(fs.readFileSync(this.metaPath, 'utf8')) as AuthMeta;
    const oldKey = this.verifyAdmin(meta.adminUsername, currentPassword);

    const newSaltHex = crypto.randomBytes(16).toString('hex');
    const newKey = deriveMasterKey(newPassword, newSaltHex);
    const newVerifierHex = deriveVerifier(newKey);

    const updated: AuthMeta = {
      ...meta,
      saltHex: newSaltHex,
      verifierHex: newVerifierHex,
    };
    fs.writeFileSync(this.metaPath, JSON.stringify(updated, null, 2), { mode: 0o600 });
    return { oldKey, newKey };
  }
}
