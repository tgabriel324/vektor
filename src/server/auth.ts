import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';

export type WorkspaceRole = 'owner' | 'manager' | 'sales' | 'viewer';

export const WORKSPACE_ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: 'Dono (Admin)',
  manager: 'Gestor',
  sales: 'Comercial',
  viewer: 'Leitura',
};

export interface AuthAccountRecord {
  id: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  /** Optional list of allowed companyIds; empty/undefined means all (owner/manager). */
  companyIds?: string[];
  passwordHash: string;
  active: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

export interface SafeAuthUser {
  id: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  companyIds?: string[];
  active: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

interface AuthStoreFile {
  requireLogin: boolean;
  accounts: AuthAccountRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const AUTH_FILE = path.join(DATA_DIR, 'vektor-auth.json');

// Session signing secret stays exclusively in process memory or env (never written to disk)
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32);
function getSigningKey(): Buffer {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  return fromEnv ? crypto.createHash('sha256').update(fromEnv).digest() : EPHEMERAL_SESSION_SECRET;
}

const ROLE_WEIGHT: Record<WorkspaceRole, number> = {
  viewer: 1,
  sales: 2,
  manager: 3,
  owner: 4,
};

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function readAuthStore(): AuthStoreFile {
  try {
    if (fs.existsSync(AUTH_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')) as Partial<AuthStoreFile>;
      return {
        requireLogin: Boolean(parsed.requireLogin),
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      };
    }
  } catch {
    // ignore corrupt file
  }
  return { requireLogin: false, accounts: [] };
}

function writeAuthStore(data: AuthStoreFile): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${AUTH_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, AUTH_FILE);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (!stored || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function toSafeUser(acc: AuthAccountRecord): SafeAuthUser {
  const { passwordHash: _ignored, ...safe } = acc;
  return safe;
}

function signSessionToken(payload: { uid: string; role: WorkspaceRole; exp: number }): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningKey()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(
  token: string,
): { uid: string; role: WorkspaceRole; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      uid: string;
      role: WorkspaceRole;
      exp: number;
    };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isAuthEnforced(store: AuthStoreFile = readAuthStore()): boolean {
  if (process.env.API_REQUIRE_AUTH === 'true') return true;
  if (store.requireLogin) return true;
  if (Boolean(process.env.ADMIN_PASSCODE?.trim())) return true;
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_UNAUTHENTICATED_PROD !== 'true') {
    return true;
  }
  return false;
}

export function getAuthStatus(currentUser?: SafeAuthUser | null) {
  const store = readAuthStore();
  const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
  const hasAccounts = store.accounts.length > 0;
  const failClosedInProd =
    process.env.NODE_ENV === 'production' && process.env.ALLOW_UNAUTHENTICATED_PROD !== 'true';
  const enforced = isAuthEnforced(store);
  return {
    claimed: hasAccounts || hasEnvPasscode,
    hasEnvPasscode,
    requireLogin: store.requireLogin,
    enforced,
    failClosedInProd,
    needsClaimInProd: failClosedInProd && !hasAccounts && !hasEnvPasscode,
    accountsCount: store.accounts.length,
    currentUser: currentUser ?? null,
    accounts: currentUser?.role === 'owner' || !enforced ? store.accounts.map(toSafeUser) : [],
  };
}

/**
 * First-run owner claim: creates the initial admin account and locks claiming.
 * Refuses if an account already exists or if ADMIN_PASSCODE is configured in env.
 */
export function claimInitialOwnerAccount(input: {
  name: string;
  email: string;
  password: string;
}): { user: SafeAuthUser; token: string } {
  const store = readAuthStore();
  if (process.env.ADMIN_PASSCODE?.trim()) {
    throw new Error('ADMIN_PASSCODE já está definido no servidor.');
  }
  if (store.accounts.length > 0) {
    throw new Error('A conta principal (Dono) já foi configurada.');
  }
  if (input.password.length < 6) {
    throw new Error('A senha precisa ter pelo menos 6 caracteres.');
  }
  const now = new Date().toISOString();
  const acc: AuthAccountRecord = {
    id: `usr-${crypto.randomBytes(4).toString('hex')}`,
    name: input.name.trim() || 'Dono',
    email: input.email.trim().toLowerCase(),
    role: 'owner',
    passwordHash: hashPassword(input.password),
    active: true,
    createdAt: now,
    lastLoginAt: now,
  };
  store.accounts.push(acc);
  writeAuthStore(store);
  const token = signSessionToken({ uid: acc.id, role: acc.role, exp: Date.now() + SESSION_TTL_MS });
  return { user: toSafeUser(acc), token };
}

export function loginWithCredentials(input: {
  email: string;
  password: string;
}): { user: SafeAuthUser; token: string } | null {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    const a = Buffer.from(input.password);
    const b = Buffer.from(envPass);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      const virtualOwner: SafeAuthUser = {
        id: 'env-owner',
        name: 'Administrador',
        email: input.email.trim().toLowerCase() || 'admin@local',
        role: 'owner',
        active: true,
        createdAt: new Date().toISOString(),
      };
      return {
        user: virtualOwner,
        token: signSessionToken({ uid: virtualOwner.id, role: 'owner', exp: Date.now() + SESSION_TTL_MS }),
      };
    }
  }

  const store = readAuthStore();
  const email = input.email.trim().toLowerCase();
  const idx = store.accounts.findIndex((a) => a.email === email && a.active);
  if (idx < 0) return null;
  if (!verifyPassword(input.password, store.accounts[idx].passwordHash)) return null;
  store.accounts[idx].lastLoginAt = new Date().toISOString();
  writeAuthStore(store);
  const acc = store.accounts[idx];
  return {
    user: toSafeUser(acc),
    token: signSessionToken({ uid: acc.id, role: acc.role, exp: Date.now() + SESSION_TTL_MS }),
  };
}

export function createTeamAccount(input: {
  name: string;
  email: string;
  password: string;
  role: WorkspaceRole;
  companyIds?: string[];
}): SafeAuthUser {
  const store = readAuthStore();
  const email = input.email.trim().toLowerCase();
  if (store.accounts.some((a) => a.email === email)) {
    throw new Error('Já existe um usuário com este e-mail.');
  }
  if (input.password.length < 6) {
    throw new Error('A senha precisa ter pelo menos 6 caracteres.');
  }
  const acc: AuthAccountRecord = {
    id: `usr-${crypto.randomBytes(4).toString('hex')}`,
    name: input.name.trim(),
    email,
    role: input.role,
    companyIds: input.companyIds?.filter((c) => c.trim()),
    passwordHash: hashPassword(input.password),
    active: true,
    createdAt: new Date().toISOString(),
  };
  store.accounts.push(acc);
  writeAuthStore(store);
  return toSafeUser(acc);
}

export function updateTeamAccount(
  id: string,
  patch: Partial<{ name: string; role: WorkspaceRole; active: boolean; companyIds: string[] }>,
): SafeAuthUser | null {
  const store = readAuthStore();
  const idx = store.accounts.findIndex((a) => a.id === id);
  if (idx < 0) return null;
  store.accounts[idx] = {
    ...store.accounts[idx],
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
    ...(patch.role !== undefined ? { role: patch.role } : {}),
    ...(patch.active !== undefined ? { active: patch.active } : {}),
    ...(patch.companyIds !== undefined ? { companyIds: patch.companyIds } : {}),
  };
  writeAuthStore(store);
  return toSafeUser(store.accounts[idx]);
}

export function setRequireLoginFlag(requireLogin: boolean): boolean {
  const store = readAuthStore();
  if (requireLogin && store.accounts.length === 0 && !process.env.ADMIN_PASSCODE?.trim()) {
    throw new Error('Crie a conta principal (Dono) antes de exigir login.');
  }
  store.requireLogin = requireLogin;
  writeAuthStore(store);
  return store.requireLogin;
}

export function resolveUserFromRequest(req: Request): SafeAuthUser | null {
  const authHeader = String(req.headers.authorization ?? '');
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const verified = verifySessionToken(token);
  if (!verified) return null;
  if (verified.uid === 'env-owner') {
    return {
      id: 'env-owner',
      name: 'Administrador',
      email: 'admin@local',
      role: 'owner',
      active: true,
      createdAt: new Date().toISOString(),
    };
  }
  const store = readAuthStore();
  const found = store.accounts.find((a) => a.id === verified.uid && a.active);
  return found ? toSafeUser(found) : null;
}

export function requireRole(minRole: WorkspaceRole) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const store = readAuthStore();
    const enforced = isAuthEnforced(store);
    const user = resolveUserFromRequest(req);
    if (!enforced && !user) {
      next();
      return;
    }
    if (!user) {
      res.status(401).json({ error: 'Sessão necessária. Faça login para continuar.' });
      return;
    }
    if (ROLE_WEIGHT[user.role] < ROLE_WEIGHT[minRole]) {
      res.status(403).json({
        error: `Permissão insuficiente. Requer papel "${WORKSPACE_ROLE_LABELS[minRole]}".`,
      });
      return;
    }
    next();
  };
}

export function resetAuthStoreForTests(): void {
  if (fs.existsSync(AUTH_FILE)) fs.rmSync(AUTH_FILE, { force: true });
}
