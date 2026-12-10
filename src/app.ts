import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { and, desc, eq, ne } from 'drizzle-orm';
import { db } from './db/index.ts';
import {
  agentActivities,
  aiMatches,
  auditLogs,
  campusLocations,
  foundItems,
  itemCategories,
  lostItems,
  notifications,
  recoveryRequests,
  users,
  verificationAnswers,
  verificationQuestions,
} from './db/schema.ts';
import { ensureDatabaseSeeded } from './db/seed.ts';
import { createSessionToken, hashPassword, verifyPassword } from './lib/auth-tokens.ts';
import {
  parsePositiveInt,
  sanitizeText,
  validateEmail,
  validateImageInput,
} from './lib/validators.ts';
import { optionalAuth, requireAdmin, requireAuth, type AuthRequest } from './middleware/auth.ts';
import { createRateLimiter } from './middleware/rateLimit.ts';
import {
  analyzeItemWithImageDetective,
  evaluateClaimantAnswers,
  isGeminiConfigured,
} from './services/geminiDetective.ts';
import {
  detectDuplicateLostReport,
  getCachedCampusLocations,
  invalidateLocationsCache,
  runMatchEngineForFoundItem,
  runMatchEngineForLostItem,
} from './services/matchEngine.ts';

function sanitizeLostItem(
  item: typeof lostItems.$inferSelect,
  viewerUserId?: number,
  viewerRole?: string,
) {
  const isOwnerOrAdmin =
    viewerRole === 'admin' || (viewerUserId != null && viewerUserId === item.userId);
  return {
    id: item.id,
    userId: isOwnerOrAdmin ? item.userId : undefined,
    itemName: item.itemName,
    category: item.category,
    description: item.description,
    privateDetails: isOwnerOrAdmin ? item.privateDetails : undefined,
    imageUrl: item.imageUrl,
    imageAnalysis: item.imageAnalysis,
    lastSeenAt: item.lastSeenAt,
    locationId: item.locationId,
    locationText: item.locationText,
    contactPreference: isOwnerOrAdmin ? item.contactPreference : 'in_app',
    status: item.status,
    isFlagged: item.isFlagged,
    flagReason: viewerRole === 'admin' ? item.flagReason : undefined,
    createdAt: item.createdAt,
  };
}

function sanitizeFoundItem(
  item: typeof foundItems.$inferSelect,
  viewerUserId?: number,
  viewerRole?: string,
) {
  const isFinderOrAdmin =
    viewerRole === 'admin' || (viewerUserId != null && viewerUserId === item.userId);
  return {
    id: item.id,
    userId: isFinderOrAdmin ? item.userId : undefined,
    itemName: item.itemName,
    category: item.category,
    visibleCharacteristics: item.visibleCharacteristics,
    description: item.description,
    privateCustodyNotes: isFinderOrAdmin ? item.privateCustodyNotes : undefined,
    custodyStatus: item.custodyStatus,
    imageUrl: item.imageUrl,
    imageAnalysis: item.imageAnalysis,
    foundAt: item.foundAt,
    locationId: item.locationId,
    locationText: item.locationText,
    status: item.status,
    isFlagged: item.isFlagged,
    flagReason: viewerRole === 'admin' ? item.flagReason : undefined,
    createdAt: item.createdAt,
  };
}

export function createApp(options?: { disableRateLimit?: boolean }) {
  const app = express();
  app.set('trust proxy', true);

  // Baseline security headers
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '8mb' }));

  // Handle malformed JSON payloads cleanly
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err) {
      res.status(400).json({ error: 'Malformed JSON request payload.' });
      return;
    }
    next(err);
  });

  const authRateLimit = options?.disableRateLimit
    ? (_req: Request, _res: Response, next: NextFunction) => next()
    : createRateLimiter({
        windowMs: 60_000,
        maxRequests: 30,
        message: 'Too many authentication attempts. Please wait a minute and try again.',
      });

  const scanRateLimit = options?.disableRateLimit
    ? (_req: Request, _res: Response, next: NextFunction) => next()
    : createRateLimiter({
        windowMs: 60_000,
        maxRequests: 12,
        message: 'Scan rate limit reached. Please wait briefly before running another scan.',
      });

  // Lazy seed middleware (never runs at server boot)
  app.use('/api', async (_req: Request, _res: Response, next: NextFunction) => {
    try {
      await ensureDatabaseSeeded();
      next();
    } catch (error) {
      next(error);
    }
  });

  // Health & Provider Status
  app.get('/api/health', (_req: Request, res: Response) => {
    const aiConfigured = isGeminiConfigured();
    res.json({
      ok: true,
      aiProviderConfigured: aiConfigured,
      aiMode: aiConfigured ? 'gemini_ai' : 'heuristic_fallback',
    });
  });

  // Public Landing Statistics & Catalog Metadata
  app.get('/api/stats', async (_req: Request, res: Response) => {
    try {
      const [allLost, allFound, allMatches, allLocations, allCategories] = await Promise.all([
        db.select().from(lostItems).orderBy(desc(lostItems.createdAt)),
        db.select().from(foundItems).orderBy(desc(foundItems.createdAt)),
        db.select().from(aiMatches).orderBy(desc(aiMatches.createdAt)),
        getCachedCampusLocations(),
        db.select().from(itemCategories).orderBy(itemCategories.name),
      ]);

      const recoveredLost = allLost.filter((i) => i.status === 'Recovered').length;
      const recoveredMatches = allMatches.filter((m) => m.status === 'Recovered').length;
      const activeMatches = allMatches.filter(
        (m) => m.status !== 'Rejected' && m.status !== 'Recovered',
      ).length;
      const pendingReports =
        allLost.filter(
          (i) =>
            i.status === 'Lost' ||
            i.status === 'Matching' ||
            i.status === 'Verification Pending',
        ).length +
        allFound.filter((i) => i.status === 'Found' || i.status === 'Matching').length;

      const catCounts = new Map<string, { lost: number; found: number }>();
      for (const item of allLost) {
        const cur = catCounts.get(item.category) ?? { lost: 0, found: 0 };
        cur.lost += 1;
        catCounts.set(item.category, cur);
      }
      for (const item of allFound) {
        const cur = catCounts.get(item.category) ?? { lost: 0, found: 0 };
        cur.found += 1;
        catCounts.set(item.category, cur);
      }

      const categoryBreakdown = Array.from(catCounts.entries()).map(([category, counts]) => ({
        category,
        lost: counts.lost,
        found: counts.found,
      }));

      res.json({
        stats: {
          totalItemsReported: allLost.length + allFound.length,
          successfulRecoveries: Math.max(recoveredLost, recoveredMatches),
          activeAiMatches: activeMatches,
          pendingReports,
        },
        aiProviderConfigured: isGeminiConfigured(),
        aiMode: isGeminiConfigured() ? 'gemini_ai' : 'heuristic_fallback',
        categories: allCategories.filter((c) => c.isActive),
        locations: allLocations,
        categoryBreakdown,
        showcaseLost: allLost.slice(0, 4).map((item) => sanitizeLostItem(item)),
        showcaseFound: allFound.slice(0, 4).map((item) => sanitizeFoundItem(item)),
      });
    } catch (error) {
      console.error('Failed to load platform stats:', error);
      res.status(500).json({ error: 'Unable to load platform statistics.' });
    }
  });

  // AI Detective Control Center Live Feed
  app.get('/api/control-center', async (_req: Request, res: Response) => {
    try {
      const [activities, matches, lostRows, foundRows] = await Promise.all([
        db.select().from(agentActivities).orderBy(desc(agentActivities.createdAt)).limit(30),
        db.select().from(aiMatches).orderBy(desc(aiMatches.confidenceScore)).limit(12),
        db.select().from(lostItems),
        db.select().from(foundItems),
      ]);

      const lostMap = new Map(lostRows.map((l) => [l.id, l]));
      const foundMap = new Map(foundRows.map((f) => [f.id, f]));

      const enrichedMatches = matches.map((m) => {
        const lost = lostMap.get(m.lostItemId);
        const found = foundMap.get(m.foundItemId);
        return {
          id: m.id,
          confidenceScore: m.confidenceScore,
          imageSimilarity: m.imageSimilarity,
          categorySimilarity: m.categorySimilarity,
          descriptionSimilarity: m.descriptionSimilarity,
          locationSimilarity: m.locationSimilarity,
          timeSimilarity: m.timeSimilarity,
          visualFeaturesMatch: m.visualFeaturesMatch,
          explanation: m.explanation,
          analysisMode: m.analysisMode,
          status: m.status,
          createdAt: m.createdAt,
          lostItem: lost
            ? {
                id: lost.id,
                itemName: lost.itemName,
                category: lost.category,
                locationText: lost.locationText,
                lastSeenAt: lost.lastSeenAt,
                imageUrl: lost.imageUrl,
                status: lost.status,
              }
            : null,
          foundItem: found
            ? {
                id: found.id,
                itemName: found.itemName,
                category: found.category,
                locationText: found.locationText,
                foundAt: found.foundAt,
                imageUrl: found.imageUrl,
                custodyStatus: found.custodyStatus,
                status: found.status,
              }
            : null,
        };
      });

      const agentSummary = [
        'Image Detective',
        'Description Detective',
        'Location Detective',
        'Time Detective',
        'Match Coordinator',
        'Verification Agent',
      ].map((name) => {
        const agentActs = activities.filter((a) => a.agentName === name);
        const latest = agentActs[0];
        return {
          name,
          processedCount: agentActs.length,
          latestTask: latest?.taskTitle ?? 'Standing by for next report',
          latestFindings: latest?.findings ?? 'Ready to analyze incoming reports.',
          analysisMode:
            latest?.analysisMode ?? (isGeminiConfigured() ? 'gemini_ai' : 'heuristic_fallback'),
          lastActiveAt: latest?.createdAt ?? null,
        };
      });

      res.json({
        aiProviderConfigured: isGeminiConfigured(),
        agents: agentSummary,
        activities,
        recentMatches: enrichedMatches,
      });
    } catch (error) {
      console.error('Failed to load control center:', error);
      res.status(500).json({ error: 'Unable to load AI Detective Control Center.' });
    }
  });

  // Admin Bootstrap Status
  app.get('/api/auth/admin-bootstrap-status', async (_req: Request, res: Response) => {
    try {
      const allAdmins = await db.select().from(users).where(eq(users.role, 'admin'));
      const hasClaimedPasswordAdmin = allAdmins.some((u) => Boolean(u.passwordHash));
      res.json({ bootstrapAvailable: !hasClaimedPasswordAdmin });
    } catch (error) {
      console.error('Failed to check bootstrap status:', error);
      res.status(500).json({ error: 'Failed to check admin status.' });
    }
  });

  app.post('/api/auth/admin-bootstrap', authRateLimit, async (req: Request, res: Response) => {
    try {
      const body = req.body as { email?: string; fullName?: string; password?: string };
      const cleanEmail = validateEmail(body.email);
      const cleanName = sanitizeText(body.fullName, 120);
      const password = typeof body.password === 'string' ? body.password : '';

      if (!cleanEmail || !cleanName || password.length < 8) {
        res.status(400).json({ error: 'Valid email, full name, and password (8+ chars) are required.' });
        return;
      }

      const existingAdmins = await db.select().from(users).where(eq(users.role, 'admin'));
      if (existingAdmins.some((u) => Boolean(u.passwordHash))) {
        res.status(403).json({ error: 'Primary administrator account has already been claimed.' });
        return;
      }

      const pwHash = await hashPassword(password);
      const existingUser = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
      let adminUser;
      if (existingUser[0]) {
        const updated = await db
          .update(users)
          .set({
            fullName: cleanName,
            role: 'admin',
            passwordHash: pwHash,
            emailVerified: true,
            updatedAt: new Date(),
          })
          .where(eq(users.id, existingUser[0].id))
          .returning();
        adminUser = updated[0];
      } else {
        const inserted = await db
          .insert(users)
          .values({
            uid: `local:${crypto.randomUUID()}`,
            email: cleanEmail,
            fullName: cleanName,
            role: 'admin',
            department: 'Campus Operations',
            passwordHash: pwHash,
            emailVerified: true,
          })
          .returning();
        adminUser = inserted[0];
      }

      const token = createSessionToken({
        uid: adminUser.uid,
        userId: adminUser.id,
        email: adminUser.email,
        role: adminUser.role,
      });

      res.status(201).json({
        token,
        user: {
          id: adminUser.id,
          uid: adminUser.uid,
          email: adminUser.email,
          fullName: adminUser.fullName,
          role: adminUser.role,
          campusId: adminUser.campusId,
          department: adminUser.department,
          phone: adminUser.phone,
          emailVerified: adminUser.emailVerified,
          avatarUrl: adminUser.avatarUrl,
        },
      });
    } catch (error) {
      console.error('Admin bootstrap failed:', error);
      res.status(500).json({ error: 'Unable to complete administrator setup.' });
    }
  });

  // Campus Email Registration
  app.post('/api/auth/register', authRateLimit, async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        fullName?: string;
        email?: string;
        password?: string;
        role?: string;
        campusId?: string;
        department?: string;
      };

      const fullName = sanitizeText(body.fullName, 120);
      const cleanEmail = validateEmail(body.email);
      const password = typeof body.password === 'string' ? body.password : '';

      if (!fullName || !cleanEmail || !password) {
        res.status(400).json({ error: 'Valid full name, email, and password are required.' });
        return;
      }
      if (password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
        return;
      }

      const existing = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
      if (existing[0]) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const allowedRole = body.role === 'faculty' ? 'faculty' : 'student';
      const verificationToken = crypto.randomBytes(16).toString('hex');
      const pwHash = await hashPassword(password);

      const inserted = await db
        .insert(users)
        .values({
          uid: `local:${crypto.randomUUID()}`,
          email: cleanEmail,
          fullName,
          role: allowedRole,
          campusId: sanitizeText(body.campusId, 40) || null,
          department: sanitizeText(body.department, 80) || null,
          passwordHash: pwHash,
          emailVerified: false,
          verificationToken,
        })
        .returning();

      const user = inserted[0];
      const token = createSessionToken({
        uid: user.uid,
        userId: user.id,
        email: user.email,
        role: user.role,
      });

      res.status(201).json({
        token,
        verificationTokenPreview: verificationToken,
        message: 'Account created. Verify your campus email to unlock full recovery permissions.',
        user: {
          id: user.id,
          uid: user.uid,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          campusId: user.campusId,
          department: user.department,
          phone: user.phone,
          emailVerified: user.emailVerified,
          avatarUrl: user.avatarUrl,
        },
      });
    } catch (error) {
      console.error('Registration failed:', error);
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  // Campus Email Login
  app.post('/api/auth/login', authRateLimit, async (req: Request, res: Response) => {
    try {
      const body = req.body as { email?: string; password?: string };
      const cleanEmail = validateEmail(body.email);
      const password = typeof body.password === 'string' ? body.password : '';

      if (!cleanEmail || !password) {
        res.status(400).json({ error: 'Valid email and password are required.' });
        return;
      }

      const found = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
      const user = found[0];

      if (!user || !user.passwordHash) {
        res.status(401).json({ error: 'Invalid credentials or account uses Google Sign-In.' });
        return;
      }

      const valid = await verifyPassword(password, user.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const token = createSessionToken({
        uid: user.uid,
        userId: user.id,
        email: user.email,
        role: user.role,
      });

      res.json({
        token,
        user: {
          id: user.id,
          uid: user.uid,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          campusId: user.campusId,
          department: user.department,
          phone: user.phone,
          emailVerified: user.emailVerified,
          avatarUrl: user.avatarUrl,
        },
      });
    } catch (error) {
      console.error('Login failed:', error);
      res.status(500).json({ error: 'Sign-in failed. Please try again.' });
    }
  });

  // Verify Campus Email
  app.post('/api/auth/verify-email', authRateLimit, async (req: Request, res: Response) => {
    try {
      const token = sanitizeText((req.body as { token?: string }).token, 128);
      if (!token) {
        res.status(400).json({ error: 'Verification token is required.' });
        return;
      }

      const found = await db
        .select()
        .from(users)
        .where(eq(users.verificationToken, token))
        .limit(1);
      if (!found[0]) {
        res.status(400).json({ error: 'Invalid or expired email verification token.' });
        return;
      }

      const updated = await db
        .update(users)
        .set({ emailVerified: true, verificationToken: null, updatedAt: new Date() })
        .where(eq(users.id, found[0].id))
        .returning();

      res.json({ ok: true, emailVerified: updated[0].emailVerified });
    } catch (error) {
      console.error('Email verification failed:', error);
      res.status(500).json({ error: 'Unable to verify email.' });
    }
  });

  // Forgot & Reset Password
  app.post('/api/auth/forgot-password', authRateLimit, async (req: Request, res: Response) => {
    try {
      const cleanEmail = validateEmail((req.body as { email?: string }).email);
      if (!cleanEmail) {
        res.status(400).json({ error: 'A valid email is required.' });
        return;
      }

      const found = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
      if (!found[0]) {
        res.json({ ok: true, message: 'If an account exists, reset instructions have been issued.' });
        return;
      }

      const resetToken = crypto.randomBytes(12).toString('hex');
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
      await db
        .update(users)
        .set({ resetToken, resetTokenExpiresAt: expiresAt, updatedAt: new Date() })
        .where(eq(users.id, found[0].id));

      res.json({
        ok: true,
        message: 'Password reset token generated (15-minute window).',
        resetTokenPreview: resetToken,
      });
    } catch (error) {
      console.error('Forgot password error:', error);
      res.status(500).json({ error: 'Unable to initiate password reset.' });
    }
  });

  app.post('/api/auth/reset-password', authRateLimit, async (req: Request, res: Response) => {
    try {
      const body = req.body as { token?: string; newPassword?: string };
      const token = sanitizeText(body.token, 128);
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      if (!token || newPassword.length < 8 || newPassword.length > 128) {
        res.status(400).json({ error: 'Valid reset token and new password (8-128 chars) are required.' });
        return;
      }

      const found = await db.select().from(users).where(eq(users.resetToken, token)).limit(1);
      const user = found[0];
      if (!user || !user.resetTokenExpiresAt || user.resetTokenExpiresAt.getTime() < Date.now()) {
        res.status(400).json({ error: 'Invalid or expired password reset token.' });
        return;
      }

      const pwHash = await hashPassword(newPassword);
      await db
        .update(users)
        .set({
          passwordHash: pwHash,
          resetToken: null,
          resetTokenExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));

      res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
    } catch (error) {
      console.error('Reset password failed:', error);
      res.status(500).json({ error: 'Unable to reset password.' });
    }
  });

  // Current Authenticated Profile
  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    res.json({ user: req.dbUser });
  });

  app.patch('/api/auth/profile', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const body = req.body as {
        fullName?: string;
        campusId?: string;
        department?: string;
        phone?: string;
      };
      const fullName = sanitizeText(body.fullName, 120) || req.dbUser!.fullName;
      const updated = await db
        .update(users)
        .set({
          fullName,
          campusId: sanitizeText(body.campusId, 40) || null,
          department: sanitizeText(body.department, 80) || null,
          phone: sanitizeText(body.phone, 32) || null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, req.dbUser!.id))
        .returning();

      const u = updated[0];
      res.json({
        user: {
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
        },
      });
    } catch (error) {
      console.error('Profile update failed:', error);
      res.status(500).json({ error: 'Unable to update profile.' });
    }
  });

  // Personalized User Dashboard
  app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.dbUser!.id;
      const [myLost, myFound, allMatches, userNotifications, userRecoveries, recentActs] =
        await Promise.all([
          db.select().from(lostItems).where(eq(lostItems.userId, userId)).orderBy(desc(lostItems.createdAt)),
          db.select().from(foundItems).where(eq(foundItems.userId, userId)).orderBy(desc(foundItems.createdAt)),
          db.select().from(aiMatches).orderBy(desc(aiMatches.confidenceScore)),
          db
            .select()
            .from(notifications)
            .where(eq(notifications.userId, userId))
            .orderBy(desc(notifications.createdAt))
            .limit(20),
          db.select().from(recoveryRequests).orderBy(desc(recoveryRequests.createdAt)),
          db.select().from(agentActivities).orderBy(desc(agentActivities.createdAt)).limit(10),
        ]);

      const myLostIds = new Set(myLost.map((l) => l.id));
      const myFoundIds = new Set(myFound.map((f) => f.id));

      const relevantMatches = allMatches.filter(
        (m) => myLostIds.has(m.lostItemId) || myFoundIds.has(m.foundItemId),
      );
      const relevantRecoveries = userRecoveries.filter(
        (r) => r.claimantUserId === userId || r.finderUserId === userId,
      );

      const recommendations: string[] = [];
      if (relevantMatches.some((m) => m.status === 'Verification Sent' || m.status === 'Pending')) {
        recommendations.push('You have pending high-confidence AI matches ready for ownership verification.');
      }
      if (myLost.some((l) => !l.imageUrl)) {
        recommendations.push('Adding a clear photo to your lost item report improves Image Detective accuracy.');
      }
      if (!req.dbUser!.emailVerified) {
        recommendations.push('Verify your campus email in Profile Settings to expedite administrator review.');
      }
      if (recommendations.length === 0) {
        recommendations.push('All active reports are continuously monitored by the 6-agent AI Detective team.');
      }

      res.json({
        summary: {
          totalLostReports: myLost.length,
          totalFoundReports: myFound.length,
          potentialMatches: relevantMatches.filter((m) => m.status !== 'Rejected').length,
          recoveredCount: relevantRecoveries.filter((r) => r.status === 'Recovered').length,
          unreadNotifications: userNotifications.filter((n) => !n.isRead).length,
        },
        myLostItems: myLost.map((i) => sanitizeLostItem(i, userId, req.dbUser!.role)),
        myFoundItems: myFound.map((i) => sanitizeFoundItem(i, userId, req.dbUser!.role)),
        relevantMatches,
        recoveries: relevantRecoveries,
        notifications: userNotifications,
        aiRecommendations: recommendations,
        recentActivities: recentActs,
      });
    } catch (error) {
      console.error('Dashboard fetch failed:', error);
      res.status(500).json({ error: 'Unable to load dashboard.' });
    }
  });

  // Lost Items Catalog & Submission
  app.get('/api/items/lost', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const search = String(req.query['search'] ?? '').trim().toLowerCase();
      const category = String(req.query['category'] ?? '').trim();
      const status = String(req.query['status'] ?? '').trim();

      const rows = await db.select().from(lostItems).orderBy(desc(lostItems.createdAt));
      const filtered = rows
        .filter((item) => {
          if (category && category !== 'All' && item.category !== category) return false;
          if (status && status !== 'All' && item.status !== status) return false;
          if (search) {
            const hay = `${item.itemName} ${item.category} ${item.description} ${item.locationText}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        })
        .map((item) => sanitizeLostItem(item, req.dbUser?.id, req.dbUser?.role));

      res.json({ items: filtered });
    } catch (error) {
      console.error('Error listing lost items:', error);
      res.status(500).json({ error: 'Unable to fetch lost items.' });
    }
  });

  app.post('/api/items/lost', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const body = req.body as {
        itemName?: string;
        category?: string;
        description?: string;
        privateDetails?: string;
        imageUrl?: string;
        lastSeenAt?: string;
        locationId?: number | null;
        locationText?: string;
        contactPreference?: string;
      };

      const itemName = sanitizeText(body.itemName, 140);
      const category = sanitizeText(body.category, 60);
      const description = sanitizeText(body.description, 1500);
      const privateDetails = sanitizeText(body.privateDetails, 1000);
      const locationText = sanitizeText(body.locationText, 160);

      if (!itemName || !category || !description || !privateDetails || !locationText) {
        res.status(400).json({
          error: 'Item name, category, public description, private verification details, and last-seen location are required.',
        });
        return;
      }

      const validatedImage = validateImageInput(body.imageUrl);
      const seenDate = body.lastSeenAt ? new Date(body.lastSeenAt) : new Date();
      if (Number.isNaN(seenDate.getTime())) {
        res.status(400).json({ error: 'Invalid last-seen date/time.' });
        return;
      }

      let validLocationId: number | null = null;
      if (body.locationId != null) {
        const parsedLocId = parsePositiveInt(body.locationId);
        if (!parsedLocId) {
          res.status(400).json({ error: 'Invalid location ID.' });
          return;
        }
        const locs = await getCachedCampusLocations();
        if (!locs.some((l) => l.id === parsedLocId)) {
          res.status(400).json({ error: 'Selected campus location does not exist.' });
          return;
        }
        validLocationId = parsedLocId;
      }

      const existingUserLost = await db
        .select()
        .from(lostItems)
        .where(eq(lostItems.userId, req.dbUser!.id));
      const dupCheck = detectDuplicateLostReport(
        { itemName, description, category },
        existingUserLost,
      );

      const imageAnalysis = await analyzeItemWithImageDetective({
        itemName,
        category,
        description,
        imageUrl: validatedImage,
      });

      const inserted = await db
        .insert(lostItems)
        .values({
          userId: req.dbUser!.id,
          itemName,
          category,
          description,
          privateDetails,
          imageUrl: validatedImage,
          imageAnalysis,
          lastSeenAt: seenDate,
          locationId: validLocationId,
          locationText,
          contactPreference: ['in_app', 'email', 'security_desk'].includes(
            body.contactPreference ?? '',
          )
            ? body.contactPreference!
            : 'in_app',
          status: 'Lost',
          isFlagged: dupCheck.isDuplicate,
          flagReason: dupCheck.reason,
        })
        .returning();

      const created = inserted[0];

      await Promise.all([
        db.insert(agentActivities).values({
          lostItemId: created.id,
          agentName: 'Image Detective',
          taskTitle: `Extracted visual profile for lost "${created.itemName}"`,
          findings: imageAnalysis.summary ?? 'Visual metadata indexed.',
          scoreContribution: 100,
          analysisMode: imageAnalysis.analysisMode ?? 'heuristic_fallback',
          status: 'completed',
        }),
        db.insert(auditLogs).values({
          actorUserId: req.dbUser!.id,
          action: 'LOST_ITEM_REPORTED',
          entityType: 'lost_item',
          entityId: created.id,
          details: `Reported lost item "${created.itemName}" at ${created.locationText}.`,
        }),
      ]);

      const matchesCreated = await runMatchEngineForLostItem(created.id);

      res.status(201).json({
        item: sanitizeLostItem(created, req.dbUser!.id, req.dbUser!.role),
        matchesFound: matchesCreated.length,
        analysisMode: imageAnalysis.analysisMode ?? 'heuristic_fallback',
      });
    } catch (error) {
      console.error('Failed to report lost item:', error);
      const msg = error instanceof Error ? error.message : 'Unable to submit lost item report.';
      res.status(400).json({ error: msg });
    }
  });

  // Found Items Catalog & Submission
  app.get('/api/items/found', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const search = String(req.query['search'] ?? '').trim().toLowerCase();
      const category = String(req.query['category'] ?? '').trim();
      const status = String(req.query['status'] ?? '').trim();

      const rows = await db.select().from(foundItems).orderBy(desc(foundItems.createdAt));
      const filtered = rows
        .filter((item) => {
          if (category && category !== 'All' && item.category !== category) return false;
          if (status && status !== 'All' && item.status !== status) return false;
          if (search) {
            const hay = `${item.itemName} ${item.category} ${item.visibleCharacteristics} ${item.description} ${item.locationText}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        })
        .map((item) => sanitizeFoundItem(item, req.dbUser?.id, req.dbUser?.role));

      res.json({ items: filtered });
    } catch (error) {
      console.error('Error listing found items:', error);
      res.status(500).json({ error: 'Unable to fetch found items.' });
    }
  });

  app.post('/api/items/found', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const body = req.body as {
        itemName?: string;
        category?: string;
        visibleCharacteristics?: string;
        description?: string;
        privateCustodyNotes?: string;
        custodyStatus?: string;
        imageUrl?: string;
        foundAt?: string;
        locationId?: number | null;
        locationText?: string;
      };

      const itemName = sanitizeText(body.itemName, 140);
      const category = sanitizeText(body.category, 60);
      const visibleCharacteristics = sanitizeText(body.visibleCharacteristics, 500);
      const description = sanitizeText(body.description, 1500);
      const locationText = sanitizeText(body.locationText, 160);

      if (!itemName || !category || !visibleCharacteristics || !description || !locationText) {
        res.status(400).json({
          error: 'Item name, category, visible characteristics, description, and found location are required.',
        });
        return;
      }

      const validatedImage = validateImageInput(body.imageUrl);
      const foundDate = body.foundAt ? new Date(body.foundAt) : new Date();
      if (Number.isNaN(foundDate.getTime())) {
        res.status(400).json({ error: 'Invalid found date/time.' });
        return;
      }

      let validLocationId: number | null = null;
      if (body.locationId != null) {
        const parsedLocId = parsePositiveInt(body.locationId);
        if (!parsedLocId) {
          res.status(400).json({ error: 'Invalid location ID.' });
          return;
        }
        const locs = await getCachedCampusLocations();
        if (!locs.some((l) => l.id === parsedLocId)) {
          res.status(400).json({ error: 'Selected campus location does not exist.' });
          return;
        }
        validLocationId = parsedLocId;
      }

      const imageAnalysis = await analyzeItemWithImageDetective({
        itemName,
        category,
        description: `${visibleCharacteristics} ${description}`,
        imageUrl: validatedImage,
      });

      const inserted = await db
        .insert(foundItems)
        .values({
          userId: req.dbUser!.id,
          itemName,
          category,
          visibleCharacteristics,
          description,
          privateCustodyNotes: sanitizeText(body.privateCustodyNotes, 1000) || null,
          custodyStatus: sanitizeText(body.custodyStatus, 80) || 'Campus Security Desk',
          imageUrl: validatedImage,
          imageAnalysis,
          foundAt: foundDate,
          locationId: validLocationId,
          locationText,
          status: 'Found',
        })
        .returning();

      const created = inserted[0];

      await Promise.all([
        db.insert(agentActivities).values({
          foundItemId: created.id,
          agentName: 'Image Detective',
          taskTitle: `Extracted visual profile for found "${created.itemName}"`,
          findings: imageAnalysis.summary ?? 'Visual metadata indexed.',
          scoreContribution: 100,
          analysisMode: imageAnalysis.analysisMode ?? 'heuristic_fallback',
          status: 'completed',
        }),
        db.insert(auditLogs).values({
          actorUserId: req.dbUser!.id,
          action: 'FOUND_ITEM_REPORTED',
          entityType: 'found_item',
          entityId: created.id,
          details: `Logged found item "${created.itemName}" at ${created.locationText}.`,
        }),
      ]);

      const sameCategoryLost = await db
        .select()
        .from(lostItems)
        .where(and(eq(lostItems.category, created.category), ne(lostItems.status, 'Recovered')));
      const notifiedUsers = new Set<number>();
      for (const lostItem of sameCategoryLost) {
        if (lostItem.userId !== req.dbUser!.id && !notifiedUsers.has(lostItem.userId)) {
          notifiedUsers.add(lostItem.userId);
          await db.insert(notifications).values({
            userId: lostItem.userId,
            type: 'new_found_item',
            title: `New ${created.category} Found on Campus`,
            message: `"${created.itemName}" was found near ${created.locationText}. The AI Detective team is checking for matches.`,
          });
        }
      }

      const matchesCreated = await runMatchEngineForFoundItem(created.id);

      res.status(201).json({
        item: sanitizeFoundItem(created, req.dbUser!.id, req.dbUser!.role),
        matchesFound: matchesCreated.length,
        analysisMode: imageAnalysis.analysisMode ?? 'heuristic_fallback',
      });
    } catch (error) {
      console.error('Failed to report found item:', error);
      const msg = error instanceof Error ? error.message : 'Unable to submit found item report.';
      res.status(400).json({ error: msg });
    }
  });

  // Trigger On-Demand Multi-Agent Scan
  app.post('/api/matches/run-scan', requireAuth, scanRateLimit, async (_req: AuthRequest, res: Response) => {
    try {
      const openLost = await db
        .select()
        .from(lostItems)
        .where(and(ne(lostItems.status, 'Recovered'), ne(lostItems.status, 'Closed')));

      let newMatchesCount = 0;
      for (const item of openLost) {
        const created = await runMatchEngineForLostItem(item.id);
        newMatchesCount += created.length;
      }

      res.json({
        ok: true,
        newMatchesCount,
        aiMode: isGeminiConfigured() ? 'gemini_ai' : 'heuristic_fallback',
      });
    } catch (error) {
      console.error('Manual AI scan failed:', error);
      res.status(500).json({ error: 'Unable to run multi-agent matching scan.' });
    }
  });

  // Matches & Ownership Verification Details
  app.get('/api/matches', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const viewer = req.dbUser!;
      const [allMatches, allLost, allFound, allQuestions, allAnswers, allRecoveries] =
        await Promise.all([
          db.select().from(aiMatches).orderBy(desc(aiMatches.confidenceScore)),
          db.select().from(lostItems),
          db.select().from(foundItems),
          db.select().from(verificationQuestions).orderBy(verificationQuestions.questionOrder),
          db.select().from(verificationAnswers).orderBy(desc(verificationAnswers.createdAt)),
          db.select().from(recoveryRequests).orderBy(desc(recoveryRequests.createdAt)),
        ]);

      const lostMap = new Map(allLost.map((l) => [l.id, l]));
      const foundMap = new Map(allFound.map((f) => [f.id, f]));

      const enriched = allMatches
        .filter((m) => {
          if (viewer.role === 'admin') return true;
          const lost = lostMap.get(m.lostItemId);
          const found = foundMap.get(m.foundItemId);
          return (
            lost?.userId === viewer.id ||
            found?.userId === viewer.id ||
            m.status === 'Pending' ||
            m.status === 'Verification Sent'
          );
        })
        .map((m) => {
          const lost = lostMap.get(m.lostItemId);
          const found = foundMap.get(m.foundItemId);
          const questions = allQuestions
            .filter((q) => q.matchId === m.id)
            .map((q) => ({
              id: q.id,
              questionText: q.questionText,
              questionOrder: q.questionOrder,
              expectedClueSummary: viewer.role === 'admin' ? q.expectedClueSummary : undefined,
            }));
          const answers = allAnswers.filter(
            (a) =>
              a.matchId === m.id &&
              (viewer.role === 'admin' || a.claimantUserId === viewer.id),
          );
          const recovery = allRecoveries.find((r) => r.matchId === m.id) ?? null;

          const isParticipant =
            viewer.role === 'admin' ||
            recovery?.claimantUserId === viewer.id ||
            recovery?.finderUserId === viewer.id;
          const canSeePickup =
            isParticipant &&
            recovery &&
            (recovery.status === 'Approved' ||
              recovery.status === 'Handover Scheduled' ||
              recovery.status === 'Recovered');

          return {
            ...m,
            lostItem: lost ? sanitizeLostItem(lost, viewer.id, viewer.role) : null,
            foundItem: found ? sanitizeFoundItem(found, viewer.id, viewer.role) : null,
            questions,
            answers,
            recoveryRequest: recovery
              ? {
                  ...recovery,
                  pickupLocation: canSeePickup ? recovery.pickupLocation : null,
                  pickupInstructions: canSeePickup ? recovery.pickupInstructions : null,
                }
              : null,
          };
        });

      res.json({ matches: enriched });
    } catch (error) {
      console.error('Failed to fetch matches:', error);
      res.status(500).json({ error: 'Unable to load AI matches.' });
    }
  });

  // Submit Ownership Verification Answers
  app.post('/api/matches/:id/verify', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const matchId = parsePositiveInt(req.params['id']);
      if (!matchId) {
        res.status(400).json({ error: 'Invalid match ID.' });
        return;
      }

      const { answers } = req.body as {
        answers?: Array<{ questionId: number; answerText: string }>;
      };

      if (!Array.isArray(answers) || answers.length === 0) {
        res.status(400).json({ error: 'Please answer all verification questions.' });
        return;
      }

      const matchRows = await db.select().from(aiMatches).where(eq(aiMatches.id, matchId)).limit(1);
      const match = matchRows[0];
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      const [lostRows, foundRows, qRows] = await Promise.all([
        db.select().from(lostItems).where(eq(lostItems.id, match.lostItemId)).limit(1),
        db.select().from(foundItems).where(eq(foundItems.id, match.foundItemId)).limit(1),
        db
          .select()
          .from(verificationQuestions)
          .where(eq(verificationQuestions.matchId, matchId))
          .orderBy(verificationQuestions.questionOrder),
      ]);

      const lost = lostRows[0];
      const found = foundRows[0];
      if (!lost || !found) {
        res.status(404).json({ error: 'Linked items not found.' });
        return;
      }

      if (found.userId === req.dbUser!.id && req.dbUser!.role !== 'admin') {
        res.status(403).json({
          error: 'The finder cannot submit an ownership claim on their own found report.',
        });
        return;
      }

      const qaPairs = qRows.map((q) => {
        const ans = answers.find((a) => a.questionId === q.id);
        return {
          questionId: q.id,
          questionText: q.questionText,
          expectedClueSummary: q.expectedClueSummary,
          answerText: sanitizeText(ans?.answerText, 500),
        };
      });

      if (qaPairs.length === 0 || qaPairs.some((p) => p.answerText.length < 2)) {
        res.status(400).json({ error: 'Please provide complete answers for every verification question.' });
        return;
      }

      const evalResult = await evaluateClaimantAnswers({
        privateDetails: lost.privateDetails,
        foundPrivateCustodyNotes: found.privateCustodyNotes,
        qaPairs,
      });

      await db.insert(verificationAnswers).values(
        qaPairs.map((pair, i) => ({
          matchId,
          questionId: pair.questionId,
          claimantUserId: req.dbUser!.id,
          answerText: pair.answerText,
          aiEvaluationScore: evalResult.perQuestionScores[i]?.score ?? evalResult.overallScore,
          aiEvaluationNotes: evalResult.perQuestionScores[i]?.notes ?? evalResult.summary,
        })),
      );

      const nextStatus = 'Admin Review';
      const existingReq = await db
        .select()
        .from(recoveryRequests)
        .where(eq(recoveryRequests.matchId, matchId))
        .limit(1);

      let recovery;
      if (existingReq[0]) {
        const updated = await db
          .update(recoveryRequests)
          .set({
            claimantUserId: req.dbUser!.id,
            status: nextStatus,
            aiVerificationSummary: evalResult.summary,
            aiVerificationScore: evalResult.overallScore,
            updatedAt: new Date(),
          })
          .where(eq(recoveryRequests.id, existingReq[0].id))
          .returning();
        recovery = updated[0];
      } else {
        const inserted = await db
          .insert(recoveryRequests)
          .values({
            matchId,
            claimantUserId: req.dbUser!.id,
            finderUserId: found.userId,
            status: nextStatus,
            aiVerificationSummary: evalResult.summary,
            aiVerificationScore: evalResult.overallScore,
          })
          .returning();
        recovery = inserted[0];
      }

      await Promise.all([
        db.update(aiMatches).set({ status: 'Admin Review', updatedAt: new Date() }).where(eq(aiMatches.id, matchId)),
        db.update(lostItems).set({ status: 'Verification Pending', updatedAt: new Date() }).where(eq(lostItems.id, lost.id)),
        db.update(foundItems).set({ status: 'Verification Pending', updatedAt: new Date() }).where(eq(foundItems.id, found.id)),
        db.insert(agentActivities).values({
          matchId,
          lostItemId: lost.id,
          foundItemId: found.id,
          agentName: 'Verification Agent',
          taskTitle: `Evaluated ownership verification for Match #${matchId} (${evalResult.overallScore}%)`,
          findings: evalResult.summary,
          scoreContribution: evalResult.overallScore,
          analysisMode: evalResult.analysisMode,
          status: evalResult.escalateToAdmin ? 'escalated' : 'completed',
        }),
        db.insert(notifications).values({
          userId: req.dbUser!.id,
          type: 'verification_request',
          title: `Verification Submitted for ${lost.itemName}`,
          message: `Your answers scored ${evalResult.overallScore}% and have been queued for Campus Administrator approval before handover.`,
          relatedMatchId: matchId,
        }),
        db.insert(auditLogs).values({
          actorUserId: req.dbUser!.id,
          action: 'VERIFICATION_SUBMITTED',
          entityType: 'recovery_request',
          entityId: recovery.id,
          details: `Submitted verification answers for match #${matchId} (score: ${evalResult.overallScore}%).`,
        }),
      ]);

      const adminUsers = await db.select().from(users).where(eq(users.role, 'admin'));
      if (adminUsers.length > 0) {
        await db.insert(notifications).values(
          adminUsers.map((admin) => ({
            userId: admin.id,
            type: 'verification_request',
            title: `Recovery Verification Ready for Review (Match #${matchId})`,
            message: `Claimant ${req.dbUser!.fullName} submitted verification (${evalResult.overallScore}% AI score).`,
            relatedMatchId: matchId,
          })),
        );
      }

      res.json({
        recoveryRequest: recovery,
        evaluation: evalResult,
      });
    } catch (error) {
      console.error('Verification submission failed:', error);
      res.status(500).json({ error: 'Unable to submit ownership verification.' });
    }
  });

  // Handover Confirmation
  app.post('/api/recoveries/:id/confirm-handover', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const recoveryId = parsePositiveInt(req.params['id']);
      if (!recoveryId) {
        res.status(400).json({ error: 'Invalid recovery request ID.' });
        return;
      }

      const rows = await db
        .select()
        .from(recoveryRequests)
        .where(eq(recoveryRequests.id, recoveryId))
        .limit(1);
      const rec = rows[0];
      if (!rec) {
        res.status(404).json({ error: 'Recovery request not found.' });
        return;
      }

      const viewer = req.dbUser!;
      const isClaimant = rec.claimantUserId === viewer.id;
      const isFinder = rec.finderUserId === viewer.id;
      const isAdmin = viewer.role === 'admin';

      if (!isClaimant && !isFinder && !isAdmin) {
        res.status(403).json({ error: 'Not authorized to confirm this handover.' });
        return;
      }

      if (rec.status !== 'Approved' && rec.status !== 'Handover Scheduled') {
        res.status(400).json({
          error: 'Recovery must be approved by an administrator before handover confirmation.',
        });
        return;
      }

      const nextClaimantConfirmed = rec.claimantConfirmed || isClaimant || isAdmin;
      const nextFinderConfirmed = rec.finderConfirmed || isFinder || isAdmin;
      const bothConfirmed = nextClaimantConfirmed && nextFinderConfirmed;
      const nextStatus = bothConfirmed ? 'Recovered' : 'Handover Scheduled';

      const updated = await db
        .update(recoveryRequests)
        .set({
          claimantConfirmed: nextClaimantConfirmed,
          finderConfirmed: nextFinderConfirmed,
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(recoveryRequests.id, recoveryId))
        .returning();

      if (bothConfirmed) {
        const matchRows = await db.select().from(aiMatches).where(eq(aiMatches.id, rec.matchId)).limit(1);
        const match = matchRows[0];
        if (match) {
          await Promise.all([
            db.update(aiMatches).set({ status: 'Recovered', updatedAt: new Date() }).where(eq(aiMatches.id, match.id)),
            db.update(lostItems).set({ status: 'Recovered', updatedAt: new Date() }).where(eq(lostItems.id, match.lostItemId)),
            db.update(foundItems).set({ status: 'Recovered', updatedAt: new Date() }).where(eq(foundItems.id, match.foundItemId)),
          ]);
        }

        await db.insert(notifications).values([
          {
            userId: rec.claimantUserId,
            type: 'recovery_confirmed',
            title: 'Item Successfully Recovered',
            message: 'Both parties confirmed handover. Case marked as Recovered.',
            relatedMatchId: rec.matchId,
          },
          {
            userId: rec.finderUserId,
            type: 'recovery_confirmed',
            title: 'Handover Completed',
            message: 'Thank you for helping return a campus belonging. Case marked as Recovered.',
            relatedMatchId: rec.matchId,
          },
        ]);
      }

      await db.insert(auditLogs).values({
        actorUserId: viewer.id,
        action: bothConfirmed ? 'RECOVERY_COMPLETED' : 'HANDOVER_PARTIAL_CONFIRM',
        entityType: 'recovery_request',
        entityId: recoveryId,
        details: `Handover confirmation recorded (claimant=${nextClaimantConfirmed}, finder=${nextFinderConfirmed}).`,
      });

      res.json({ recoveryRequest: updated[0] });
    } catch (error) {
      console.error('Handover confirmation failed:', error);
      res.status(500).json({ error: 'Unable to confirm handover.' });
    }
  });

  // Notifications
  app.get('/api/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, req.dbUser!.id))
        .orderBy(desc(notifications.createdAt));
      res.json({ notifications: rows });
    } catch (error) {
      console.error('Notifications fetch error:', error);
      res.status(500).json({ error: 'Unable to load notifications.' });
    }
  });

  app.patch('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const id = parsePositiveInt(req.params['id']);
      if (!id) {
        res.status(400).json({ error: 'Invalid notification ID.' });
        return;
      }
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.id, id), eq(notifications.userId, req.dbUser!.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Mark notification read failed:', error);
      res.status(500).json({ error: 'Unable to mark notification as read.' });
    }
  });

  app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(eq(notifications.userId, req.dbUser!.id));
      res.json({ ok: true });
    } catch (error) {
      console.error('Mark all notifications read failed:', error);
      res.status(500).json({ error: 'Unable to update notifications.' });
    }
  });

  // Admin Panel Endpoints
  app.get('/api/admin/overview', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const [
        allUsers,
        allLost,
        allFound,
        allMatches,
        allRecoveries,
        allCategories,
        allLocations,
        allLogs,
        allActivities,
        allQuestions,
        allAnswers,
      ] = await Promise.all([
        db.select().from(users).orderBy(desc(users.createdAt)),
        db.select().from(lostItems).orderBy(desc(lostItems.createdAt)),
        db.select().from(foundItems).orderBy(desc(foundItems.createdAt)),
        db.select().from(aiMatches).orderBy(desc(aiMatches.createdAt)),
        db.select().from(recoveryRequests).orderBy(desc(recoveryRequests.createdAt)),
        db.select().from(itemCategories).orderBy(itemCategories.name),
        getCachedCampusLocations(),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(40),
        db.select().from(agentActivities).orderBy(desc(agentActivities.createdAt)).limit(40),
        db.select().from(verificationQuestions),
        db.select().from(verificationAnswers),
      ]);

      const safeUsers = allUsers.map((u) => ({
        id: u.id,
        uid: u.uid,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        campusId: u.campusId,
        department: u.department,
        emailVerified: u.emailVerified,
        createdAt: u.createdAt,
      }));

      res.json({
        users: safeUsers,
        lostItems: allLost,
        foundItems: allFound,
        matches: allMatches,
        recoveries: allRecoveries.map((r) => ({
          ...r,
          questions: allQuestions.filter((q) => q.matchId === r.matchId),
          answers: allAnswers.filter((a) => a.matchId === r.matchId),
        })),
        categories: allCategories,
        locations: allLocations,
        auditLogs: allLogs,
        agentActivities: allActivities,
      });
    } catch (error) {
      console.error('Admin overview failed:', error);
      res.status(500).json({ error: 'Unable to load admin overview.' });
    }
  });

  app.patch('/api/admin/users/:id/role', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const targetId = parsePositiveInt(req.params['id']);
      if (!targetId) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      const { role } = req.body as { role?: string };
      if (!['student', 'faculty', 'admin'].includes(role ?? '')) {
        res.status(400).json({ error: 'Role must be student, faculty, or admin.' });
        return;
      }

      const updated = await db
        .update(users)
        .set({ role: role!, updatedAt: new Date() })
        .where(eq(users.id, targetId))
        .returning();
      if (!updated[0]) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      await db.insert(auditLogs).values({
        actorUserId: req.dbUser!.id,
        action: 'USER_ROLE_UPDATED',
        entityType: 'user',
        entityId: targetId,
        details: `Updated user ${updated[0].email} role to ${role}.`,
      });

      res.json({ ok: true, role: updated[0].role });
    } catch (error) {
      console.error('Role update failed:', error);
      res.status(500).json({ error: 'Unable to update user role.' });
    }
  });

  app.post('/api/admin/recoveries/:id/decision', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const recoveryId = parsePositiveInt(req.params['id']);
      if (!recoveryId) {
        res.status(400).json({ error: 'Invalid recovery request ID.' });
        return;
      }
      const { decision, pickupLocation, pickupInstructions, adminNotes } = req.body as {
        decision?: 'approve' | 'reject';
        pickupLocation?: string;
        pickupInstructions?: string;
        adminNotes?: string;
      };

      if (decision !== 'approve' && decision !== 'reject') {
        res.status(400).json({ error: 'Decision must be approve or reject.' });
        return;
      }

      const rows = await db
        .select()
        .from(recoveryRequests)
        .where(eq(recoveryRequests.id, recoveryId))
        .limit(1);
      const rec = rows[0];
      if (!rec) {
        res.status(404).json({ error: 'Recovery request not found.' });
        return;
      }

      const nextStatus = decision === 'approve' ? 'Approved' : 'Rejected';
      const cleanNotes = sanitizeText(adminNotes, 500) || null;
      const updated = await db
        .update(recoveryRequests)
        .set({
          status: nextStatus,
          pickupLocation:
            decision === 'approve'
              ? sanitizeText(pickupLocation, 160) || 'Campus Security & Property Desk (SEC-01)'
              : null,
          pickupInstructions:
            decision === 'approve'
              ? sanitizeText(pickupInstructions, 500) ||
                'Bring your valid campus photo ID to Window 1.'
              : null,
          adminNotes: cleanNotes,
          reviewedByAdminId: req.dbUser!.id,
          updatedAt: new Date(),
        })
        .where(eq(recoveryRequests.id, recoveryId))
        .returning();

      const matchRows = await db.select().from(aiMatches).where(eq(aiMatches.id, rec.matchId)).limit(1);
      const match = matchRows[0];
      if (match) {
        await db.update(aiMatches).set({ status: nextStatus, updatedAt: new Date() }).where(eq(aiMatches.id, match.id));
        if (decision === 'approve') {
          await Promise.all([
            db.update(lostItems).set({ status: 'Approved', updatedAt: new Date() }).where(eq(lostItems.id, match.lostItemId)),
            db.update(foundItems).set({ status: 'Approved', updatedAt: new Date() }).where(eq(foundItems.id, match.foundItemId)),
          ]);
        } else {
          await Promise.all([
            db.update(lostItems).set({ status: 'Lost', updatedAt: new Date() }).where(eq(lostItems.id, match.lostItemId)),
            db.update(foundItems).set({ status: 'Found', updatedAt: new Date() }).where(eq(foundItems.id, match.foundItemId)),
          ]);
        }
      }

      await Promise.all([
        db.insert(notifications).values([
          {
            userId: rec.claimantUserId,
            type: decision === 'approve' ? 'verification_approved' : 'status_update',
            title:
              decision === 'approve'
                ? 'Ownership Verified & Recovery Approved'
                : 'Recovery Request Not Approved',
            message:
              decision === 'approve'
                ? 'Pickup location and collection instructions are now available in your Recovery tab.'
                : `Your verification claim was declined by an administrator. Notes: ${cleanNotes || 'Insufficient proof.'}`,
            relatedMatchId: rec.matchId,
          },
          {
            userId: rec.finderUserId,
            type: 'status_update',
            title:
              decision === 'approve'
                ? 'Matched Owner Verified — Handover Authorized'
                : 'Match Verification Closed',
            message:
              decision === 'approve'
                ? 'An administrator approved ownership verification. Please confirm handover once the item is transferred.'
                : 'The pending claim was declined; the found item remains active for matching.',
            relatedMatchId: rec.matchId,
          },
        ]),
        db.insert(auditLogs).values({
          actorUserId: req.dbUser!.id,
          action: decision === 'approve' ? 'RECOVERY_APPROVED' : 'RECOVERY_REJECTED',
          entityType: 'recovery_request',
          entityId: recoveryId,
          details: `Admin ${decision}d recovery request #${recoveryId}. Notes: ${cleanNotes || 'None'}.`,
        }),
      ]);

      res.json({ recoveryRequest: updated[0] });
    } catch (error) {
      console.error('Admin recovery decision failed:', error);
      res.status(500).json({ error: 'Unable to save recovery decision.' });
    }
  });

  app.post('/api/admin/categories', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const body = req.body as { name?: string; description?: string };
      const name = sanitizeText(body.name, 60);
      if (!name) {
        res.status(400).json({ error: 'Category name is required.' });
        return;
      }
      const inserted = await db
        .insert(itemCategories)
        .values({ name, description: sanitizeText(body.description, 240) || null })
        .returning();
      await db.insert(auditLogs).values({
        actorUserId: req.dbUser!.id,
        action: 'CATEGORY_ADDED',
        entityType: 'item_category',
        entityId: inserted[0].id,
        details: `Added category "${inserted[0].name}".`,
      });
      res.status(201).json({ category: inserted[0] });
    } catch (error) {
      console.error('Add category failed:', error);
      res.status(400).json({ error: 'Category may already exist.' });
    }
  });

  app.delete('/api/admin/categories/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const id = parsePositiveInt(req.params['id']);
      if (!id) {
        res.status(400).json({ error: 'Invalid category ID.' });
        return;
      }
      await db.delete(itemCategories).where(eq(itemCategories.id, id));
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete category failed:', error);
      res.status(500).json({ error: 'Unable to delete category.' });
    }
  });

  app.post('/api/admin/locations', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const body = req.body as {
        name?: string;
        buildingCode?: string;
        zone?: string;
        latitude?: number;
        longitude?: number;
        description?: string;
      };
      const name = sanitizeText(body.name, 120);
      const buildingCode = sanitizeText(body.buildingCode, 30);
      const zone = sanitizeText(body.zone, 60);
      if (!name || !buildingCode || !zone) {
        res.status(400).json({ error: 'Location name, building code, and zone are required.' });
        return;
      }
      const inserted = await db
        .insert(campusLocations)
        .values({
          name,
          buildingCode,
          zone,
          latitude: Number(body.latitude ?? 37.872),
          longitude: Number(body.longitude ?? -122.259),
          description: sanitizeText(body.description, 240) || null,
        })
        .returning();
      invalidateLocationsCache();
      await db.insert(auditLogs).values({
        actorUserId: req.dbUser!.id,
        action: 'LOCATION_ADDED',
        entityType: 'campus_location',
        entityId: inserted[0].id,
        details: `Added campus location "${inserted[0].name}" (${inserted[0].buildingCode}).`,
      });
      res.status(201).json({ location: inserted[0] });
    } catch (error) {
      console.error('Add location failed:', error);
      res.status(400).json({ error: 'Campus location may already exist.' });
    }
  });

  app.delete('/api/admin/locations/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const id = parsePositiveInt(req.params['id']);
      if (!id) {
        res.status(400).json({ error: 'Invalid location ID.' });
        return;
      }
      await db.delete(campusLocations).where(eq(campusLocations.id, id));
      invalidateLocationsCache();
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete location failed:', error);
      res.status(500).json({ error: 'Unable to delete location (it may be referenced by existing reports).' });
    }
  });

  app.patch('/api/admin/items/:type/:id/flag', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const type = req.params['type'];
      const id = parsePositiveInt(req.params['id']);
      if (!id) {
        res.status(400).json({ error: 'Invalid report ID.' });
        return;
      }
      const { isFlagged, flagReason } = req.body as { isFlagged?: boolean; flagReason?: string };
      const cleanReason = sanitizeText(flagReason, 240) || null;
      if (type === 'lost') {
        await db
          .update(lostItems)
          .set({ isFlagged: Boolean(isFlagged), flagReason: cleanReason, updatedAt: new Date() })
          .where(eq(lostItems.id, id));
      } else if (type === 'found') {
        await db
          .update(foundItems)
          .set({ isFlagged: Boolean(isFlagged), flagReason: cleanReason, updatedAt: new Date() })
          .where(eq(foundItems.id, id));
      } else {
        res.status(400).json({ error: 'Invalid item type.' });
        return;
      }

      await db.insert(auditLogs).values({
        actorUserId: req.dbUser!.id,
        action: isFlagged ? 'REPORT_FLAGGED' : 'REPORT_UNFLAGGED',
        entityType: `${type}_item`,
        entityId: id,
        details: `${isFlagged ? 'Flagged' : 'Cleared flag on'} ${type} report #${id}: ${cleanReason || 'Admin action'}.`,
      });

      res.json({ ok: true });
    } catch (error) {
      console.error('Flag update failed:', error);
      res.status(500).json({ error: 'Unable to update report flag.' });
    }
  });

  return app;
}
