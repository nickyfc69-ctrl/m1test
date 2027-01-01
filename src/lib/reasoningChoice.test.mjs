/**
 * Tests for reasoning-choice step + snapshot freshness helpers.
 * Run with: npx tsx src/lib/reasoningChoice.test.mjs
 */
import {
  buildReasoningOptions,
  classifyReasoningOutcome,
  isReasoningChoiceEligible,
  resolveReasoningCorrect,
  summarizeReasoningOutcomes,
} from './reasoningChoice.ts';
import {
  isSnapshotStaleWhileOnline,
  nextMonitorPollDelayMs,
  snapshotAgeLabel,
} from './snapshotFreshness.ts';

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) {
    passed++;
    console.log(`  ok - ${name}`);
  } else {
    failed++;
    console.error(`  FAIL - ${name} ${extra}`);
  }
}

const mathQ = {
  subject: 'math',
  topic: 'ร้อยละ',
  subtopic: 'ส่วนลด',
  question: 'เสื้อราคา 400 บาท ลดราคา 25% ต้องจ่ายกี่บาท',
  questionType: 'mcq',
};
const memoQ = {
  subject: 'thai',
  topic: 'ราชาศัพท์',
  subtopic: '',
  question: 'คำราชาศัพท์ของคำว่า กิน คือข้อใด',
  questionType: 'mcq',
};

// Eligibility: practice + daily_pretest only, never strict exam / PvP-like modes
check('practice eligible', isReasoningChoiceEligible('practice', mathQ));
check('daily_pretest eligible', isReasoningChoiceEligible('daily_pretest', mathQ));
for (const mode of ['exam', 'full_mock', 'speed', 'adaptive', 'weak_point', 'wrong_book', 'learning']) {
  check(`${mode} never eligible`, !isReasoningChoiceEligible(mode, mathQ));
}
check('memorisation skips', !isReasoningChoiceEligible('practice', memoQ));
check(
  'structured type skips',
  !isReasoningChoiceEligible('practice', { ...mathQ, questionType: 'step_fill' })
);
check('null question skips', !isReasoningChoiceEligible('practice', null));

// Options: 4 options, exactly 1 correct, digit-free (no answer leak)
const opts = buildReasoningOptions(mathQ, 'sess1:q1');
check('4 options', opts.length === 4);
check('exactly 1 correct method', opts.filter((o) => o.isCorrect).length === 1);
check(
  'option texts digit-free',
  opts.every((o) => !/[0-9๐-๙]/.test(o.text)),
  JSON.stringify(opts.map((o) => o.text))
);
check(
  'deterministic order for same seed',
  JSON.stringify(buildReasoningOptions(mathQ, 'sess1:q1').map((o) => o.id)) ===
    JSON.stringify(opts.map((o) => o.id))
);

// Stored record carries no correctness; resolve re-derives it
const correctOpt = opts.find((o) => o.isCorrect);
const wrongOpt = opts.find((o) => !o.isCorrect);
const rec = { optionId: correctOpt.id, templateId: correctOpt.templateId, chosenAt: 'x' };
check('record has no correctness flag', !('isCorrect' in rec));
check('resolve correct pick', resolveReasoningCorrect(mathQ, 'sess1:q1', rec) === true);
check(
  'resolve wrong pick',
  resolveReasoningCorrect(mathQ, 'sess1:q1', { ...rec, optionId: wrongOpt.id }) === false
);
check('resolve unknown id -> null', resolveReasoningCorrect(mathQ, 'sess1:q1', { ...rec, optionId: 'rc-nope' }) === null);
check('resolve null record -> null', resolveReasoningCorrect(mathQ, 'sess1:q1', null) === null);

// Outcome classification + summary
check('known', classifyReasoningOutcome(true, true) === 'known');
check('guessed', classifyReasoningOutcome(true, false) === 'guessed');
check('wrong (method ok)', classifyReasoningOutcome(false, true) === 'wrong');
check('wrong (method wrong)', classifyReasoningOutcome(false, false) === 'wrong');
const summary = summarizeReasoningOutcomes([
  { answerCorrect: true, reasoningCorrect: true },
  { answerCorrect: true, reasoningCorrect: false },
  { answerCorrect: false, reasoningCorrect: true },
  { answerCorrect: false, reasoningCorrect: false },
]);
check(
  'summary counts',
  summary.total === 4 && summary.known === 1 && summary.guessed === 1 &&
    summary.wrong === 2 && summary.methodCorrect === 2,
  JSON.stringify(summary)
);

// Daily Pretest question shape (subject + questionText, no topic)
const pretestQ = { subject: 'math', question: 'วงกลมรัศมี 7 เซนติเมตร มีพื้นที่เท่าไร' };
check('pretest shape eligible', isReasoningChoiceEligible('daily_pretest', pretestQ));
check('pretest options build', buildReasoningOptions(pretestQ, 's:q').length === 4);

// Snapshot freshness + poll backoff
const now = Date.parse('2027-01-01T12:00:00Z');
check('age label seconds', snapshotAgeLabel('2027-01-01T11:59:15Z', now) === 'ภาพเมื่อ 45 วินาทีที่แล้ว');
check('age label minutes', snapshotAgeLabel('2027-01-01T11:36:00Z', now) === 'ภาพเมื่อ 24 นาทีที่แล้ว');
check('age label none', snapshotAgeLabel(null, now) === 'ยังไม่มีภาพหน้าจอ');
check('stale while online', isSnapshotStaleWhileOnline('ONLINE', '2027-01-01T11:50:00Z', now));
check('fresh while online', !isSnapshotStaleWhileOnline('ONLINE', '2027-01-01T11:59:30Z', now));
check('offline not stale-flagged', !isSnapshotStaleWhileOnline('OFFLINE', null, now));
check('paused not stale-flagged', !isSnapshotStaleWhileOnline('PAUSED', null, now));
check('poll 60s normal', nextMonitorPollDelayMs(0) === 60_000);
check('poll backoff 120s', nextMonitorPollDelayMs(1) === 120_000);
check('poll backoff cap 300s', nextMonitorPollDelayMs(9) === 300_000);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
