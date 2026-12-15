const STORAGE_KEY = 'beta_b_web_admin_auth_v1';

interface WebAuthMeta {
  username: string;
  saltHex: string;
  verifierHex: string;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function deriveVerifierHex(password: string, salt: Uint8Array): Promise<string> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: 150_000, hash: 'SHA-256' },
    baseKey,
    256
  );
  return toHex(new Uint8Array(bits));
}

export function getWebAuthMeta(): WebAuthMeta | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as WebAuthMeta) : null;
  } catch {
    return null;
  }
}

export async function setupWebAdmin(username: string, password: string): Promise<WebAuthMeta> {
  const clean = username.trim();
  if (!clean) throw new Error('Admin username is required.');
  if (password.length < 8) throw new Error('Password must be at least 8 characters.');

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const verifierHex = await deriveVerifierHex(password, salt);
  const meta: WebAuthMeta = { username: clean, saltHex: toHex(salt), verifierHex };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(meta));
  return meta;
}

export async function verifyWebAdmin(username: string, password: string): Promise<boolean> {
  const meta = getWebAuthMeta();
  if (!meta) throw new Error('Admin account not configured.');
  if (username.trim().toLowerCase() !== meta.username.toLowerCase()) {
    throw new Error('Invalid admin username or password.');
  }
  const candidate = await deriveVerifierHex(password, fromHex(meta.saltHex));
  if (candidate !== meta.verifierHex) {
    throw new Error('Invalid admin username or password.');
  }
  return true;
}

export async function changeWebPassword(currentPassword: string, newPassword: string): Promise<void> {
  const meta = getWebAuthMeta();
  if (!meta) throw new Error('Admin account not configured.');
  if (newPassword.length < 8) throw new Error('New password must be at least 8 characters.');
  await verifyWebAdmin(meta.username, currentPassword);
  await setupWebAdmin(meta.username, newPassword);
}
