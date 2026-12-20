/**
 * Isolated P2 Verification Script (Clearly Separated by Execution Scope)
 *
 * Scope INCLUDED here:
 *  - Suite 1 [PURE LOGIC]: P2-LEVEL 6-level difficulty scale & non-destructive legacy mapping
 *  - Suite 2 [PURE LOGIC]: P2-ANSWER deterministic zero-eval rule grader (all 9 QC-verified sample types)
 *  - Suite 3 [PURE LOGIC]: P2-EVIDENCE classification (legacy unknown honesty, hints, reveal, <=4s neutral flag, 3-step hints)
 *  - Suite 4 [SQLITE-ONLY EXPRESS — NOT LIVE FIREBASE/FIRESTORE]: P2-ATTEMPT (Practice firstAttempt lock & retries),
 *            P2-EVIDENCE (confidence/hints/neutral notes), P2-TIME (server deadlineAt 409 enforcement & hint stripping)
 *
 * Scope EXCLUDED here (must be verified separately against Live Firebase / Browser Preview):
 *  - Live Firebase Auth & Firestore Rules
 *  - Real browser tab-switch / blur / fullscreen deduplication UX & confidence/hint UI interaction
 *
 * Strictly uses in-memory SQLite (:memory:) and synthetic test users — never touches data/auth.db or live Firestore.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { getAuthDatabase } from '../server/db.ts';
import { sha256Hex } from '../server/authCrypto.ts';
import { createSecureExamRouter } from '../server/secureExamRoutes.ts';
import {
  DIFFICULTY_6_LABELS,
  DIFFICULTY_6_ORDER,
  mapDifficultyToLevel6,
  type Difficulty,
  type ExamSession,
  type QuestionAttempt,
} from '../src/types/exam.ts';
import {
  QC_VERIFIED_P2_RULE_SAMPLES,
  classifyAttemptEvidence,
  deriveThreeStepHints,
  gradeRuleBasedAnswer,
  normalizeAllowlistText,
  normalizeThaiDigits,
  parseStrictRational,
} from '../src/lib/ruleAnswerGrader.ts';

function seedSyntheticUser(
  db: ReturnType<typeof getAuthDatabase>,
  user: { id: string; username: string; email: string; displayName: string; role: 'STUDENT' | 'PARENT' }
): string {
  const nowIso = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (
      id, username, email, display_name, role, status, auth_provider,
      email_verified, parental_consent_accepted, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'ACTIVE', 'local', 1, 1, ?, ?)
  `).run(user.id, user.username, user.email, user.displayName, user.role, nowIso, nowIso);

  const rawToken = `p2_test_tok_${user.id}_${crypto.randomBytes(16).toString('hex')}`;
  const expiresAt = new Date(Date.now() + 3600_000).toISOString();
  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_seen_at, ip_address, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, '127.0.0.1', 'verify-p2')
  `).run(`sess_${crypto.randomUUID()}`, user.id, sha256Hex(rawToken), expiresAt, nowIso, nowIso);
  return rawToken;
}

async function startIsolatedSecureServer(db: ReturnType<typeof getAuthDatabase>) {
  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createSecureExamRouter(db, {
      sessionCookieName: 'm1_p2_test_session',
    })
  );
  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

async function apiReq<T = any>(
  baseUrl: string,
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SmartM1Client',
  };
  if (opts.token) {
    headers.Cookie = `m1_p2_test_session=${opts.token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  return { status: res.status, data };
}

function runSuite1Level6Mapping() {
  assert.equal(DIFFICULTY_6_ORDER.length, 6, 'Must define exactly 6 ordered difficulty levels');
  for (const lvl of DIFFICULTY_6_ORDER) {
    assert.ok(DIFFICULTY_6_LABELS[lvl] && DIFFICULTY_6_LABELS[lvl].length > 0, `Missing label for ${lvl}`);
  }

  const expectedLegacyMap: Array<[Difficulty, string]> = [
    ['BASIC', 'EASY'],
    ['NORMAL', 'MEDIUM'],
    ['ADVANCED', 'HARD'],
    ['HARD', 'VERY_HARD'],
    ['EXPERT', 'CHALLENGE'],
  ];
  for (const [legacy, expectedLevel6] of expectedLegacyMap) {
    const mapped = mapDifficultyToLevel6(legacy);
    assert.equal(mapped.level6, expectedLevel6, `Legacy ${legacy} must map to ${expectedLevel6}`);
    assert.equal(mapped.legacyDifficulty, legacy, 'Non-destructive mapping must preserve legacyDifficulty');
    assert.equal(mapped.mappedByRule, true);
  }

  // Explicit level6 overrides legacy mapping (e.g., VERY_EASY onboarding question stored with BASIC legacy field)
  const explicit = mapDifficultyToLevel6('BASIC', 'VERY_EASY');
  assert.equal(explicit.level6, 'VERY_EASY');
  assert.equal(explicit.legacyDifficulty, 'BASIC');
  assert.equal(explicit.mappedByRule, false);

  console.log('[PASS][PURE LOGIC] Suite 1 (P2-LEVEL): 6-level scale & non-destructive legacy mapping');
}

function runSuite2DeterministicRuleGrader() {
  // Normalization & zero-eval safety checks
  assert.equal(normalizeThaiDigits('๑๒๓.๔๕/๖'), '123.45/6');
  assert.equal(normalizeAllowlistText('  คลอโรพลาสต์  '), 'คลอโรพลาสต์');
  assert.equal(parseStrictRational('10+6.5'), null, 'Must never evaluate arithmetic expressions (zero eval)');
  assert.equal(parseStrictRational('process.exit(1)'), null, 'Must reject arbitrary code strings');
  assert.equal(parseStrictRational('1/0'), null, 'Must reject division by zero');

  const mixed = parseStrictRational('1 1/2');
  assert.ok(mixed && mixed.num === 3 && mixed.den === 2 && mixed.isReduced === true);

  const byId = new Map(QC_VERIFIED_P2_RULE_SAMPLES.map((s) => [s.id, s.rule]));
  assert.equal(QC_VERIFIED_P2_RULE_SAMPLES.length, 9, 'All 9 QC-verified P2 sample rules must be present');

  // 1. numeric
  const numericRule = byId.get('p2-sample-numeric')!;
  assert.equal(gradeRuleBasedAnswer(numericRule, { textAnswer: '16.5' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(numericRule, { textAnswer: '๑๖.๕๐' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(numericRule, { textAnswer: '16.505' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(numericRule, { textAnswer: '10+6.5' }).isCorrect, false);
  assert.equal(gradeRuleBasedAnswer(numericRule, { textAnswer: '17' }).isCorrect, false);

  // 2. fraction (equivalent + decimal allowed)
  const fracEquiv = byId.get('p2-sample-fraction-equiv')!;
  assert.equal(gradeRuleBasedAnswer(fracEquiv, { textAnswer: '1/2' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(fracEquiv, { textAnswer: '2/4' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(fracEquiv, { textAnswer: '0.5' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(fracEquiv, { textAnswer: '๒/๔' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(fracEquiv, { textAnswer: '1/3' }).isCorrect, false);

  // 3. fraction (requireReduced: true, allowDecimal: false)
  const fracReduced = byId.get('p2-sample-fraction-reduced')!;
  assert.equal(gradeRuleBasedAnswer(fracReduced, { textAnswer: '3/4' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(fracReduced, { textAnswer: '6/8' }).isCorrect, false);
  assert.equal(gradeRuleBasedAnswer(fracReduced, { textAnswer: '6/8' }).reasonCode, 'FRACTION_NOT_REDUCED');
  assert.equal(gradeRuleBasedAnswer(fracReduced, { textAnswer: '0.75' }).isCorrect, false);
  assert.equal(gradeRuleBasedAnswer(fracReduced, { textAnswer: '0.75' }).reasonCode, 'DECIMAL_NOT_ALLOWED');

  // Mixed number equivalence check
  assert.equal(
    gradeRuleBasedAnswer(
      { kind: 'fraction', expected: ['3/2'], allowEquivalent: true, allowDecimal: true },
      { textAnswer: '1 1/2' }
    ).isCorrect,
    true
  );

  // 4. numeric_unit (Thai/SI conversion + missing/wrong unit rejection)
  const numUnit = byId.get('p2-sample-numeric-unit')!;
  assert.equal(gradeRuleBasedAnswer(numUnit, { textAnswer: '150 ซม.' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(numUnit, { textAnswer: '๑๕๐ เซนติเมตร' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(numUnit, { textAnswer: '1.5 ม.' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(numUnit, { textAnswer: '1.5 m' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(numUnit, { textAnswer: '150' }).reasonCode, 'MISSING_UNIT');
  assert.equal(gradeRuleBasedAnswer(numUnit, { textAnswer: '150 กม.' }).reasonCode, 'WRONG_UNIT');

  // 5. short_answer (strict allowlist — no sloppy fuzzy matching)
  const shortRule = byId.get('p2-sample-short-answer')!;
  assert.equal(gradeRuleBasedAnswer(shortRule, { textAnswer: '  คลอโรพลาสต์ ' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(shortRule, { textAnswer: 'Chloroplast' }).isCorrect, true);
  assert.equal(gradeRuleBasedAnswer(shortRule, { textAnswer: 'คลอโรพลาส' }).isCorrect, false, 'Strict allowlist must reject typos');

  // 6. step_fill
  const stepRule = byId.get('p2-sample-step-fill')!;
  assert.equal(
    gradeRuleBasedAnswer(stepRule, { structuredAnswer: { steps: { step1: '10', step2: '๕' } } }).isCorrect,
    true
  );
  assert.equal(
    gradeRuleBasedAnswer(stepRule, { structuredAnswer: { steps: { step1: '10', step2: '6' } } }).isCorrect,
    false
  );

  // 7. matching
  const matchRule = byId.get('p2-sample-matching')!;
  assert.equal(
    gradeRuleBasedAnswer(matchRule, {
      structuredAnswer: { pairs: { triangle: 'half_bh', rectangle: 'wl', circle: 'pi_r2' } },
    }).isCorrect,
    true
  );
  assert.equal(
    gradeRuleBasedAnswer(matchRule, {
      structuredAnswer: { pairs: { triangle: 'wl', rectangle: 'half_bh', circle: 'pi_r2' } },
    }).isCorrect,
    false
  );

  // 8. ordering
  const orderRule = byId.get('p2-sample-ordering')!;
  assert.equal(
    gradeRuleBasedAnswer(orderRule, { structuredAnswer: { order: ['1/4', '1/2', '3/4'] } }).isCorrect,
    true
  );
  assert.equal(
    gradeRuleBasedAnswer(orderRule, { textAnswer: '1/4, 1/2, 3/4' }).isCorrect,
    true
  );
  assert.equal(
    gradeRuleBasedAnswer(orderRule, { structuredAnswer: { order: ['1/2', '1/4', '3/4'] } }).isCorrect,
    false
  );

  // 9. answer_reason (both numeric answer AND reasonId required)
  const arRule = byId.get('p2-sample-answer-reason')!;
  assert.equal(
    gradeRuleBasedAnswer(arRule, {
      structuredAnswer: { answerText: '100 องศาเซลเซียส', reasonId: 'latent_heat' },
    }).isCorrect,
    true
  );
  assert.equal(
    gradeRuleBasedAnswer(arRule, {
      structuredAnswer: { answerText: '100', reasonId: 'wrong_reason' },
    }).reasonCode,
    'REASON_PART_INCORRECT'
  );
  assert.equal(
    gradeRuleBasedAnswer(arRule, {
      structuredAnswer: { answerText: '90', reasonId: 'latent_heat' },
    }).reasonCode,
    'ANSWER_PART_INCORRECT'
  );

  console.log('[PASS][PURE LOGIC] Suite 2 (P2-ANSWER): All 9 deterministic zero-eval rule formats verified');
}

function runSuite3EvidenceAndHints() {
  const baseAttempt = (overrides: Partial<QuestionAttempt>): QuestionAttempt => ({
    questionId: 'MATH-001',
    selectedIndex: 0,
    isCorrect: true,
    isUnknown: false,
    skipped: false,
    flagged: false,
    timeSpentSec: 18,
    answeredAt: '2026-12-12T05:00:00.000Z',
    ...overrides,
  });

  // 1. Legacy pre-P2 attempt (no assistanceTracked) MUST be unknown — never claimed independent!
  const legacyRes = classifyAttemptEvidence(baseAttempt({ assistanceTracked: undefined, isCorrect: true }));
  assert.equal(legacyRes.assistanceStatus, 'unknown', 'Legacy attempt must strictly report assistanceStatus: unknown');
  assert.equal(legacyRes.evidenceStatus, 'legacy_untracked_correct', 'Legacy attempt must never claim independent_correct');
  assert.equal(legacyRes.needsVerification, false);

  // 2. P2 independent correct (no hint, no reveal)
  const indepRes = classifyAttemptEvidence(
    baseAttempt({ assistanceTracked: true, hintsUsedCount: 0, isCorrect: true })
  );
  assert.equal(indepRes.assistanceStatus, 'none');
  assert.equal(indepRes.evidenceStatus, 'independent_correct');

  // 3. P2 assisted correct (hinted)
  const hintedRes = classifyAttemptEvidence(
    baseAttempt({ assistanceTracked: true, hintsUsedCount: 1, isCorrect: true })
  );
  assert.equal(hintedRes.assistanceStatus, 'hinted');
  assert.equal(hintedRes.evidenceStatus, 'assisted_correct');

  // 4. P2 assisted correct (retry after reveal)
  const revealedRes = classifyAttemptEvidence(
    baseAttempt({ assistanceTracked: true, isRetryAfterReveal: true, isCorrect: true })
  );
  assert.equal(revealedRes.assistanceStatus, 'revealed');
  assert.equal(revealedRes.evidenceStatus, 'assisted_correct');

  // 5. Unknown self-reported vs Unanswered strictly separated
  const unknownRes = classifyAttemptEvidence(
    baseAttempt({ selectedIndex: null, isUnknown: true, isCorrect: false, assistanceTracked: true })
  );
  assert.equal(unknownRes.evidenceStatus, 'unknown_self_reported');

  const unansweredRes = classifyAttemptEvidence(
    baseAttempt({ selectedIndex: null, skipped: true, isCorrect: null, assistanceTracked: true })
  );
  assert.equal(unansweredRes.evidenceStatus, 'unanswered');

  // 6. Rapid <=4s MCQ sets neutral needsVerification: true (and false for text input)
  const rapidMcq = classifyAttemptEvidence(
    baseAttempt({ assistanceTracked: true, timeSpentSec: 3, isCorrect: true }),
    { isTextInput: false }
  );
  assert.equal(rapidMcq.needsVerification, true);

  const rapidText = classifyAttemptEvidence(
    baseAttempt({ assistanceTracked: true, timeSpentSec: 3, isCorrect: true }),
    { isTextInput: true }
  );
  assert.equal(rapidText.needsVerification, false);

  // 7. 3-step progressive hints derivation
  const hints = deriveThreeStepHints({
    topic: 'เศษส่วนและทศนิยม',
    subtopic: 'การบวกเศษส่วน',
    hint: 'ทำตัวส่วนให้เท่ากันก่อนนำตัวเศษมาบวกกัน',
  });
  assert.equal(hints.length, 3);
  assert.ok(hints.every((h) => h.trim().length > 10), 'All 3 hint steps must be meaningful non-empty guidance');
  assert.notEqual(hints[0], hints[1]);
  assert.notEqual(hints[1], hints[2]);

  console.log('[PASS][PURE LOGIC] Suite 3 (P2-EVIDENCE): Legacy unknown honesty, assistance separation, <=4s neutral flag & 3-step hints');
}

async function runSuite4SqliteServerP2Flow() {
  const db = getAuthDatabase(':memory:');
  const studentToken = seedSyntheticUser(db, {
    id: 'p2_test_student',
    username: 'p2_test_student',
    email: 'p2.student@example.test',
    displayName: 'P2 Test Student',
    role: 'STUDENT',
  });
  const srv = await startIsolatedSecureServer(db);

  try {
    // ── PART A: Practice Mode (P2-ATTEMPT firstAttempt lock + retries + P2-EVIDENCE + sanitizer) ──
    const practiceCreated = await apiReq<{
      session: ExamSession;
      questions: Array<Record<string, unknown>>;
    }>(srv.baseUrl, '/api/exam/sessions', {
      method: 'POST',
      token: studentToken,
      body: { mode: 'practice', subject: 'math', count: 3, title: 'P2 Practice Isolation Test' },
    });
    assert.equal(practiceCreated.status, 201);
    const pSess = practiceCreated.data.session;
    const pQ0 = practiceCreated.data.questions[0];
    const pQ0Id = pSess.questionIds[0];

    // Sanitizer checks: level6 present, hints/hint available in practice, answer keys stripped
    assert.ok(typeof pQ0.level6 === 'string', 'Sanitized question must include P2 level6');
    assert.equal('correctIndex' in pQ0, false, 'Must never expose correctIndex before reveal');
    assert.equal('answerCheckRule' in pQ0, false, 'Must never expose answerCheckRule before reveal');
    assert.equal('explanation' in pQ0, false, 'Must never expose explanation before reveal');

    // First answer in Practice with confidence='unsure' and hintsUsedCount=2
    const firstAns = await apiReq<{
      ok: boolean;
      attempt: QuestionAttempt;
      revealed?: {
        isCorrect: boolean;
        correctIndex: number;
        explanation?: string;
      };
    }>(srv.baseUrl, `/api/exam/sessions/${encodeURIComponent(pSess.id)}/answer`, {
      method: 'POST',
      token: studentToken,
      body: {
        questionId: pQ0Id,
        selectedIndex: 0,
        confidence: 'unsure',
        hintsUsedCount: 2,
        hintEvents: [{ step: 1, at: new Date().toISOString() }, { step: 2, at: new Date().toISOString() }],
        timeSpentSec: 19,
        elapsedSec: 20,
        currentIndex: 0,
      },
    });
    assert.equal(firstAns.status, 200);
    assert.ok(firstAns.data.revealed, 'Practice answer must return revealed explanation');
    assert.ok(firstAns.data.attempt.firstAttempt, 'First Practice answer must lock firstAttempt snapshot');
    assert.equal(Boolean(firstAns.data.attempt.isRetryAfterReveal), false);
    assert.equal(firstAns.data.attempt.retryCount ?? 0, 0);
    const firstWasCorrect = firstAns.data.revealed.isCorrect;
    const revealedCorrectIdx = firstAns.data.revealed.correctIndex;
    if (firstWasCorrect) {
      assert.equal(
        firstAns.data.attempt.evidenceStatus,
        'assisted_correct',
        'Correct answer with hintsUsedCount=2 must classify as assisted_correct'
      );
    }

    // Retry AFTER reveal with a different choice (specifically the revealed correctIndex if first was wrong, or flipped choice)
    const retryChoice = firstWasCorrect ? (revealedCorrectIdx + 1) % 4 : revealedCorrectIdx;
    const retryAns = await apiReq<{
      ok: boolean;
      attempt: QuestionAttempt;
      revealed?: { isCorrect: boolean };
    }>(srv.baseUrl, `/api/exam/sessions/${encodeURIComponent(pSess.id)}/answer`, {
      method: 'POST',
      token: studentToken,
      body: {
        questionId: pQ0Id,
        selectedIndex: retryChoice,
        confidence: 'confident',
        hintsUsedCount: 2,
        timeSpentSec: 28,
        elapsedSec: 30,
        currentIndex: 0,
      },
    });
    assert.equal(retryAns.status, 200);
    assert.equal(retryAns.data.attempt.isRetryAfterReveal, true, 'Second answer after reveal must be marked isRetryAfterReveal');
    assert.equal(retryAns.data.attempt.retryCount, 1, 'retryCount must increment to 1');
    if (retryAns.data.revealed?.isCorrect) {
      assert.equal(
        retryAns.data.attempt.evidenceStatus,
        'assisted_correct',
        'Correct retry after reveal must classify as assisted_correct (not independent)'
      );
    }

    // Also answer Q1 cleanly with 0 hints to verify clean first-try Practice answer is NOT tainted by post-answer reveal
    const pQ1Id = pSess.questionIds[1];
    const cleanAns = await apiReq<{
      ok: boolean;
      attempt: QuestionAttempt;
      revealed?: { isCorrect: boolean };
    }>(srv.baseUrl, `/api/exam/sessions/${encodeURIComponent(pSess.id)}/answer`, {
      method: 'POST',
      token: studentToken,
      body: {
        questionId: pQ1Id,
        selectedIndex: 0,
        confidence: 'confident',
        hintsUsedCount: 0,
        timeSpentSec: 16,
        elapsedSec: 46,
        currentIndex: 1,
      },
    });
    assert.equal(cleanAns.status, 200);
    if (cleanAns.data.revealed?.isCorrect) {
      assert.equal(cleanAns.data.attempt.evidenceStatus, 'independent_correct');
    }

    // Submit Practice session and verify immutable firstAttempt snapshot was NEVER overwritten by retry
    const practiceSub = await apiReq<{ session: ExamSession }>(
      srv.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(pSess.id)}/submit`,
      { method: 'POST', token: studentToken, body: { elapsedSec: 50 } }
    );
    assert.equal(practiceSub.status, 200);
    const persistedAtt = practiceSub.data.session.attempts[pQ0Id];
    assert.ok(persistedAtt.firstAttempt, 'Persisted Practice attempt must keep immutable firstAttempt snapshot');
    assert.equal(persistedAtt.firstAttempt.selectedIndex, 0, 'firstAttempt.selectedIndex must remain locked at initial 0');
    assert.equal(persistedAtt.firstAttempt.isCorrect, firstWasCorrect, 'firstAttempt.isCorrect must remain unchanged');
    assert.equal(persistedAtt.firstAttempt.hintsUsedCount, 2, 'firstAttempt.hintsUsedCount must remain 2');
    assert.equal(persistedAtt.isRetryAfterReveal, true);
    assert.equal(persistedAtt.retryCount, 1);
    const persistedQ1 = practiceSub.data.session.attempts[pQ1Id];
    if (persistedQ1.isCorrect === true) {
      assert.equal(
        persistedQ1.evidenceStatus,
        'independent_correct',
        'Clean first-try Practice correct answer must remain independent_correct even after post-answer reveal & submit'
      );
    }

    // ── PART B: Secure Exam Mode (P2-TIME deadlineAt enforcement + hint stripping + neutral rapid note + post-submit lock) ──
    const examCreated = await apiReq<{
      session: ExamSession;
      questions: Array<Record<string, unknown>>;
    }>(srv.baseUrl, '/api/exam/sessions', {
      method: 'POST',
      token: studentToken,
      body: { mode: 'exam', subject: 'all', count: 3, timeLimitSec: 180, title: 'P2 Secure Exam Deadline Test' },
    });
    assert.equal(examCreated.status, 201);
    const eSess = examCreated.data.session;
    const eQ0 = examCreated.data.questions[0];
    const eQ0Id = eSess.questionIds[0];
    const eQ1Id = eSess.questionIds[1];

    // Secure exam must expose server-authoritative deadlineAt and strip hint/hints/answerCheckRule
    assert.ok(typeof eSess.deadlineAt === 'string' && !Number.isNaN(Date.parse(eSess.deadlineAt)), 'Secure exam must include valid server deadlineAt');
    assert.equal(eQ0.hint, '', 'Secure exam must strip hint text to empty string');
    assert.equal(eQ0.hints, undefined, 'Secure exam must NOT leak 3-step hints');
    assert.equal('answerCheckRule' in eQ0, false, 'Secure exam must NOT leak answerCheckRule');

    // Submit a rapid <=4s answer BEFORE deadline
    const rapidAns = await apiReq<{ ok: boolean; updatedAt?: string }>(
      srv.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(eSess.id)}/answer`,
      {
        method: 'POST',
        token: studentToken,
        body: {
          questionId: eQ0Id,
          selectedIndex: 1,
          confidence: 'guess',
          timeSpentSec: 2,
          elapsedSec: 3,
          currentIndex: 0,
        },
      }
    );
    assert.equal(rapidAns.status, 200);
    assert.equal(rapidAns.data.ok, true);

    // Simulate client refresh / clock manipulation AFTER server deadline passed by backdating started_at in :memory: SQLite
    const expiredStartIso = new Date(Date.now() - ((eSess.timeLimitSec ?? 180) + 120) * 1000).toISOString();
    db.prepare(`UPDATE secure_exam_sessions SET started_at = ? WHERE id = ?`).run(expiredStartIso, eSess.id);

    const afterDeadlineAns = await apiReq<{ error?: string; code?: string }>(
      srv.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(eSess.id)}/answer`,
      {
        method: 'POST',
        token: studentToken,
        body: {
          questionId: eQ1Id,
          selectedIndex: 0,
          timeSpentSec: 12,
          elapsedSec: 15,
          currentIndex: 1,
        },
      }
    );
    assert.equal(afterDeadlineAns.status, 409, 'Answer past server deadlineAt must be rejected with 409');
    assert.equal(afterDeadlineAns.data.code, 'EXAM_DEADLINE_EXCEEDED');

    // Submit after deadline MUST still succeed to grade saved answers
    const examSub = await apiReq<{ session: ExamSession }>(
      srv.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(eSess.id)}/submit`,
      { method: 'POST', token: studentToken, body: { elapsedSec: 15 } }
    );
    assert.equal(examSub.status, 200);
    const eAtt0 = examSub.data.session.attempts[eQ0Id];
    assert.equal(eAtt0.confidence, 'guess', 'Persisted confidence must survive submit');
    assert.equal(eAtt0.assistanceTracked, true);
    assert.equal(eAtt0.needsVerification, true, '2s MCQ answer must carry neutral needsVerification: true');
    assert.ok(
      eAtt0.evidenceStatus === 'independent_correct' || eAtt0.evidenceStatus === 'incorrect',
      `Unexpected evidenceStatus: ${eAtt0.evidenceStatus}`
    );

    // Ensure post-submit mutation is locked (409)
    const postSubmitAns = await apiReq(
      srv.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(eSess.id)}/answer`,
      { method: 'POST', token: studentToken, body: { questionId: eQ1Id, selectedIndex: 2 } }
    );
    assert.equal(postSubmitAns.status, 409, 'Post-submit answer edit must return 409');

    // Verify neutral language in integrity notes (no cheating accusations)
    const notes = (examSub.data.session.integrity?.notes ?? []).join(' ');
    assert.equal(/ทุจริต|โกง|cheating/i.test(notes), false, 'Integrity notes must use neutral verification wording');
  } finally {
    await new Promise<void>((resolve) => srv.server.close(() => resolve()));
    db.close();
  }

  console.log(
    '[PASS][SQLITE-ONLY EXPRESS — NOT LIVE FIREBASE/FIRESTORE] Suite 4 (P2-ATTEMPT / P2-EVIDENCE / P2-TIME): Practice firstAttempt lock, retries, hint stripping, server deadlineAt 409 & neutral rapid-answer verification'
  );
}

async function main() {
  console.log('=== Running Isolated P2 Verification (Pure Logic + In-Memory SQLite Only — NOT Live Firebase/Firestore) ===');
  runSuite1Level6Mapping();
  runSuite2DeterministicRuleGrader();
  runSuite3EvidenceAndHints();
  await runSuite4SqliteServerP2Flow();
  console.log('=== ALL 4 ISOLATED P2 SUITES PASSED ===');
}

main().catch((err) => {
  console.error('P2 VERIFICATION FAILED:', err);
  process.exit(1);
});
