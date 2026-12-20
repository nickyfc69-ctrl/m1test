import type { Request, RequestHandler, Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import { bangkokDateKey } from './economyRoutes.ts';

/**
 * Grade selection (P4/P5/P6) + M.1 entrance countdown + daily plan.
 *
 * - Students must pick a grade at registration; existing students pick
 *   on next login (modal). Server enforces: game/exam starts are blocked
 *   with 403 GRADE_REQUIRED until a grade is set (see dailyPretest gate).
 * - P6 exam date default 2027-03-20, admin-editable. P5 = +1 year,
 *   P4 = +2 years (same month/day).
 * - Auto promotion: Thai academic year starts 1 May (Bangkok). The grade
 *   is stored with the academic year it was set in; effective grade
 *   advances each 1 May (P4->P5->P6->graduated, no gate after that).
 * - P6 final-90-days phases: 90-61 content coverage, 60-31 timed
 *   drills, 30-1 mock exams + weakness review. P4/P5 lighter plan.
 */

export type GradeLevel = 'P4' | 'P5' | 'P6';
export const GRADE_ORDER: GradeLevel[] = ['P4', 'P5', 'P6'];
export const GRADE_LABEL_TH: Record<GradeLevel, string> = {
  P4: 'ป.4',
  P5: 'ป.5',
  P6: 'ป.6',
};
export const DEFAULT_P6_EXAM_DATE = '2027-03-20';

export function isGradeLevel(v: unknown): v is GradeLevel {
  return v === 'P4' || v === 'P5' || v === 'P6';
}

/** Academic year (starting 1 May Bangkok) for a Bangkok date key. */
export function academicYearOfDateKey(dateKey: string): number {
  const [y, m] = dateKey.split('-').map(Number);
  return m >= 5 ? y : y - 1;
}

export function addYearsToDateKey(dateKey: string, years: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  // Guard Feb 29 -> Mar 1 rollover: clamp back to Feb 28.
  if (dt.getUTCMonth() !== m - 1) dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}

export function daysBetweenDateKeys(fromKey: string, toKey: string): number {
  const a = Date.parse(`${fromKey}T00:00:00Z`);
  const b = Date.parse(`${toKey}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/** Effective grade after auto-promotion; null = graduated (past P6). */
export function effectiveGrade(
  baseGrade: GradeLevel,
  baseAcademicYear: number,
  now: number = Date.now()
): GradeLevel | null {
  const currentAy = academicYearOfDateKey(bangkokDateKey(now));
  const idx = GRADE_ORDER.indexOf(baseGrade) + Math.max(0, currentAy - baseAcademicYear);
  return idx < GRADE_ORDER.length ? GRADE_ORDER[idx] : null;
}

export function examDateForGrade(grade: GradeLevel, p6ExamDate: string): string {
  return addYearsToDateKey(p6ExamDate, 2 - GRADE_ORDER.indexOf(grade));
}

export type PlanPhase =
  | 'foundation'
  | 'coverage'
  | 'timed_drills'
  | 'mock_review'
  | 'exam_day'
  | 'done'
  | 'graduated';

export function planPhaseFor(grade: GradeLevel | null, daysRemaining: number | null): PlanPhase {
  if (!grade) return 'graduated';
  if (daysRemaining === null) return 'foundation';
  if (daysRemaining < 0) return 'done';
  if (daysRemaining === 0) return 'exam_day';
  if (grade !== 'P6') return 'foundation';
  if (daysRemaining > 90) return 'foundation';
  if (daysRemaining >= 61) return 'coverage';
  if (daysRemaining >= 31) return 'timed_drills';
  return 'mock_review';
}

export interface DailyPlanTask {
  key: string;
  label: string;
  target: string;
}

export function dailyPlanTasks(
  grade: GradeLevel | null,
  phase: PlanPhase,
  pretestPassed: boolean
): DailyPlanTask[] {
  const pretest: DailyPlanTask = {
    key: 'daily_pretest',
    label: pretestPassed ? 'Daily Pretest วันนี้ผ่านแล้ว ✓' : 'ทำ Daily Pretest 20 ข้อ ให้ผ่าน 14 ข้อ (ก่อน 18:00 น.)',
    target: '20 ข้อ',
  };
  switch (phase) {
    case 'coverage':
      return [
        pretest,
        { key: 'content', label: 'เก็บเนื้อหาให้ครบทุกบท เน้นบทที่ยังไม่เคยทำ', target: '2 บท/วัน' },
        { key: 'practice', label: 'ฝึกข้อสอบแยกวิชา สลับวิชาทุกวัน', target: '30 ข้อ/วัน' },
        { key: 'wrong_book', label: 'ทบทวนสมุดข้อผิดของสัปดาห์นี้', target: '15 นาที' },
      ];
    case 'timed_drills':
      return [
        pretest,
        { key: 'timed', label: 'ฝึกจับเวลาจริง Speed Drill / ชุดผสมจับเวลา', target: '40 ข้อ/วัน' },
        { key: 'weakness', label: 'เจาะวิชา/บทที่คะแนนต่ำสุดจากผล Pretest', target: '20 ข้อ/วัน' },
        { key: 'wrong_book', label: 'ทบทวนข้อผิดและทำซ้ำจนถูก', target: '15 นาที' },
      ];
    case 'mock_review':
      return [
        pretest,
        { key: 'mock', label: 'ทำข้อสอบจำลองเต็มชุดจับเวลาจริง', target: '1 ชุด/วัน' },
        { key: 'weakness', label: 'แก้จุดอ่อนจากชุดจำลองล่าสุดทันที', target: '20 ข้อ/วัน' },
        { key: 'rest', label: 'พักผ่อนให้พอ ไม่โหมคืนก่อนสอบ', target: 'นอนก่อน 21:30 น.' },
      ];
    case 'exam_day':
      return [{ key: 'exam', label: 'วันนี้วันสอบเข้า ม.1 — โชคดีนะ!', target: 'ไปถึงสนามสอบก่อนเวลา' }];
    case 'done':
    case 'graduated':
      return [{ key: 'done', label: 'ผ่านช่วงสอบเข้า ม.1 แล้ว เก่งมาก!', target: '-' }];
    default:
      // P4/P5 (and P6 >90 days): lighter foundation plan.
      return [
        pretest,
        {
          key: 'foundation',
          label:
            grade === 'P4'
              ? 'ปูพื้นฐานคณิต/อังกฤษ อ่านหนังสือทุกวัน'
              : grade === 'P5'
                ? 'เก็บเนื้อหา ป.5 + ทบทวน ป.4 สลับกัน'
                : 'เก็บเนื้อหา ป.6 ให้ครบก่อนเข้าสู่ช่วง 90 วันสุดท้าย',
          target: grade === 'P4' ? '15 ข้อ/วัน' : '20 ข้อ/วัน',
        },
        { key: 'reading', label: 'อ่านทบทวนบทเรียน 1 บท', target: '15 นาที' },
      ];
  }
}

export function ensureGradePlanSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS student_grades (
      uid TEXT PRIMARY KEY,
      grade TEXT NOT NULL CHECK (grade IN ('P4','P5','P6')),
      base_academic_year INTEGER NOT NULL,
      set_at INTEGER NOT NULL,
      updated_by TEXT
    );
    CREATE TABLE IF NOT EXISTS grade_plan_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      p6_exam_date TEXT NOT NULL DEFAULT '${DEFAULT_P6_EXAM_DATE}',
      updated_at INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT
    );
  `);
}

export function getP6ExamDate(db: DatabaseSync): string {
  ensureGradePlanSchema(db);
  const row = db.prepare('SELECT p6_exam_date FROM grade_plan_settings WHERE id = 1').get() as
    | { p6_exam_date: string }
    | undefined;
  return row?.p6_exam_date ?? DEFAULT_P6_EXAM_DATE;
}

export function saveP6ExamDate(
  db: DatabaseSync,
  dateKey: string,
  updatedBy: string,
  now: number = Date.now()
): string {
  ensureGradePlanSchema(db);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || Number.isNaN(Date.parse(`${dateKey}T00:00:00Z`))) {
    throw new Error('รูปแบบวันที่ไม่ถูกต้อง (YYYY-MM-DD)');
  }
  db.prepare(
    `INSERT INTO grade_plan_settings (id, p6_exam_date, updated_at, updated_by)
     VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET p6_exam_date = excluded.p6_exam_date,
       updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  ).run(dateKey, now, updatedBy);
  return dateKey;
}

export function setStudentGrade(
  db: DatabaseSync,
  uid: string,
  grade: GradeLevel,
  updatedBy: string,
  now: number = Date.now()
): void {
  ensureGradePlanSchema(db);
  const ay = academicYearOfDateKey(bangkokDateKey(now));
  db.prepare(
    `INSERT INTO student_grades (uid, grade, base_academic_year, set_at, updated_by)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(uid) DO UPDATE SET grade = excluded.grade,
       base_academic_year = excluded.base_academic_year,
       set_at = excluded.set_at, updated_by = excluded.updated_by`
  ).run(uid, grade, ay, now, updatedBy);
}

export interface GradePlanStatus {
  needsGrade: boolean;
  grade: GradeLevel | null;
  gradeLabel: string | null;
  graduated: boolean;
  examDate: string | null;
  daysRemaining: number | null;
  phase: PlanPhase;
  phaseLabel: string;
  tasks: DailyPlanTask[];
  p6ExamDate: string;
}

const PHASE_LABEL_TH: Record<PlanPhase, string> = {
  foundation: 'ช่วงปูพื้นฐาน',
  coverage: 'ช่วงเก็บเนื้อหาให้ครบ (90–61 วันสุดท้าย)',
  timed_drills: 'ช่วงฝึกจับเวลา (60–31 วันสุดท้าย)',
  mock_review: 'ช่วงจำลองสอบ + แก้จุดอ่อน (30 วันสุดท้าย)',
  exam_day: 'วันสอบเข้า ม.1',
  done: 'ผ่านวันสอบแล้ว',
  graduated: 'จบ ป.6 แล้ว',
};

export function getGradePlanStatus(
  db: DatabaseSync,
  uid: string,
  now: number = Date.now(),
  pretestPassed = false
): GradePlanStatus {
  ensureGradePlanSchema(db);
  const p6ExamDate = getP6ExamDate(db);
  const row = db.prepare('SELECT grade, base_academic_year FROM student_grades WHERE uid = ?').get(uid) as
    | { grade: GradeLevel; base_academic_year: number }
    | undefined;
  if (!row || !isGradeLevel(row.grade)) {
    return {
      needsGrade: true,
      grade: null,
      gradeLabel: null,
      graduated: false,
      examDate: null,
      daysRemaining: null,
      phase: 'foundation',
      phaseLabel: 'กรุณาเลือกระดับชั้น ป.4 / ป.5 / ป.6',
      tasks: [],
      p6ExamDate,
    };
  }
  const grade = effectiveGrade(row.grade, row.base_academic_year, now);
  if (!grade) {
    return {
      needsGrade: false,
      grade: null,
      gradeLabel: null,
      graduated: true,
      examDate: null,
      daysRemaining: null,
      phase: 'graduated',
      phaseLabel: PHASE_LABEL_TH.graduated,
      tasks: dailyPlanTasks(null, 'graduated', pretestPassed),
      p6ExamDate,
    };
  }
  // Exam date follows the student's cohort (base grade + academic year
  // it was set), so promotion on 1 May does not pull the date a year
  // earlier: P5 set in AY2026 sits the exam in Mar 2028 even after
  // becoming P6 in AY2027.
  const cohortYears =
    2 - GRADE_ORDER.indexOf(row.grade) + (row.base_academic_year - academicYearOfDateKey(p6ExamDate));
  const examDate = addYearsToDateKey(p6ExamDate, cohortYears);
  const daysRemaining = daysBetweenDateKeys(bangkokDateKey(now), examDate);
  const phase = planPhaseFor(grade, daysRemaining);
  return {
    needsGrade: false,
    grade,
    gradeLabel: GRADE_LABEL_TH[grade],
    graduated: false,
    examDate,
    daysRemaining,
    phase,
    phaseLabel: PHASE_LABEL_TH[phase],
    tasks: dailyPlanTasks(grade, phase, pretestPassed),
    p6ExamDate,
  };
}

/** Grade mix for Daily Pretest question picking (weights per grade level). */
export function pretestGradeMix(grade: GradeLevel | null): Record<GradeLevel, number> {
  switch (grade) {
    case 'P4':
      return { P4: 0.9, P5: 0.1, P6: 0 };
    case 'P5':
      return { P4: 0.3, P5: 0.7, P6: 0 };
    default:
      // P6 (and unknown/graduated): mostly P6 entrance style + P5 review.
      return { P4: 0, P5: 0.2, P6: 0.8 };
  }
}

/* ============================ routes ============================ */

export interface GradePlanDeps {
  db: DatabaseSync;
  requireVerifiedUser: (opts?: { bypassCache?: boolean }) => RequestHandler;
  logAudit: (params: {
    actorUserId?: string | null;
    actorRole?: string | null;
    eventType: string;
    targetId?: string | null;
    status: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
    ipAddress?: string;
    detail: string;
  }) => void;
  getClientIp: (req: Request) => string;
  nowFn?: () => number;
  /** Today's pretest passed? (for plan task label) */
  isPretestPassed?: (uid: string, now: number) => boolean;
}

interface GradeRequest extends Request {
  verifiedPrincipal?: { id: string; role?: string; status?: string };
}

export function registerGradePlanRoutes(router: Router, deps: GradePlanDeps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  ensureGradePlanSchema(db);

  const statusFor = (uid: string) =>
    getGradePlanStatus(db, uid, nowFn(), deps.isPretestPassed?.(uid, nowFn()) ?? false);

  router.get('/grade-plan/me', requireVerifiedUser(), (req: GradeRequest, res) => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบก่อน' });
    return res.json({ ok: true, exempt: principal.role !== 'STUDENT', ...statusFor(principal.id) });
  });

  // Student picks own grade (registration / first-login modal). Once set,
  // only admin can change it (prevents gaming easier pretest sets).
  router.post('/grade-plan/me', requireVerifiedUser(), (req: GradeRequest, res) => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบก่อน' });
    if (principal.role !== 'STUDENT') {
      return res.status(403).json({ ok: false, error: 'เฉพาะบัญชีนักเรียนเท่านั้น' });
    }
    const grade = (req.body as { grade?: unknown } | undefined)?.grade;
    if (!isGradeLevel(grade)) {
      return res.status(400).json({ ok: false, error: 'กรุณาเลือกระดับชั้น ป.4 ป.5 หรือ ป.6' });
    }
    const existing = statusFor(principal.id);
    if (!existing.needsGrade) {
      return res.status(409).json({
        ok: false,
        error: 'ตั้งระดับชั้นแล้ว หากต้องการเปลี่ยนกรุณาติดต่อแอดมิน',
        ...existing,
      });
    }
    setStudentGrade(db, principal.id, grade, principal.id, nowFn());
    logAudit({
      actorUserId: principal.id,
      actorRole: principal.role,
      eventType: 'STUDENT_GRADE_SET',
      targetId: principal.id,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Student grade set to ${grade}`,
    });
    return res.json({ ok: true, ...statusFor(principal.id) });
  });

  // Parent: countdown/plan for each linked child.
  router.get('/grade-plan/children', requireVerifiedUser(), (req: GradeRequest, res) => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบก่อน' });
    if (principal.role !== 'PARENT' && principal.role !== 'ADMIN' && principal.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ ok: false, error: 'เฉพาะผู้ปกครองหรือแอดมินเท่านั้น' });
    }
    let childIds: string[] = [];
    try {
      const rows = db
        .prepare(
          `SELECT student_id FROM parent_student_links
           WHERE parent_id = ? AND status = 'ACTIVE'`
        )
        .all(principal.id) as unknown as { student_id: string }[];
      childIds = rows.map((r) => r.student_id);
    } catch {
      childIds = [];
    }
    return res.json({
      ok: true,
      children: childIds.map((studentId) => ({ studentId, ...statusFor(studentId) })),
    });
  });

  const requireAdmin = (req: GradeRequest, res: Parameters<RequestHandler>[1]): boolean => {
    const role = req.verifiedPrincipal?.role;
    if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
      res.status(403).json({ ok: false, error: 'เฉพาะแอดมินเท่านั้น' });
      return false;
    }
    return true;
  };

  router.get(
    '/admin/grade-plan/overview',
    requireVerifiedUser({ bypassCache: true }),
    (req: GradeRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const rows = db.prepare('SELECT uid, grade, base_academic_year FROM student_grades').all() as unknown as {
        uid: string;
        grade: GradeLevel;
        base_academic_year: number;
      }[];
      const counts: Record<string, number> = { P4: 0, P5: 0, P6: 0, graduated: 0 };
      for (const r of rows) {
        const g = isGradeLevel(r.grade) ? effectiveGrade(r.grade, r.base_academic_year, nowFn()) : null;
        counts[g ?? 'graduated'] += 1;
      }
      return res.json({ ok: true, p6ExamDate: getP6ExamDate(db), counts, totalWithGrade: rows.length });
    }
  );

  router.put(
    '/admin/grade-plan/settings',
    requireVerifiedUser({ bypassCache: true }),
    (req: GradeRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const date = (req.body as { p6ExamDate?: unknown } | undefined)?.p6ExamDate;
      if (typeof date !== 'string') {
        return res.status(400).json({ ok: false, error: 'กรุณาระบุวันสอบ ป.6 (YYYY-MM-DD)' });
      }
      try {
        const saved = saveP6ExamDate(db, date, req.verifiedPrincipal!.id, nowFn());
        logAudit({
          actorUserId: req.verifiedPrincipal!.id,
          actorRole: req.verifiedPrincipal!.role ?? null,
          eventType: 'GRADE_PLAN_SETTINGS_UPDATED',
          status: 'SUCCESS',
          ipAddress: getClientIp(req),
          detail: `P6 exam date set to ${saved}`,
        });
        return res.json({ ok: true, p6ExamDate: saved });
      } catch (err) {
        return res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'วันที่ไม่ถูกต้อง' });
      }
    }
  );

  router.put(
    '/admin/grade-plan/students/:uid',
    requireVerifiedUser({ bypassCache: true }),
    (req: GradeRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const grade = (req.body as { grade?: unknown } | undefined)?.grade;
      if (!isGradeLevel(grade)) {
        return res.status(400).json({ ok: false, error: 'กรุณาเลือกระดับชั้น ป.4 ป.5 หรือ ป.6' });
      }
      const uid = String(req.params.uid ?? '');
      if (!uid) return res.status(400).json({ ok: false, error: 'ไม่พบนักเรียน' });
      setStudentGrade(db, uid, grade, req.verifiedPrincipal!.id, nowFn());
      logAudit({
        actorUserId: req.verifiedPrincipal!.id,
        actorRole: req.verifiedPrincipal!.role ?? null,
        eventType: 'STUDENT_GRADE_SET_BY_ADMIN',
        targetId: uid,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Admin set student grade to ${grade}`,
      });
      return res.json({ ok: true, studentId: uid, ...statusFor(uid) });
    }
  );
}
