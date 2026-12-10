import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/auth-tokens.ts';

const OWNER_ADMIN_EMAIL = 'udaytejadevad@gmail.com';

export interface AuthenticatedDbUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: string;
  campusId: string | null;
  department: string | null;
  phone: string | null;
  emailVerified: boolean;
  avatarUrl: string | null;
}

export interface AuthRequest extends Request {
  dbUser?: AuthenticatedDbUser;
}

async function resolveBearerUser(token: string): Promise<AuthenticatedDbUser | null> {
  // 1. Check custom campus session token
  if (token.startsWith('lfd.')) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    const found = await db.select().from(users).where(eq(users.id, payload.userId)).limit(1);
    const u = found[0];
    if (!u) return null;
    return {
      id: u.id,
      uid: u.uid,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      campusId: u.campusId,
      department: u.department,
      phone: u.phone,
      emailVerified: u.emailVerified,
      avatarUrl: u.avatarUrl,
    };
  }

  // 2. Verify Firebase ID token
  const decoded = await adminAuth.verifyIdToken(token);
  const email = (decoded.email ?? `${decoded.uid}@campus.local`).toLowerCase();
  const fullName = decoded.name || email.split('@')[0] || 'Campus Member';
  const defaultRole = email === OWNER_ADMIN_EMAIL ? 'admin' : 'student';

  const existing = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
  if (existing[0]) {
    const u = existing[0];
    if (email === OWNER_ADMIN_EMAIL && u.role !== 'admin') {
      const updated = await db
        .update(users)
        .set({ role: 'admin', emailVerified: true, updatedAt: new Date() })
        .where(eq(users.id, u.id))
        .returning();
      const row = updated[0];
      return {
        id: row.id,
        uid: row.uid,
        email: row.email,
        fullName: row.fullName,
        role: row.role,
        campusId: row.campusId,
        department: row.department,
        phone: row.phone,
        emailVerified: row.emailVerified,
        avatarUrl: row.avatarUrl,
      };
    }
    return {
      id: u.id,
      uid: u.uid,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      campusId: u.campusId,
      department: u.department,
      phone: u.phone,
      emailVerified: u.emailVerified,
      avatarUrl: u.avatarUrl,
    };
  }

  // Handle email match if user previously registered with campus email
  const byEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (byEmail[0]) {
    const updated = await db
      .update(users)
      .set({
        uid: decoded.uid,
        emailVerified: Boolean(decoded.email_verified ?? true),
        avatarUrl: decoded.picture ?? byEmail[0].avatarUrl,
        role: email === OWNER_ADMIN_EMAIL ? 'admin' : byEmail[0].role,
        updatedAt: new Date(),
      })
      .where(eq(users.id, byEmail[0].id))
      .returning();
    const row = updated[0];
    return {
      id: row.id,
      uid: row.uid,
      email: row.email,
      fullName: row.fullName,
      role: row.role,
      campusId: row.campusId,
      department: row.department,
      phone: row.phone,
      emailVerified: row.emailVerified,
      avatarUrl: row.avatarUrl,
    };
  }

  const inserted = await db
    .insert(users)
    .values({
      uid: decoded.uid,
      email,
      fullName,
      role: defaultRole,
      emailVerified: Boolean(decoded.email_verified ?? true),
      avatarUrl: decoded.picture ?? null,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { email, fullName, updatedAt: new Date() },
    })
    .returning();

  const row = inserted[0];
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    fullName: row.fullName,
    role: row.role,
    campusId: row.campusId,
    department: row.department,
    phone: row.phone,
    emailVerified: row.emailVerified,
    avatarUrl: row.avatarUrl,
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Empty authorization token.' });
    return;
  }

  try {
    const dbUser = await resolveBearerUser(token);
    if (!dbUser) {
      res.status(401).json({ error: 'Invalid or expired session token.' });
      return;
    }
    req.dbUser = dbUser;
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    res.status(401).json({ error: 'Invalid or expired credentials.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const dbUser = await resolveBearerUser(token);
        if (dbUser) req.dbUser = dbUser;
      } catch {
        // Ignore invalid optional token
      }
    }
  }
  next();
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.dbUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
  }
  next();
};
