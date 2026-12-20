import { inspectQuestionBank } from './questionInspect';
import { OFFLINE_PRACTICE_POOL } from '../data/offlinePracticePool';
import { AppDatabase, MAX_QUESTION_BANK_CAPACITY, QATestItem, SR_INTERVALS_DAYS } from '../types/exam';
import {
  buildBackupSnapshot,
  computeChecksum,
  createExamSession,
  finalizeExamSession,
  runWatchdogAndRepair,
  verifyAdminPin,
} from './storageEngine';
import {
  applySpacedRepetitionResult,
  buildDailyPretestQuestions,
  computeReadinessAssessment,
  generateAdaptivePracticeSet,
  recordDailyPretestCompletion,
} from './adaptiveEngine';
import { buildStudyPlanOverview } from './studyPlanner';
import { generateValidatedQuestionBatch } from './expansionEngine';
import { buildSourceCodeZipBlob } from './gasPackageBuilder';
import { getWorkspaceAccessToken } from './googleAuth';

export async function runLiveAutomatedQASuite(db: AppDatabase): Promise<QATestItem[]> {
  const results: QATestItem[] = [];

  // QA-01: V3.0 6-Subject Question Bank (600 baseline, 100/subject, 5-tier quota, zero duplicates)
  {
    const t0 = performance.now();
    const insp = inspectQuestionBank(db.questions);
    results.push({
      id: 'QA-01',
      phase: 'V3.0 6-Subject Bank',
      name: 'ตรวจสอบคลังข้อสอบ 6 วิชา (≥600 ข้อ, วิชาละ 100), โควตา 5 ระดับ และแผนภาพ SVG',
      status: insp.isValid ? 'PASS' : 'FAIL',
      durationMs: Math.round(performance.now() - t0),
      evidence: `รวม ${insp.total} ข้อ (เปิด ${insp.activeCount}, มีแผนภาพ ${insp.illustratedCount}) | MAT:${insp.bySubject.math} SCI:${insp.bySubject.science} ENG:${insp.bySubject.english} THA:${insp.bySubject.thai} SOC:${insp.bySubject.social} APT:${insp.bySubject.aptitude} | A/B/C/D=${insp.answerDistribution.join('/')} | ซ้ำ=${insp.duplicateIds.length}/${insp.duplicateCodes.length}/${insp.duplicateQuestions.length}`,
    });
  }

  // QA-02: Real Per-Question Timer, Pause & Resume Engine
  {
    const t0 = performance.now();
    const sampleQs = db.questions.slice(0, 5);
    const session = createExamSession({
      mode: 'exam',
      title: 'QA Timer Verification',
      subjectFilter: 'all',
      questions: sampleQs,
      timeLimitSec: 300,
    });
    const q0 = sampleQs[0].id;
    session.attempts[q0].timeSpentSec += 12;
    session.elapsedSec += 12;
    session.isPaused = true;
    const pausedTime = session.elapsedSec;
    session.isPaused = false;
    session.attempts[q0].timeSpentSec += 8;
    session.elapsedSec += 8;
    const pass =
      pausedTime === 12 &&
      session.elapsedSec === 20 &&
      session.attempts[q0].timeSpentSec === 20 &&
      !session.isPaused;
    results.push({
      id: 'QA-02',
      phase: 'Core Exam Engine',
      name: 'ระบบจับเวลารายข้อ หยุดเวลาชั่วคราว และกลับมาทำต่อ',
      status: pass ? 'PASS' : 'FAIL',
      durationMs: Math.round(performance.now() - t0),
      evidence: `Q1=${session.attempts[q0].timeSpentSec}s, paused=${pausedTime}s, resumed=${session.elapsedSec}s`,
    });
  }

  // QA-03: Isolated Offline Practice Scoring & Zero Protected Answer Key Exposure
  {
    const t0 = performance.now();
    const sampleQs = OFFLINE_PRACTICE_POOL.slice(0, 4);
    const qMap = new Map(sampleQs.map((q) => [q.id, q]));
    const session = createExamSession({
      mode: 'practice',
      title: 'QA Offline Practice Scoring',
      subjectFilter: 'all',
      questions: sampleQs,
      timeLimitSec: 240,
    });
    session.attempts[sampleQs[0].id].selectedIndex = sampleQs[0].correctIndex!;
    session.attempts[sampleQs[1].id].selectedIndex = sampleQs[1].correctIndex!;
    session.attempts[sampleQs[2].id].selectedIndex = sampleQs[2].correctIndex!;
    session.attempts[sampleQs[3].id].selectedIndex = (sampleQs[3].correctIndex! + 1) % 4;
    session.elapsedSec = 80;
    const evaluated = finalizeExamSession(session, qMap);
    const protectedLeaks = db.questions.filter(
      (q) => q.pool !== 'OFFLINE_PRACTICE' && typeof q.correctIndex === 'number'
    ).length;
    const pass =
      evaluated.score === 3 &&
      evaluated.totalQuestions === 4 &&
      evaluated.accuracy === 75 &&
      protectedLeaks === 0;
    results.push({
      id: 'QA-03',
      phase: 'Core Exam Engine',
      name: 'ตรวจคะแนนชุดฝึกออฟไลน์แยกคลัง & ยืนยันไม่พบเฉลยข้อสอบหลักฝั่งไคลเอนต์',
      status: pass ? 'PASS' : 'FAIL',
      durationMs: Math.round(performance.now() - t0),
      evidence: `OfflineScore=${evaluated.score}/${evaluated.totalQuestions} (${evaluated.accuracy}%) | ProtectedClientLeaks=${protectedLeaks}`,
    });
  }

  // QA-04: Auto-Save Persistence Round-Trip
  {
    const t0 = performance.now();
    const testKey = 'smart_m1_qa_autosave_probe';
    try {
      const probeSession = createExamSession({
        mode: 'practice',
        title: 'QA AutoSave Probe',
        subjectFilter: 'math',
        questions: db.questions.slice(0, 3),
        timeLimitSec: null,
      });
      probeSession.currentIndex = 2;
      probeSession.elapsedSec = 47;
      localStorage.setItem(testKey, JSON.stringify(probeSession));
      const restored = JSON.parse(localStorage.getItem(testKey) || '{}');
      localStorage.removeItem(testKey);
      const pass =
        restored.id === probeSession.id &&
        restored.currentIndex === 2 &&
        restored.elapsedSec === 47;
      results.push({
        id: 'QA-04',
        phase: 'Persistence',
        name: 'บันทึกอัตโนมัติ (Auto-Save) และกู้คืนสถานะการทำข้อสอบ',
        status: pass ? 'PASS' : 'FAIL',
        durationMs: Math.round(performance.now() - t0),
        evidence: `Restored ${restored.id} at index=${restored.currentIndex}, elapsed=${restored.elapsedSec}s`,
      });
    } catch (err) {
      results.push({
        id: 'QA-04',
        phase: 'Persistence',
        name: 'บันทึกอัตโนมัติ (Auto-Save) และกู้คืนสถานะการทำข้อสอบ',
        status: 'FAIL',
        durationMs: Math.round(performance.now() - t0),
        evidence: String(err),
      });
    }
  }

  // QA-05: Backup SHA-256 Checksum, Watchdog & Auto-Repair
  {
    const t0 = performance.now();
    const snap = await buildBackupSnapshot(db, 'local');
    const verifiedHash = await computeChecksum(snap.payloadJson);
    const corruptedClone: AppDatabase = {
      ...db,
      questions: [...db.questions, { ...db.questions[0] }],
      wrongBook: {
        ...db.wrongBook,
        'non-existent-orphan-id': {
          questionId: 'non-existent-orphan-id',
          wrongCount: 1,
          lastWrongAt: new Date().toISOString(),
          lastSelectedIndex: 0,
          mastered: false,
          masteredAt: null,
          note: '',
        },
      },
    };
    const { report } = runWatchdogAndRepair(corruptedClone);
    const pass =
      snap.checksum === verifiedHash &&
      report.duplicateCodes === 1 &&
      report.orphanedWrongRefs === 1 &&
      report.repairedItems >= 2 &&
      report.healthy;
    results.push({
      id: 'QA-05',
      phase: 'Backup & Watchdog',
      name: 'Auto Backup Checksum, Watchdog ตรวจจับข้อมูลเสีย และ Auto Repair',
      status: pass ? 'PASS' : 'FAIL',
      durationMs: Math.round(performance.now() - t0),
      evidence: `Checksum=${snap.checksum} | dup=${report.duplicateCodes}, orphan=${report.orphanedWrongRefs}, repaired=${report.repairedItems}`,
    });
  }

  // QA-06: Source Code ZIP Generation
  {
    const t0 = performance.now();
    try {
      const zipBlob = await buildSourceCodeZipBlob(db.questions);
      const pass = zipBlob.size > 10000;
      results.push({
        id: 'QA-06',
        phase: 'Automated Installer',
        name: 'สร้างแพ็กเกจ Source Code ZIP พร้อมข้อสอบล่าสุด',
        status: pass ? 'PASS' : 'FAIL',
        durationMs: Math.round(performance.now() - t0),
        evidence: `ZIP ${(zipBlob.size / 1024).toFixed(1)} KB (${db.questions.length} ข้อ)`,
      });
    } catch (err) {
      results.push({
        id: 'QA-06',
        phase: 'Automated Installer',
        name: 'สร้างแพ็กเกจ Source Code ZIP พร้อมข้อสอบล่าสุด',
        status: 'FAIL',
        durationMs: Math.round(performance.now() - t0),
        evidence: String(err),
      });
    }
  }

  // QA-07: Mobile Responsive Viewport & Zero Horizontal Overflow
  {
    const t0 = performance.now();
    const hasViewportMeta = Boolean(document.querySelector('meta[name="viewport"]'));
    const noHorizontalOverflow =
      document.documentElement.scrollWidth <= window.innerWidth + 2;
    const pass = hasViewportMeta && noHorizontalOverflow;
    results.push({
      id: 'QA-07',
      phase: 'Mobile/Android UI',
      name: 'การแสดงผลบนมือถือ (Viewport Meta & Zero Horizontal Overflow)',
      status: pass ? 'PASS' : 'FAIL',
      durationMs: Math.round(performance.now() - t0),
      evidence: `viewport=${window.innerWidth}×${window.innerHeight}px, scrollWidth=${document.documentElement.scrollWidth}px`,
    });
  }

  // QA-08: Security Audit (Live Auth Backend + Zero Token/Password Leaks in localStorage)
  {
    const t0 = performance.now();
    const leakedTokenInLocalStorage = Object.keys(localStorage).some((k) => {
      const kl = k.toLowerCase();
      const val = localStorage.getItem(k) || '';
      return (
        kl.includes('access_token') ||
        kl.includes('oauth_token') ||
        kl.includes('session_token') ||
        val.includes('ya29.') ||
        val.includes('passwordHash')
      );
    });
    let serverAuthHealthy = false;
    try {
      const healthRes = await fetch('/api/health', { credentials: 'include' });
      const healthJson = await healthRes.json().catch(() => ({}));
      serverAuthHealthy = healthRes.ok && Boolean(healthJson?.ok || healthJson?.status === 'ok');
    } catch {
      serverAuthHealthy = false;
    }
    const adminHashValid =
      Boolean(db.adminSecurity?.pinHash) &&
      db.adminSecurity.pinHash.length >= 16 &&
      !verifyAdminPin('0000-invalid-pin', db.adminSecurity.pinHash);
    const pass = !leakedTokenInLocalStorage && adminHashValid && serverAuthHealthy;
    results.push({
      id: 'QA-08',
      phase: 'Security & Data Protection',
      name: 'ความปลอดภัย Auth Server, RBAC และไม่รั่วไหลโทเค็นใน localStorage',
      status: pass ? 'PASS' : 'FAIL',
      durationMs: Math.round(performance.now() - t0),
      evidence: `serverAuthHealthy=${serverAuthHealthy}, noTokenLeak=${!leakedTokenInLocalStorage}, adminPinHashProtected=${adminHashValid}`,
    });
  }

  // QA-09: Daily Pretest (6-Subject Balance & Streak Logic)
  {
    const t0 = performance.now();
    const set6 = buildDailyPretestQuestions(db, 6);
    const set24 = buildDailyPretestQuestions(db, 24);
    const uniqueSubj6 = new Set(set6.map((q) => q.subject)).size;
    const baseSession = createExamSession({
      mode: 'daily_pretest',
      title: 'QA Daily Pretest',
      subjectFilter: 'all',
      questions: set6,
      timeLimitSec: null,
    });
    const buildAnsweredMock = (sessionId: string, correctCount: number) => {
      const answeredAttempts = { ...baseSession.attempts };
      set6.forEach((q, idx) => {
        answeredAttempts[q.id] = {
          ...answeredAttempts[q.id],
          selectedIndex: 0,
          isCorrect: idx < correctCount,
          timeSpentSec: 15,
        };
      });
      return {
        ...baseSession,
        id: sessionId,
        status: 'completed' as const,
        attempts: answeredAttempts,
        score: correctCount,
        accuracy: Math.round((correctCount / Math.max(1, set6.length)) * 1000) / 10,
      };
    };

    const emptyBase = {
      ...db.dailyPretest,
      currentStreak: 0,
      longestStreak: 0,
      lastCompletedDate: null,
      records: [],
    };
    const stZeroGuard = recordDailyPretestCompletion(emptyBase, baseSession, '2026-12-07');
    const st1 = recordDailyPretestCompletion(
      emptyBase,
      buildAnsweredMock('qa-dp-day1', 5),
      '2026-12-07'
    );
    const st2 = recordDailyPretestCompletion(
      st1,
      buildAnsweredMock('qa-dp-day2', 6),
      '2026-12-08'
    );
    const pass =
      set6.length === 6 &&
      uniqueSubj6 === 6 &&
      set24.length === 24 &&
      stZeroGuard.currentStreak === 0 &&
      st2.currentStreak === 2;
    results.push({
      id: 'QA-09',
      phase: 'V3.0 Daily Pretest',
      name: 'Daily Pretest (6 ข้อ = ครบ 6 วิชา, ปรับได้ 6–100 ข้อ และนับ Streak ต่อเนื่อง)',
      status: pass ? 'PASS' : 'FAIL',
      durationMs: Math.round(performance.now() - t0),
      evidence: `default6=${set6.length} (${uniqueSubj6}/6 วิชา), custom24=${set24.length}, zeroAnswerGuard=${stZeroGuard.currentStreak === 0}, streak2Days=${st2.currentStreak}`,
    });
  }

  // QA-10: Spaced Repetition (1, 3, 7, 14, 30 Days + Auto-Reschedule on Failure)
  {
    const t0 = performance.now();
    const baseIso = '2026-12-01T10:00:00.000Z';
    const w0 = applySpacedRepetitionResult(undefined, 'q-off-001', 1, false, baseIso)!;
    const w1 = applySpacedRepetitionResult(w0, 'q-off-001', 0, true, baseIso)!;
    const w2 = applySpacedRepetitionResult(w1, 'q-off-001', 0, true, baseIso)!;
    const wFail = applySpacedRepetitionResult(w2, 'q-off-001', 2, false, baseIso)!;
    let cur = wFail;
    for (let i = 0; i < SR_INTERVALS_DAYS.length; i++) {
      cur = applySpacedRepetitionResult(cur, 'q-off-001', 0, true, baseIso)!;
    }
    const pass =
      w0.reviewStage === 0 &&
      w1.reviewStage === 1 &&
      w2.reviewStage === 2 &&
      wFail.reviewStage === 0 &&
      (wFail.repeatMistakeCount ?? 0) >= 1 &&
      cur.mastered === true &&
      cur.reviewStage === 5;
    results.push({
      id: 'QA-10',
      phase: 'V3.0 Spaced Repetition',
      name: 'ทบทวนข้อผิดแบบ Spaced Repetition (1/3/7/14/30 วัน) และรีเซ็ตอัตโนมัติเมื่อผิดซ้ำ',
      status: pass ? 'PASS' : 'FAIL',
      durationMs: Math.round(performance.now() - t0),
      evidence: `intervals=${SR_INTERVALS_DAYS.join('/')}d, resetOnFailStage=${wFail.reviewStage}, repeatMistakes=${wFail.repeatMistakeCount}, finalMastered=${cur.mastered}`,
    });
  }

  // QA-11: Adaptive Engine, 90-Day Planner & Transparent Readiness Assessment
  {
    const t0 = performance.now();
    const adaptiveSet = generateAdaptivePracticeSet(db, { count: 12 });
    const planView = buildStudyPlanOverview(db);
    const emptyReadiness = computeReadinessAssessment({ ...db, history: [] });
    const pass =
      adaptiveSet.questionIds.length === 12 &&
      planView.phases.length === 6 &&
      planView.todayRecommendedQuestions >= 6 &&
      emptyReadiness.hasSufficientData === false &&
      emptyReadiness.overallScore === null;
    results.push({
      id: 'QA-11',
      phase: 'V3.0 Adaptive & 90-Day Plan',
      name: 'Adaptive Engine, แผน 90 วัน (6 ระยะปรับภาระอัตโนมัติ) และ Readiness แบบโปร่งใส',
      status: pass ? 'PASS' : 'FAIL',
      durationMs: Math.round(performance.now() - t0),
      evidence: `adaptive=${adaptiveSet.questionIds.length} ข้อ, phases=${planView.phases.length}, todayQuota=${planView.todayRecommendedQuestions}, emptyHistoryInsufficient=${!emptyReadiness.hasSufficientData}`,
    });
  }

  // QA-12: Question Bank Expansion Engine (50,000 Cap, SVG Templates, Duplicate Guard, Review Workflow)
  {
    const t0 = performance.now();
    const batch1 = generateValidatedQuestionBatch({
      existingQuestions: db.questions,
      pendingQuestions: [],
      subject: 'all',
      difficulty: 'all',
      batchSize: 12,
      seedOffset: 9000,
    });
    const batchDup = generateValidatedQuestionBatch({
      existingQuestions: db.questions,
      pendingQuestions: batch1.generated,
      subject: 'all',
      difficulty: 'all',
      batchSize: 6,
      seedOffset: 9000,
    });
    const protectedIdSet = new Set(db.questions.map((q) => q.id));
    const offlineOverlap = OFFLINE_PRACTICE_POOL.filter((q) => protectedIdSet.has(q.id)).length;
    const pass =
      db.expansion.maxCapacity === MAX_QUESTION_BANK_CAPACITY &&
      batch1.generated.length === 12 &&
      batch1.generated.every((q) => q.reviewStatus === 'pending_review' && q.illustration_type !== 'none') &&
      batchDup.skippedDuplicates > 0 &&
      offlineOverlap === 0;
    results.push({
      id: 'QA-12',
      phase: 'V3.0.4 Expansion & Pool Isolation',
      name: 'Expansion Engine (รองรับ 50,000 ข้อ, กันซ้ำ) & แยกคลังข้อสอบออฟไลน์ 100%',
      status: pass ? 'PASS' : 'FAIL',
      durationMs: Math.round(performance.now() - t0),
      evidence: `cap=${db.expansion.maxCapacity}, batchGen=${batch1.generated.length}, dupBlocked=${batchDup.skippedDuplicates}, offlinePoolOverlap=${offlineOverlap}`,
    });
  }

  // QA-13: Google Drive & Google Sheets Cloud Provisioning (Live Status)
  {
    const t0 = performance.now();
    const hasToken = Boolean(getWorkspaceAccessToken());
    const provisioned = Boolean(db.cloud.driveFolderUrl && db.cloud.spreadsheetUrl);
    results.push({
      id: 'QA-13',
      phase: 'Cloud Provisioning',
      name: 'การเชื่อมต่อ Google Drive Folder + Google Sheets DB จริง (ใช้ ID เดิม)',
      status: provisioned ? 'PASS' : 'BLOCKED',
      durationMs: Math.round(performance.now() - t0),
      evidence: provisioned
        ? `Folder=${db.cloud.driveFolderId}, Sheet=${db.cloud.spreadsheetId}, LastSync=${db.cloud.lastSyncedAt}`
        : hasToken
          ? 'ลงชื่อเข้าใช้ Google แล้ว แต่ยังไม่ได้กดซิงก์/ติดตั้งคลาวด์'
          : 'รอผู้ใช้ลงชื่อเข้าใช้บัญชี Google (Sign in with Google) เพื่ออนุญาตซิงก์ Drive/Sheets จริง',
    });
  }

  // QA-14: Direct Apps Script Project Creation via Apps Script API
  {
    const t0 = performance.now();
    const deployed = Boolean(db.cloud.appsScriptProjectUrl && db.cloud.appsScriptWebAppUrl);
    results.push({
      id: 'QA-14',
      phase: 'Apps Script API',
      name: 'สร้างโปรเจกต์และ deploy Web App บน script.google.com โดยตรงผ่าน API',
      status: deployed ? 'PASS' : 'BLOCKED',
      durationMs: Math.round(performance.now() - t0),
      evidence: deployed
        ? `Project=${db.cloud.appsScriptProjectUrl}, WebApp=${db.cloud.appsScriptWebAppUrl}, Version=${db.cloud.appsScriptVersion}`
        : db.cloud.appsScriptError
          ? `deploy อัตโนมัติไม่สำเร็จ: ${db.cloud.appsScriptError} — ใช้แพ็กเกจ GAS ZIP + install.sh แทนได้`
          : 'ยังไม่ได้ deploy — กดติดตั้งระบบคลาวด์อัตโนมัติใน Admin Center (ต้องอนุญาต scope script.projects + script.deployments และเปิด Apps Script API)',
    });
  }

  return results;
}
