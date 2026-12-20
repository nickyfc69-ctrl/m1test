/** Run: npx tsx server/studentStatePayload.test.mjs */
import {
  buildStudentStateCore, legacyExtraKeys, stripEconomyProfile, validateStudentStateCore,
} from '../src/lib/studentStatePayload.ts';

let passed = 0, failed = 0;
const check = (name, cond) => { cond ? passed++ : failed++; console.log(`${cond ? '  ok' : '  FAIL'} - ${name}`); };

const dirty = buildStudentStateCore({
  profile: { name: 'pala tik', coins: 13930, xp: 5000, level: 97, arenaCoins: 90, arenaXp: 0, grade: 'ป.6' },
  activeSessions: [{ id: 'a' }, 'junk', null],
  wrongBook: [], dailyPretest: null, studyPlan: 'x',
  targetSchools: [{ id: 's1' }, 'โรงเรียน'],
});
check('economy keys stripped', !('coins' in dirty.profile) && !('xp' in dirty.profile) && !('level' in dirty.profile) && !('arenaCoins' in dirty.profile) && !('arenaXp' in dirty.profile));
check('profile kept', dirty.profile.name === 'pala tik' && dirty.profile.grade === 'ป.6');
check('maps normalized', typeof dirty.wrongBook === 'object' && !Array.isArray(dirty.wrongBook));
check('lists filter non-maps', dirty.activeSessions.length === 1 && dirty.targetSchools.length === 1);
check('core validates vs rules mirror', validateStudentStateCore(dirty).length === 0);
check('strip non-map profile', Object.keys(stripEconomyProfile(null)).length === 0);
check('legacy extra keys detected', legacyExtraKeys({ ownerUid: 'u', history: [], coins: 1, profile: {} }).sort().join() === 'coins,history');
check('clean doc no extra', legacyExtraKeys({ ownerUid: 'u', profile: {}, createdAt: 1 }).length === 0);
const big = buildStudentStateCore({ activeSessions: Array.from({ length: 40 }, (_, i) => ({ id: i })), targetSchools: Array.from({ length: 40 }, (_, i) => ({ id: i })) });
check('size caps', big.activeSessions.length === 15 && big.targetSchools.length === 30);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
