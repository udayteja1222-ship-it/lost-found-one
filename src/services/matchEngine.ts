import { and, eq, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  agentActivities,
  aiMatches,
  campusLocations,
  foundItems,
  lostItems,
  notifications,
  verificationQuestions,
} from '../db/schema.ts';
import {
  generateVerificationQuestionsForMatch,
  jaccardSimilarity,
  quickCandidatePreFilter,
  runMultiAgentMatchPipeline,
  tokenize,
} from './geminiDetective.ts';

type CampusLocationRow = typeof campusLocations.$inferSelect;

let cachedLocations: CampusLocationRow[] | null = null;
let locationsCachedAt = 0;
const LOCATION_CACHE_TTL_MS = 60_000;

export function invalidateLocationsCache() {
  cachedLocations = null;
  locationsCachedAt = 0;
}

export async function getCachedCampusLocations(): Promise<CampusLocationRow[]> {
  const now = Date.now();
  if (cachedLocations && now - locationsCachedAt < LOCATION_CACHE_TTL_MS) {
    return cachedLocations;
  }
  const rows = await db.select().from(campusLocations).orderBy(campusLocations.name);
  cachedLocations = rows;
  locationsCachedAt = now;
  return rows;
}

export function detectDuplicateLostReport(
  candidate: { itemName: string; description: string; category: string },
  existingUserItems: Array<{ itemName: string; description: string; category: string; status: string }>,
): { isDuplicate: boolean; reason: string | null } {
  const active = existingUserItems.filter(
    (item) => item.status !== 'Recovered' && item.status !== 'Closed',
  );
  const candidateTokens = tokenize(`${candidate.itemName} ${candidate.description}`);

  for (const item of active) {
    if (item.category !== candidate.category) continue;
    if (item.itemName.toLowerCase() === candidate.itemName.trim().toLowerCase()) {
      return { isDuplicate: true, reason: 'Identical item name already reported as active' };
    }
    const existingTokens = tokenize(`${item.itemName} ${item.description}`);
    const similarity = jaccardSimilarity(candidateTokens, existingTokens);
    if (similarity >= 75) {
      return {
        isDuplicate: true,
        reason: `High overlap (${similarity}%) with an existing active report by this user`,
      };
    }
  }
  return { isDuplicate: false, reason: null };
}

async function processInBatches<T, R>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const chunkResults = await Promise.all(chunk.map(worker));
    results.push(...chunkResults);
  }
  return results;
}

export async function runMatchEngineForLostItem(lostId: number) {
  const lostRows = await db.select().from(lostItems).where(eq(lostItems.id, lostId)).limit(1);
  const lost = lostRows[0];
  if (!lost) return [];

  const allLocs = await getCachedCampusLocations();
  const locMap = new Map(allLocs.map((l) => [l.id, l]));
  const lostLoc = lost.locationId ? locMap.get(lost.locationId) : undefined;

  const [candidateFound, existingMatches] = await Promise.all([
    db
      .select()
      .from(foundItems)
      .where(and(ne(foundItems.status, 'Recovered'), ne(foundItems.status, 'Closed'))),
    db.select().from(aiMatches).where(eq(aiMatches.lostItemId, lost.id)),
  ]);

  const matchedFoundIds = new Set(existingMatches.map((m) => m.foundItemId));
  const filteredCandidates = candidateFound
    .filter(
      (found) =>
        found.userId !== lost.userId &&
        !matchedFoundIds.has(found.id) &&
        quickCandidatePreFilter(lost, found),
    )
    .slice(0, 12);

  const evaluations = await processInBatches(filteredCandidates, 3, async (found) => {
    const foundLoc = found.locationId ? locMap.get(found.locationId) : undefined;
    const result = await runMultiAgentMatchPipeline({
      lost: {
        ...lost,
        latitude: lostLoc?.latitude ?? null,
        longitude: lostLoc?.longitude ?? null,
      },
      found: {
        ...found,
        latitude: foundLoc?.latitude ?? null,
        longitude: foundLoc?.longitude ?? null,
      },
    });
    return { found, result };
  });

  const createdMatches = [];

  for (const { found, result } of evaluations) {
    if (result.confidenceScore < 52) continue;

    const inserted = await db
      .insert(aiMatches)
      .values({
        lostItemId: lost.id,
        foundItemId: found.id,
        confidenceScore: result.confidenceScore,
        imageSimilarity: result.imageSimilarity,
        categorySimilarity: result.categorySimilarity,
        descriptionSimilarity: result.descriptionSimilarity,
        locationSimilarity: result.locationSimilarity,
        timeSimilarity: result.timeSimilarity,
        visualFeaturesMatch: result.visualFeaturesMatch,
        explanation: result.explanation,
        analysisMode: result.analysisMode,
        status: result.confidenceScore >= 70 ? 'Verification Sent' : 'Pending',
      })
      .returning();

    const match = inserted[0];
    createdMatches.push(match);

    if (result.agentLogs.length > 0) {
      await db.insert(agentActivities).values(
        result.agentLogs.map((log) => ({
          matchId: match.id,
          lostItemId: lost.id,
          foundItemId: found.id,
          agentName: log.agentName,
          taskTitle: log.taskTitle,
          findings: log.findings,
          scoreContribution: log.scoreContribution,
          analysisMode: result.analysisMode,
          status: 'completed',
        })),
      );
    }

    const questions = await generateVerificationQuestionsForMatch({
      itemName: lost.itemName,
      category: lost.category,
      privateDetails: lost.privateDetails,
      foundVisibleCharacteristics: found.visibleCharacteristics,
      foundPrivateCustodyNotes: found.privateCustodyNotes,
    });

    if (questions.length > 0) {
      await db.insert(verificationQuestions).values(
        questions.map((q, idx) => ({
          matchId: match.id,
          questionText: q.questionText,
          expectedClueSummary: q.expectedClueSummary,
          questionOrder: idx + 1,
        })),
      );
    }

    await db.insert(agentActivities).values({
      matchId: match.id,
      lostItemId: lost.id,
      foundItemId: found.id,
      agentName: 'Verification Agent',
      taskTitle: `Prepared ${questions.length} ownership questions for Match #${match.id}`,
      findings: 'Verification challenge generated from private report details.',
      scoreContribution: 100,
      analysisMode: result.analysisMode,
      status: 'completed',
    });

    if (result.confidenceScore >= 65) {
      await Promise.all([
        db.update(lostItems).set({ status: 'Matching', updatedAt: new Date() }).where(eq(lostItems.id, lost.id)),
        db.update(foundItems).set({ status: 'Matching', updatedAt: new Date() }).where(eq(foundItems.id, found.id)),
      ]);
    }

    await db.insert(notifications).values({
      userId: lost.userId,
      type: 'match_found',
      title: `${result.confidenceScore}% Match Detected for ${lost.itemName}`,
      message: `Found item "${found.itemName}" near ${found.locationText} matched your report. Complete ownership verification to proceed.`,
      relatedMatchId: match.id,
    });
  }

  return createdMatches;
}

export async function runMatchEngineForFoundItem(foundId: number) {
  const foundRows = await db.select().from(foundItems).where(eq(foundItems.id, foundId)).limit(1);
  const found = foundRows[0];
  if (!found) return [];

  const allLocs = await getCachedCampusLocations();
  const locMap = new Map(allLocs.map((l) => [l.id, l]));
  const foundLoc = found.locationId ? locMap.get(found.locationId) : undefined;

  const [candidateLost, existingMatches] = await Promise.all([
    db
      .select()
      .from(lostItems)
      .where(and(ne(lostItems.status, 'Recovered'), ne(lostItems.status, 'Closed'))),
    db.select().from(aiMatches).where(eq(aiMatches.foundItemId, found.id)),
  ]);

  const matchedLostIds = new Set(existingMatches.map((m) => m.lostItemId));
  const filteredCandidates = candidateLost
    .filter(
      (lost) =>
        lost.userId !== found.userId &&
        !matchedLostIds.has(lost.id) &&
        quickCandidatePreFilter(lost, found),
    )
    .slice(0, 12);

  const evaluations = await processInBatches(filteredCandidates, 3, async (lost) => {
    const lostLoc = lost.locationId ? locMap.get(lost.locationId) : undefined;
    const result = await runMultiAgentMatchPipeline({
      lost: {
        ...lost,
        latitude: lostLoc?.latitude ?? null,
        longitude: lostLoc?.longitude ?? null,
      },
      found: {
        ...found,
        latitude: foundLoc?.latitude ?? null,
        longitude: foundLoc?.longitude ?? null,
      },
    });
    return { lost, result };
  });

  const createdMatches = [];

  for (const { lost, result } of evaluations) {
    if (result.confidenceScore < 52) continue;

    const inserted = await db
      .insert(aiMatches)
      .values({
        lostItemId: lost.id,
        foundItemId: found.id,
        confidenceScore: result.confidenceScore,
        imageSimilarity: result.imageSimilarity,
        categorySimilarity: result.categorySimilarity,
        descriptionSimilarity: result.descriptionSimilarity,
        locationSimilarity: result.locationSimilarity,
        timeSimilarity: result.timeSimilarity,
        visualFeaturesMatch: result.visualFeaturesMatch,
        explanation: result.explanation,
        analysisMode: result.analysisMode,
        status: result.confidenceScore >= 70 ? 'Verification Sent' : 'Pending',
      })
      .returning();

    const match = inserted[0];
    createdMatches.push(match);

    if (result.agentLogs.length > 0) {
      await db.insert(agentActivities).values(
        result.agentLogs.map((log) => ({
          matchId: match.id,
          lostItemId: lost.id,
          foundItemId: found.id,
          agentName: log.agentName,
          taskTitle: log.taskTitle,
          findings: log.findings,
          scoreContribution: log.scoreContribution,
          analysisMode: result.analysisMode,
          status: 'completed',
        })),
      );
    }

    const questions = await generateVerificationQuestionsForMatch({
      itemName: lost.itemName,
      category: lost.category,
      privateDetails: lost.privateDetails,
      foundVisibleCharacteristics: found.visibleCharacteristics,
      foundPrivateCustodyNotes: found.privateCustodyNotes,
    });

    if (questions.length > 0) {
      await db.insert(verificationQuestions).values(
        questions.map((q, idx) => ({
          matchId: match.id,
          questionText: q.questionText,
          expectedClueSummary: q.expectedClueSummary,
          questionOrder: idx + 1,
        })),
      );
    }

    if (result.confidenceScore >= 65) {
      await Promise.all([
        db.update(lostItems).set({ status: 'Matching', updatedAt: new Date() }).where(eq(lostItems.id, lost.id)),
        db.update(foundItems).set({ status: 'Matching', updatedAt: new Date() }).where(eq(foundItems.id, found.id)),
      ]);
    }

    await db.insert(notifications).values({
      userId: lost.userId,
      type: 'match_found',
      title: `${result.confidenceScore}% Match Detected for ${lost.itemName}`,
      message: `A newly submitted found item "${found.itemName}" near ${found.locationText} matches your lost report.`,
      relatedMatchId: match.id,
    });
  }

  return createdMatches;
}
