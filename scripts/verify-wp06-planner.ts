/**
 * WP-06 Targeted Regression Verification:
 * Smart Study Planner Integration (P3 Mastery + WP-05 Active Policy + WP-04 Withdrawn Exclusion
 * + WP-03 Unseen Shortfall + Preview/Confirm/Cancel + Legacy Compatibility + SSR Smoke).
 *
 * Strictly in-memory: NEVER mutates ./data/auth.db or real student data.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AppDatabase,
  ExamSession,
  MasteryPolicyConfig,
  Question,
  QuestionAttempt,
  SubjectKey,
  WrongAnswerEntry,
} from '../src/types/exam';
import {
  DEFAULT_MASTERY_POLICY,
  setActiveMasteryPolicy,
} from '../src/lib/masteryEngine';
import {
  applyStudyPlanAdjustment,
  buildStudyPlanOverview,
  createDefaultStudyPlan,
  previewStudyPlanAdjustment,
} from '../src/lib/studyPlanner';
import { StudyPlanner90View } from '../src/views/V30ModulesView';

let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    failed += 1;
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function suite(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name} ->`, err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
}

function makeQuestion(
  id: string,
  subject: SubjectKey,
  topic: string,
  overrides: Partial<Question> = {}
): Question {
  return {
    id,
    code: id,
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
    qcStatus: 'APPROVED',
    ...overrides,
  };
}

function makeAttempt(
  questionId: string,
  isCorrect: boolean,
  overrides: Partial<QuestionAttempt> = {}
): QuestionAttempt {
  return {
    questionId,
    selectedIndex: isCorrect ? 0 : 1,
    isCorrect,
    timeSpentSec: 45,
    flagged: false,
    answeredAt: '2026-12-10T09:00:00.000Z',
    assistanceTracked: true,
    hintsUsedCount: 0,
    evidenceStatus: isCorrect ? 'independent_correct' : 'incorrect',
    firstAttempt: {
      selectedIndex: isCorrect ? 0 : 1,
      isCorrect,
      hintsUsedCount: 0,
      recordedAt: '2026-12-10T09:00:00.000Z',
    },
    ...overrides,
  };
}

function makeCompletedSession(
  id: string,
  questionIds: string[],
  attempts: Record<string, QuestionAttempt>,
  completedAt = '2026-12-10T10:00:00.000Z'
): ExamSession {
  const correctCount = Object.values(attempts).filter((a) => a.isCorrect === true).length;
  return {
    id,
    title: `Session ${id}`,
    mode: 'practice',
    subjectFilter: 'all',
    status: 'completed',
    questionIds,
    currentIndex: questionIds.length - 1,
    attempts,
    elapsedSec: 300,
    timeLimitSec: null,
    perQuestionTargetSec: 60,
    isPaused: false,
    startedAt: completedAt,
    updatedAt: completedAt,
    completedAt,
    score: correctCount,
    totalQuestions: questionIds.length,
    accuracy: questionIds.length > 0 ? Math.round((correctCount / questionIds.length) * 100) : 0,
    avgTimePerQuestionSec: 45,
  };
}

function makeBaseDb(
  questions: Question[],
  history: ExamSession[],
  wrongBook: Record<string, WrongAnswerEntry> = {},
  todayYmd = '2026-12-12'
): AppDatabase {
  return {
    schemaVersion: '3.0.5',
    profile: {
      name: 'นักเรียนทดสอบ WP-06',
      grade: 'ป.6',
      targetSchool: 'โรงเรียนทดสอบ',
      dailyGoalQuestions: 20,
      parentPin: '1234',
    },
    questions,
    history,
    activeSessions: [],
    wrongBook,
    dailyPretest: {
      defaultCount: 6,
      reminderEnabled: false,
      reminderTime: '18:00',
      currentStreak: 3,
      longestStreak: 5,
      lastCompletedDate: null,
      records: [],
    },
    studyPlan: {
      ...createDefaultStudyPlan(todayYmd),
      completedMilestones: ['milestone-week-1', 'milestone-diagnostic'],
    },
    targetSchools: [],
    learningResources: [],
    backups: [],
    logs: [],
    lastWatchdog: null,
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
      updatedAt: '2026-12-12T00:00:00.000Z',
    },
    cloud: {
      driveFolderId: null,
      driveFolderUrl: null,
      spreadsheetId: null,
      spreadsheetUrl: null,
      sourceZipFileId: null,
      sourceZipUrl: null,
      lastSyncedAt: null,
      installedVersion: '3.1.0',
      installRuns: 0,
      userEmail: null,
    },
  };
}

const FIXED_NOW = new Date('2026-12-12T12:00:00.000Z');
const TODAY = '2026-12-12';

// Build rich fixture shared across suites
function buildRichFixture() {
  // 1) Weak topic (math::เศษส่วน): 4 attempted across 2 sessions, 1/4 independent correct (25%), 2 unseen left + due wrong book + low confidence + firstAttempt miss
  const fracQs = Array.from({ length: 6 }, (_, i) =>
    makeQuestion(`M-FRAC-${i + 1}`, 'math', 'เศษส่วน')
  );
  // 2) Mastered topic (math::สมการ): 3 attempted across 2 sessions, 3/3 independent correct (100%), 3 unseen left
  const eqQs = Array.from({ length: 6 }, (_, i) =>
    makeQuestion(`M-EQ-${i + 1}`, 'math', 'สมการ')
  );
  // 3) Insufficient evidence topic (science::ไฟฟ้า): only 2 unique questions in 1 session (< minUniqueQuestions=3, < minSessions=2) — BOTH wrong, MUST STILL be insufficient_evidence, NEVER weak_topic!
  const elecQs = Array.from({ length: 5 }, (_, i) =>
    makeQuestion(`S-ELEC-${i + 1}`, 'science', 'ไฟฟ้า')
  );
  // 4) Untested topic (english::Tenses): 0 attempts — MUST be insufficient_evidence
  const tenseQs = Array.from({ length: 4 }, (_, i) =>
    makeQuestion(`E-TENSE-${i + 1}`, 'english', 'Tenses')
  );
  // 5) Withdrawn defective topic (thai::คำราชาศัพท์): 3 questions all withdrawn (active: false + att.withdrawn + wrongBook due)
  const withdrawnQs = Array.from({ length: 3 }, (_, i) =>
    makeQuestion(`T-WD-${i + 1}`, 'thai', 'คำราชาศัพท์', {
      active: false,
      qcStatus: 'REJECTED',
      reviewStatus: 'rejected',
    })
  );
  // 6) Unseen-shortfall weak topic (social::ภูมิศาสตร์): 4 attempted across 2 sessions (0/4 correct), ONLY 1 unseen left (requested >= 4)
  const geoQs = Array.from({ length: 5 }, (_, i) =>
    makeQuestion(`SOC-GEO-${i + 1}`, 'social', 'ภูมิศาสตร์')
  );
  // 7) Zero-unseen weak topic (aptitude::อนุกรม): 4 attempted across 2 sessions (1/4 correct), 0 unseen left!
  const seqQs = Array.from({ length: 4 }, (_, i) =>
    makeQuestion(`APT-SEQ-${i + 1}`, 'aptitude', 'อนุกรม')
  );

  const allQuestions = [
    ...fracQs,
    ...eqQs,
    ...elecQs,
    ...tenseQs,
    ...withdrawnQs,
    ...geoQs,
    ...seqQs,
  ];

  const s1 = makeCompletedSession(
    'sess-1',
    ['M-FRAC-1', 'M-FRAC-2', 'M-EQ-1', 'M-EQ-2', 'S-ELEC-1', 'S-ELEC-2', 'T-WD-1', 'T-WD-2', 'SOC-GEO-1', 'SOC-GEO-2', 'APT-SEQ-1', 'APT-SEQ-2'],
    {
      'M-FRAC-1': makeAttempt('M-FRAC-1', false, { confidence: 'guess' }),
      'M-FRAC-2': makeAttempt('M-FRAC-2', false, { confidence: 'unsure' }),
      'M-EQ-1': makeAttempt('M-EQ-1', true),
      'M-EQ-2': makeAttempt('M-EQ-2', true),
      'S-ELEC-1': makeAttempt('S-ELEC-1', false),
      'S-ELEC-2': makeAttempt('S-ELEC-2', false),
      'T-WD-1': makeAttempt('T-WD-1', false, {
        withdrawn: {
          questionId: 'T-WD-1',
          auditId: 'audit-wd-1',
          withdrawnAt: '2026-12-11T00:00:00.000Z',
          reason: 'เฉลยผิดพลาดจากคลัง',
          policyMode: 'exclude_from_total',
          effectiveRule: 'exclude_from_total',
          policyVersion: 'wp04-v1',
          actorUserId: 'admin-test',
        },
      }),
      'T-WD-2': makeAttempt('T-WD-2', false, {
        withdrawn: {
          questionId: 'T-WD-2',
          auditId: 'audit-wd-2',
          withdrawnAt: '2026-12-11T00:00:00.000Z',
          reason: 'เฉลยผิดพลาดจากคลัง',
          policyMode: 'exclude_from_total',
          effectiveRule: 'exclude_from_total',
          policyVersion: 'wp04-v1',
          actorUserId: 'admin-test',
        },
      }),
      'SOC-GEO-1': makeAttempt('SOC-GEO-1', false),
      'SOC-GEO-2': makeAttempt('SOC-GEO-2', false),
      'APT-SEQ-1': makeAttempt('APT-SEQ-1', true),
      'APT-SEQ-2': makeAttempt('APT-SEQ-2', false),
    },
    '2026-12-10T10:00:00.000Z'
  );

  const s2 = makeCompletedSession(
    'sess-2',
    ['M-FRAC-3', 'M-FRAC-4', 'M-EQ-3', 'T-WD-3', 'SOC-GEO-3', 'SOC-GEO-4', 'APT-SEQ-3', 'APT-SEQ-4'],
    {
      'M-FRAC-3': makeAttempt('M-FRAC-3', true),
      'M-FRAC-4': makeAttempt('M-FRAC-4', false, { confidence: 'unsure' }),
      'M-EQ-3': makeAttempt('M-EQ-3', true),
      'T-WD-3': makeAttempt('T-WD-3', false, {
        withdrawn: {
          questionId: 'T-WD-3',
          auditId: 'audit-wd-3',
          withdrawnAt: '2026-12-11T00:00:00.000Z',
          reason: 'เฉลยผิดพลาดจากคลัง',
          policyMode: 'exclude_from_total',
          effectiveRule: 'exclude_from_total',
          policyVersion: 'wp04-v1',
          actorUserId: 'admin-test',
        },
      }),
      'SOC-GEO-3': makeAttempt('SOC-GEO-3', false),
      'SOC-GEO-4': makeAttempt('SOC-GEO-4', false),
      'APT-SEQ-3': makeAttempt('APT-SEQ-3', false),
      'APT-SEQ-4': makeAttempt('APT-SEQ-4', false),
    },
    '2026-12-11T10:00:00.000Z'
  );

  const wrongBook: Record<string, WrongAnswerEntry> = {
    'M-FRAC-1': {
      questionId: 'M-FRAC-1',
      wrongCount: 2,
      lastWrongAt: '2026-12-10T10:00:00.000Z',
      lastSelectedIndex: 1,
      mastered: false,
      masteredAt: null,
      note: '',
      reviewStage: 0,
      nextReviewAt: '2026-12-11T00:00:00.000Z',
    },
    'T-WD-1': {
      questionId: 'T-WD-1',
      wrongCount: 1,
      lastWrongAt: '2026-12-10T10:00:00.000Z',
      lastSelectedIndex: 1,
      mastered: false,
      masteredAt: null,
      note: '',
      reviewStage: 0,
      nextReviewAt: '2026-12-11T00:00:00.000Z',
    },
  };

  return makeBaseDb(allQuestions, [s1, s2], wrongBook, TODAY);
}

suite('1. P3 Mastery Integration & Priority Signals (Weak vs Mastered)', () => {
  setActiveMasteryPolicy(null);
  const db = buildRichFixture();
  const overview = buildStudyPlanOverview(db, TODAY, { now: FIXED_NOW });

  assert(overview.p3PolicyVersion === DEFAULT_MASTERY_POLICY.version, 'Uses active default policy version');
  assert(overview.estimatedTotalMinutes > 0, 'Computes estimated daily minutes');
  assert(overview.weakTopics.length === 3, `Expected 3 verified weak topics (เศษส่วน, ภูมิศาสตร์, อนุกรม), got ${overview.weakTopics.length}`);

  const fracRec = overview.weakTopics.find((t) => t.topic === 'เศษส่วน');
  assert(Boolean(fracRec), 'เศษส่วน must be in weakTopics');
  assert(fracRec!.signals.dueWrongBookCount === 1, 'เศษส่วน captures active due wrong-book count');
  assert(fracRec!.signals.lowConfidenceCount === 3, 'เศษส่วน captures unsure/guess confidence count');
  assert(fracRec!.signals.firstAttemptMissCount === 3, 'เศษส่วน captures first-attempt misses');
  assert(fracRec!.reasonTh.includes('ความแม่นยำทำเอง') && fracRec!.reasonTh.includes('ไม่มั่นใจ'), 'Reason explains P3 metrics and confidence');
  assert(fracRec!.estimatedMinutes >= 1, 'Topic recommendation has estimatedMinutes');

  // Mastered topic (สมการ) must NOT appear in weakTopics
  assert(!overview.weakTopics.some((t) => t.topic === 'สมการ'), 'Mastered topic สมการ must not be in weakTopics');
});

suite('2. Active MasteryPolicyConfig Version from WP-05 Changes Planner Classification Immediately', () => {
  const db = buildRichFixture();
  const customPolicy: MasteryPolicyConfig = {
    version: '2026-12-12-p3.9',
    minUniqueQuestions: 4, // raises bar from 3 -> 4, so สมการ (3 unique) becomes insufficient_evidence!
    minSessions: 2,
    minIndependentAccuracyPct: 65,
    demoteMasteredAccuracyPct: 70,
    promoteMasteredAccuracyPct: 80,
    minRecentCoverageDays: 30,
  };
  try {
    setActiveMasteryPolicy(customPolicy);
    const overview = buildStudyPlanOverview(db, TODAY, { now: FIXED_NOW });
    assert(overview.p3PolicyVersion === '2026-12-12-p3.9', 'Reflects WP-05 active policy version');
    assert(
      overview.insufficientEvidenceTopics.some((t) => t.topic === 'สมการ'),
      'With minUniqueQuestions=4, สมการ (3 unique) shifts to insufficient_evidence'
    );
    assert(!overview.weakTopics.some((t) => t.topic === 'สมการ'), 'สมการ is NOT misclassified as weak');
  } finally {
    setActiveMasteryPolicy(null);
  }
});

suite('3. Strict Separation: Insufficient Evidence NEVER Classified as Weak Topic', () => {
  const db = buildRichFixture();
  const overview = buildStudyPlanOverview(db, TODAY, { now: FIXED_NOW });

  // ไฟฟ้า has 0% accuracy (0/2) in 1 session -> MUST still be insufficient_evidence, NEVER weak_topic!
  const elecInWeak = overview.weakTopics.some((t) => t.topic === 'ไฟฟ้า');
  const elecInInsuff = overview.insufficientEvidenceTopics.find((t) => t.topic === 'ไฟฟ้า');
  assert(!elecInWeak, 'ไฟฟ้า (2/3 unique, 1/2 sessions) must NEVER be classified as weak_topic');
  assert(Boolean(elecInInsuff), 'ไฟฟ้า must appear in insufficientEvidenceTopics');
  assert(elecInInsuff!.reasonTh.includes('ยังไม่จัดเป็นจุดอ่อน'), 'Reason explicitly states not yet classified as weakness');

  // Untested Tenses must also be in insufficientEvidenceTopics
  const tenseInInsuff = overview.insufficientEvidenceTopics.find((t) => t.topic === 'Tenses');
  assert(Boolean(tenseInInsuff), 'Untested Tenses must appear in insufficientEvidenceTopics');
  assert(!overview.weakTopics.some((t) => t.topic === 'Tenses'), 'Untested Tenses must NOT be in weakTopics');
});

suite('4. WP-04 Compatibility: Withdrawn / Rejected Questions Excluded Completely', () => {
  const db = buildRichFixture();
  const overview = buildStudyPlanOverview(db, TODAY, { now: FIXED_NOW });

  assert(overview.excludedWithdrawnCount >= 3, `Expected >= 3 excluded withdrawn questions, got ${overview.excludedWithdrawnCount}`);
  assert(
    !overview.topicRecommendations.some((t) => t.topic === 'คำราชาศัพท์'),
    'Withdrawn topic คำราชาศัพท์ must NEVER appear in recommendations or weakTopics'
  );
  assert(
    !overview.activeDueWrongBookIds.includes('T-WD-1'),
    'Withdrawn question T-WD-1 must be excluded from due wrong-book review'
  );
  assert(overview.dueReviewCount === 1, `Expected only 1 active non-withdrawn due review (M-FRAC-1), got ${overview.dueReviewCount}`);

  for (const rec of overview.topicRecommendations) {
    for (const id of [...rec.selectedQuestionIds, ...rec.reviewFallbackQuestionIds]) {
      assert(!id.startsWith('T-WD-'), `Withdrawn question ${id} leaked into recommendation ${rec.id}`);
    }
  }
});

suite('5. WP-03 Compatibility: Unseen Shortfall Disclosure Without Silent Repeats', () => {
  const db = buildRichFixture();
  const overview = buildStudyPlanOverview(db, TODAY, { now: FIXED_NOW });

  // Partial shortfall: ภูมิศาสตร์ has 1 unseen left vs requested >= 4
  const geo = overview.weakTopics.find((t) => t.topic === 'ภูมิศาสตร์');
  assert(Boolean(geo), 'ภูมิศาสตร์ must be in weakTopics');
  assert(geo!.unseenShortfall === true, 'ภูมิศาสตร์ flags unseenShortfall=true');
  assert(geo!.unseenAvailable === 1, 'ภูมิศาสตร์ reports unseenAvailable=1');
  assert(geo!.selectedQuestionIds.length === 1 && geo!.selectedQuestionIds[0] === 'SOC-GEO-5', 'Selects ONLY unseen SOC-GEO-5 without silently padding repeats');
  assert(Boolean(geo!.unseenShortfallNoteTh && geo!.unseenShortfallNoteTh.includes('ไม่ผสมข้อซ้ำ')), 'Discloses partial shortfall note in Thai');

  // Zero unseen: อนุกรม has 0 unseen left
  const seq = overview.weakTopics.find((t) => t.topic === 'อนุกรม');
  assert(Boolean(seq), 'อนุกรม must be in weakTopics');
  assert(seq!.unseenShortfall === true, 'อนุกรม flags unseenShortfall=true');
  assert(seq!.unseenAvailable === 0, 'อนุกรม reports unseenAvailable=0');
  assert(seq!.selectedQuestionIds.length === 0, 'Zero unseen selects 0 unseen IDs (never silently fills with repeats)');
  assert(seq!.reviewFallbackQuestionIds.length > 0, 'Provides explicit opt-in reviewFallbackQuestionIds');
  assert(Boolean(seq!.unseenShortfallNoteTh && seq!.unseenShortfallNoteTh.includes('หมดแล้ว')), 'Discloses zero-unseen shortfall clearly');
});

suite('6. Preview / Confirm / Cancel Preserves Existing Progress & Zero-Mutation on Cancel', () => {
  const db = buildRichFixture();
  const beforeSnapshot = JSON.stringify(db.studyPlan);
  const beforeHistoryLen = db.history.length;

  // Preview adjustment (pure read-only)
  const preview = previewStudyPlanAdjustment(
    db,
    {
      examDate: '2027-02-28',
      baseDailyQuestions: 28,
      autoAdjustWorkload: true,
      syncP3FocusTopics: true,
    },
    TODAY,
    { now: FIXED_NOW }
  );

  // Cancel path: verify db.studyPlan was NOT mutated at all!
  assert(JSON.stringify(db.studyPlan) === beforeSnapshot, 'Preview/Cancel must NEVER mutate db.studyPlan');
  assert(preview.hasChanges === true, 'Preview detects changes');
  assert(preview.changes.some((c) => c.field === 'examDate'), 'Diff includes examDate');
  assert(preview.changes.some((c) => c.field === 'baseDailyQuestions'), 'Diff includes baseDailyQuestions');
  assert(preview.changes.some((c) => c.field === 'policyVersion'), 'Diff includes policyVersion');
  assert(preview.preservedCompletedMilestonesCount === 2, 'Preview reports 2 preserved milestones');
  assert(preview.policyVersion === DEFAULT_MASTERY_POLICY.version, 'Preview records active policy version');

  // Confirm path: apply adjustment & verify completedMilestones + startDate + history preserved!
  const confirmed = applyStudyPlanAdjustment(db.studyPlan, preview, '2026-12-12T12:05:00.000Z');
  assert(confirmed.examDate === '2027-02-28', 'Confirmed examDate applied');
  assert(confirmed.baseDailyQuestions === 28, 'Confirmed baseDailyQuestions applied');
  assert(confirmed.startDate === db.studyPlan.startDate, 'Original startDate preserved');
  assert(
    confirmed.completedMilestones.length === 2 &&
      confirmed.completedMilestones[0] === 'milestone-week-1' &&
      confirmed.completedMilestones[1] === 'milestone-diagnostic',
    'All completedMilestones preserved on confirm'
  );
  assert(confirmed.lastSyncedPolicyVersion === DEFAULT_MASTERY_POLICY.version, 'lastSyncedPolicyVersion stamped');
  assert(confirmed.lastRebuiltAt === '2026-12-12T12:05:00.000Z', 'lastRebuiltAt stamped');
  assert((confirmed.pinnedFocusTopics?.length ?? 0) > 0, 'pinnedFocusTopics saved');
  assert(db.history.length === beforeHistoryLen, 'History untouched');
});

suite('7. Legacy StudyPlanState Compatibility & 0-Answer Session Guard', () => {
  const qs = [makeQuestion('M-1', 'math', 'เลขยกกำลัง')];
  // Zero-answer completed session submitted today must contribute 0 to todayCompletedQuestions
  const zeroAns = makeCompletedSession('zero-today', ['M-1'], {}, '2026-12-12T08:00:00.000Z');
  const db = makeBaseDb(qs, [zeroAns], {}, TODAY);
  // Simulate legacy plan with NO WP-06 optional fields
  db.studyPlan = {
    startDate: '2026-12-12',
    examDate: '2027-03-12',
    baseDailyQuestions: 20,
    autoAdjustWorkload: true,
    completedMilestones: [],
  };
  const overview = buildStudyPlanOverview(db, TODAY, { now: FIXED_NOW });
  assert(overview.totalPlanDays === 90, `Expected 90 plan days, got ${overview.totalPlanDays}`);
  assert(overview.phases.length === 6, 'Keeps 6 study phases');
  assert(overview.todayCompletedQuestions === 0, '0-answer session contributes 0 completed questions');
  assert(overview.dailyChecklist.length === 3, 'Keeps 3 core daily checklist items');
});

suite('8. StudyPlanner90View SSR Smoke Render (Mobile-Ready P3 UI + Preview Trigger)', () => {
  const db = buildRichFixture();
  const html = renderToStaticMarkup(
    React.createElement(StudyPlanner90View, {
      db,
      onUpdateStudyPlan: () => {},
      onStartDailyPretest: () => {},
      onStartTargetedIds: () => {},
    })
  );
  assert(html.includes('Smart P3 Planner'), 'Renders updated Study Planner title');
  assert(html.includes(DEFAULT_MASTERY_POLICY.version), 'Displays active Mastery Policy version');
  assert(html.includes('จุดอ่อนที่ควรแก้ก่อน'), 'Displays weak topics tab');
  assert(html.includes('หลักฐานยังไม่พอ'), 'Displays insufficient evidence separation tab');
  assert(html.includes('ปรับแผนตามผล P3 ล่าสุด (Preview)'), 'Displays Preview action button');
  assert(html.includes('คัดกรองข้อสอบที่ถูกถอน'), 'Displays WP-04 withdrawn exclusion transparency note');
});

console.log(`\nWP-06 Verification Summary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
