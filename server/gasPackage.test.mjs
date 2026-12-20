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
    '\n' + code.match(/\/\*\* Normalizes ป\.6[\s\S]*?\n}\n/)[0] +
    '\n' + code.match(/function inferGrade_[\s\S]*?\n}\n/)[0] +
    '\n' + code.match(/\/\*\* Normalizes Thai\/English[\s\S]*?\n}\n/)[0] +
    '\n' + code.match(/function shuffle_[\s\S]*?\n}\n/)[0] +
    '\n' + code.match(/\/\*\* Pure grading[\s\S]*?\n}\n/)[0],
  sandbox
);
check('inferGrade from column', sandbox.inferGrade_('MAT-001', 'P5') === 'P5');
check('inferGrade from code', sandbox.inferGrade_('ENG-P4-M01', '') === 'P4');
check('inferGrade default P6', sandbox.inferGrade_('MAT-001', '') === 'P6');
check('inferGrade ignores P45', sandbox.inferGrade_('X-P45-Y', '') === 'P6');
check('normalizeGrade Thai ป.6', sandbox.normalizeGrade_('ป.6') === 'P6');
check('normalizeGrade bare 6', sandbox.normalizeGrade_(6) === 'P6');
check('normalizeGrade Grade 4', sandbox.normalizeGrade_('Grade 4') === 'P4');
check('normalizeGrade rejects 16', sandbox.normalizeGrade_('16') === null);
check('normalizeSubject Thai', sandbox.normalizeSubject_('คณิตศาสตร์', '') === 'math');
check('normalizeSubject MATH', sandbox.normalizeSubject_('MATH', '') === 'math');
check('normalizeSubject Science', sandbox.normalizeSubject_('Science', '') === 'science');
check('normalizeSubject from code prefix', sandbox.normalizeSubject_('', 'ENG-P6-001') === 'english');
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

// --- DB spreadsheet resolution (duplicate-name / empty DB recovery) ---
const Q_HEADER = ['id', 'code', 'subject', 'topic', 'difficulty', 'question', 'choice_a', 'choice_b', 'choice_c', 'choice_d', 'correctIndex', 'explanation', 'recommendedSeconds', 'active', 'gradeLevel'];
function qRow(code, subject, gradeLevel) {
  return [code, code, subject, 't', 'EASY', 'Q ' + code, 'a', 'b', 'c', 'd', 1, 'why', 60, 'TRUE', gradeLevel];
}
function mockSpreadsheet(id, rows) {
  const byName = {};
  if (rows !== null) {
    byName.Questions_100 = {
      getLastRow: () => rows.length + 1,
      getDataRange: () => ({ getValues: () => [Q_HEADER, ...rows] }),
    };
  }
  return {
    getId: () => id,
    getSheetByName: (name) => byName[name] || null,
    insertSheet: (name) => {
      const s = {
        _rows: 0,
        getLastRow() { return this._rows; },
        appendRow() { this._rows++; },
        getRange: () => ({ setValues: () => {}, getValues: () => [] }),
        setFrozenRows: () => {},
      };
      byName[name] = s;
      return s;
    },
  };
}
function runGas(codeSrc, { sheets, driveIds, savedId }) {
  const props = {};
  if (savedId) props.SPREADSHEET_ID = savedId;
  const cache = {};
  const ctx = {
    console,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in props ? props[k] : null),
        setProperty: (k, v) => { props[k] = v; },
      }),
    },
    DriveApp: {
      getFilesByName: () => {
        let i = 0;
        return {
          hasNext: () => i < driveIds.length,
          next: () => ({ getId: () => driveIds[i++] }),
        };
      },
    },
    SpreadsheetApp: {
      openById: (id) => {
        if (!sheets[id]) throw new Error('not found: ' + id);
        return sheets[id];
      },
      create: (name) => {
        const ss = mockSpreadsheet('CREATED_ID', []);
        sheets.CREATED_ID = ss;
        return ss;
      },
    },
    CacheService: {
      getScriptCache: () => ({
        put: (k, v) => { cache[k] = v; },
        get: (k) => cache[k] || null,
        remove: (k) => { delete cache[k]; },
      }),
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    HtmlService: {},
  };
  vm.createContext(ctx);
  vm.runInContext(codeSrc, ctx);
  return { ctx, props };
}
const fullRows = [
  qRow('MAT-P6-1', 'คณิตศาสตร์', 'ป.6'),
  qRow('MAT-P6-2', 'MATH', 6),
  qRow('SCI-P6-1', 'Science', 'P6'),
  qRow('ENG-P4-1', 'ภาษาอังกฤษ', 'ป.4'),
  qRow('THA-P5-1', 'thai', '5'),
];

// Embedded ID wins over empty saved property + duplicate-name empty file.
{
  const sheets = { EMPTY_ID: mockSpreadsheet('EMPTY_ID', []), FULL_ID: mockSpreadsheet('FULL_ID', fullRows) };
  const { ctx, props } = runGas(generateGasCodeGs('FULL_ID'), {
    sheets, driveIds: ['EMPTY_ID', 'FULL_ID'], savedId: 'EMPTY_ID',
  });
  const stats = ctx.getGasStats();
  check('embedded ID wins: total', stats.total === 5, JSON.stringify(stats));
  check('embedded ID wins: spreadsheetId reported', stats.spreadsheetId === 'FULL_ID');
  check('embedded ID wins: property repaired', props.SPREADSHEET_ID === 'FULL_ID');
  check('stats subject normalization', stats.bySubject.math === 2 && stats.bySubject.science === 1 && stats.bySubject.english === 1 && stats.bySubject.thai === 1);
  check('stats grade normalization', stats.byGrade.P6 === 3 && stats.byGrade.P4 === 1 && stats.byGrade.P5 === 1);
  const exam = ctx.startExam({ subject: 'math', grade: 'P6', count: 10, timed: false, name: 't' });
  check('startExam works after embedded fix', exam.questions.length === 2);
}

// Empty saved property recovered via Drive search (ZIP placeholder path).
{
  const sheets = { EMPTY_ID: mockSpreadsheet('EMPTY_ID', []), FULL_ID: mockSpreadsheet('FULL_ID', fullRows) };
  const { ctx, props } = runGas(generateGasCodeGs(), {
    sheets, driveIds: ['EMPTY_ID', 'FULL_ID'], savedId: 'EMPTY_ID',
  });
  const stats = ctx.getGasStats();
  check('empty property recovered: total', stats.total === 5);
  check('empty property recovered: property updated', props.SPREADSHEET_ID === 'FULL_ID');
}

// Duplicate names: pick file with most question rows.
{
  const sheets = {
    SMALL_ID: mockSpreadsheet('SMALL_ID', fullRows.slice(0, 2)),
    BIG_ID: mockSpreadsheet('BIG_ID', fullRows),
    EMPTY_ID: mockSpreadsheet('EMPTY_ID', null),
  };
  const { ctx, props } = runGas(generateGasCodeGs(), {
    sheets, driveIds: ['SMALL_ID', 'EMPTY_ID', 'BIG_ID'], savedId: null,
  });
  check('duplicate names pick most rows', ctx.getGasStats().spreadsheetId === 'BIG_ID' && props.SPREADSHEET_ID === 'BIG_ID');
}

// Embedded DB empty (not yet filled) but a full duplicate exists -> recover full.
{
  const sheets = { EMBED_EMPTY: mockSpreadsheet('EMBED_EMPTY', []), FULL_ID: mockSpreadsheet('FULL_ID', fullRows) };
  const { ctx, props } = runGas(generateGasCodeGs('EMBED_EMPTY'), {
    sheets, driveIds: ['EMBED_EMPTY', 'FULL_ID'], savedId: null,
  });
  check('embedded empty recovers full duplicate', ctx.getGasStats().total === 5 && props.SPREADSHEET_ID === 'FULL_ID');
}

// Only empty DB exists: usable for setup, but never cached as authoritative.
{
  const sheets = { EMPTY_ID: mockSpreadsheet('EMPTY_ID', []) };
  const { ctx, props } = runGas(generateGasCodeGs(), {
    sheets, driveIds: ['EMPTY_ID'], savedId: null,
  });
  check('empty-only stats total 0', ctx.getGasStats().total === 0);
  check('empty-only not cached in properties', !('SPREADSHEET_ID' in props));
}

// Embedded ID sanitization / placeholder.
check('embedded ID in code', generateGasCodeGs('abc-123_XYZ').includes("EMBEDDED_SPREADSHEET_ID = 'abc-123_XYZ'"));
check('ZIP placeholder empty', generateGasCodeGs().includes("EMBEDDED_SPREADSHEET_ID = ''"));
check('invalid embedded ID rejected', generateGasCodeGs("x';evil()").includes("EMBEDDED_SPREADSHEET_ID = ''"));
check('UI footer dbInfo', index.includes('dbInfo') && index.includes('s.spreadsheetId'));

console.log(`\ngasPackage: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
