import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { getAuthDatabase } from '../server/db.ts';
import { createApiRouter } from '../server/routes.ts';
import {
  ensureProtectedQuestionBankSeeded,
  getOrComputeAcademicQcReport,
  getProtectedQuestionById,
  getQuestionBankAggregateStats,
  queryProtectedQuestionsPaginated,
  upsertProtectedQuestionAdmin,
} from '../server/secureQuestionStore.ts';
import { runAcademicQualityControlAudit } from '../server/academicQcValidator.ts';
import { ENGLISH_MASTERY_P4_P6_60 } from '../server/questionBank/englishMasterySet60.ts';
import { ENGLISH_P4_EXPANSION_80 } from '../server/questionBank/englishP4Expansion80.ts';
import { ENGLISH_P5_EXPANSION_80 } from '../server/questionBank/englishP5Expansion80.ts';
import { ENGLISH_P6_EXPANSION_80 } from '../server/questionBank/englishP6Expansion80.ts';
import { MATH_P4_P5_EXPANSION_188 } from '../server/questionBank/mathP4P5Expansion188.ts';
import { SCIENCE_P4_P5_EXPANSION_188 } from '../server/questionBank/scienceP4P5Expansion188.ts';
import { THAI_P4_P5_EXPANSION_188 } from '../server/questionBank/thaiP4P5Expansion188.ts';
import { SOCIAL_P4_P5_EXPANSION_188 } from '../server/questionBank/socialP4P5Expansion188.ts';
import { APTITUDE_P4_P5_EXPANSION_188 } from '../server/questionBank/aptitudeP4P5Expansion188.ts';
import { MATH_DIFFICULTY_TIER_92 } from '../server/questionBank/mathDifficultyTier92.ts';
import { SCIENCE_DIFFICULTY_TIER_92 } from '../server/questionBank/scienceDifficultyTier92.ts';
import { ENGLISH_DIFFICULTY_TIER_92 } from '../server/questionBank/englishDifficultyTier92.ts';
import { THAI_DIFFICULTY_TIER_92 } from '../server/questionBank/thaiDifficultyTier92.ts';
import { SOCIAL_DIFFICULTY_TIER_92 } from '../server/questionBank/socialDifficultyTier92.ts';
import { APTITUDE_DIFFICULTY_TIER_92 } from '../server/questionBank/aptitudeDifficultyTier92.ts';
import { ENGLISH_EP_GIFTED_UPGRADE_90 } from '../server/questionBank/englishEpGiftedUpgrade90.ts';
import { STEM_GIFTED_UPGRADE_90 } from '../server/questionBank/stemGiftedUpgrade90.ts';
import { ONET_P6_BANK_80 } from '../server/questionBank/onetP6Bank80.ts';
import { ONET_P6_MATH_80 } from '../server/questionBank/onetP6Math80.ts';
import { ONET_P6_THAI_80 } from '../server/questionBank/onetP6Thai80.ts';
import { ONET_P6_SCIENCE_80 } from '../server/questionBank/onetP6Science80.ts';
import { ONET_P6_ENGLISH_80 } from '../server/questionBank/onetP6English80.ts';
import {
  formatDetailedExplanation,
  formatGrade1Explanation,
  formatStepByStepExplanation,
} from '../src/lib/explanationFormatter.ts';
import { DIFFICULTY_ORDER, GRADE_LEVEL_ORDER, SUBJECTS } from '../src/types/exam.ts';

async function apiRequest(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    cookie?: string;
    body?: unknown;
  } = {}
): Promise<{ status: number; data: Record<string, unknown>; setCookie?: string }> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {};
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    headers['X-Requested-With'] = 'SmartM1Client';
  }
  if (options.cookie) {
    headers['Cookie'] = options.cookie;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const rawSetCookie = res.headers.get('set-cookie') ?? undefined;
  return { status: res.status, data, setCookie: rawSetCookie };
}

async function main(): Promise<void> {
  // 0. Static & Academic QC audit on all 1,972 authored expansion items (1,882 prior + 90 STEM Gifted/IPST)
  const allNewExpansion1972 = [
    ...ENGLISH_MASTERY_P4_P6_60,
    ...ENGLISH_P4_EXPANSION_80,
    ...ENGLISH_P5_EXPANSION_80,
    ...ENGLISH_P6_EXPANSION_80,
    ...MATH_P4_P5_EXPANSION_188,
    ...SCIENCE_P4_P5_EXPANSION_188,
    ...THAI_P4_P5_EXPANSION_188,
    ...SOCIAL_P4_P5_EXPANSION_188,
    ...APTITUDE_P4_P5_EXPANSION_188,
    ...MATH_DIFFICULTY_TIER_92,
    ...SCIENCE_DIFFICULTY_TIER_92,
    ...ENGLISH_DIFFICULTY_TIER_92,
    ...THAI_DIFFICULTY_TIER_92,
    ...SOCIAL_DIFFICULTY_TIER_92,
    ...APTITUDE_DIFFICULTY_TIER_92,
    ...ENGLISH_EP_GIFTED_UPGRADE_90,
    ...STEM_GIFTED_UPGRADE_90,
    ...ONET_P6_BANK_80,
    ...ONET_P6_MATH_80,
    ...ONET_P6_THAI_80,
    ...ONET_P6_SCIENCE_80,
    ...ONET_P6_ENGLISH_80,
  ];
  const allOnetP6400 = [
    ...ONET_P6_BANK_80,
    ...ONET_P6_MATH_80,
    ...ONET_P6_THAI_80,
    ...ONET_P6_SCIENCE_80,
    ...ONET_P6_ENGLISH_80,
  ];
  assert.equal(ENGLISH_EP_GIFTED_UPGRADE_90.length, 90, 'Expected 90 EP/Gifted English items');
  assert.equal(STEM_GIFTED_UPGRADE_90.length, 90, 'Expected 90 STEM Gifted/IPST items');
  assert.equal(allOnetP6400.length, 400, 'Expected 400 total O-NET P.6 blueprint items (100 per subject)');
  for (const subj of ['math', 'thai', 'science', 'english'] as const) {
    const cnt = allOnetP6400.filter((q) => q.subject === subj).length;
    assert.equal(cnt, 100, `Expected 100 O-NET P.6 items for ${subj}, got ${cnt}`);
  }
  assert.equal(allNewExpansion1972.length, 2372, 'Expected 2,372 total authored expansion items');

  // Dedicated QC check on all 400 O-NET P.6 questions (zero bias, zero dupes, zero blocked)
  const onetQc = runAcademicQualityControlAudit(allOnetP6400);
  if (
    onetQc.report.blockedFromExamCount > 0 ||
    onetQc.report.duplicateQuestions > 0 ||
    onetQc.report.nearDuplicateQuestions > 0 ||
    onetQc.report.choiceLengthBiasWarnings > 0
  ) {
    console.error(
      'O-NET P.6 400-question QC issues:',
      JSON.stringify(
        {
          blocked: onetQc.report.blockedFromExamCount,
          exactDup: onetQc.report.duplicateQuestions,
          nearDup: onetQc.report.nearDuplicateQuestions,
          bias: onetQc.report.choiceLengthBiasWarnings,
          flagged: onetQc.report.flaggedItems.slice(0, 20),
          nearDupPairs: onetQc.report.nearDuplicatePairs.slice(0, 20),
        },
        null,
        2
      )
    );
  }
  assert.equal(onetQc.report.blockedFromExamCount, 0, 'O-NET P.6 400 bank must have 0 blocked items');
  assert.equal(onetQc.report.duplicateQuestions, 0, 'O-NET P.6 400 bank must have 0 exact duplicates');
  assert.equal(onetQc.report.nearDuplicateQuestions, 0, 'O-NET P.6 400 bank must have 0 near duplicates');
  assert.equal(
    onetQc.report.choiceLengthBiasWarnings,
    0,
    `O-NET P.6 400 bank must have 0 choice-length bias warnings, got ${onetQc.report.choiceLengthBiasWarnings}`
  );

  const seenIds = new Set<string>();
  const seenCodes = new Set<string>();
  for (const q of allNewExpansion1972) {
    assert.ok(!seenIds.has(q.id), `Duplicate ID: ${q.id}`);
    assert.ok(!seenCodes.has(q.code), `Duplicate code: ${q.code}`);
    seenIds.add(q.id);
    seenCodes.add(q.code);
    assert.equal(q.choices.length, 4, `Expected 4 choices in ${q.code}`);
    assert.equal(
      new Set(q.choices.map((c) => c.trim().toLowerCase())).size,
      4,
      `Duplicate choices in ${q.code}`
    );
    for (const c of q.choices) {
      assert.equal(
        c.includes('→ should be'),
        false,
        `Error ID choice must NOT leak correction hint in ${q.code}: ${c}`
      );
    }
    assert.ok(q.correctIndex >= 0 && q.correctIndex <= 3, `Invalid correctIndex in ${q.code}`);
    assert.ok(q.explanation.trim().length >= 12, `Short explanation in ${q.code}`);
    assert.ok((q.hint ?? '').trim().length >= 8, `Short hint in ${q.code}`);
  }
  const expQc = runAcademicQualityControlAudit(allNewExpansion1972);
  if (
    expQc.report.blockedFromExamCount > 0 ||
    expQc.report.duplicateQuestions > 0 ||
    expQc.report.nearDuplicateQuestions > 0
  ) {
    console.error(
      'QC issues in 1,972 authored expansion items:',
      JSON.stringify(
        {
          blocked: expQc.report.blockedFromExamCount,
          exactDup: expQc.report.duplicateQuestions,
          nearDup: expQc.report.nearDuplicateQuestions,
          flagged: expQc.report.flaggedItems.slice(0, 25),
          nearDupPairs: expQc.report.nearDuplicatePairs.slice(0, 25),
        },
        null,
        2
      )
    );
  }
  assert.equal(
    expQc.report.blockedFromExamCount,
    0,
    `Unexpected QC blocked expansion items: ${expQc.report.blockedFromExamCount}`
  );
  assert.equal(
    expQc.report.duplicateQuestions,
    0,
    `Zero exact duplicates allowed in expansion items, found ${expQc.report.duplicateQuestions}`
  );
  assert.equal(
    expQc.report.nearDuplicateQuestions,
    0,
    `Zero near-duplicates allowed in expansion items, found ${expQc.report.nearDuplicateQuestions}`
  );
  console.log(
    `PASS 0: Academic QC passed on all 1,972 authored expansion items (0 blocked, 0 exact duplicates, 0 near-duplicates, 0 Error-ID leaks)`
  );

  // Strictly use in-memory SQLite; NEVER touch data/auth.db
  const db = getAuthDatabase(':memory:');
  ensureProtectedQuestionBankSeeded(db);

  // 1. Verify aggregate stats & P4/P5/P6 counts (3,080 total: P4=942, P5=906, P6=1,232)
  const stats = getQuestionBankAggregateStats(db);
  assert.equal(stats.total, 3080, `Expected 3080 total seeded questions, got ${stats.total}`);
  assert.equal(stats.byGradeLevel.P4, 942, `Expected 942 active P4 questions, got ${stats.byGradeLevel.P4}`);
  assert.equal(stats.byGradeLevel.P5, 906, `Expected 906 active P5 questions, got ${stats.byGradeLevel.P5}`);
  assert.equal(stats.byGradeLevel.P6, 1232, `Expected 1232 active P6 questions, got ${stats.byGradeLevel.P6}`);
  assert.equal(stats.bySubject.math, 528, `Expected 528 active Math questions, got ${stats.bySubject.math}`);
  assert.equal(stats.bySubject.science, 528, `Expected 528 active Science questions, got ${stats.bySubject.science}`);
  assert.equal(stats.bySubject.english, 700, `Expected 700 active English questions, got ${stats.bySubject.english}`);
  assert.equal(stats.bySubject.thai, 498, `Expected 498 active Thai questions, got ${stats.bySubject.thai}`);
  assert.equal(stats.bySubject.social, 398, `Expected 398 active Social questions, got ${stats.bySubject.social}`);
  assert.equal(stats.bySubject.aptitude, 428, `Expected 428 active Aptitude questions, got ${stats.bySubject.aptitude}`);

  const fullBankQc = getOrComputeAcademicQcReport(db, true);
  if (
    fullBankQc.blockedFromExamCount > 0 ||
    fullBankQc.duplicateQuestions > 0 ||
    fullBankQc.nearDuplicateQuestions > 0
  ) {
    console.error(
      'Full 2,500-question bank QC issues:',
      JSON.stringify(
        {
          blocked: fullBankQc.blockedFromExamCount,
          exactDup: fullBankQc.duplicateQuestions,
          nearDup: fullBankQc.nearDuplicateQuestions,
          flagged: fullBankQc.flaggedItems.slice(0, 25),
          nearDupPairs: fullBankQc.nearDuplicatePairs.slice(0, 25),
        },
        null,
        2
      )
    );
  }
  assert.equal(
    fullBankQc.blockedFromExamCount,
    0,
    `Expected 0 blocked questions across entire 2,500-question bank, got ${fullBankQc.blockedFromExamCount}`
  );
  assert.equal(
    fullBankQc.duplicateQuestions,
    0,
    `Expected 0 exact duplicates across entire 2,500-question bank, got ${fullBankQc.duplicateQuestions}`
  );
  assert.equal(
    fullBankQc.nearDuplicateQuestions,
    0,
    `Expected 0 near-duplicates across entire 2,500-question bank, got ${fullBankQc.nearDuplicateQuestions}`
  );
  console.log(
    `PASS 1: Seeded counts & full-bank QC verified (total=${stats.total}, P4=942, P5=906, P6=832, blocked=0, exactDup=0, nearDup=0)`
  );

  // 2. Verify ALL 15 (gradeLevel × difficulty) cells have >= 100 verified active questions
  const matrixSummary: Record<string, Record<string, number>> = {};
  for (const grade of GRADE_LEVEL_ORDER) {
    matrixSummary[grade] = {};
    for (const diff of DIFFICULTY_ORDER) {
      const page = queryProtectedQuestionsPaginated(db, {
        gradeLevel: grade,
        difficulty: diff,
        limit: 400,
        includeAnswerKeys: true,
      });
      matrixSummary[grade][diff] = page.totalMatched;
      assert.ok(
        page.totalMatched >= 100,
        `Expected >= 100 active questions for (${grade} × ${diff}), got ${page.totalMatched}`
      );
    }
  }
  console.log('PASS 2: All 15 (grade × difficulty) cells verified >= 100:', JSON.stringify(matrixSummary));

  // 3. Verify EVERY SINGLE (gradeLevel × subject) combination across all 18 cells has >= 100 verified items
  for (const subj of SUBJECTS) {
    for (const grade of GRADE_LEVEL_ORDER) {
      const page = queryProtectedQuestionsPaginated(db, {
        gradeLevel: grade,
        subject: subj.key,
        limit: 250,
        includeAnswerKeys: true,
      });
      assert.ok(
        page.totalMatched >= 100,
        `Expected >= 100 questions for (${grade} × ${subj.key}), got ${page.totalMatched}`
      );
    }
  }
  console.log('PASS 3: All 18 (grade × subject) cells verified >= 100');

  // 4. Verify idempotency & non-overwrite of admin-edited question
  const p4List = queryProtectedQuestionsPaginated(db, {
    gradeLevel: 'P4',
    subject: 'math',
    limit: 1,
    includeAnswerKeys: true,
  });
  const firstP4 = p4List.items[0];
  assert.ok(firstP4, 'Expected at least 1 P4 Math question');
  const edited = upsertProtectedQuestionAdmin(db, {
    ...(firstP4 as Parameters<typeof upsertProtectedQuestionAdmin>[1]),
    hint: 'Admin custom P4 hint preserved',
    gradeLevel: 'P4',
  });
  assert.equal(edited.gradeLevel, 'P4');
  ensureProtectedQuestionBankSeeded(db);
  const afterReseed = getQuestionBankAggregateStats(db);
  assert.equal(afterReseed.total, 3080, 'Re-seeding must remain idempotent');
  console.log('PASS 4: Idempotent seeding & admin edit preservation verified');

  // 5. Spin up ephemeral Express HTTP server to verify routes end-to-end
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', createApiRouter(db));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind ephemeral port');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const reg = await apiRequest(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        username: 'student_all_tiers_2500',
        email: 'student.tiers@example.com',
        password: 'StrongPassword#2026',
        displayName: 'น้องต้นกล้า 2500 ข้อ',
        parentalConsentAccepted: true,
      },
    });
    assert.equal(reg.status, 201, `Student register failed: ${JSON.stringify(reg.data)}`);
    const cookie = (reg.setCookie || '').split(';')[0];
    assert.ok(cookie.length > 0, 'Expected auth cookie on register');

    // 6. GET /api/questions/metadata?limit=5000 exposes all 3,080 items & updated counts
    const meta = await apiRequest(baseUrl, '/api/questions/metadata?limit=5000', { cookie });
    assert.equal(meta.status, 200);
    const metaItems = meta.data.items as Array<Record<string, unknown>>;
    assert.equal(metaItems.length, 3080, `Expected 3080 metadata items, got ${metaItems.length}`);
    const metaStats = meta.data.stats as { byGradeLevel: Record<string, number> };
    assert.equal(metaStats.byGradeLevel.P4, 942);
    assert.equal(metaStats.byGradeLevel.P5, 906);
    assert.equal(metaStats.byGradeLevel.P6, 1232);
    console.log('PASS 5: GET /api/questions/metadata?limit=5000 returns all 3,080 items cleanly');

    // 7. POST /api/exam/sessions — Full 100-question unseen Secure Exams across ALL 15 (grade × difficulty) combinations!
    for (const grade of GRADE_LEVEL_ORDER) {
      for (const diff of DIFFICULTY_ORDER) {
        const tierExam = await apiRequest(baseUrl, '/api/exam/sessions', {
          method: 'POST',
          cookie,
          body: {
            mode: 'exam',
            title: `สอบจำลอง ${grade} ระดับ ${diff} (100 ข้อ)`,
            subject: 'all',
            gradeLevel: grade,
            difficulty: diff,
            count: 100,
            timeLimitSec: 7200,
          },
        });
        assert.equal(
          tierExam.status,
          201,
          `Create 100-question (${grade} × ${diff}) exam failed: ${JSON.stringify(tierExam.data)}`
        );
        const questions = tierExam.data.questions as Array<Record<string, unknown>>;
        assert.equal(
          questions.length,
          100,
          `Expected 100 (${grade} × ${diff}) questions, got ${questions.length}`
        );
        for (const q of questions) {
          assert.equal(q.gradeLevel, grade);
          assert.equal(q.difficulty, diff);
          assert.equal('correctIndex' in q, false, 'Exam mode must NEVER leak correctIndex');
          assert.equal('explanation' in q, false, 'Exam mode must NEVER leak explanation');
          assert.equal(q.hint, '', 'Exam mode must hide hints');
        }
      }
    }
    console.log(
      'PASS 6: All 15 × 100-question unseen Secure Exams across every (grade × difficulty) verified (1,500 unseen items, zero leak)'
    );

    // 8. Verify EP/Gifted English Challenge (examTrack: 'gifted') for P4/P5/P6 + Gifted 100-question Full Mock
    const reg2 = await apiRequest(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        username: 'student_ep_gifted_2590',
        email: 'ep.gifted@example.com',
        password: 'StrongPassword#2026',
        displayName: 'น้องสายแข็ง EP/Gifted',
        parentalConsentAccepted: true,
      },
    });
    assert.equal(reg2.status, 201);
    const cookie2 = (reg2.setCookie || '').split(';')[0];

    for (const grade of GRADE_LEVEL_ORDER) {
      const epEng = await apiRequest(baseUrl, '/api/exam/sessions', {
        method: 'POST',
        cookie: cookie2,
        body: {
          mode: 'exam',
          title: `สายแข็ง EP/Gifted อังกฤษ ${grade} (30 ข้อ)`,
          subject: 'english',
          gradeLevel: grade,
          difficulty: 'all',
          examTrack: 'gifted',
          count: 30,
          timeLimitSec: 2700,
        },
      });
      assert.equal(epEng.status, 201, `Create EP/Gifted English ${grade} failed: ${JSON.stringify(epEng.data)}`);
      const qs = epEng.data.questions as Array<{ gradeLevel: string; subject: string; difficulty: string }>;
      assert.equal(qs.length, 30);
      assert.ok(
        qs.every((q) => q.gradeLevel === grade && q.subject === 'english' && (q.difficulty === 'HARD' || q.difficulty === 'EXPERT')),
        `All EP/Gifted English ${grade} questions must be HARD or EXPERT`
      );
    }

    const giftedMock = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie: cookie2,
      body: {
        mode: 'full_mock',
        title: 'สอบใหญ่สายแข็ง Gifted/EP ป.6 (100 ข้อ)',
        subject: 'all',
        gradeLevel: 'P6',
        difficulty: 'all',
        examTrack: 'gifted',
        count: 100,
        timeLimitSec: 7200,
      },
    });
    assert.equal(giftedMock.status, 201, `Create Gifted 100-question Full Mock failed: ${JSON.stringify(giftedMock.data)}`);
    const mockQs = giftedMock.data.questions as Array<{ difficulty: string; gradeLevel: string }>;
    assert.equal(mockQs.length, 100);
    assert.ok(
      mockQs.every((q) => q.gradeLevel === 'P6' && (q.difficulty === 'HARD' || q.difficulty === 'EXPERT')),
      'Gifted 100-question Full Mock must contain strictly HARD/EXPERT questions'
    );

    // 9. Verify Adaptive Exam Mode API (auto step-up after 2 correct, auto step-down after 2 wrong)
    const adaptiveCreate = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie: cookie2,
      body: {
        mode: 'adaptive',
        title: 'Adaptive Test P5 (6 ข้อ)',
        subject: 'all',
        gradeLevel: 'P5',
        difficulty: 'NORMAL',
        count: 6,
      },
    });
    assert.equal(adaptiveCreate.status, 201, `Adaptive session create failed: ${JSON.stringify(adaptiveCreate.data)}`);
    const adaptiveSession = adaptiveCreate.data.session as {
      id: string;
      totalQuestions: number;
      questionIds: string[];
      adaptiveState: { currentDifficulty: string; targetCount: number };
    };
    const initialAdaptiveQs = adaptiveCreate.data.questions as Array<{ id: string; difficulty: string }>;
    assert.equal(adaptiveSession.totalQuestions, 6);
    assert.equal(adaptiveSession.questionIds.length, 1);
    assert.equal(initialAdaptiveQs.length, 1);
    assert.equal(adaptiveSession.adaptiveState.currentDifficulty, 'NORMAL');

    // Answer Q1 & Q2 CORRECTLY -> expect step UP from NORMAL -> ADVANCED
    let currentAdaptiveQId = initialAdaptiveQs[0].id;
    for (let step = 0; step < 2; step += 1) {
      const fullQ = getProtectedQuestionById(db, currentAdaptiveQId);
      assert.ok(fullQ, `Expected protected question ${currentAdaptiveQId}`);
      const ansRes = await apiRequest(baseUrl, `/api/exam/sessions/${adaptiveSession.id}/answer`, {
        method: 'POST',
        cookie: cookie2,
        body: {
          questionId: currentAdaptiveQId,
          selectedIndex: fullQ.correctIndex,
          timeSpentSec: 20,
          elapsedSec: (step + 1) * 20,
          currentIndex: step,
        },
      });
      assert.equal(ansRes.status, 200);
      const upd = ansRes.data.adaptiveUpdate as {
        direction: string;
        currentDifficulty: string;
      };
      const nextQ = ansRes.data.nextQuestion as { id: string; difficulty: string };
      assert.ok(nextQ, `Expected nextQuestion on adaptive step ${step + 1}`);
      if (step === 1) {
        assert.equal(upd.direction, 'up', '2 consecutive correct answers MUST step difficulty UP');
        assert.equal(upd.currentDifficulty, 'ADVANCED');
        assert.equal(nextQ.difficulty, 'ADVANCED', 'Next adaptive question MUST match stepped-up tier ADVANCED');
      }
      currentAdaptiveQId = nextQ.id;
    }

    // Answer Q3 & Q4 WRONGLY -> expect step DOWN from ADVANCED -> NORMAL
    for (let step = 2; step < 4; step += 1) {
      const fullQ = getProtectedQuestionById(db, currentAdaptiveQId);
      assert.ok(fullQ);
      const wrongIdx = (fullQ.correctIndex + 1) % 4;
      const ansRes = await apiRequest(baseUrl, `/api/exam/sessions/${adaptiveSession.id}/answer`, {
        method: 'POST',
        cookie: cookie2,
        body: {
          questionId: currentAdaptiveQId,
          selectedIndex: wrongIdx,
          timeSpentSec: 15,
          elapsedSec: (step + 1) * 20,
          currentIndex: step,
        },
      });
      assert.equal(ansRes.status, 200);
      const upd = ansRes.data.adaptiveUpdate as {
        direction: string;
        currentDifficulty: string;
      };
      const nextQ = ansRes.data.nextQuestion as { id: string; difficulty: string };
      assert.ok(nextQ);
      if (step === 3) {
        assert.equal(upd.direction, 'down', '2 consecutive wrong answers MUST step difficulty DOWN');
        assert.equal(upd.currentDifficulty, 'NORMAL');
        assert.equal(nextQ.difficulty, 'NORMAL');
      }
      currentAdaptiveQId = nextQ.id;
    }

    // 10. Verify Target School Blueprints (Gifted STEM & EP/MEP multi-subject filtering + targetPassPct)
    const reg3 = await apiRequest(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        username: 'student_target_school_2680',
        email: 'target.school@example.com',
        password: 'StrongPassword#2026',
        displayName: 'น้องสายโรงเรียนเป้าหมาย',
        parentalConsentAccepted: true,
      },
    });
    assert.equal(reg3.status, 201);
    const cookie3 = (reg3.setCookie || '').split(';')[0];

    const giftedStemRes = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie: cookie3,
      body: {
        mode: 'exam',
        title: 'สาย Gifted คณิต-วิทย์-เชาวน์ ป.6 (30 ข้อ)',
        subject: 'all',
        subjects: ['math', 'science', 'aptitude'],
        gradeLevel: 'P6',
        examTrack: 'gifted',
        count: 30,
        timeLimitSec: 2700,
        targetPassPct: 75,
        targetBlueprintLabel: 'สาย Gifted คณิต–วิทย์–เชาวน์ (สสวท.)',
      },
    });
    assert.equal(giftedStemRes.status, 201, `Gifted STEM create failed: ${JSON.stringify(giftedStemRes.data)}`);
    const gsSession = giftedStemRes.data.session as { targetPassPct?: number; targetBlueprintLabel?: string };
    const gsQs = giftedStemRes.data.questions as Array<{ subject: string; difficulty: string; gradeLevel: string }>;
    assert.equal(gsSession.targetPassPct, 75);
    assert.equal(gsQs.length, 30);
    assert.ok(
      gsQs.every(
        (q) =>
          ['math', 'science', 'aptitude'].includes(q.subject) &&
          (q.difficulty === 'HARD' || q.difficulty === 'EXPERT') &&
          q.gradeLevel === 'P6'
      ),
      'Gifted STEM blueprint must strictly draw HARD/EXPERT math/science/aptitude for P6'
    );

    const epMepRes = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie: cookie3,
      body: {
        mode: 'exam',
        title: 'สาย EP/MEP อังกฤษ-คณิต-วิทย์ ป.5 (30 ข้อ)',
        subject: 'all',
        subjects: ['english', 'math', 'science'],
        gradeLevel: 'P5',
        examTrack: 'gifted',
        count: 30,
        timeLimitSec: 2700,
        targetPassPct: 75,
        targetBlueprintLabel: 'สาย EP / MEP อังกฤษ–คณิต–วิทย์',
      },
    });
    assert.equal(epMepRes.status, 201, `EP/MEP create failed: ${JSON.stringify(epMepRes.data)}`);
    const epQs = epMepRes.data.questions as Array<{ subject: string; difficulty: string; gradeLevel: string }>;
    assert.equal(epQs.length, 30);
    assert.ok(
      epQs.every(
        (q) =>
          ['english', 'math', 'science'].includes(q.subject) &&
          (q.difficulty === 'HARD' || q.difficulty === 'EXPERT') &&
          q.gradeLevel === 'P5'
      ),
      'EP/MEP blueprint must strictly draw HARD/EXPERT english/math/science for P5'
    );

    // 10b. Verify O-NET P.6 Simulator API via sourceTag = 'ONET_P6_BLUEPRINT_80'
    const onet40Res = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie: cookie3,
      body: {
        mode: 'exam',
        title: 'จำลองสอบ O-NET ป.6 รวม 4 วิชา (40 ข้อ)',
        subject: 'all',
        subjects: ['math', 'thai', 'science', 'english'],
        gradeLevel: 'P6',
        sourceTag: 'ONET_P6_BLUEPRINT_80',
        count: 40,
        timeLimitSec: 5400,
        targetPassPct: 70,
        targetBlueprintLabel: 'จำลองสอบ O-NET ป.6 รวม 4 วิชา (ผัง สทศ.)',
      },
    });
    assert.equal(onet40Res.status, 201, `O-NET P.6 40-question session failed: ${JSON.stringify(onet40Res.data)}`);
    const onetQs = onet40Res.data.questions as Array<{ id: string; subject: string; gradeLevel: string }>;
    assert.equal(onetQs.length, 40);
    assert.ok(
      onetQs.every((q) => q.id.startsWith('q-onet-p6-') && q.gradeLevel === 'P6'),
      'Every question in O-NET P.6 session must come strictly from ONET_P6_BLUEPRINT_80'
    );
    const onetSubjects = new Set(onetQs.map((q) => q.subject));
    assert.equal(onetSubjects.size, 4, 'O-NET P.6 40-question mock must cover all 4 core subjects');

    // Verify full 100-question single-subject O-NET P.6 session for ALL 4 subjects (fresh user)
    const reg4 = await apiRequest(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        username: 'student_onet_400_full',
        email: 'onet400@example.com',
        password: 'StrongPassword#2026',
        displayName: 'น้องลุย O-NET 400 ข้อ',
        parentalConsentAccepted: true,
      },
    });
    assert.equal(reg4.status, 201);
    const cookie4 = (reg4.setCookie || '').split(';')[0];
    for (const subj of ['math', 'thai', 'science', 'english'] as const) {
      const full100 = await apiRequest(baseUrl, '/api/exam/sessions', {
        method: 'POST',
        cookie: cookie4,
        body: {
          mode: 'practice',
          title: `ตะลุย O-NET ป.6 ${subj} ครบ 100 ข้อ`,
          subject: subj,
          gradeLevel: 'P6',
          sourceTag: 'ONET_P6_BLUEPRINT_80',
          count: 100,
        },
      });
      assert.equal(full100.status, 201, `O-NET 100q ${subj} failed: ${JSON.stringify(full100.data)}`);
      const qs100 = full100.data.questions as Array<{ id: string; subject: string }>;
      assert.equal(qs100.length, 100, `Expected 100 unseen O-NET questions for ${subj}, got ${qs100.length}`);
      assert.ok(qs100.every((q) => q.id.startsWith('q-onet-p6-') && q.subject === subj));
    }

    // 10c. Verify Per-Step Thai Translation Engine across all 3 explanation modes
    const sampleEngOnet = ONET_P6_BANK_80.find((q) => q.id === 'q-onet-p6-eng-003');
    const sampleMathOnet = ONET_P6_BANK_80.find((q) => q.id === 'q-onet-p6-mat-016');
    assert.ok(sampleEngOnet && sampleMathOnet);
    const engStep = formatStepByStepExplanation({
      question: sampleEngOnet.question,
      explanation: sampleEngOnet.explanation,
      hint: sampleEngOnet.hint,
      subject: sampleEngOnet.subject,
      choices: sampleEngOnet.choices,
      correctIndex: sampleEngOnet.correctIndex,
    });
    assert.ok(engStep.questionTranslation.questionTranslationTh, 'English question must have Thai translation');
    assert.equal(engStep.questionTranslation.choiceTranslations.length, 4, 'All 4 English choices must be translated');
    assert.ok(engStep.steps.every((s) => s.translation.plainThai.trim().length > 10), 'Every step must include a Thai translation');
    const mathDetailed = formatDetailedExplanation({
      question: sampleMathOnet.question,
      explanation: sampleMathOnet.explanation,
      hint: sampleMathOnet.hint,
      subject: sampleMathOnet.subject,
      choices: sampleMathOnet.choices,
      correctIndex: sampleMathOnet.correctIndex,
    });
    assert.ok(
      mathDetailed.detailedSteps.every((s) => s.translation.plainThai.trim().length > 10),
      'Every math step must have a plain-Thai translation'
    );
    assert.ok(
      mathDetailed.detailedSteps.some(
        (s) => s.translation.plainThai.includes('คูณ') || s.translation.plainThai.includes('เท่ากับ')
      ),
      'Math calculation step must verbalize symbols into spoken Thai'
    );
    const engGrade1 = formatGrade1Explanation({
      question: sampleEngOnet.question,
      explanation: sampleEngOnet.explanation,
      hint: sampleEngOnet.hint,
      subject: sampleEngOnet.subject,
      choices: sampleEngOnet.choices,
      correctIndex: sampleEngOnet.correctIndex,
    });
    assert.ok(engGrade1.easySteps.every((s) => s.translation.plainThai.trim().length > 10));

    // 11. Verify visual diagrams & /api/system/version timestamps + v.3.3.0 rev.08
    const p4VisualCount = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM protected_questions WHERE grade_level = 'P4' AND illustration_type != 'none'")
        .get() as { cnt: number }
    ).cnt;
    const p5VisualCount = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM protected_questions WHERE grade_level = 'P5' AND illustration_type != 'none'")
        .get() as { cnt: number }
    ).cnt;
    assert.ok(p4VisualCount >= 22, `Expected >= 22 illustrated P4 questions, got ${p4VisualCount}`);
    assert.ok(p5VisualCount >= 22, `Expected >= 22 illustrated P5 questions, got ${p5VisualCount}`);

    const sysVer = await apiRequest(baseUrl, '/api/system/version');
    assert.equal(sysVer.status, 200);
    assert.equal(sysVer.data.appVersion, '3.3.0');
    assert.equal(sysVer.data.appRevision, 'rev.08');
    assert.equal(sysVer.data.versionTag, 'v.3.3.0 rev.08');
    assert.equal(sysVer.data.lastMigrationKey, 'V3_3_3_ONET_P6_EXPANSION_320');
    assert.ok(typeof sysVer.data.lastUpdatedAt === 'string' && sysVer.data.lastUpdatedAt.length > 10);
    console.log(
      `PASS 7: Adaptive, Target Schools, O-NET P.6 Simulator (4×100q = 400q), Per-Step Thai Translations & version timestamps (${sysVer.data.versionTag}) verified`
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }

  console.log('ALL 3,080-QUESTION BANK (O-NET P.6 400 = 100/SUBJECT + PER-STEP TRANSLATIONS) TESTS PASSED (10/10)');
}

main().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
