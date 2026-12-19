import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { campuses, users } from '../db/schema.ts';
import { escapeHtmlEmail, sendResendEmail } from '../lib/integrations.ts';

export type UserRole =
  | 'student'
  | 'restaurant_partner'
  | 'campus_admin'
  | 'delivery_partner'
  | 'super_admin';

export type DbUser = typeof users.$inferSelect;

export interface AuthRequest extends Request {
  firebaseUid?: string;
  firebaseEmail?: string;
  dbUser?: DbUser;
}

export async function syncFirebaseUser(params: {
  uid: string;
  email: string;
  fullName?: string;
  avatarUrl?: string;
  emailVerified?: boolean;
}): Promise<DbUser> {
  const superAdminEmail = (process.env['SUPER_ADMIN_EMAIL'] || '').trim().toLowerCase();
  const normalizedEmail = params.email.trim().toLowerCase();
  const isSuperAdmin = Boolean(superAdminEmail) && normalizedEmail === superAdminEmail;

  try {
    const existing = await db.select().from(users).where(eq(users.uid, params.uid)).limit(1);
    if (existing[0]) {
      if (isSuperAdmin && existing[0].role !== 'super_admin') {
        const [promoted] = await db
          .update(users)
          .set({ role: 'super_admin', updatedAt: new Date() })
          .where(eq(users.id, existing[0].id))
          .returning();
        return promoted;
      }
      return existing[0];
    }

    const [defaultCampus] = await db.select().from(campuses).limit(1);
    const [created] = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: normalizedEmail,
        fullName: params.fullName?.trim() || normalizedEmail.split('@')[0] || 'Campus User',
        avatarUrl: params.avatarUrl || null,
        emailVerified: Boolean(params.emailVerified),
        role: isSuperAdmin ? 'super_admin' : 'student',
        campusId: defaultCampus?.id ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          updatedAt: new Date(),
        },
      })
      .returning();

    if (created) {
      void sendResendEmail({
        to: created.email,
        subject: 'Welcome to CampusSphere',
        html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
          <h2 style="color:#0D7A5F;margin-bottom:8px">Welcome to CampusSphere, ${escapeHtmlEmail(created.fullName)}!</h2>
          <p style="line-height:1.6">Your campus food account is active. Explore BudgetBite recommendations, CrowdCrave group deals, verified CampusPod pickups, and CampusFeast bulk planning.</p>
          <p style="color:#64748b;font-size:13px;margin-top:24px">If you did not create this account, please ignore this message.</p>
        </div>`,
        text: `Welcome to CampusSphere, ${created.fullName}! Your campus food account is active.`,
      });
    }

    return created;
  } catch (error) {
    console.error('Database user sync failed:', error);
    throw new Error('Authentication profile sync failed. Please try again.', { cause: error });
  }
}

export async function verifyBearerToken(authHeader?: string): Promise<DbUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  const decoded = await adminAuth.verifyIdToken(token);
  const email = decoded.email ?? '';
  if (!email) {
    throw new Error('Token missing verified email claim.');
  }
  return syncFirebaseUser({
    uid: decoded.uid,
    email,
    fullName: decoded.name,
    avatarUrl: decoded.picture,
    emailVerified: Boolean(decoded.email_verified),
  });
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    return;
  }
  try {
    const dbUser = await verifyBearerToken(authHeader);
    if (!dbUser) {
      res.status(401).json({ error: 'Unauthorized: Invalid token' });
      return;
    }
    req.firebaseUid = dbUser.uid;
    req.firebaseEmail = dbUser.email;
    req.dbUser = dbUser;
    next();
  } catch (error) {
    console.error('Token verification failed:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session token' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const dbUser = await verifyBearerToken(req.headers.authorization);
    if (dbUser) {
      req.firebaseUid = dbUser.uid;
      req.firebaseEmail = dbUser.email;
      req.dbUser = dbUser;
    }
  } catch {
    // Public read routes proceed unauthenticated
  }
  next();
};

export const requireRoles = (...allowed: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.dbUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (req.dbUser.role === 'super_admin' || allowed.includes(req.dbUser.role)) {
      next();
      return;
    }
    res.status(403).json({ error: 'Forbidden: Insufficient permissions for this action' });
  };
};
