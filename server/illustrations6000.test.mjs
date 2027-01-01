/** Illustration coverage for the merged 6,939-question bank (was 6,000 pre-merge). npx tsx server/illustrations6000.test.mjs */
import { getAuthDatabase } from './db.ts';
import { ensureProtectedQuestionBankSeeded } from './secureQuestionStore.ts';

let passed = 0, failed = 0;
const check = (n, c, x = '') => { if (c) { passed++; console.log(`  ok - ${n}`); } else { failed++; console.error(`  FAIL - ${n} ${x}`); } };

const db = getAuthDatabase(':memory:');
ensureProtectedQuestionBankSeeded(db);
const rows = db.prepare('SELECT * FROM protected_questions ORDER BY subject,id').all();
const illustrated = rows.filter((r) => r.illustration_type && r.illustration_type !== 'none');

check('total 6939', rows.length === 6939, `got ${rows.length}`);
check('illustrated >= 3000', illustrated.length >= 3000, `got ${illustrated.length}`);
for (const subj of [...new Set(rows.map((r) => r.subject))]) {
  const n = illustrated.filter((r) => r.subject === subj).length;
  check(`${subj} illustrated >= 400`, n >= 400, `got ${n}`);
  console.log(`  ${subj}: illustrated=${n}/${rows.filter((r) => r.subject === subj).length}`);
}
const mig = db.prepare("SELECT key FROM app_migrations WHERE key='V3_3_10_ILLUSTRATIONS_6000_2026'").get();
check('V3_3_10 migration recorded', !!mig);

let badJson = 0, noData = 0, nan = 0;
for (const r of illustrated) {
  if (!r.illustration_data_json) { noData++; continue; }
  if (/NaN|undefined/.test(r.illustration_data_json)) nan++;
  try { JSON.parse(r.illustration_data_json); } catch { badJson++; }
}
check('all payloads present', noData === 0, `got ${noData}`);
check('all payloads valid JSON', badJson === 0, `got ${badJson}`);
check('no NaN/undefined in payloads', nan === 0, `got ${nan}`);

// Expansion questions (inserted after the original V3_3_6 illustration
// migration) must now be covered where suitable.
const x1000 = rows.filter((r) => r.id.startsWith('q-x1000-'));
const x1000Ill = x1000.filter((r) => r.illustration_type !== 'none').length;
check('expansion x1000 illustrated >= 850', x1000Ill >= 850, `got ${x1000Ill}/${x1000.length}`);

// Reseed idempotent
const snap = () => db.prepare('SELECT id,illustration_type,illustration_data_json FROM protected_questions ORDER BY id')
  .all().map((r) => JSON.stringify(r)).join('|');
const before = snap();
ensureProtectedQuestionBankSeeded(db);
check('reseed idempotent', before === snap());

console.log(`\nillustrations6000: ${passed} passed, ${failed} failed (illustrated ${illustrated.length}/6939)`);
process.exit(failed ? 1 : 0);
