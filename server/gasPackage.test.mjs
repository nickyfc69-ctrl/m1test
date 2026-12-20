/**
 * Tests for the Apps Script Edition full exam app package. Run with:
 *   npx tsx server/gasPackage.test.mjs
 */
import vm from 'node:vm';
import {
  generateAppsScriptManifest,
  generateGasCodeGs,
  generateGasIndexHtml,
  generateGasSetupGs,
  generateGasTestsGs,
} from '../src/lib/gasPackageBuilder.ts';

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

const code = generateGasCodeGs();
const setup = generateGasSetupGs();
const tests = generateGasTestsGs();
const index = generateGasIndexHtml();

// GAS sources must parse as plain JS (no TS syntax leaked into templates).
for (const [name, src] of [['Code.gs', code], ['Setup.gs', setup], ['Tests.gs', tests]]) {
  let ok = true;
  try { new vm.Script(src); } catch (e) { ok = false; console.error(e.message); }
  check(`${name} parses`, ok);
}
// Index inline script parses (strip GAS template tags first).
{
  const m = index.match(/<script>([\s\S]*)<\/script>/);
  let ok = !!m;
  try { new vm.Script(m[1].replace(/<\?=[^?]*\?>/g, '2027-03-20')); } catch (e) { ok = false; console.error(e.message); }
  check('Index.html script parses', ok);
}

// Extract pure helpers from Code.gs and exercise them.
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(
  code.match(/const SUBJECTS[\s\S]*?const COUNTS[^\n]*/)[0] +
    '\n' + code.match(/function inferGrade_[\s\S]*?\n}\n/)[0] +
    '\n' + code.match(/function shuffle_[\s\S]*?\n}\n/)[0] +
    '\n' + code.match(/\/\*\* Pure grading[\s\S]*?\n}\n/)[0],
  sandbox
);
check('inferGrade from column', sandbox.inferGrade_('MAT-001', 'P5') === 'P5');
check('inferGrade from code', sandbox.inferGrade_('ENG-P4-M01', '') === 'P4');
check('inferGrade default P6', sandbox.inferGrade_('MAT-001', '') === 'P6');
check('inferGrade ignores P45', sandbox.inferGrade_('X-P45-Y', '') === 'P6');
{
  const items = [
    { code: 'A', subject: 'math', topic: 't', question: 'q1', choices: ['1', '2', '3', '4'], correctIndex: 1, explanation: 'e1' },
    { code: 'B', subject: 'math', topic: 't', question: 'q2', choices: ['1', '2', '3', '4'], correctIndex: 0, explanation: 'e2' },
    { code: 'C', subject: 'math', topic: 't', question: 'q3', choices: ['1', '2', '3', '4'], correctIndex: 3, explanation: 'e3' },
  ];
  const g = sandbox.gradeAnswers_(items, [1, 2, -1]);
  check('grading score', g.score === 1 && g.total === 3);
  check('grading review flags', g.review[0].correct && !g.review[1].correct && g.review[2].pickedIndex === -1);
  check('grading keeps explanation for review', g.review[1].explanation === 'e2' && g.review[1].correctIndex === 0);
  const shuffled = sandbox.shuffle_([1, 2, 3, 4, 5]);
  check('shuffle is a permutation', shuffled.slice().sort().join() === '1,2,3,4,5');
}

// Answer secrecy: startExam payload mapping must not include the key.
{
  const startBlock = code.slice(code.indexOf('function startExam'), code.indexOf('function saveSession_'));
  const returnBlock = startBlock.slice(startBlock.indexOf('questions: picked.map'));
  check('startExam does not send correctIndex', !returnBlock.includes('correctIndex'));
  check('startExam does not send explanation', !returnBlock.includes('explanation'));
  check('getQuestions back-compat strips key', !code.slice(code.indexOf('function getQuestions')).includes('correctIndex: q.correctIndex'));
}

// Results survive reinstall: dedicated tab the installer never overwrites.
check('results saved to GAS_Results', code.includes("getSheetByName('GAS_Results')") && code.includes('ensureResultsSheet_().appendRow'));
check('session deleted after submit (no resubmit)', code.includes('deleteSession_(sessionId)'));
check('submit under lock', code.includes('LockService.getScriptLock()'));
check('header-based question parsing', code.includes("pick(r, ['gradeLevel', 'grade'])") && code.includes("pick(r, ['choice_a'])"));
check('whitelisted subject/grade/count', code.includes('SUBJECTS.indexOf(opts.subject)') && code.includes('COUNTS.indexOf(Number(opts.count))'));

// UI completeness.
for (const [name, needle] of [
  ['countdown to exam date', 'examDate'],
  ['subject picker', 'subjectGrid'],
  ['grade picker', 'gradeRow'],
  ['count picker', 'countRow'],
  ['timed toggle', 'timedRow'],
  ['progress bar', 'progressFill'],
  ['palette', 'palette'],
  ['auto-submit on timeout', 'submit(true)'],
  ['explanation review', 'reviewWrap'],
  ['recent results', 'getRecentResults(20)'],
  ['honest backup footer', 'ตัวสำรอง (Apps Script Edition) ไม่เชื่อมบัญชีหลัก'],
  ['loading state', 'กำลังโหลดคลังข้อสอบ'],
  ['error state', 'errBox'],
]) check(`UI: ${name}`, index.includes(needle));

// Manifest scopes stay minimal.
{
  const manifest = JSON.parse(generateAppsScriptManifest());
  check(
    'manifest scopes minimal',
    JSON.stringify(manifest.oauthScopes) === JSON.stringify([
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/drive',
      'https://www.googleapis.com/auth/script.container.ui',
    ])
  );
  check('manifest webapp anyone anonymous', manifest.webapp.access === 'ANYONE_ANONYMOUS');
}

console.log(`\ngasPackage: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
