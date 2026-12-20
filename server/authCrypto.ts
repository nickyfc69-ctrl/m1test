import crypto from 'node:crypto';

export const PASSWORD_MIN_LENGTH = 6;

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, hashHex: string, saltHex: string): boolean {
  if (!hashHex || !saltHex) return false;
  try {
    const derived = crypto.scryptSync(password, saltHex, 64);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function generateOpaqueToken(bytes: number = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateInviteCode(): string {
  // 8-character unambiguous uppercase alphanumeric code (e.g., ABCD-2345)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export function generateRecoveryKey(): string {
  // 16-character one-time backup recovery key (XXXX-XXXX-XXXX-XXXX)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(16);
  let raw = '';
  for (let i = 0; i < 16; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.trim().length === 0 || password.length < PASSWORD_MIN_LENGTH) {
    return `รหัสผ่านต้องมีความยาวอย่างน้อย ${PASSWORD_MIN_LENGTH} ตัวอักษร`;
  }
  if (password.length > 128) {
    return 'รหัสผ่านต้องไม่เกิน 128 ตัวอักษร';
  }
  return null;
}

export function validateUsername(username: string): string | null {
  const clean = normalizeUsername(username);
  if (!/^[a-z0-9._-]{3,32}$/.test(clean)) {
    return 'ชื่อผู้ใช้ต้องมี 3–32 ตัวอักษร (a-z, 0-9, ., _, -)';
  }
  return null;
}

export function validateEmail(email: string): string | null {
  const clean = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) || clean.length > 120) {
    return 'รูปแบบอีเมลไม่ถูกต้อง';
  }
  return null;
}

export function sanitizeText(value: unknown, maxLen: number = 120): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}
