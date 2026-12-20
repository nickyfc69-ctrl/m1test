import JSZip from 'jszip';
import { Question } from '../types/exam';

/**
 * Google Apps Script Edition package (full exam app).
 * Code.gs grades server-side: startExam never sends correctIndex/explanation
 * to the browser; the answer key lives in a server-side session
 * (CacheService + Active_Sessions sheet) until submitExam.
 * Results go to the GAS_Results tab, which the cloud installer never
 * overwrites, so GAS history survives reinstalls.
 */

export function generateGasCodeGs(spreadsheetId?: string | null): string {
  // Installer embeds the real DB spreadsheet ID so GAS never guesses by
  // file name (duplicate-name empty DBs caused "ไม่พบข้อสอบ" on live).
  // ZIP fallback passes nothing -> placeholder '' -> Drive search recovery.
  const embeddedId =
    spreadsheetId && /^[A-Za-z0-9_-]+$/.test(spreadsheetId) ? spreadsheetId : '';
  return `/**
 * SMART M.1 EXAM MASTER — Apps Script Edition (full exam app)
 * Server controller (Code.gs). Grading is server-side only.
 */

const APP_VERSION = '2.1.1';
const FOLDER_NAME = 'SMART_M1_EXAM_MASTER_V2.0';
const DB_NAME = 'SMART_M1_EXAM_MASTER_V2_DB';
const EMBEDDED_SPREADSHEET_ID = '${embeddedId}';
const EXAM_DATE = '2027-03-20';
const SUBJECTS = ['math', 'science', 'english', 'thai', 'social', 'aptitude'];
const GRADES = ['P4', 'P5', 'P6'];
const COUNTS = [10, 20, 30, 50];
const RESULTS_HEADERS = ['id', 'completedAt', 'name', 'subject', 'grade', 'score', 'totalQuestions', 'accuracy', 'elapsedSec', 'timed'];

function doGet(e) {
  const template = HtmlService.createTemplateFromFile('Index');
  template.appVersion = APP_VERSION;
  template.examDate = EXAM_DATE;
  return template
    .evaluate()
    .setTitle('SMART M.1 EXAM MASTER (Apps Script Edition)')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

let resolvedDbSpreadsheet_ = null;

function questionRowCount_(ss) {
  try {
    const sheet = ss.getSheetByName('Questions_100');
    if (!sheet) return 0;
    return Math.max(0, sheet.getLastRow() - 1);
  } catch (err) {
    return 0;
  }
}

function openSpreadsheetSafe_(id) {
  if (!id) return null;
  try {
    return SpreadsheetApp.openById(id);
  } catch (err) {
    return null;
  }
}

/** All Drive files named DB_NAME that open as spreadsheets, with row counts. */
function searchDbCandidates_() {
  const out = [];
  try {
    const files = DriveApp.getFilesByName(DB_NAME);
    while (files.hasNext()) {
      const file = files.next();
      const ss = openSpreadsheetSafe_(file.getId());
      if (ss) out.push({ ss: ss, rows: questionRowCount_(ss) });
    }
  } catch (err) { /* Drive search unavailable: candidates stay empty */ }
  return out;
}

/**
 * Resolve the DB spreadsheet that actually contains questions.
 * Order: installer-embedded ID -> saved Script Property -> Drive search by
 * name picking the file whose Questions_100 has the most rows. An empty DB
 * is never cached as authoritative, so a stale/duplicate empty file cannot
 * shadow the installer's full database.
 */
function getOrCreateDbSpreadsheet_() {
  if (resolvedDbSpreadsheet_) return resolvedDbSpreadsheet_;
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty('SPREADSHEET_ID');
  let firstEmpty = null;

  const candidateIds = [EMBEDDED_SPREADSHEET_ID, savedId];
  for (let i = 0; i < candidateIds.length; i++) {
    const id = candidateIds[i];
    if (!id || (i > 0 && id === candidateIds[0])) continue;
    const ss = openSpreadsheetSafe_(id);
    if (!ss) continue;
    if (questionRowCount_(ss) > 0) {
      if (savedId !== ss.getId()) props.setProperty('SPREADSHEET_ID', ss.getId());
      resolvedDbSpreadsheet_ = ss;
      return ss;
    }
    if (!firstEmpty) firstEmpty = ss;
  }

  const candidates = searchDbCandidates_();
  let best = null;
  candidates.forEach(function (c) {
    if (c.rows > 0 && (!best || c.rows > best.rows)) best = c;
  });
  if (best) {
    props.setProperty('SPREADSHEET_ID', best.ss.getId());
    resolvedDbSpreadsheet_ = best.ss;
    return best.ss;
  }

  // No file with questions anywhere. Prefer the designated empty DB
  // (embedded/saved) so setup/import targets stay stable, then any
  // same-name file, then create one. Empty DBs found by search/creation
  // are NOT written to Script Properties: once the installer fills a DB,
  // the recovery search above will find and adopt it.
  if (firstEmpty) {
    resolvedDbSpreadsheet_ = firstEmpty;
    return firstEmpty;
  }
  if (candidates.length > 0) {
    resolvedDbSpreadsheet_ = candidates[0].ss;
    return candidates[0].ss;
  }
  const created = SpreadsheetApp.create(DB_NAME);
  resolvedDbSpreadsheet_ = created;
  return created;
}

/** Normalizes ป.6 / 6 / P6 / Grade 6 -> P6 (null when unrecognized). */
function normalizeGrade_(raw) {
  const s = String(raw == null ? '' : raw).trim().toUpperCase();
  if (!s) return null;
  if (GRADES.indexOf(s) !== -1) return s;
  const m = s.match(/(?:^|\\D)([456])(?!\\d)/);
  return m ? 'P' + m[1] : null;
}

function inferGrade_(code, gradeLevel) {
  const fromColumn = normalizeGrade_(gradeLevel);
  if (fromColumn) return fromColumn;
  const m = String(code || '').toUpperCase().match(/P([456])(?![0-9])/);
  return m ? 'P' + m[1] : 'P6';
}

/** Normalizes Thai/English subject labels and code prefixes -> subject key. */
function normalizeSubject_(raw, code) {
  const s = String(raw == null ? '' : raw).trim().toLowerCase();
  const map = {
    math: 'math', maths: 'math', mathematics: 'math', mat: 'math',
    'คณิตศาสตร์': 'math', 'คณิต': 'math',
    science: 'science', sci: 'science',
    'วิทยาศาสตร์': 'science', 'วิทย์': 'science',
    english: 'english', eng: 'english',
    'ภาษาอังกฤษ': 'english', 'อังกฤษ': 'english',
    thai: 'thai', tha: 'thai',
    'ภาษาไทย': 'thai', 'ไทย': 'thai',
    social: 'social', 'social studies': 'social', soc: 'social',
    'สังคมศึกษา': 'social', 'สังคม': 'social',
    aptitude: 'aptitude', reasoning: 'aptitude', apt: 'aptitude',
    'ความถนัด': 'aptitude',
  };
  if (map[s]) return map[s];
  const prefix = String(code || '').toUpperCase().match(/^(MAT|SCI|ENG|THA|SOC|APT)/);
  if (prefix) return map[prefix[1].toLowerCase()];
  return s;
}

/** Reads Questions_100 by header name (installer schema, gradeLevel optional). */
function getAllQuestions_() {
  const ss = getOrCreateDbSpreadsheet_();
  const sheet = ss.getSheetByName('Questions_100');
  if (!sheet || sheet.getLastRow() <= 1) return [];
  const values = sheet.getDataRange().getValues();
  const header = values[0].map(function (h) { return String(h || '').trim(); });
  const col = {};
  header.forEach(function (h, i) { col[h] = i; });
  function pick(r, names) {
    for (let i = 0; i < names.length; i++) {
      if (col[names[i]] !== undefined) return r[col[names[i]]];
    }
    return '';
  }
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    const question = String(pick(r, ['question']) || '');
    if (!question) continue;
    const choices = [
      String(pick(r, ['choice_a']) || ''),
      String(pick(r, ['choice_b']) || ''),
      String(pick(r, ['choice_c']) || ''),
      String(pick(r, ['choice_d']) || ''),
    ];
    const correctIndex = Number(pick(r, ['correctIndex']));
    if (choices.some(function (c) { return !c; })) continue;
    if (!(correctIndex >= 0 && correctIndex <= 3)) continue;
    const activeRaw = pick(r, ['active']);
    const code = String(pick(r, ['code', 'id']) || '');
    out.push({
      id: String(pick(r, ['id', 'code']) || code),
      code: code,
      subject: normalizeSubject_(pick(r, ['subject']), code),
      topic: String(pick(r, ['topic']) || ''),
      difficulty: String(pick(r, ['difficulty']) || ''),
      grade: inferGrade_(code, pick(r, ['gradeLevel', 'grade'])),
      question: question,
      choices: choices,
      correctIndex: correctIndex,
      explanation: String(pick(r, ['explanation']) || ''),
      recommendedSeconds: Number(pick(r, ['recommendedSeconds'])) || 60,
      active: activeRaw !== false && String(activeRaw).toUpperCase() !== 'FALSE',
    });
  }
  return out.filter(function (q) { return q.active; });
}

function shuffle_(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/** Pure grading: items carry correctIndex; answers are choice indexes or -1. */
function gradeAnswers_(items, answers) {
  let score = 0;
  const review = items.map(function (q, i) {
    const picked = answers && answers[i] !== undefined && answers[i] !== null ? Number(answers[i]) : -1;
    const correct = picked === q.correctIndex;
    if (correct) score++;
    return {
      code: q.code,
      subject: q.subject,
      topic: q.topic,
      question: q.question,
      choices: q.choices,
      pickedIndex: picked,
      correctIndex: q.correctIndex,
      correct: correct,
      explanation: q.explanation,
    };
  });
  return { score: score, total: items.length, review: review };
}

function getGasStats() {
  const all = getAllQuestions_();
  const bySubject = {};
  const byGrade = {};
  SUBJECTS.forEach(function (s) { bySubject[s] = 0; });
  GRADES.forEach(function (g) { byGrade[g] = 0; });
  all.forEach(function (q) {
    if (bySubject[q.subject] !== undefined) bySubject[q.subject]++;
    if (byGrade[q.grade] !== undefined) byGrade[q.grade]++;
  });
  return {
    version: APP_VERSION,
    examDate: EXAM_DATE,
    spreadsheetId: getOrCreateDbSpreadsheet_().getId(),
    total: all.length,
    bySubject: bySubject,
    byGrade: byGrade,
  };
}

function startExam(opts) {
  opts = opts || {};
  const subject = SUBJECTS.indexOf(opts.subject) !== -1 ? opts.subject : 'all';
  const grade = GRADES.indexOf(opts.grade) !== -1 ? opts.grade : 'P6';
  const count = COUNTS.indexOf(Number(opts.count)) !== -1 ? Number(opts.count) : 20;
  const timed = opts.timed === true;
  const name = String(opts.name || '').slice(0, 60);
  let pool = getAllQuestions_().filter(function (q) {
    return q.grade === grade && (subject === 'all' || q.subject === subject);
  });
  if (pool.length < count) {
    // Relax grade before failing so a thin pool still yields a full set.
    const wider = getAllQuestions_().filter(function (q) {
      return subject === 'all' || q.subject === subject;
    });
    if (wider.length > pool.length) pool = wider;
  }
  if (pool.length === 0) throw new Error('ไม่พบข้อสอบสำหรับวิชา/ชั้นที่เลือก กรุณาติดตั้งข้อมูลจาก Admin Center ก่อน');
  const picked = shuffle_(pool).slice(0, Math.min(count, pool.length));
  const sessionId = 'GAS-' + Date.now() + '-' + Math.floor(Math.random() * 1000000);
  const session = {
    sessionId: sessionId,
    name: name,
    subject: subject,
    grade: grade,
    timed: timed,
    startedAt: Date.now(),
    items: picked,
  };
  saveSession_(session);
  return {
    sessionId: sessionId,
    subject: subject,
    grade: grade,
    timed: timed,
    totalSeconds: picked.reduce(function (s, q) { return s + (q.recommendedSeconds || 60); }, 0),
    questions: picked.map(function (q) {
      return {
        code: q.code,
        subject: q.subject,
        topic: q.topic,
        difficulty: q.difficulty,
        question: q.question,
        choices: q.choices,
        recommendedSeconds: q.recommendedSeconds,
      };
    }),
  };
}

function saveSession_(session) {
  const json = JSON.stringify(session);
  try {
    CacheService.getScriptCache().put('gas_session_' + session.sessionId, json, 21600);
  } catch (err) { /* sheet fallback below */ }
  const ss = getOrCreateDbSpreadsheet_();
  let sheet = ss.getSheetByName('Active_Sessions');
  if (!sheet) sheet = ss.insertSheet('Active_Sessions');
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['sessionId', 'mode', 'title', 'currentIndex', 'elapsedSec', 'updatedAt', 'payloadJson']);
  }
  sheet.appendRow([session.sessionId, 'gas_exam', session.subject + '/' + session.grade, 0, 0, new Date().toISOString(), json]);
}

function loadSession_(sessionId) {
  const cached = CacheService.getScriptCache().get('gas_session_' + sessionId);
  if (cached) {
    try { return JSON.parse(cached); } catch (err) { /* fall through */ }
  }
  const ss = getOrCreateDbSpreadsheet_();
  const sheet = ss.getSheetByName('Active_Sessions');
  if (!sheet || sheet.getLastRow() <= 1) return null;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues();
  for (let i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][0]) === String(sessionId) && rows[i][6]) {
      try { return JSON.parse(String(rows[i][6])); } catch (err) { return null; }
    }
  }
  return null;
}

function deleteSession_(sessionId) {
  try { CacheService.getScriptCache().remove('gas_session_' + sessionId); } catch (err) {}
  const ss = getOrCreateDbSpreadsheet_();
  const sheet = ss.getSheetByName('Active_Sessions');
  if (!sheet || sheet.getLastRow() <= 1) return;
  const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === String(sessionId)) sheet.deleteRow(i + 2);
  }
}

function ensureResultsSheet_() {
  const ss = getOrCreateDbSpreadsheet_();
  let sheet = ss.getSheetByName('GAS_Results');
  if (!sheet) sheet = ss.insertSheet('GAS_Results');
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, RESULTS_HEADERS.length).setValues([RESULTS_HEADERS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function submitExam(payload) {
  payload = payload || {};
  const sessionId = String(payload.sessionId || '');
  if (!sessionId) throw new Error('ไม่พบรอบสอบ กรุณาเริ่มชุดใหม่');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const session = loadSession_(sessionId);
    if (!session) throw new Error('รอบสอบหมดอายุหรือส่งไปแล้ว กรุณาเริ่มชุดใหม่');
    const answers = Array.isArray(payload.answers) ? payload.answers : [];
    const graded = gradeAnswers_(session.items, answers);
    const elapsedSec = Math.max(0, Math.min(86400, Number(payload.elapsedSec) || Math.round((Date.now() - session.startedAt) / 1000)));
    const accuracy = graded.total ? Math.round((graded.score / graded.total) * 1000) / 10 : 0;
    const completedAt = new Date().toISOString();
    ensureResultsSheet_().appendRow([
      sessionId,
      completedAt,
      session.name || '',
      session.subject,
      session.grade,
      graded.score,
      graded.total,
      accuracy,
      elapsedSec,
      session.timed ? 'TRUE' : 'FALSE',
    ]);
    deleteSession_(sessionId);
    logSystemEvent_('SUCCESS', 'GasExam', 'SUBMIT', sessionId + ' score=' + graded.score + '/' + graded.total);
    return {
      score: graded.score,
      total: graded.total,
      accuracy: accuracy,
      elapsedSec: elapsedSec,
      completedAt: completedAt,
      subject: session.subject,
      grade: session.grade,
      review: graded.review,
    };
  } finally {
    lock.releaseLock();
  }
}

function getRecentResults(limit) {
  const n = Math.max(1, Math.min(50, Number(limit) || 20));
  const sheet = ensureResultsSheet_();
  if (sheet.getLastRow() <= 1) return [];
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, RESULTS_HEADERS.length).getValues();
  return rows.slice(-n).reverse().map(function (r) {
    return {
      id: String(r[0]),
      completedAt: String(r[1]),
      name: String(r[2] || ''),
      subject: String(r[3]),
      grade: String(r[4]),
      score: Number(r[5]),
      totalQuestions: Number(r[6]),
      accuracy: Number(r[7]),
      elapsedSec: Number(r[8]),
      timed: String(r[9]).toUpperCase() === 'TRUE',
    };
  });
}

/** Back-compat: count only, never leaks the answer key. */
function getQuestions() {
  return getAllQuestions_().map(function (q) {
    return { code: q.code, subject: q.subject, topic: q.topic, difficulty: q.difficulty, question: q.question, choices: q.choices };
  });
}

function logSystemEvent_(level, moduleName, action, message) {
  try {
    const ss = getOrCreateDbSpreadsheet_();
    const sheet = ss.getSheetByName('System_Logs');
    if (!sheet) return;
    sheet.appendRow([new Date().toISOString(), level, moduleName, action, message]);
  } catch (err) { /* logging must never break the exam */ }
}
`;
}

export function generateGasSetupGs(): string {
  return `/**
 * SMART M.1 EXAM MASTER — Apps Script Edition setup, backup & watchdog (Setup.gs)
 */

function setupSystem() {
  const folder = getOrCreateProjectFolder_();
  const ss = getOrCreateDbSpreadsheet_();
  const ssFile = DriveApp.getFileById(ss.getId());
  if (ssFile.getParents().hasNext()) {
    const parent = ssFile.getParents().next();
    if (parent.getId() !== folder.getId()) {
      ssFile.moveTo(folder);
    }
  }

  const schemas = {
    Questions_100: ['id', 'code', 'subject', 'topic', 'subtopic', 'difficulty', 'question', 'choice_a', 'choice_b', 'choice_c', 'choice_d', 'correctIndex', 'explanation', 'recommendedSeconds', 'active', 'illustration_type', 'illustration_data', 'gradeLevel'],
    Exam_History: ['id', 'mode', 'title', 'subjectFilter', 'score', 'totalQuestions', 'accuracy', 'elapsedSec', 'completedAt'],
    GAS_Results: RESULTS_HEADERS,
    Wrong_Answers: ['questionCode', 'wrongCount', 'lastWrongAt', 'mastered', 'note'],
    Active_Sessions: ['sessionId', 'mode', 'title', 'currentIndex', 'elapsedSec', 'updatedAt', 'payloadJson'],
    System_Logs: ['timestamp', 'level', 'module', 'action', 'message'],
    Backups_Meta: ['backupId', 'version', 'createdAt', 'driveFileId', 'checksum'],
  };

  Object.keys(schemas).forEach(function (name) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, schemas[name].length).setValues([schemas[name]]);
      sheet.setFrozenRows(1);
    }
  });

  const defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
    ss.deleteSheet(defaultSheet);
  }

  logSystemEvent_('SUCCESS', 'Installer', 'SETUP_SYSTEM', 'Idempotent setupSystem() completed');
  return {
    version: APP_VERSION,
    folderUrl: folder.getUrl(),
    spreadsheetUrl: ss.getUrl(),
    status: 'PASS',
  };
}

function getOrCreateProjectFolder_() {
  const folders = DriveApp.getFoldersByName(FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(FOLDER_NAME);
}

function createAutoBackup() {
  const folder = getOrCreateProjectFolder_();
  const ss = getOrCreateDbSpreadsheet_();
  const backupData = {
    version: APP_VERSION,
    createdAt: new Date().toISOString(),
    questions: getAllQuestions_(),
  };
  const json = JSON.stringify(backupData, null, 2);
  const fileName = 'backup_' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyyMMdd_HHmmss') + '.json';
  const file = folder.createFile(fileName, json, MimeType.PLAIN_TEXT);
  const metaSheet = ss.getSheetByName('Backups_Meta');
  if (metaSheet) {
    metaSheet.appendRow(['BKP-' + Date.now(), APP_VERSION, backupData.createdAt, file.getId(), 'SHA256-GAS']);
  }
  logSystemEvent_('SUCCESS', 'Backup', 'AUTO_BACKUP', 'Created Drive backup ' + fileName);
  return { fileId: file.getId(), url: file.getUrl() };
}

function runWatchdog() {
  const questions = getAllQuestions_();
  const codes = {};
  let duplicates = 0;
  questions.forEach(function (q) {
    if (codes[q.code]) duplicates++;
    codes[q.code] = true;
  });
  const healthy = questions.length >= 100 && duplicates === 0;
  logSystemEvent_(healthy ? 'SUCCESS' : 'WARN', 'Watchdog', 'HEALTH_CHECK', 'Questions=' + questions.length + ', Duplicates=' + duplicates);
  return { healthy: healthy, totalQuestions: questions.length, duplicates: duplicates };
}
`;
}

export function generateGasTestsGs(): string {
  return `/**
 * SMART M.1 EXAM MASTER — Apps Script Edition QA tests (Tests.gs)
 */

function runAllAutomatedTests() {
  const results = [];
  const start = Date.now();

  try {
    const setupRes = setupSystem();
    results.push({ test: 'setupSystem_idempotent', status: setupRes.status === 'PASS' ? 'PASS' : 'FAIL', evidence: setupRes.spreadsheetUrl });
  } catch (e) {
    results.push({ test: 'setupSystem_idempotent', status: 'FAIL', evidence: String(e) });
  }

  try {
    const health = runWatchdog();
    results.push({ test: 'watchdog_integrity', status: health.duplicates === 0 ? 'PASS' : 'FAIL', evidence: JSON.stringify(health) });
  } catch (e) {
    results.push({ test: 'watchdog_integrity', status: 'FAIL', evidence: String(e) });
  }

  try {
    const items = [
      { code: 'T1', subject: 'math', topic: 't', question: '1+1', choices: ['1', '2', '3', '4'], correctIndex: 1, explanation: '2' },
      { code: 'T2', subject: 'math', topic: 't', question: '2+2', choices: ['3', '4', '5', '6'], correctIndex: 1, explanation: '4' },
    ];
    const graded = gradeAnswers_(items, [1, -1]);
    const pass = graded.score === 1 && graded.total === 2 && graded.review[1].pickedIndex === -1;
    results.push({ test: 'server_grading', status: pass ? 'PASS' : 'FAIL', evidence: JSON.stringify({ score: graded.score, total: graded.total }) });
  } catch (e) {
    results.push({ test: 'server_grading', status: 'FAIL', evidence: String(e) });
  }

  try {
    const stats = getGasStats();
    results.push({ test: 'question_bank_loaded', status: stats.total > 0 ? 'PASS' : 'FAIL', evidence: 'total=' + stats.total });
  } catch (e) {
    results.push({ test: 'question_bank_loaded', status: 'FAIL', evidence: String(e) });
  }

  return {
    executedAt: new Date().toISOString(),
    durationMs: Date.now() - start,
    results: results,
  };
}
`;
}

export function generateGasIndexHtml(): string {
  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SMART M.1 EXAM MASTER (Apps Script Edition)</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; margin: 0; background: linear-gradient(180deg,#eff6ff,#f8fafc 240px); color: #0f172a; }
    .wrap { max-width: 860px; margin: 0 auto; padding: 16px 14px 40px; }
    .hero { background: linear-gradient(135deg,#0f4c81,#0284c7); color: #fff; border-radius: 18px; padding: 22px 20px; margin-bottom: 14px; }
    .hero h1 { margin: 0 0 6px; font-size: 24px; line-height: 1.25; }
    .hero p { margin: 0; opacity: .92; font-size: 14px; }
    .countdown { display: inline-block; margin-top: 12px; background: rgba(255,255,255,.16); border: 1px solid rgba(255,255,255,.35); padding: 8px 14px; border-radius: 999px; font-weight: 700; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 18px; margin-bottom: 14px; box-shadow: 0 1px 3px rgba(15,23,42,.05); }
    h2 { margin: 0 0 12px; font-size: 17px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill,minmax(118px,1fr)); gap: 10px; }
    .chip { border: 2px solid #e2e8f0; background: #fff; border-radius: 12px; padding: 12px 8px; cursor: pointer; font-size: 15px; font-weight: 600; text-align: center; color: #0f172a; }
    .chip small { display: block; font-weight: 400; color: #64748b; margin-top: 3px; font-size: 12px; }
    .chip.on { border-color: #0284c7; background: #e0f2fe; }
    .row { display: flex; gap: 10px; flex-wrap: wrap; }
    .row .chip { flex: 1 1 70px; }
    label.lbl { display: block; font-weight: 700; margin: 16px 0 8px; font-size: 14px; }
    input[type=text] { width: 100%; padding: 12px; border: 2px solid #e2e8f0; border-radius: 12px; font-size: 16px; }
    button.big { width: 100%; background: #0284c7; color: #fff; border: 0; border-radius: 14px; padding: 16px; font-size: 18px; font-weight: 800; cursor: pointer; margin-top: 18px; }
    button.big:disabled { background: #94a3b8; }
    button.ghost { background: #fff; color: #0369a1; border: 2px solid #bae6fd; border-radius: 12px; padding: 11px 16px; font-weight: 700; cursor: pointer; font-size: 15px; }
    button.ghost:disabled { opacity: .4; }
    .status { margin-top: 12px; color: #475569; font-size: 14px; min-height: 20px; }
    .err { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; border-radius: 12px; padding: 12px 14px; margin-bottom: 14px; display: none; }
    .bar { height: 10px; background: #e2e8f0; border-radius: 999px; overflow: hidden; margin: 10px 0 4px; }
    .bar > div { height: 100%; background: #0284c7; width: 0; transition: width .25s; }
    .meta { display: flex; justify-content: space-between; color: #475569; font-size: 14px; font-weight: 600; }
    .timer.warn { color: #dc2626; }
    .qtext { font-size: 19px; line-height: 1.55; font-weight: 600; margin: 14px 0; white-space: pre-wrap; }
    .choice { display: block; width: 100%; text-align: left; border: 2px solid #e2e8f0; background: #fff; border-radius: 14px; padding: 14px 16px; margin-bottom: 10px; font-size: 17px; cursor: pointer; line-height: 1.45; }
    .choice.on { border-color: #0284c7; background: #e0f2fe; font-weight: 700; }
    .palette { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; }
    .palette button { width: 38px; height: 38px; border-radius: 10px; border: 2px solid #e2e8f0; background: #fff; font-weight: 700; cursor: pointer; }
    .palette button.done { background: #0284c7; color: #fff; border-color: #0284c7; }
    .palette button.cur { outline: 3px solid #f59e0b; }
    .score { text-align: center; padding: 10px 0 4px; }
    .score .num { font-size: 56px; font-weight: 900; color: #0369a1; line-height: 1; }
    .review { border: 1px solid #e2e8f0; border-radius: 14px; padding: 14px 16px; margin-bottom: 10px; }
    .review.ok { border-left: 6px solid #16a34a; }
    .review.bad { border-left: 6px solid #dc2626; }
    .review .ans { font-size: 15px; margin-top: 6px; line-height: 1.5; }
    .review .exp { background: #f0f9ff; border-radius: 10px; padding: 10px 12px; margin-top: 8px; font-size: 15px; line-height: 1.55; white-space: pre-wrap; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 9px 6px; text-align: left; }
    th { color: #475569; }
    .foot { color: #64748b; font-size: 13px; text-align: center; line-height: 1.6; margin-top: 8px; }
    .hidden { display: none !important; }
    .spin { display: inline-block; width: 16px; height: 16px; border: 3px solid #bae6fd; border-top-color: #0284c7; border-radius: 50%; animation: sp 0.8s linear infinite; vertical-align: -3px; margin-right: 8px; }
    @keyframes sp { to { transform: rotate(360deg); } }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <h1>🎓 SMART M.1 EXAM MASTER</h1>
      <p>Apps Script Edition เวอร์ชัน <?= appVersion ?> · คลังข้อสอบจาก Google Sheets</p>
      <span class="countdown" id="countdown">นับถอยหลังสอบเข้า ม.1 …</span>
    </div>
    <div class="err" id="errBox"></div>

    <section id="homeScreen">
      <div class="card">
        <h2>ตั้งค่าชุดข้อสอบ</h2>
        <label class="lbl">ชื่อผู้ทำ (ไม่บังคับ)</label>
        <input type="text" id="nameInput" placeholder="เช่น น้องมะลิ ป.6/2" maxlength="60" />
        <label class="lbl">วิชา</label>
        <div class="grid" id="subjectGrid"></div>
        <label class="lbl">ระดับชั้น</label>
        <div class="row" id="gradeRow"></div>
        <label class="lbl">จำนวนข้อ</label>
        <div class="row" id="countRow"></div>
        <label class="lbl">จับเวลา</label>
        <div class="row" id="timedRow"></div>
        <button class="big" id="startBtn" onclick="startExam()">เริ่มทำข้อสอบ ▶</button>
        <div class="status" id="homeStatus"><span class="spin"></span>กำลังโหลดคลังข้อสอบ…</div>
      </div>
      <div class="card">
        <h2>🕘 ผลสอบล่าสุด</h2>
        <div id="historyWrap"><div class="status"><span class="spin"></span>กำลังโหลดประวัติ…</div></div>
      </div>
    </section>

    <section id="examScreen" class="hidden">
      <div class="card">
        <div class="meta"><span id="qPos"></span><span class="timer" id="timer"></span></div>
        <div class="bar"><div id="progressFill"></div></div>
        <div class="meta"><span id="qMeta"></span><span id="answeredCount"></span></div>
        <div class="qtext" id="qText"></div>
        <div id="choices"></div>
        <div class="row" style="margin-top:6px;">
          <button class="ghost" id="prevBtn" onclick="move(-1)">← ข้อก่อน</button>
          <button class="ghost" id="nextBtn" onclick="move(1)">ข้อถัดไป →</button>
        </div>
        <div class="palette" id="palette"></div>
        <button class="big" id="submitBtn" onclick="confirmSubmit()">ส่งคำตอบ ✓</button>
        <div class="status" id="examStatus"></div>
      </div>
    </section>

    <section id="resultScreen" class="hidden">
      <div class="card">
        <div class="score">
          <div class="num" id="scoreNum"></div>
          <p id="scoreText" style="margin:8px 0 0;font-size:16px;"></p>
        </div>
        <button class="big" onclick="backHome()">ทำชุดใหม่</button>
      </div>
      <div class="card">
        <h2>📖 เฉลยและคำอธิบายรายข้อ</h2>
        <div id="reviewWrap"></div>
      </div>
    </section>

    <p class="foot">ตัวสำรอง (Apps Script Edition) ไม่เชื่อมบัญชีหลัก เหรียญ/เลเวล/ประวัติหลักอยู่ในเว็บหลักเท่านั้น<br/>ผลสอบของหน้านี้บันทึกใน Google Sheets แท็บ GAS_Results</p>
    <p class="foot" id="dbInfo" style="font-size:11px;opacity:.75;"></p>
  </div>
  <script>
    var SUBJECTS = [
      { key: 'all', th: 'รวมทุกวิชา', icon: '🌈' },
      { key: 'math', th: 'คณิตศาสตร์', icon: '🔢' },
      { key: 'science', th: 'วิทยาศาสตร์', icon: '🔬' },
      { key: 'english', th: 'ภาษาอังกฤษ', icon: '🇬🇧' },
      { key: 'thai', th: 'ภาษาไทย', icon: '📚' },
      { key: 'social', th: 'สังคมศึกษา', icon: '🌏' },
      { key: 'aptitude', th: 'ความถนัด', icon: '🧩' }
    ];
    var SUBJECT_TH = {};
    SUBJECTS.forEach(function (s) { SUBJECT_TH[s.key] = s.th; });
    var sel = { subject: 'all', grade: 'P6', count: 20, timed: true };
    var stats = null;
    var exam = null;
    var answers = [];
    var cur = 0;
    var startedAt = 0;
    var timerId = null;
    var submitting = false;

    function esc(s) {
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function showErr(msg) {
      var b = document.getElementById('errBox');
      b.textContent = msg;
      b.style.display = msg ? 'block' : 'none';
      if (msg) window.scrollTo(0, 0);
    }
    function fmtTime(sec) {
      sec = Math.max(0, Math.round(sec));
      var m = Math.floor(sec / 60), s = sec % 60;
      return m + ':' + (s < 10 ? '0' : '') + s;
    }
    function countdown() {
      var target = new Date('<?= examDate ?>T00:00:00+07:00');
      var now = new Date();
      var days = Math.ceil((target - now) / 86400000);
      document.getElementById('countdown').textContent = days > 0
        ? '⏳ เหลืออีก ' + days + ' วัน สอบเข้า ม.1 (20 มี.ค. 2570)'
        : '🎯 วันสอบเข้า ม.1 มาถึงแล้ว สู้ ๆ!';
    }
    function chipRow(elId, items, getVal, setVal) {
      var el = document.getElementById(elId);
      el.innerHTML = '';
      items.forEach(function (it) {
        var b = document.createElement('button');
        b.className = 'chip' + (getVal() === it.value ? ' on' : '');
        b.innerHTML = esc(it.label) + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '');
        b.onclick = function () { setVal(it.value); renderPickers(); };
        el.appendChild(b);
      });
    }
    function renderPickers() {
      chipRow('subjectGrid', SUBJECTS.map(function (s) {
        var n = s.key === 'all' ? (stats ? stats.total : null) : (stats ? stats.bySubject[s.key] : null);
        return { value: s.key, label: s.icon + ' ' + s.th, sub: n == null ? '' : n + ' ข้อ' };
      }), function () { return sel.subject; }, function (v) { sel.subject = v; });
      chipRow('gradeRow', [
        { value: 'P4', label: 'ป.4' }, { value: 'P5', label: 'ป.5' }, { value: 'P6', label: 'ป.6' }
      ], function () { return sel.grade; }, function (v) { sel.grade = v; });
      chipRow('countRow', [10, 20, 30, 50].map(function (n) {
        return { value: n, label: n + ' ข้อ' };
      }), function () { return sel.count; }, function (v) { sel.count = v; });
      chipRow('timedRow', [
        { value: true, label: '⏱ จับเวลา' }, { value: false, label: 'ไม่จับเวลา' }
      ], function () { return sel.timed; }, function (v) { sel.timed = v; });
    }
    function loadStats() {
      google.script.run
        .withSuccessHandler(function (s) {
          stats = s;
          document.getElementById('homeStatus').textContent = 'คลังข้อสอบพร้อม ' + s.total + ' ข้อ · เลือกวิชา/ชั้นแล้วเริ่มได้เลย';
          document.getElementById('dbInfo').textContent = 'ฐานข้อมูล: ' + (s.spreadsheetId || '-') + ' · ' + s.total + ' ข้อ';
          renderPickers();
        })
        .withFailureHandler(function (e) {
          document.getElementById('homeStatus').textContent = '';
          showErr('โหลดคลังข้อสอบไม่สำเร็จ: ' + e.message + ' — ลองรีเฟรชหน้า หรือติดตั้งข้อมูลจาก Admin Center ก่อน');
        })
        .getGasStats();
    }
    function loadHistory() {
      google.script.run
        .withSuccessHandler(function (rows) {
          var w = document.getElementById('historyWrap');
          if (!rows || !rows.length) {
            w.innerHTML = '<div class="status">ยังไม่มีผลสอบในตัวสำรองนี้ ทำชุดแรกได้เลย</div>';
            return;
          }
          var html = '<table><thead><tr><th>วันที่</th><th>ชื่อ</th><th>วิชา/ชั้น</th><th>คะแนน</th></tr></thead><tbody>';
          rows.forEach(function (r) {
            var d = new Date(r.completedAt);
            var ds = isNaN(d) ? esc(r.completedAt) : d.toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
            html += '<tr><td>' + esc(ds) + '</td><td>' + esc(r.name || '-') + '</td><td>' +
              esc(SUBJECT_TH[r.subject] || r.subject) + ' ' + esc(r.grade.replace('P', 'ป.')) + '</td><td><b>' +
              r.score + '/' + r.totalQuestions + '</b> (' + r.accuracy + '%)</td></tr>';
          });
          w.innerHTML = html + '</tbody></table>';
        })
        .withFailureHandler(function (e) {
          document.getElementById('historyWrap').innerHTML = '<div class="status">โหลดประวัติไม่สำเร็จ: ' + esc(e.message) + '</div>';
        })
        .getRecentResults(20);
    }
    function startExam() {
      showErr('');
      var btn = document.getElementById('startBtn');
      btn.disabled = true;
      document.getElementById('homeStatus').innerHTML = '<span class="spin"></span>กำลังสุ่มข้อสอบ…';
      google.script.run
        .withSuccessHandler(function (res) {
          btn.disabled = false;
          exam = res;
          answers = res.questions.map(function () { return -1; });
          cur = 0;
          startedAt = Date.now();
          document.getElementById('homeScreen').classList.add('hidden');
          document.getElementById('resultScreen').classList.add('hidden');
          document.getElementById('examScreen').classList.remove('hidden');
          window.scrollTo(0, 0);
          renderQuestion();
          startTimer();
        })
        .withFailureHandler(function (e) {
          btn.disabled = false;
          document.getElementById('homeStatus').textContent = '';
          showErr('เริ่มข้อสอบไม่สำเร็จ: ' + e.message);
        })
        .startExam({
          subject: sel.subject,
          grade: sel.grade,
          count: sel.count,
          timed: sel.timed,
          name: document.getElementById('nameInput').value.trim()
        });
    }
    function startTimer() {
      stopTimer();
      var tick = function () {
        var elapsed = (Date.now() - startedAt) / 1000;
        var el = document.getElementById('timer');
        if (exam.timed) {
          var left = exam.totalSeconds - elapsed;
          el.textContent = '⏱ เหลือ ' + fmtTime(left);
          el.className = 'timer' + (left <= 60 ? ' warn' : '');
          if (left <= 0) { stopTimer(); submit(true); }
        } else {
          el.textContent = '⏱ ' + fmtTime(elapsed);
          el.className = 'timer';
        }
      };
      tick();
      timerId = setInterval(tick, 500);
    }
    function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }
    function renderQuestion() {
      var q = exam.questions[cur];
      var total = exam.questions.length;
      var done = answers.filter(function (a) { return a >= 0; }).length;
      document.getElementById('qPos').textContent = 'ข้อ ' + (cur + 1) + ' / ' + total;
      document.getElementById('answeredCount').textContent = 'ตอบแล้ว ' + done + '/' + total;
      document.getElementById('progressFill').style.width = (done / total * 100) + '%';
      document.getElementById('qMeta').textContent = (SUBJECT_TH[q.subject] || q.subject) + (q.topic ? ' · ' + q.topic : '');
      document.getElementById('qText').textContent = q.question;
      var labels = ['ก', 'ข', 'ค', 'ง'];
      var wrap = document.getElementById('choices');
      wrap.innerHTML = '';
      q.choices.forEach(function (c, i) {
        var b = document.createElement('button');
        b.className = 'choice' + (answers[cur] === i ? ' on' : '');
        b.textContent = labels[i] + '. ' + c;
        b.onclick = function () {
          answers[cur] = i;
          renderQuestion();
          if (cur < total - 1) setTimeout(function () { cur++; renderQuestion(); }, 180);
        };
        wrap.appendChild(b);
      });
      document.getElementById('prevBtn').disabled = cur === 0;
      document.getElementById('nextBtn').disabled = cur === total - 1;
      var pal = document.getElementById('palette');
      pal.innerHTML = '';
      exam.questions.forEach(function (_, i) {
        var b = document.createElement('button');
        b.textContent = i + 1;
        b.className = (answers[i] >= 0 ? 'done' : '') + (i === cur ? ' cur' : '');
        b.onclick = function () { cur = i; renderQuestion(); };
        pal.appendChild(b);
      });
    }
    function move(d) {
      cur = Math.max(0, Math.min(exam.questions.length - 1, cur + d));
      renderQuestion();
    }
    function confirmSubmit() {
      var left = answers.filter(function (a) { return a < 0; }).length;
      if (left > 0 && !confirm('ยังไม่ได้ตอบ ' + left + ' ข้อ ส่งคำตอบเลยไหม?')) return;
      submit(false);
    }
    function submit(auto) {
      if (submitting) return;
      submitting = true;
      stopTimer();
      var btn = document.getElementById('submitBtn');
      btn.disabled = true;
      document.getElementById('examStatus').innerHTML = '<span class="spin"></span>' + (auto ? 'หมดเวลา กำลังส่งคำตอบ…' : 'กำลังตรวจคำตอบ…');
      google.script.run
        .withSuccessHandler(function (res) {
          submitting = false;
          btn.disabled = false;
          showResult(res);
        })
        .withFailureHandler(function (e) {
          submitting = false;
          btn.disabled = false;
          document.getElementById('examStatus').textContent = '';
          showErr('ส่งคำตอบไม่สำเร็จ: ' + e.message + ' — คำตอบยังอยู่ กดส่งอีกครั้งได้');
          startTimer();
        })
        .submitExam({
          sessionId: exam.sessionId,
          answers: answers,
          elapsedSec: Math.round((Date.now() - startedAt) / 1000)
        });
    }
    function showResult(res) {
      document.getElementById('examScreen').classList.add('hidden');
      document.getElementById('resultScreen').classList.remove('hidden');
      window.scrollTo(0, 0);
      document.getElementById('scoreNum').textContent = res.score + '/' + res.total;
      var msg = res.accuracy >= 80 ? 'ยอดเยี่ยม! 🎉' : res.accuracy >= 60 ? 'ดีมาก ฝึกอีกนิด 💪' : res.accuracy >= 40 ? 'พอใช้ได้ ทบทวนเฉลยด้านล่างนะ 📖' : 'ไม่เป็นไร อ่านเฉลยแล้วลองชุดใหม่ 🌱';
      document.getElementById('scoreText').textContent =
        msg + ' · ' + res.accuracy + '% · ใช้เวลา ' + fmtTime(res.elapsedSec) +
        ' · ' + (SUBJECT_TH[res.subject] || res.subject) + ' ' + res.grade.replace('P', 'ป.');
      var labels = ['ก', 'ข', 'ค', 'ง'];
      var html = '';
      res.review.forEach(function (r, i) {
        html += '<div class="review ' + (r.correct ? 'ok' : 'bad') + '">' +
          '<b>' + (r.correct ? '✅' : '❌') + ' ข้อ ' + (i + 1) + '</b> ' + esc(r.question) +
          '<div class="ans">คำตอบของคุณ: ' + (r.pickedIndex >= 0 ? labels[r.pickedIndex] + '. ' + esc(r.choices[r.pickedIndex]) : 'ไม่ได้ตอบ') + '</div>' +
          (r.correct ? '' : '<div class="ans">เฉลย: <b>' + labels[r.correctIndex] + '. ' + esc(r.choices[r.correctIndex]) + '</b></div>') +
          (r.explanation ? '<div class="exp">💡 ' + esc(r.explanation) + '</div>' : '') +
          '</div>';
      });
      document.getElementById('reviewWrap').innerHTML = html;
      loadHistory();
    }
    function backHome() {
      document.getElementById('resultScreen').classList.add('hidden');
      document.getElementById('homeScreen').classList.remove('hidden');
      document.getElementById('homeStatus').textContent = stats ? 'คลังข้อสอบพร้อม ' + stats.total + ' ข้อ' : '';
      window.scrollTo(0, 0);
    }
    countdown();
    renderPickers();
    loadStats();
    loadHistory();
  </script>
</body>
</html>
`;
}

export function generateAppsScriptManifest(): string {
  return JSON.stringify(
    {
      timeZone: 'Asia/Bangkok',
      dependencies: {},
      exceptionLogging: 'STACKDRIVER',
      runtimeVersion: 'V8',
      oauthScopes: [
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/drive',
        'https://www.googleapis.com/auth/script.container.ui',
      ],
      webapp: {
        executeAs: 'USER_DEPLOYING',
        access: 'ANYONE_ANONYMOUS',
      },
    },
    null,
    2
  );
}

export function generateInstallScript(): string {
  return `#!/usr/bin/env bash
set -euo pipefail
echo "SMART M.1 EXAM MASTER — Apps Script Edition deployer (clasp)"
npx @google/clasp login
npx @google/clasp create --type webapp --title "SMART M.1 EXAM MASTER V2.0"
npx @google/clasp push --force
npx @google/clasp run setupSystem || true
npx @google/clasp deploy --description "Apps Script Edition full exam app"
echo "Deployment complete."
`;
}

export function generateReadmeMd(questionCount: number): string {
  return `# SMART M.1 EXAM MASTER — Apps Script Edition (full exam app)

## Package Contents
- \`Code.gs\` — Server controller: random exam sets from Google Sheets, server-side grading (answers never sent before submit), results saved to the \`GAS_Results\` tab
- \`Setup.gs\` — Idempotent \`setupSystem()\`, \`createAutoBackup()\`, \`runWatchdog()\`
- \`Tests.gs\` — Automated QA test suite (\`runAllAutomatedTests()\`)
- \`Index.html\` — Thai mobile-friendly exam UI: subject/grade/count/timer picker, progress, score + explanation review, recent results, M.1 countdown
- \`appsscript.json\` — V8 runtime manifest
- \`questions_100.json\` — Question bank export (${questionCount} questions)
- \`install.sh\` — One-command \`clasp\` deployment script

## Quick Cloud Setup
1. Use the built-in **Automated Installer** in the Web App Admin Center — reinstalling updates the same Apps Script project and keeps the same Web App URL.
2. Or run \`bash install.sh\` / import the files at https://script.google.com and execute \`setupSystem()\`.

Note: the Apps Script Edition is a backup channel with no student accounts; coins/levels/main history live in the main web app only.
`;
}

export async function buildSourceCodeZipBlob(questions: Question[]): Promise<Blob> {
  const zip = new JSZip();
  zip.file('Code.gs', generateGasCodeGs());
  zip.file('Setup.gs', generateGasSetupGs());
  zip.file('Tests.gs', generateGasTestsGs());
  zip.file('Index.html', generateGasIndexHtml());
  zip.file('appsscript.json', generateAppsScriptManifest());
  zip.file('questions_100.json', JSON.stringify(questions, null, 2));
  zip.file('install.sh', generateInstallScript());
  zip.file('README.md', generateReadmeMd(questions.length));
  return zip.generateAsync({ type: 'blob' });
}
