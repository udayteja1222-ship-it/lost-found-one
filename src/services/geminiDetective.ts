import fs from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import type { ImageAnalysisMetadata } from '../db/schema.ts';

const ASSETS_BASE_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');

export function isGeminiConfigured(): boolean {
  const key = process.env['GEMINI_API_KEY']?.trim() ?? '';
  return key.length > 12 && key !== 'MY_GEMINI_API_KEY';
}

function getGeminiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env['GEMINI_API_KEY'],
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function resolveImagePart(
  imageUrl: string | null | undefined,
): Promise<{ inlineData: { mimeType: string; data: string } } | null> {
  if (!imageUrl) return null;

  if (imageUrl.startsWith('data:image/')) {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(imageUrl);
    if (!match) return null;
    return {
      inlineData: {
        mimeType: match[1],
        data: match[2],
      },
    };
  }

  if (imageUrl.startsWith('/src/assets/images/')) {
    const filename = path.basename(imageUrl);
    const resolved = path.resolve(ASSETS_BASE_DIR, filename);
    if (!resolved.startsWith(ASSETS_BASE_DIR + path.sep)) {
      return null;
    }
    try {
      const bytes = await fs.readFile(resolved);
      const ext = path.extname(filename).toLowerCase();
      const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return {
        inlineData: {
          mimeType,
          data: bytes.toString('base64'),
        },
      };
    } catch {
      return null;
    }
  }

  return null;
}

const COLOR_FAMILIES: Record<string, string> = {
  black: 'black',
  charcoal: 'black',
  obsidian: 'black',
  dark: 'black',
  matte: 'matte',
  silver: 'silver',
  gray: 'silver',
  grey: 'silver',
  aluminum: 'silver',
  metallic: 'silver',
  brown: 'brown',
  espresso: 'brown',
  tan: 'brown',
  leather: 'brown',
  blue: 'blue',
  navy: 'blue',
  slate: 'blue',
  cobalt: 'blue',
  gold: 'gold',
  brass: 'gold',
  yellow: 'gold',
  white: 'white',
  red: 'red',
  crimson: 'red',
  green: 'green',
  olive: 'green',
};

export function extractColorFamilies(text: string, analysis?: ImageAnalysisMetadata | null): Set<string> {
  const result = new Set<string>();
  const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/);
  for (const w of words) {
    if (COLOR_FAMILIES[w]) {
      result.add(COLOR_FAMILIES[w]);
    }
  }
  for (const c of analysis?.primaryColors ?? []) {
    const norm = COLOR_FAMILIES[c.toLowerCase()] ?? c.toLowerCase();
    if (norm && norm !== 'neutral') result.add(norm);
  }
  return result;
}

export function tokenize(text: string): Set<string> {
  const synonyms: Record<string, string> = {
    bag: 'backpack',
    rucksack: 'backpack',
    knapsack: 'backpack',
    pack: 'backpack',
    laptop: 'ultrabook',
    macbook: 'ultrabook',
    notebook: 'ultrabook',
    computer: 'ultrabook',
    earbuds: 'headphones',
    airpods: 'headphones',
    earphones: 'headphones',
    bifold: 'wallet',
    billfold: 'wallet',
    cardholder: 'wallet',
    keychain: 'keys',
    keyring: 'keys',
    lanyard: 'keys',
    fob: 'keys',
    library: 'library',
    lib: 'library',
    plaza: 'library',
    espresso: 'brown',
    dark: 'black',
    charcoal: 'black',
    sleeve: 'case',
    cover: 'case',
    phone: 'smartphone',
    iphone: 'smartphone',
    android: 'smartphone',
  };

  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);

  const normalized = new Set<string>();
  for (const token of raw) {
    normalized.add(synonyms[token] ?? token);
  }
  return normalized;
}

export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : Math.round((intersection / union) * 100);
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function extractHeuristicImageMetadata(
  itemName: string,
  category: string,
  description: string,
): ImageAnalysisMetadata {
  const combined = `${itemName} ${description}`;
  const detectedColors = Array.from(extractColorFamilies(combined));
  const words = Array.from(tokenize(combined)).slice(0, 6);

  return {
    detectedCategory: category,
    primaryColors: detectedColors.length ? detectedColors : ['neutral'],
    brandOrMarkings: 'Analyzed from report metadata (simulated fallback)',
    materialAndShape: `${category} silhouette inferred from report text`,
    distinctiveFeatures: words,
    summary: `Simulated visual profile for ${itemName} (${category}). Connect a Gemini API key in Secrets for real multimodal image inspection.`,
    analysisMode: 'heuristic_fallback',
  };
}

// Agent 1: Image Detective
export async function analyzeItemWithImageDetective(params: {
  itemName: string;
  category: string;
  description: string;
  imageUrl?: string | null;
}): Promise<ImageAnalysisMetadata> {
  const imagePart = await resolveImagePart(params.imageUrl);

  if (!isGeminiConfigured()) {
    return extractHeuristicImageMetadata(params.itemName, params.category, params.description);
  }

  try {
    const ai = getGeminiClient();
    const promptText = `You are Agent 1 (Image Detective) in a campus Lost & Found AI system.
Analyze this item report and uploaded image (if provided) to extract structured visual traits.
Item Name: ${params.itemName}
Reported Category: ${params.category}
Reported Description: ${params.description}
Return concise, factual visual characteristics only.`;

    const contents = imagePart ? { parts: [imagePart, { text: promptText }] } : promptText;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedCategory: { type: Type.STRING },
            primaryColors: { type: Type.ARRAY, items: { type: Type.STRING } },
            brandOrMarkings: { type: Type.STRING },
            materialAndShape: { type: Type.STRING },
            distinctiveFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
            summary: { type: Type.STRING },
          },
          required: ['detectedCategory', 'primaryColors', 'materialAndShape', 'distinctiveFeatures', 'summary'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as ImageAnalysisMetadata;
    return {
      ...parsed,
      analysisMode: 'gemini_ai',
    };
  } catch (error) {
    console.error('Gemini Image Detective fallback triggered:', error);
    return extractHeuristicImageMetadata(params.itemName, params.category, params.description);
  }
}

export interface MatchEvaluationInput {
  lost: {
    id: number;
    itemName: string;
    category: string;
    description: string;
    locationText: string;
    lastSeenAt: Date;
    imageUrl: string | null;
    imageAnalysis: ImageAnalysisMetadata | null;
    latitude?: number | null;
    longitude?: number | null;
  };
  found: {
    id: number;
    itemName: string;
    category: string;
    visibleCharacteristics: string;
    description: string;
    locationText: string;
    foundAt: Date;
    imageUrl: string | null;
    imageAnalysis: ImageAnalysisMetadata | null;
    latitude?: number | null;
    longitude?: number | null;
  };
}

export interface MultiAgentMatchOutput {
  confidenceScore: number;
  imageSimilarity: number;
  categorySimilarity: number;
  descriptionSimilarity: number;
  locationSimilarity: number;
  timeSimilarity: number;
  visualFeaturesMatch: string;
  explanation: string;
  analysisMode: 'gemini_ai' | 'heuristic_fallback';
  agentLogs: Array<{
    agentName: string;
    taskTitle: string;
    findings: string;
    scoreContribution: number;
  }>;
}

// Fast candidate pre-scorer to avoid running Gemini calls on completely unrelated categories/items
export function quickCandidatePreFilter(
  lost: { itemName: string; category: string; description: string },
  found: { itemName: string; category: string; visibleCharacteristics: string; description: string },
): boolean {
  if (lost.category.toLowerCase() === found.category.toLowerCase()) return true;
  const adjacentBagElectronics =
    (lost.category === 'Bags' && found.category === 'Laptops') ||
    (lost.category === 'Laptops' && found.category === 'Bags') ||
    (lost.category === 'Electronics' && (found.category === 'Mobile Phones' || found.category === 'Watches')) ||
    (found.category === 'Electronics' && (lost.category === 'Mobile Phones' || lost.category === 'Watches'));
  if (adjacentBagElectronics) return true;

  const overlap = jaccardSimilarity(
    tokenize(`${lost.itemName} ${lost.description}`),
    tokenize(`${found.itemName} ${found.visibleCharacteristics} ${found.description}`),
  );
  return overlap >= 15;
}

// Agents 2, 3, 4, 5 Pipeline
export async function runMultiAgentMatchPipeline(
  input: MatchEvaluationInput,
): Promise<MultiAgentMatchOutput> {
  const { lost, found } = input;

  // Agent 3: Location Detective (Deterministic spatial & text proximity)
  let locationSimilarity = 45;
  let locationFinding = `Compared "${lost.locationText}" and "${found.locationText}".`;
  if (lost.locationText.toLowerCase() === found.locationText.toLowerCase()) {
    locationSimilarity = 98;
    locationFinding = `Exact campus building match at ${lost.locationText}.`;
  } else if (
    lost.latitude != null &&
    lost.longitude != null &&
    found.latitude != null &&
    found.longitude != null
  ) {
    const meters = Math.round(
      haversineMeters(lost.latitude, lost.longitude, found.latitude, found.longitude),
    );
    if (meters <= 120) {
      locationSimilarity = 94;
      locationFinding = `High proximity (${meters}m apart) between ${lost.locationText} and ${found.locationText}.`;
    } else if (meters <= 350) {
      locationSimilarity = 78;
      locationFinding = `Moderate campus proximity (${meters}m apart) across adjacent zones.`;
    } else {
      locationSimilarity = Math.max(25, Math.round(70 - meters / 30));
      locationFinding = `Separated by approximately ${meters}m across campus.`;
    }
  } else {
    const locOverlap = jaccardSimilarity(tokenize(lost.locationText), tokenize(found.locationText));
    locationSimilarity = Math.min(95, Math.max(35, locOverlap + 35));
    locationFinding = `Textual location overlap scored ${locationSimilarity}% between "${lost.locationText}" and "${found.locationText}".`;
  }

  // Agent 4: Time Detective
  const diffHours = (found.foundAt.getTime() - lost.lastSeenAt.getTime()) / (1000 * 60 * 60);
  let timeSimilarity = 50;
  let timeFinding = '';
  if (diffHours >= -2 && diffHours <= 6) {
    timeSimilarity = 97;
    timeFinding = `Found within ${Math.max(0, Math.round(diffHours))} hours of last-seen timestamp.`;
  } else if (diffHours > 6 && diffHours <= 24) {
    timeSimilarity = 90;
    timeFinding = `Found within same 24-hour window (${Math.round(diffHours)}h elapsed).`;
  } else if (diffHours > 24 && diffHours <= 72) {
    timeSimilarity = 74;
    timeFinding = `Found ${Math.round(diffHours / 24)} days after reported loss.`;
  } else if (diffHours < -2) {
    timeSimilarity = 22;
    timeFinding = `Found timestamp precedes reported loss by ${Math.abs(Math.round(diffHours))}h (low temporal alignment).`;
  } else {
    timeSimilarity = 45;
    timeFinding = `Temporal gap of ${Math.round(diffHours / 24)} days between reports.`;
  }

  // Category & Color Baseline
  const categorySame = lost.category.toLowerCase() === found.category.toLowerCase();
  const adjacentBagElectronics =
    (lost.category === 'Bags' && found.category === 'Laptops') ||
    (lost.category === 'Laptops' && found.category === 'Bags') ||
    (lost.category === 'Electronics' && (found.category === 'Mobile Phones' || found.category === 'Watches')) ||
    (found.category === 'Electronics' && (lost.category === 'Mobile Phones' || lost.category === 'Watches'));
  const categorySimilarity = categorySame ? 98 : adjacentBagElectronics ? 76 : 30;

  const lostColors = extractColorFamilies(`${lost.itemName} ${lost.description}`, lost.imageAnalysis);
  const foundColors = extractColorFamilies(
    `${found.itemName} ${found.visibleCharacteristics} ${found.description}`,
    found.imageAnalysis,
  );
  const sharedColors = Array.from(lostColors).filter((c) => foundColors.has(c));

  // Try Gemini Multimodal + Semantic Reasoning (Agents 1, 2, 5)
  if (isGeminiConfigured()) {
    try {
      const ai = getGeminiClient();
      const lostImg = await resolveImagePart(lost.imageUrl);
      const foundImg = await resolveImagePart(found.imageUrl);
      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];

      if (lostImg) parts.push(lostImg);
      if (foundImg) parts.push(foundImg);

      parts.push({
        text: `You are the Multi-Agent Match Coordinator (combining Image Detective and Description Detective).
Compare these two campus Lost & Found reports. Do NOT expose private details or grant ownership automatically; only score similarity and explain visible/semantic alignment.

LOST REPORT #${lost.id}:
- Name: ${lost.itemName}
- Category: ${lost.category}
- Description: ${lost.description}
- Visual Analysis: ${JSON.stringify(lost.imageAnalysis ?? {})}

FOUND REPORT #${found.id}:
- Name: ${found.itemName}
- Category: ${found.category}
- Visible Characteristics: ${found.visibleCharacteristics}
- Description: ${found.description}
- Visual Analysis: ${JSON.stringify(found.imageAnalysis ?? {})}

SIGNAL CONTEXT:
- Shared Color Families: ${sharedColors.length ? sharedColors.join(', ') : 'None explicit'}
- Location Score: ${locationSimilarity}% (${locationFinding})
- Time Score: ${timeSimilarity}% (${timeFinding})

Return realistic 0-100 similarity scores and crisp agent findings.`,
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              imageSimilarity: { type: Type.INTEGER },
              descriptionSimilarity: { type: Type.INTEGER },
              visualFeaturesMatch: { type: Type.STRING },
              imageDetectiveFindings: { type: Type.STRING },
              descriptionDetectiveFindings: { type: Type.STRING },
              coordinatorExplanation: { type: Type.STRING },
            },
            required: [
              'imageSimilarity',
              'descriptionSimilarity',
              'visualFeaturesMatch',
              'imageDetectiveFindings',
              'descriptionDetectiveFindings',
              'coordinatorExplanation',
            ],
          },
        },
      });

      const result = JSON.parse((response.text ?? '{}').trim()) as {
        imageSimilarity: number;
        descriptionSimilarity: number;
        visualFeaturesMatch: string;
        imageDetectiveFindings: string;
        descriptionDetectiveFindings: string;
        coordinatorExplanation: string;
      };

      const imageSim = Math.max(0, Math.min(100, result.imageSimilarity));
      const descSim = Math.max(0, Math.min(100, result.descriptionSimilarity));

      const confidenceScore = Math.round(
        imageSim * 0.28 +
          descSim * 0.30 +
          categorySimilarity * 0.14 +
          locationSimilarity * 0.16 +
          timeSimilarity * 0.12,
      );

      return {
        confidenceScore,
        imageSimilarity: imageSim,
        categorySimilarity,
        descriptionSimilarity: descSim,
        locationSimilarity,
        timeSimilarity,
        visualFeaturesMatch: result.visualFeaturesMatch,
        explanation: result.coordinatorExplanation,
        analysisMode: 'gemini_ai',
        agentLogs: [
          {
            agentName: 'Image Detective',
            taskTitle: `Visual comparison #${lost.id} ↔ #${found.id}`,
            findings: result.imageDetectiveFindings,
            scoreContribution: imageSim,
          },
          {
            agentName: 'Description Detective',
            taskTitle: `Semantic NLP comparison #${lost.id} ↔ #${found.id}`,
            findings: result.descriptionDetectiveFindings,
            scoreContribution: descSim,
          },
          {
            agentName: 'Location Detective',
            taskTitle: 'Campus spatial check',
            findings: locationFinding,
            scoreContribution: locationSimilarity,
          },
          {
            agentName: 'Time Detective',
            taskTitle: 'Timeline window alignment',
            findings: timeFinding,
            scoreContribution: timeSimilarity,
          },
          {
            agentName: 'Match Coordinator',
            taskTitle: `Synthesized match score (${confidenceScore}%)`,
            findings: result.coordinatorExplanation,
            scoreContribution: confidenceScore,
          },
        ],
      };
    } catch (error) {
      console.error('Gemini multi-agent match failed, using heuristic fallback:', error);
    }
  }

  // Deterministic Heuristic Fallback (clearly marked heuristic_fallback)
  const lostTokens = tokenize(`${lost.itemName} ${lost.description}`);
  const foundTokens = tokenize(
    `${found.itemName} ${found.visibleCharacteristics} ${found.description}`,
  );
  const rawDescOverlap = jaccardSimilarity(lostTokens, foundTokens);
  const descriptionSimilarity = categorySame
    ? Math.min(96, Math.max(30, rawDescOverlap + 35))
    : Math.min(82, rawDescOverlap + 15);

  const colorPenaltyOrBoost =
    sharedColors.length > 0
      ? sharedColors.length * 18
      : lostColors.size > 0 && foundColors.size > 0
        ? -14
        : 0;

  const imageSimilarity = Math.min(
    94,
    Math.max(
      20,
      Math.round((categorySame ? 54 : 26) + colorPenaltyOrBoost + rawDescOverlap * 0.28),
    ),
  );

  const confidenceScore = Math.round(
    imageSimilarity * 0.25 +
      descriptionSimilarity * 0.30 +
      categorySimilarity * 0.15 +
      locationSimilarity * 0.15 +
      timeSimilarity * 0.15,
  );

  const sharedKeywords = Array.from(lostTokens).filter((t) => foundTokens.has(t)).slice(0, 5);
  const visualFeaturesMatch = sharedColors.length
    ? `Matched color family (${sharedColors.join(', ')}) and attributes (${sharedKeywords.join(', ') || lost.category}).`
    : sharedKeywords.length
      ? `Shared attributes detected: ${sharedKeywords.join(', ')} (simulated heuristic match).`
      : `Category profile comparison (${lost.category} vs ${found.category}).`;

  const explanation = `Simulated heuristic synthesis: ${categorySame ? 'exact category match' : 'related category'}, ${sharedColors.length ? `shared color (${sharedColors.join(', ')})` : 'neutral color profile'}, ${locationSimilarity}% spatial proximity, and ${timeSimilarity}% time alignment. Connect GEMINI_API_KEY for full multimodal vision reasoning.`;

  return {
    confidenceScore,
    imageSimilarity,
    categorySimilarity,
    descriptionSimilarity,
    locationSimilarity,
    timeSimilarity,
    visualFeaturesMatch,
    explanation,
    analysisMode: 'heuristic_fallback',
    agentLogs: [
      {
        agentName: 'Image Detective',
        taskTitle: `Visual & color check #${lost.id} ↔ #${found.id}`,
        findings: sharedColors.length
          ? `Matched color family: ${sharedColors.join(', ')} (${imageSimilarity}%).`
          : `Simulated visual scoring (${imageSimilarity}%) from category/attribute cues.`,
        scoreContribution: imageSimilarity,
      },
      {
        agentName: 'Description Detective',
        taskTitle: `Keyword & synonym match #${lost.id} ↔ #${found.id}`,
        findings: sharedKeywords.length
          ? `Matched normalized terms: ${sharedKeywords.join(', ')}.`
          : 'Low lexical overlap; weighted by category context.',
        scoreContribution: descriptionSimilarity,
      },
      {
        agentName: 'Location Detective',
        taskTitle: 'Campus spatial check',
        findings: locationFinding,
        scoreContribution: locationSimilarity,
      },
      {
        agentName: 'Time Detective',
        taskTitle: 'Timeline window alignment',
        findings: timeFinding,
        scoreContribution: timeSimilarity,
      },
      {
        agentName: 'Match Coordinator',
        taskTitle: `Weighted fallback synthesis (${confidenceScore}%)`,
        findings: explanation,
        scoreContribution: confidenceScore,
      },
    ],
  };
}

// Agent 6: Verification Agent (Question Generation)
export async function generateVerificationQuestionsForMatch(params: {
  itemName: string;
  category: string;
  privateDetails: string;
  foundVisibleCharacteristics: string;
  foundPrivateCustodyNotes?: string | null;
}): Promise<Array<{ questionText: string; expectedClueSummary: string }>> {
  if (isGeminiConfigured()) {
    try {
      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `You are Agent 6 (Verification Agent) for a campus Lost & Found platform.
Generate 3 concise ownership verification questions for a claimant trying to recover a ${params.category} (${params.itemName}).
CRITICAL SECURITY RULE: Never leak or hint at the secret answer inside the question text. Ask open-ended questions whose answers can be checked against the private details below.

Owner's Private Identifying Details: ${params.privateDetails}
Finder's Private Custody Notes: ${params.foundPrivateCustodyNotes ?? 'None provided'}
Publicly Visible Characteristics (avoid asking only what is already public): ${params.foundVisibleCharacteristics}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                questionText: { type: Type.STRING },
                expectedClueSummary: { type: Type.STRING },
              },
              required: ['questionText', 'expectedClueSummary'],
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '[]').trim()) as Array<{
        questionText: string;
        expectedClueSummary: string;
      }>;
      if (parsed.length > 0) {
        return parsed.slice(0, 3);
      }
    } catch (error) {
      console.error('Gemini Verification Agent question fallback:', error);
    }
  }

  return [
    {
      questionText: `What unique personal item, tag, sticker, or inside-pocket contents were inside or attached to your ${params.itemName}?`,
      expectedClueSummary: params.privateDetails,
    },
    {
      questionText: `Describe any specific wear marks, serial digits, engraving, or custom accessories not visible in a standard photo.`,
      expectedClueSummary: `${params.privateDetails} ${params.foundPrivateCustodyNotes ?? ''}`.trim(),
    },
    {
      questionText: `What exact sub-area or activity were you doing right before you noticed the ${params.itemName} was missing?`,
      expectedClueSummary: params.privateDetails,
    },
  ];
}

// Agent 6: Verification Agent (Answer Grading)
export async function evaluateClaimantAnswers(params: {
  privateDetails: string;
  foundPrivateCustodyNotes?: string | null;
  qaPairs: Array<{ questionText: string; expectedClueSummary: string; answerText: string }>;
}): Promise<{
  overallScore: number;
  summary: string;
  escalateToAdmin: boolean;
  perQuestionScores: Array<{ score: number; notes: string }>;
  analysisMode: 'gemini_ai' | 'heuristic_fallback';
}> {
  if (isGeminiConfigured()) {
    try {
      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `You are Agent 6 (Verification Agent). Grade the claimant's ownership verification answers against the true private report details.
Be strict against vague/generic guesses. If the evidence is partial or ambiguous (score 40-79), set escalateToAdmin = true.

True Private Owner Details: ${params.privateDetails}
Finder Private Custody Notes: ${params.foundPrivateCustodyNotes ?? 'None'}

Claimant Q&A:
${params.qaPairs
  .map(
    (q, idx) =>
      `Q${idx + 1}: ${q.questionText}\nExpected Clue: ${q.expectedClueSummary}\nClaimant Answer: ${q.answerText}`,
  )
  .join('\n\n')}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallScore: { type: Type.INTEGER },
              summary: { type: Type.STRING },
              escalateToAdmin: { type: Type.BOOLEAN },
              perQuestionScores: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    score: { type: Type.INTEGER },
                    notes: { type: Type.STRING },
                  },
                  required: ['score', 'notes'],
                },
              },
            },
            required: ['overallScore', 'summary', 'escalateToAdmin', 'perQuestionScores'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        overallScore: number;
        summary: string;
        escalateToAdmin: boolean;
        perQuestionScores: Array<{ score: number; notes: string }>;
      };

      return {
        ...parsed,
        overallScore: Math.max(0, Math.min(100, parsed.overallScore)),
        analysisMode: 'gemini_ai',
      };
    } catch (error) {
      console.error('Gemini Verification evaluation fallback:', error);
    }
  }

  const refTokens = tokenize(`${params.privateDetails} ${params.foundPrivateCustodyNotes ?? ''}`);
  const perQuestionScores = params.qaPairs.map((pair) => {
    const ansTokens = tokenize(pair.answerText);
    const expectedTokens = tokenize(pair.expectedClueSummary);
    const unionRef = new Set([...refTokens, ...expectedTokens]);
    let matches = 0;
    for (const t of ansTokens) {
      if (unionRef.has(t)) matches++;
    }
    const score =
      ansTokens.size === 0
        ? 0
        : Math.min(95, Math.max(20, Math.round((matches / Math.max(2, Math.min(5, unionRef.size))) * 100)));
    return {
      score,
      notes:
        matches > 0
          ? `Simulated clue check matched ${matches} private detail keyword(s).`
          : 'Simulated clue check found limited overlap; flagged for human verification.',
    };
  });

  const overallScore = Math.round(
    perQuestionScores.reduce((acc, s) => acc + s.score, 0) / Math.max(1, perQuestionScores.length),
  );
  const escalateToAdmin = overallScore < 80;

  return {
    overallScore,
    summary: escalateToAdmin
      ? `Simulated verification scored ${overallScore}%. Escalated to Campus Administrator for final ownership review.`
      : `Simulated verification scored ${overallScore}% based on private detail overlap. Ready for administrator approval.`,
    escalateToAdmin,
    perQuestionScores,
    analysisMode: 'heuristic_fallback',
  };
}
