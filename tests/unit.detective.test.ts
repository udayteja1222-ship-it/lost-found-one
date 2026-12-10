import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createSessionToken,
  hashPassword,
  verifyPassword,
  verifySessionToken,
} from '../src/lib/auth-tokens.ts';
import {
  parsePositiveInt,
  sanitizeText,
  validateEmail,
  validateImageInput,
} from '../src/lib/validators.ts';
import {
  evaluateClaimantAnswers,
  extractColorFamilies,
  generateVerificationQuestionsForMatch,
  haversineMeters,
  jaccardSimilarity,
  quickCandidatePreFilter,
  runMultiAgentMatchPipeline,
  tokenize,
} from '../src/services/geminiDetective.ts';
import { detectDuplicateLostReport } from '../src/services/matchEngine.ts';

// Minimal valid 1x1 PNG buffer
const VALID_PNG_BASE64 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// Minimal valid JPEG magic bytes (SOI + APP0 + EOI padded to > 12 bytes)
const VALID_JPEG_BASE64 =
  'data:image/jpeg;base64,' +
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]).toString('base64');

describe('Security & Input Validators', () => {
  it('validates positive integers and sanitizes strings safely', () => {
    assert.equal(parsePositiveInt('42'), 42);
    assert.equal(parsePositiveInt(0), null);
    assert.equal(parsePositiveInt('-5'), null);
    assert.equal(parsePositiveInt('abc'), null);
    assert.equal(sanitizeText('  hello world  ', 5), 'hello');
    assert.equal(validateEmail(' Student@Campus.EDU '), 'student@campus.edu');
    assert.equal(validateEmail('not-an-email'), null);
  });

  it('verifies real image magic bytes and blocks spoofed uploads or path traversal', () => {
    assert.equal(validateImageInput(VALID_PNG_BASE64), VALID_PNG_BASE64);
    assert.equal(validateImageInput(VALID_JPEG_BASE64), VALID_JPEG_BASE64);
    assert.equal(
      validateImageInput('/src/assets/images/item_black_backpack_1796891854132.jpg'),
      '/src/assets/images/item_black_backpack_1796891854132.jpg',
    );

    // Spoofed PNG prefix containing plain text bytes
    const spoofed = 'data:image/png;base64,' + Buffer.from('not really a png file at all').toString('base64');
    assert.throws(() => validateImageInput(spoofed), /do not match/);

    // Path traversal blocked
    assert.throws(
      () => validateImageInput('/src/assets/images/../../server.ts'),
      /Invalid asset image path/,
    );
  });

  it('hashes passwords with scrypt and verifies HMAC bearer tokens', async () => {
    const hash = await hashPassword('CampusPass2026!');
    assert.equal(await verifyPassword('CampusPass2026!', hash), true);
    assert.equal(await verifyPassword('WrongPass2026!', hash), false);

    const token = createSessionToken({
      uid: 'local:test-1',
      userId: 7,
      email: 'test@campus.edu',
      role: 'student',
    });
    const decoded = verifySessionToken(token);
    assert.ok(decoded);
    assert.equal(decoded.userId, 7);
    assert.equal(decoded.role, 'student');

    // Tampered token must fail verification
    const tampered = token.slice(0, -4) + 'aaaa';
    assert.equal(verifySessionToken(tampered), null);
  });
});

describe('AI Detective Matching & Verification Logic', () => {
  it('normalizes synonyms and color families for matching', () => {
    const t1 = tokenize('Black commuter backpack');
    const t2 = tokenize('Charcoal laptop bag');
    assert.ok(t1.has('backpack'));
    assert.ok(t2.has('backpack'));
    assert.ok(jaccardSimilarity(t1, t2) > 30);

    const colors = extractColorFamilies('Espresso leather wallet with brass clasp');
    assert.ok(colors.has('brown'));
    assert.ok(colors.has('gold'));
  });

  it('computes accurate campus Haversine distance and candidate pre-filter', () => {
    const meters = haversineMeters(37.8722, -122.2595, 37.8725, -122.2591);
    assert.ok(meters > 20 && meters < 80);

    assert.equal(
      quickCandidatePreFilter(
        { itemName: 'Black backpack', category: 'Bags', description: 'Nylon commuter pack' },
        {
          itemName: 'Black laptop bag',
          category: 'Bags',
          visibleCharacteristics: 'Black zippers',
          description: 'Found near library',
        },
      ),
      true,
    );

    assert.equal(
      quickCandidatePreFilter(
        { itemName: 'Gold wristwatch', category: 'Watches', description: 'Analog dial' },
        {
          itemName: 'Calculus textbook',
          category: 'Books',
          visibleCharacteristics: 'Hardcover blue',
          description: 'Math 53 book',
        },
      ),
      false,
    );
  });

  it('scores high confidence for matching backpack/laptop bag near library and low for unrelated items', async () => {
    const tLost = new Date('2026-12-09T10:00:00Z');
    const tFound = new Date('2026-12-09T12:00:00Z');

    const highMatch = await runMultiAgentMatchPipeline({
      lost: {
        id: 1,
        itemName: 'Black commuter backpack',
        category: 'Bags',
        description: 'Matte black nylon backpack with diagonal front zipper',
        locationText: 'Central Science Library',
        lastSeenAt: tLost,
        imageUrl: null,
        imageAnalysis: { primaryColors: ['black'] },
        latitude: 37.8722,
        longitude: -122.2595,
      },
      found: {
        id: 2,
        itemName: 'Black laptop bag',
        category: 'Bags',
        visibleCharacteristics: 'Black nylon backpack with front zip',
        description: 'Found outside library plaza benches',
        locationText: 'Near Main Library Plaza',
        foundAt: tFound,
        imageUrl: null,
        imageAnalysis: { primaryColors: ['black'] },
        latitude: 37.8725,
        longitude: -122.2591,
      },
    });

    assert.ok(highMatch.confidenceScore >= 80, `Expected >=80, got ${highMatch.confidenceScore}`);
    assert.equal(highMatch.agentLogs.length, 5);
    assert.ok(highMatch.explanation.length > 20);

    const lowMatch = await runMultiAgentMatchPipeline({
      lost: {
        id: 1,
        itemName: 'Silver MacBook laptop',
        category: 'Laptops',
        description: 'Silver 14-inch aluminum ultrabook',
        locationText: 'Engineering Hall North',
        lastSeenAt: tLost,
        imageUrl: null,
        imageAnalysis: { primaryColors: ['silver'] },
        latitude: 37.8741,
        longitude: -122.2582,
      },
      found: {
        id: 3,
        itemName: 'Red plastic water bottle',
        category: 'Accessories',
        visibleCharacteristics: 'Bright red sports bottle',
        description: 'Left on gym bleachers',
        locationText: 'Campus Recreation Center',
        foundAt: new Date('2026-12-01T08:00:00Z'),
        imageUrl: null,
        imageAnalysis: { primaryColors: ['red'] },
        latitude: 37.8754,
        longitude: -122.2612,
      },
    });

    assert.ok(lowMatch.confidenceScore < 52, `Expected <52, got ${lowMatch.confidenceScore}`);
  });

  it('detects duplicate active reports cleanly', () => {
    const check = detectDuplicateLostReport(
      {
        itemName: 'Matte black commuter pack',
        description: 'Matte black nylon backpack with gunmetal diagonal zipper',
        category: 'Bags',
      },
      [
        {
          itemName: 'Black commuter backpack',
          description: 'Matte black nylon backpack with gunmetal diagonal zipper',
          category: 'Bags',
          status: 'Lost',
        },
      ],
    );
    assert.equal(check.isDuplicate, true);
  });

  it('generates blind verification questions without leaking secret answers and escalates ambiguous claims', async () => {
    const secretClue = 'SanDisk 128GB flash drive and CS-188 Moleskine notebook';
    const questions = await generateVerificationQuestionsForMatch({
      itemName: 'Black backpack',
      category: 'Bags',
      privateDetails: secretClue,
      foundVisibleCharacteristics: 'Black nylon zipper bag',
    });

    assert.ok(questions.length >= 2);
    for (const q of questions) {
      assert.equal(q.questionText.includes('SanDisk'), false);
      assert.equal(q.questionText.includes('CS-188'), false);
    }

    const strongEval = await evaluateClaimantAnswers({
      privateDetails: secretClue,
      qaPairs: [
        {
          questionText: questions[0].questionText,
          expectedClueSummary: questions[0].expectedClueSummary,
          answerText: 'Silver SanDisk 128GB flash drive and blue Moleskine CS-188 notebook',
        },
      ],
    });
    assert.ok(strongEval.overallScore >= 70);

    const weakEval = await evaluateClaimantAnswers({
      privateDetails: secretClue,
      qaPairs: [
        {
          questionText: questions[0].questionText,
          expectedClueSummary: questions[0].expectedClueSummary,
          answerText: 'I think maybe some papers',
        },
      ],
    });
    assert.equal(weakEval.escalateToAdmin, true);
    assert.ok(weakEval.overallScore < strongEval.overallScore);
  });
});
