import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { inArray } from 'drizzle-orm';
import { createApp } from '../src/app.ts';
import { db } from '../src/db/index.ts';
import { foundItems, lostItems, users } from '../src/db/schema.ts';

const VALID_PNG_BASE64 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('Full-Stack API & PostgreSQL Integration Tests', () => {
  let server: Server;
  let baseUrl: string;
  const createdUserEmails: string[] = [];
  const createdLostIds: number[] = [];
  const createdFoundIds: number[] = [];

  before(async () => {
    const app = createApp({ disableRateLimit: true });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (createdLostIds.length > 0) {
      await db.delete(lostItems).where(inArray(lostItems.id, createdLostIds));
    }
    if (createdFoundIds.length > 0) {
      await db.delete(foundItems).where(inArray(foundItems.id, createdFoundIds));
    }
    if (createdUserEmails.length > 0) {
      await db.delete(users).where(inArray(users.email, createdUserEmails));
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('serves health check and public stats without leaking private details or userIds', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);

    const statsRes = await fetch(`${baseUrl}/api/stats`);
    assert.equal(statsRes.status, 200);
    const statsJson = await statsRes.json();
    assert.ok(statsJson.stats.totalItemsReported >= 1);
    for (const item of statsJson.showcaseLost) {
      assert.equal(item.privateDetails, undefined);
      assert.equal(item.userId, undefined);
    }
    for (const item of statsJson.showcaseFound) {
      assert.equal(item.privateCustodyNotes, undefined);
      assert.equal(item.userId, undefined);
    }
  });

  it('enforces authentication and role-based access control on protected endpoints', async () => {
    const unauthLost = await fetch(`${baseUrl}/api/items/lost`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemName: 'Test' }),
    });
    assert.equal(unauthLost.status, 401);

    const unauthAdmin = await fetch(`${baseUrl}/api/admin/overview`);
    assert.equal(unauthAdmin.status, 401);
  });

  it('supports student registration, email verification, password login, password reset, lost/found matching, and verification workflow', async () => {
    const suffix = Date.now();
    const ownerEmail = `qa.owner.${suffix}@campus.edu`;
    const finderEmail = `qa.finder.${suffix}@campus.edu`;
    createdUserEmails.push(ownerEmail, finderEmail);

    // 1. Register Owner
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'QA Test Owner',
        email: ownerEmail,
        password: 'TestPassword123!',
        role: 'student',
        campusId: 'QA-001',
        department: 'Computer Science',
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    assert.ok(regJson.token);
    assert.ok(regJson.verificationTokenPreview);
    const ownerToken = regJson.token as string;

    // 2. Verify Email
    const verifyEmailRes = await fetch(`${baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: regJson.verificationTokenPreview }),
    });
    assert.equal(verifyEmailRes.status, 200);
    const verifyEmailJson = await verifyEmailRes.json();
    assert.equal(verifyEmailJson.emailVerified, true);

    // 3. Forgot & Reset Password
    const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ownerEmail }),
    });
    assert.equal(forgotRes.status, 200);
    const forgotJson = await forgotRes.json();
    assert.ok(forgotJson.resetTokenPreview);

    const resetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: forgotJson.resetTokenPreview,
        newPassword: 'UpdatedPassword123!',
      }),
    });
    assert.equal(resetRes.status, 200);

    // 4. Login with new password
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ownerEmail, password: 'UpdatedPassword123!' }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = await loginRes.json();
    assert.equal(loginJson.user.emailVerified, true);

    // 5. Verify Student cannot access Admin Console (403)
    const studentAdminRes = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(studentAdminRes.status, 403);

    // 6. Reject spoofed image upload
    const badImgRes = await fetch(`${baseUrl}/api/items/lost`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        itemName: 'QA Graphite Calculator',
        category: 'Electronics',
        description: 'Graphite scientific calculator lost after lab',
        privateDetails: 'Initials Q.A. scratched on battery cover',
        imageUrl: 'data:image/png;base64,' + Buffer.from('not-a-real-png-header').toString('base64'),
        lastSeenAt: new Date().toISOString(),
        locationText: 'Engineering Hall North',
      }),
    });
    assert.equal(badImgRes.status, 400);

    // 7. Submit valid Lost Report with real PNG magic bytes
    const lostRes = await fetch(`${baseUrl}/api/items/lost`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        itemName: `QA Titanium Watch ${suffix}`,
        category: 'Watches',
        description: 'Brushed silver titanium wristwatch with black nylon strap',
        privateDetails: `Engraved caseback code QA-${suffix} and small scratch at 4 oclock`,
        imageUrl: VALID_PNG_BASE64,
        lastSeenAt: new Date().toISOString(),
        locationText: 'Biotech Innovation Atrium',
      }),
    });
    assert.equal(lostRes.status, 201);
    const lostJson = await lostRes.json();
    createdLostIds.push(lostJson.item.id);
    assert.equal(lostJson.item.privateDetails.includes(`QA-${suffix}`), true);

    // 8. Register Finder & Submit Matching Found Report
    const finderReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'QA Test Finder',
        email: finderEmail,
        password: 'FinderPassword123!',
        role: 'faculty',
      }),
    });
    assert.equal(finderReg.status, 201);
    const finderToken = (await finderReg.json()).token as string;

    const foundRes = await fetch(`${baseUrl}/api/items/found`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${finderToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        itemName: `QA Silver Watch ${suffix}`,
        category: 'Watches',
        visibleCharacteristics: 'Brushed silver watch with black woven strap',
        description: 'Found on a lab bench in Biotech Innovation Atrium',
        privateCustodyNotes: `Caseback engraving starts with QA-${suffix}`,
        custodyStatus: 'Campus Security Desk',
        imageUrl: VALID_PNG_BASE64,
        foundAt: new Date().toISOString(),
        locationText: 'Biotech Innovation Atrium',
      }),
    });
    assert.equal(foundRes.status, 201);
    const foundJson = await foundRes.json();
    createdFoundIds.push(foundJson.item.id);
    assert.ok(foundJson.matchesFound >= 1, 'Expected automatic AI match creation on found submission');

    // 9. Owner fetches matches and verifies finder cannot claim own found item
    const matchesRes = await fetch(`${baseUrl}/api/matches`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(matchesRes.status, 200);
    const matchesJson = await matchesRes.json();
    const createdMatch = matchesJson.matches.find(
      (m: { lostItemId: number; foundItemId: number }) =>
        m.lostItemId === lostJson.item.id && m.foundItemId === foundJson.item.id,
    );
    assert.ok(createdMatch, 'Expected created match in owner /api/matches');
    assert.ok(createdMatch.questions.length >= 2);
    for (const q of createdMatch.questions) {
      assert.equal(q.expectedClueSummary, undefined);
    }

    // Finder blocked from claiming own found item
    const finderVerifyRes = await fetch(`${baseUrl}/api/matches/${createdMatch.id}/verify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${finderToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        answers: createdMatch.questions.map((q: { id: number }) => ({
          questionId: q.id,
          answerText: 'Attempt by finder',
        })),
      }),
    });
    assert.equal(finderVerifyRes.status, 403);

    // Owner submits verification answers -> moves to Admin Review (never auto-recovers!)
    const ownerVerifyRes = await fetch(`${baseUrl}/api/matches/${createdMatch.id}/verify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        answers: createdMatch.questions.map((q: { id: number }) => ({
          questionId: q.id,
          answerText: `Engraved caseback code QA-${suffix} and scratch near 4 oclock`,
        })),
      }),
    });
    assert.equal(ownerVerifyRes.status, 200);
    const verifyData = await ownerVerifyRes.json();
    assert.equal(verifyData.recoveryRequest.status, 'Admin Review');
  });
});
