/**
 * Automated P3 Verification Script (PURE LOGIC ONLY — NOT Live Firebase/Firestore)
 *
 * Scope:
 * - Suite 1 [PURE LOGIC]: P3-METRICS 3-dimension separation (setScorePct vs answeredAccuracyPct + skippedCount,
 *   verifiedIndependentPct excluding legacy untracked & assisted, fluency MCQ vs text/structured)
 * - Suite 2 [PURE LOGIC]: P3-METRICS versioned topic mastery policy + hysteresis + transparent readiness
 * - Suite 3 [PURE LOGIC]: P3-LEARNING wrong vs unknown separation, student vs inferred error causes,
 *   self-understood vs verified pass, wired Next Action, and supportive non-accusatory Parent Guidance
 *
 * IMPORTANT:
 * - Never touches ./data/auth.db or Live Firebase/Firestore.
 * - Do NOT cite this script as proof that Live Firebase Auth, Firestore Rules, or Mobile Browser UI passed.
 */

import assert from 'node:assert/strict';
import {
  DEFAULT_MASTERY_POLICY,
  P3_MASTERY_POLICY_VERSION,
  computeEvidenceBreakdown,
  computeP3MasteryReport,
  inferSystemErrorCause,
} from '../src/lib/masteryEngine';
import {
  applySpacedRepetitionResult,
  computeReadinessAssessment,
  normalizeWrongEntry,
} from '../src/lib/adaptiveEngine';
import {
  AppDatabase,
  ExamSession,
  Question,
  QuestionAttempt,
  SubjectKey,
  WrongAnswerEntry,
} from '../src/types/exam';

function makeQuestion(
  id: string,
  subject: SubjectKey,
  topic: string,
  overrides: Partial<Question> = {}
): Question {
  return {
    id,
    code: id.toUpperCase(),
    subject,
    topic,
    subtopic: topic,
    difficulty: 'NORMAL',
    questionType: 'mcq',
    question: `โจทย์ทดสอบ ${id}`,
    choices: ['ก', 'ข', 'ค', 'ง'],
    correctIndex: 0,
    explanation: 'คำอธิบายทดสอบ',
    hint: 'คำใบ้ทดสอบ',
    recommendedSeconds: 60,
    active: true,
    illustration_type: 'none',
    reviewStatus: 'approved',
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeAttempt(
  questionId: string,
  overrides: Partial<QuestionAttempt> = {}
): QuestionAttempt {
  return {
    questionId,
    selectedIndex: 0,
    isCorrect: true,
    timeSpentSec: 25,
    flagged: false,
    answeredAt: '2026-12-12T03:00:00.000Z',
    assistanceTracked: true,
    hintsUsedCount: 0,
    isRetryAfterReveal: false,
    ...overrides,
  };
}

function makeSession(
  id: string,
  questionIds: string[],
  attempts: Record<string, QuestionAttempt>,
  completedAt: string,
  overrides: Partial<ExamSession> = {}
): ExamSession {
  const values = Object.values(attempts);
  const score = values.filter((a) => a.isCorrect === true).length;
  const attempted = values.filter(
    (a) =>
      a.isUnknown ||
      a.selectedIndex !== null ||
      (typeof a.textAnswer === 'string' && a.textAnswer.trim().length > 0)
  ).length;
  return {
    id,
    mode: 'practice',
    title: `ชุดทดสอบ ${id}`,
    subjectFilter: 'all',
    status: 'completed',
    questionIds,
    attempts,
    currentIndex: questionIds.length - 1,
    startedAt: completedAt,
    updatedAt: completedAt,
    completedAt,
    timeLimitSec: null,
    perQuestionTargetSec: null,
    isPaused: false,
    elapsedSec: 200,
    score,
    totalQuestions: questionIds.length,
    accuracy: attempted > 0 ? Math.round((score / attempted) * 1000) / 10 : 0,
    avgTimePerQuestionSec: attempted > 0 ? Math.round((200 / attempted) * 10) / 10 : 0,
    ...overrides,
  };
}

function makeBaseDb(
  questions: Question[],
  history: ExamSession[],
  wrongBook: Record<string, WrongAnswerEntry> = {}
): AppDatabase {
  return {
    schemaVersion: '3.0.4',
    profile: {
      name: 'นักเรียนทดสอบ P3',
      grade: 'ป.6',
      targetSchool: 'โรงเรียนทดสอบ',
      dailyGoalQuestions: 10,
      weeklyGoalQuestions: 50,
      parentPin: '',
    },
    questions,
    activeSessions: [],
    history,
    wrongBook,
    backups: [],
    cloud: {
      driveFolderId: null,
      driveFolderUrl: null,
      spreadsheetId: null,
      spreadsheetUrl: null,
      sourceZipFileId: null,
      sourceZipUrl: null,
      lastSyncedAt: null,
      installedVersion: '3.0.4',
      installRuns: 0,
      userEmail: null,
    },
    logs: [],
    lastWatchdog: null,
    dailyPretest: {
      defaultCount: 6,
      reminderEnabled: false,
      reminderTime: '19:00',
      currentStreak: 2,
      longestStreak: 2,
      lastCompletedDate: '2026-12-12',
      records: [],
    },
    studyPlan: {
      startDate: '2026-12-01',
      examDate: '2027-03-01',
      baseDailyQuestions: 10,
      autoAdjustWorkload: true,
      completedMilestones: [],
    },
    targetSchools: [],
    learningResources: [],
    expansion: {
      maxCapacity: 50000,
      pendingQuestions: [],
      totalGeneratedCount: 0,
      lastGeneratedAt: null,
      syncedQuestionIds: [],
      lastIncrementalSyncAt: null,
    },
    adminSecurity: {
      pinRequired: false,
      pinHash: '',
      isDefaultPin: false,
      updatedAt: '2026-12-12T03:00:00.000Z',
    },
  };
}

/* ==================== SUITE 1: 3-DIMENSION METRICS & ANTI-INFLATION ==================== */

function runSuite1MetricsSeparation() {
  console.log('\n[Suite 1][PURE LOGIC] P3-METRICS 3-Dimension Separation & Anti-Inflation');

  const questions: Question[] = [
    makeQuestion('m1', 'math', 'เศษส่วน', { questionType: 'mcq' }),
    makeQuestion('m2', 'math', 'เศษส่วน', { questionType: 'mcq' }),
    makeQuestion('m3', 'math', 'เศษส่วน', { questionType: 'numeric' }),
    makeQuestion('m4', 'math', 'เศษส่วน', { questionType: 'numeric_unit' }),
    makeQuestion('m5', 'math', 'เศษส่วน', { questionType: 'mcq' }),
    makeQuestion('m6', 'math', 'เศษส่วน', { questionType: 'mcq' }),
    makeQuestion('m7', 'math', 'เศษส่วน', { questionType: 'mcq' }),
    makeQuestion('m8', 'math', 'เศษส่วน', { questionType: 'mcq' }),
    makeQuestion('m9', 'math', 'เศษส่วน', { questionType: 'mcq' }),
    makeQuestion('m10', 'math', 'เศษส่วน', { questionType: 'mcq' }),
  ];
  const qMap = new Map(questions.map((q) => [q.id, q]));

  const trackedSession = makeSession(
    'sess_p3_s1',
    questions.map((q) => q.id),
    {
      // 2 independent MCQ (18s, 22s -> avg 20s)
      m1: makeAttempt('m1', { timeSpentSec: 18 }),
      m2: makeAttempt('m2', { timeSpentSec: 22 }),
      // 2 independent numeric/text (40s, 50s -> avg 45s)
      m3: makeAttempt('m3', { selectedIndex: null, textAnswer: '12', timeSpentSec: 40 }),
      m4: makeAttempt('m4', { selectedIndex: null, textAnswer: '5 ซม.', timeSpentSec: 50 }),
      // 2 assisted correct (must NOT inflate verifiedIndependentPct or independent fluency!)
      m5: makeAttempt('m5', { hintsUsedCount: 1, timeSpentSec: 10 }),
      m6: makeAttempt('m6', {
        answeredAt: '2026-12-12T03:05:00.000Z',
        revealEvents: [{ kind: 'explanation', at: '2026-12-12T03:04:00.000Z' }],
        timeSpentSec: 8,
      }),
      // 1 unknown self-reported
      m7: makeAttempt('m7', { selectedIndex: null, isUnknown: true, isCorrect: false, timeSpentSec: 12 }),
      // 1 incorrect
      m8: makeAttempt('m8', { selectedIndex: 1, isCorrect: false, timeSpentSec: 30 }),
      // 2 skipped / unanswered
      m9: makeAttempt('m9', { selectedIndex: null, isCorrect: null, skipped: true, answeredAt: null, timeSpentSec: 0 }),
      m10: makeAttempt('m10', { selectedIndex: null, isCorrect: null, skipped: true, answeredAt: null, timeSpentSec: 0 }),
    },
    '2026-12-12T04:00:00.000Z'
  );

  const ev = computeEvidenceBreakdown([trackedSession], qMap);
  assert.equal(ev.totalQuestionsInSets, 10, 'totalQuestionsInSets must be 10');
  assert.equal(ev.attemptedCount, 8, 'attemptedCount must be 8 (excluding 2 skipped)');
  assert.equal(ev.skippedCount, 2, 'skippedCount must be 2');
  assert.equal(ev.correctTotal, 6, 'correctTotal must be 6 (4 independent + 2 assisted)');
  assert.equal(ev.independentCorrect, 4, 'independentCorrect must be 4');
  assert.equal(ev.assistedCorrect, 2, 'assistedCorrect must be 2');
  assert.equal(ev.unknownSelfReported, 1, 'unknownSelfReported must be 1');
  assert.equal(ev.incorrectCount, 1, 'incorrectCount must be 1');
  assert.equal(ev.setScorePct, 60, 'setScorePct must be 60% (6/10, not inflated by skips)');
  assert.equal(ev.answeredAccuracyPct, 75, 'answeredAccuracyPct must be 75% (6/8)');
  assert.equal(ev.verifiedIndependentPct, 50, 'verifiedIndependentPct must be 50% (4/8)');
  assert.equal(ev.independentMcqAvgSec, 20, 'independentMcqAvgSec must be 20s (MCQ only, independent only)');
  assert.equal(ev.independentTextAvgSec, 45, 'independentTextAvgSec must be 45s (text/numeric only, separated from MCQ)');
  console.log('  ✓ 3-dimension metrics separated accurately (set 60% vs answered 75% vs verified independent 50%; MCQ 20s vs text 45s)');

  // Legacy pre-P2 session (assistanceTracked undefined) MUST NEVER inflate verified independent understanding
  const legacySession = makeSession(
    'sess_legacy',
    ['m1', 'm2', 'm3', 'm4'],
    {
      m1: { questionId: 'm1', selectedIndex: 0, isCorrect: true, timeSpentSec: 15, flagged: false, answeredAt: '2026-10-01T03:00:00.000Z' },
      m2: { questionId: 'm2', selectedIndex: 0, isCorrect: true, timeSpentSec: 15, flagged: false, answeredAt: '2026-10-01T03:00:00.000Z' },
      m3: { questionId: 'm3', selectedIndex: 0, isCorrect: true, timeSpentSec: 15, flagged: false, answeredAt: '2026-10-01T03:00:00.000Z' },
      m4: { questionId: 'm4', selectedIndex: 0, isCorrect: true, timeSpentSec: 15, flagged: false, answeredAt: '2026-10-01T03:00:00.000Z' },
    },
    '2026-10-01T03:00:00.000Z'
  );
  const legacyEv = computeEvidenceBreakdown([legacySession], qMap);
  assert.equal(legacyEv.legacyUntrackedCorrect, 4, 'legacyUntrackedCorrect must be 4');
  assert.equal(legacyEv.independentCorrect, 0, 'legacy attempts must NOT count as independentCorrect');
  assert.equal(legacyEv.verifiedIndependentPct, null, 'legacy-only data must yield null verifiedIndependentPct');
  assert.equal(legacyEv.setScorePct, 100, 'legacy setScorePct remains preserved at 100%');
  console.log('  ✓ Legacy pre-P2 attempts preserved as legacy_untracked_correct and NEVER inflate verifiedIndependentPct');
}

/* ==================== SUITE 2: VERSIONED TOPIC MASTERY, HYSTERESIS & READINESS ==================== */

function runSuite2TopicMasteryAndReadiness() {
  console.log('\n[Suite 2][PURE LOGIC] P3-METRICS Topic Mastery Policy, Hysteresis & Transparent Readiness');

  const now = new Date('2026-12-12T10:00:00.000Z');
  const questions: Question[] = [
    // Topic A: math / เศษส่วน (5 questions)
    makeQuestion('fa1', 'math', 'เศษส่วน'),
    makeQuestion('fa2', 'math', 'เศษส่วน'),
    makeQuestion('fa3', 'math', 'เศษส่วน'),
    makeQuestion('fa4', 'math', 'เศษส่วน'),
    makeQuestion('fa5', 'math', 'เศษส่วน'),
    // Topic B: science / ระบบสุริยะ (legacy-only)
    makeQuestion('sb1', 'science', 'ระบบสุริยะ'),
    makeQuestion('sb2', 'science', 'ระบบสุริยะ'),
    makeQuestion('sb3', 'science', 'ระบบสุริยะ'),
    makeQuestion('sb4', 'science', 'ระบบสุริยะ'),
    // Topic C: english / Tenses (untested -> missingTopics)
    makeQuestion('ec1', 'english', 'Tenses'),
  ];

  // Step 2a: 1 session with 3/3 independent -> MUST stay 'insufficient' (requires >= 2 sessions!)
  const s1 = makeSession(
    's_hist_1',
    ['fa1', 'fa2'],
    {
      fa1: makeAttempt('fa1', { timeSpentSec: 20 }),
      fa2: makeAttempt('fa2', { timeSpentSec: 25 }),
    },
    '2026-12-10T04:00:00.000Z'
  );
  const s1Single3 = makeSession(
    's_single_3',
    ['fa1', 'fa2', 'fa3'],
    {
      fa1: makeAttempt('fa1', { timeSpentSec: 20 }),
      fa2: makeAttempt('fa2', { timeSpentSec: 25 }),
      fa3: makeAttempt('fa3', { timeSpentSec: 22 }),
    },
    '2026-12-10T04:00:00.000Z'
  );
  const repSingle = computeP3MasteryReport(makeBaseDb(questions, [s1Single3]), { now });
  const topicASingle = repSingle.topicMasteries.find((t) => t.topic === 'เศษส่วน');
  assert.equal(repSingle.policyVersion, P3_MASTERY_POLICY_VERSION);
  assert.equal(topicASingle?.tier, 'insufficient', '1 session alone MUST NOT promote topic to mastered');
  console.log('  ✓ Single-session 3/3 stays insufficient (enforces minSessions = 2)');

  // Step 2b: 2 sessions, 3 unique Qs, 3/3 = 100% independent -> promotes to 'mastered'
  const s2 = makeSession(
    's_hist_2',
    ['fa3'],
    {
      fa3: makeAttempt('fa3', { timeSpentSec: 24 }),
    },
    '2026-12-11T04:00:00.000Z'
  );
  const repMastered = computeP3MasteryReport(makeBaseDb(questions, [s1, s2]), { now });
  const topicAMastered = repMastered.topicMasteries.find((t) => t.topic === 'เศษส่วน');
  assert.equal(topicAMastered?.tier, 'mastered', '3/3 independent across 2 recent sessions must promote to mastered');
  console.log('  ✓ Multi-session 3/3 (100%) within recency window promotes to mastered');

  // Step 2c: Add 1 slip (fa4 wrong -> 3/4 = 75%, which is < promote 80% but >= demote 70%) -> hysteresis keeps 'mastered'!
  const s3Slip = makeSession(
    's_hist_3',
    ['fa4'],
    {
      fa4: makeAttempt('fa4', { selectedIndex: 2, isCorrect: false, timeSpentSec: 30 }),
    },
    '2026-12-12T04:00:00.000Z'
  );
  const repHysteresis = computeP3MasteryReport(makeBaseDb(questions, [s1, s2, s3Slip]), { now });
  const topicAHysteresis = repHysteresis.topicMasteries.find((t) => t.topic === 'เศษส่วน');
  assert.equal(topicAHysteresis?.independentAccuracyPct, 75);
  assert.equal(
    topicAHysteresis?.tier,
    'mastered',
    `Hysteresis must retain mastered at 75% (>= ${DEFAULT_MASTERY_POLICY.demoteMasteredAccuracyPct}% demote threshold)`
  );
  console.log('  ✓ Hysteresis prevents dropping from mastered on a single slip (75% retained >= 70% floor)');

  // Step 2d: Add another wrong (fa5 wrong -> 3/5 = 60% < 70% demote threshold) -> demotes cleanly to 'developing'
  const s4Drop = makeSession(
    's_hist_4',
    ['fa5'],
    {
      fa5: makeAttempt('fa5', { selectedIndex: 3, isCorrect: false, timeSpentSec: 35 }),
    },
    '2026-12-12T05:00:00.000Z'
  );
  const repDemoted = computeP3MasteryReport(makeBaseDb(questions, [s1, s2, s3Slip, s4Drop]), { now });
  const topicADemoted = repDemoted.topicMasteries.find((t) => t.topic === 'เศษส่วน');
  assert.equal(topicADemoted?.independentAccuracyPct, 60);
  assert.equal(topicADemoted?.tier, 'developing', 'Dropping below demote floor (60% < 70%) must demote cleanly');
  console.log('  ✓ Sustained drop below demote floor (60% < 70%) demotes cleanly to developing');

  // Step 2e: Legacy-only topic (4/4 across 2 sessions without assistanceTracked) MUST stay 'insufficient'
  const leg1 = makeSession(
    's_leg_1',
    ['sb1', 'sb2'],
    {
      sb1: { questionId: 'sb1', selectedIndex: 0, isCorrect: true, timeSpentSec: 20, flagged: false, answeredAt: '2026-12-10T04:00:00.000Z' },
      sb2: { questionId: 'sb2', selectedIndex: 0, isCorrect: true, timeSpentSec: 20, flagged: false, answeredAt: '2026-12-10T04:00:00.000Z' },
    },
    '2026-12-10T04:00:00.000Z'
  );
  const leg2 = makeSession(
    's_leg_2',
    ['sb3', 'sb4'],
    {
      sb3: { questionId: 'sb3', selectedIndex: 0, isCorrect: true, timeSpentSec: 20, flagged: false, answeredAt: '2026-12-11T04:00:00.000Z' },
      sb4: { questionId: 'sb4', selectedIndex: 0, isCorrect: true, timeSpentSec: 20, flagged: false, answeredAt: '2026-12-11T04:00:00.000Z' },
    },
    '2026-12-11T04:00:00.000Z'
  );
  const dbMixed = makeBaseDb(questions, [s1, s2, leg1, leg2]);
  const repMixed = computeP3MasteryReport(dbMixed, { now });
  const topicBLegacy = repMixed.topicMasteries.find((t) => t.topic === 'ระบบสุริยะ');
  assert.equal(topicBLegacy?.tier, 'insufficient', 'Legacy untracked attempts must NEVER auto-promote to mastered');
  assert.ok(
    repMixed.missingTopics.some((m) => m.topic === 'Tenses'),
    'Untested topic Tenses must appear in missingTopics'
  );
  console.log('  ✓ Legacy-only topic stays insufficient & untested topic reported in missingTopics');

  // Step 2f: Transparent Readiness Assessment (insufficient != 0%, exposes formulaVersion, missingTopics, limitations)
  const readiness = computeReadinessAssessment(dbMixed);
  assert.equal(readiness.hasSufficientData, false);
  assert.equal(readiness.overallScore, null, 'Insufficient data must return null, NEVER 0%');
  assert.equal(readiness.formulaVersion, P3_MASTERY_POLICY_VERSION);
  assert.equal(readiness.evidenceSummary.independentCorrect, 3);
  assert.equal(readiness.evidenceSummary.legacyUntrackedCorrect, 4);
  assert.ok(readiness.missingTopics.some((m) => m.topic === 'Tenses'));
  assert.ok(readiness.limitations.length >= 2, 'Readiness must disclose explicit limitations');
  console.log('  ✓ Transparent readiness returns null when insufficient + exposes formulaVersion, evidenceSummary, missingTopics & limitations');
}

/* ==================== SUITE 3: P3-LEARNING WRONG VS UNKNOWN, ERROR CAUSES & GUIDANCE ==================== */

function runSuite3LearningLoopAndGuidance() {
  console.log('\n[Suite 3][PURE LOGIC] P3-LEARNING Wrong/Unknown, Error Causes, Self-Understood vs Verified Pass & Parent Guidance');

  const qMathUnit = makeQuestion('q_u1', 'math', 'การวัด', { questionType: 'numeric_unit', recommendedSeconds: 60 });
  const qMathMcq = makeQuestion('q_m1', 'math', 'ร้อยละ', { questionType: 'mcq', recommendedSeconds: 60 });
  const qSciMcq = makeQuestion('q_s1', 'science', 'แรงและการเคลื่อนที่', { questionType: 'mcq', recommendedSeconds: 60 });

  // 1. System error cause inference
  assert.equal(inferSystemErrorCause(makeAttempt('q_m1', { isUnknown: true, isCorrect: false }), qMathMcq), 'unknown');
  assert.equal(inferSystemErrorCause(makeAttempt('q_m1', { isCorrect: false, timeSpentSec: 3 }), qMathMcq), 'misread');
  assert.equal(inferSystemErrorCause(makeAttempt('q_m1', { isCorrect: false, timeSpentSec: 95 }), qMathMcq), 'time_pressure');
  assert.equal(inferSystemErrorCause(makeAttempt('q_u1', { isCorrect: false, timeSpentSec: 30 }), qMathUnit), 'unit');
  assert.equal(inferSystemErrorCause(makeAttempt('q_m1', { isCorrect: false, timeSpentSec: 30 }), qMathMcq), 'calculation');
  assert.equal(inferSystemErrorCause(makeAttempt('q_s1', { isCorrect: false, timeSpentSec: 30 }), qSciMcq), 'concept');
  console.log('  ✓ System error cause inference classifies unknown/misread/time_pressure/unit/calculation/concept cleanly');

  // 2. Wrong vs Unknown separation + studentErrorCause preserved + selfUnderstood != verifiedPass
  const t0 = '2026-12-10T03:00:00.000Z';
  const entryUnknown = applySpacedRepetitionResult(undefined, 'q_s1', -1, false, t0, {
    isUnknown: true,
    inferredErrorCause: 'unknown',
  });
  assert.ok(entryUnknown);
  assert.equal(entryUnknown.entryReason, 'unknown', 'Self-reported unknown must store entryReason="unknown"');
  assert.equal(entryUnknown.inferredErrorCause, 'unknown');
  assert.equal(entryUnknown.studentErrorCause, null);
  assert.equal(entryUnknown.verifiedPassCount, 0);
  assert.equal(entryUnknown.mastered, false);

  // Student tags own cause and marks "ฉันเข้าใจแล้ว" (self-report only -> must NOT mark mastered or verifiedPassCount)
  const studentTagged: WrongAnswerEntry = normalizeWrongEntry({
    ...entryUnknown,
    studentErrorCause: 'misread',
    selfUnderstoodAt: '2026-12-11T02:00:00.000Z',
  });
  assert.equal(studentTagged.studentErrorCause, 'misread');
  assert.equal(studentTagged.inferredErrorCause, 'unknown', 'Student tag must stay separate from inferredErrorCause');
  assert.equal(studentTagged.mastered, false, 'Self-understood must NOT auto-mark mastered');
  assert.equal(studentTagged.verifiedPassCount, 0, 'Self-understood must NOT increment verifiedPassCount');

  // Assisted pass (hinted) -> must NOT advance reviewStage or verifiedPassCount
  const afterHintPass = applySpacedRepetitionResult(studentTagged, 'q_s1', 0, true, '2026-12-11T04:00:00.000Z', {
    wasIndependentCorrect: false,
  });
  assert.ok(afterHintPass);
  assert.equal(afterHintPass.reviewStage, 0, 'Hinted pass must NOT advance SR reviewStage');
  assert.equal(afterHintPass.verifiedPassCount, 0, 'Hinted pass must NOT increment verifiedPassCount');
  assert.equal(afterHintPass.studentErrorCause, 'misread', 'Student error cause must be preserved');

  // Independent verified pass -> advances reviewStage & increments verifiedPassCount
  const afterIndepPass = applySpacedRepetitionResult(afterHintPass, 'q_s1', 0, true, '2026-12-11T06:00:00.000Z', {
    wasIndependentCorrect: true,
  });
  assert.ok(afterIndepPass);
  assert.equal(afterIndepPass.reviewStage, 1, 'Independent pass must advance SR reviewStage to 1');
  assert.equal(afterIndepPass.verifiedPassCount, 1, 'Independent pass must increment verifiedPassCount to 1');
  assert.equal(afterIndepPass.lastVerifiedPassAt, '2026-12-11T06:00:00.000Z');
  assert.equal(afterIndepPass.studentErrorCause, 'misread');
  assert.equal(afterIndepPass.inferredErrorCause, 'unknown');
  console.log('  ✓ Wrong vs Unknown, student vs inferred cause, self-understood vs verified pass all strictly separated');

  // 3. Wired Next Action + Supportive Non-Accusatory Parent Guidance
  const dueEntry: WrongAnswerEntry = {
    ...studentTagged,
    nextReviewAt: '2026-12-11T00:00:00.000Z',
  };
  const sessWithRapidAndUnknown = makeSession(
    's_guid',
    ['q_m1', 'q_s1', 'q_u1'],
    {
      q_m1: makeAttempt('q_m1', { hintsUsedCount: 2, timeSpentSec: 3 }),
      q_s1: makeAttempt('q_s1', { selectedIndex: null, isUnknown: true, isCorrect: false, timeSpentSec: 2 }),
      q_u1: makeAttempt('q_u1', { selectedIndex: null, isUnknown: true, isCorrect: false, timeSpentSec: 3 }),
    },
    '2026-12-12T04:00:00.000Z'
  );
  const rep = computeP3MasteryReport(
    makeBaseDb([qMathUnit, qMathMcq, qSciMcq], [sessWithRapidAndUnknown], { q_s1: dueEntry }),
    { now: new Date('2026-12-12T10:00:00.000Z') }
  );

  assert.equal(rep.nextAction.kind, 'sr_review', 'Due wrong entry must prioritize sr_review nextAction');
  assert.equal(rep.nextAction.targetModule, 'wrong_book');
  assert.ok(rep.nextAction.questionIds && rep.nextAction.questionIds.includes('q_s1'));
  assert.ok(rep.parentGuidance.length > 0, 'Parent guidance must be non-empty');

  const combinedGuidanceText = rep.parentGuidance.map((g) => `${g.titleTh} ${g.detailTh}`).join(' ');
  for (const forbidden of ['โกง', 'ทุจริต', 'จับได้ว่า']) {
    assert.ok(
      !combinedGuidanceText.includes(forbidden),
      `Parent guidance must never include accusatory wording ("${forbidden}")`
    );
  }
  console.log('  ✓ Wired Next Action + supportive, non-accusatory Parent Guidance verified');
}

/* ==================== RUN ALL SUITES ==================== */

function main() {
  console.log('===================================================================');
  console.log('SMART M.1 — P3 Automated Verification (PURE LOGIC ONLY)');
  console.log('Scope: NOT Live Firebase Auth/Firestore; does NOT touch data/auth.db');
  console.log('===================================================================');

  runSuite1MetricsSeparation();
  runSuite2TopicMasteryAndReadiness();
  runSuite3LearningLoopAndGuidance();

  console.log('\nALL 3 P3 PURE-LOGIC SUITES PASSED ✓');
}

main();
