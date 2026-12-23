/**
 * QC batch review (Human QC) for REVIEW_REQUIRED questions.
 *
 * Admin-only. A human reviewer loads a stratified sample batch, reads each
 * question in full, then approves/rejects per question or in batch. Every
 * batch decision requires an explicit reviewer attestation and is written
 * to qc_batch_reviews + the audit log (who / when / count / ids).
 *
 * Only REVIEW_REQUIRED rows may transition; anything else is skipped, so
 * re-submitting the same batch is idempotent. Reject sets active = 0,
 * which excludes the question from every pool (all pool queries filter
 * active = 1) — same behaviour as the existing single-question review.
 * Approve sets active = 1.
 *
 * Sampling mode: after a sample batch of a subject has been reviewed
 * (sample ids are APPROVED), the reviewer may explicitly confirm
 * approving the rest of that subject. The server refuses unless the
 * sample is genuinely reviewed first — it never auto-approves.
 */
import crypto from 'node:crypto';
import type { Request, RequestHandler, Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import type { AdminOverviewDeps } from './adminOverviewRoutes.ts';

interface AdminRequest extends Request {
  verifiedPrincipal?: { id: string; role?: string; status?: string; displayName?: string };
}

const SUBJECTS = ['math', 'science', 'english', 'thai', 'social', 'aptitude'];
const GRADES = ['P4', 'P5', 'P6'];
const BATCH_SIZES = [20, 50, 100];
const MAX_BATCH_IDS = 2000;
const MIN_SAMPLE_FOR_REST = 10;

export function ensureQcBatchSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS qc_batch_reviews (
      id TEXT PRIMARY KEY,
      reviewer_id TEXT NOT NULL,
      reviewer_name TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      subject TEXT,
      mode TEXT NOT NULL DEFAULT 'batch',
      count_changed INTEGER NOT NULL DEFAULT 0,
      count_skipped INTEGER NOT NULL DEFAULT 0,
      ids_json TEXT NOT NULL DEFAULT '[]',
      attestation INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS qc_guided_sample (
      question_id TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      assigned_by TEXT NOT NULL DEFAULT '',
      assigned_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS ai_qc_reviews (
      question_id TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      status TEXT NOT NULL,
      reviewer TEXT NOT NULL,
      reviewed_at TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT ''
    );
  `);
}

/* ---------------- quality flags ---------------- */

const norm = (s: string): string =>
  s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');

export interface QcFlags {
  lengthBias: 'none' | 'mild' | 'severe';
  hintContainsAnswer: boolean;
  nearDuplicate: boolean;
}

export function computeFlags(
  choices: string[],
  correctIndex: number,
  hint: string,
  stemKey: string,
  stemKeyCounts: Map<string, number>
): QcFlags {
  const correct = choices[correctIndex] ?? '';
  const distractors = choices.filter((_, i) => i !== correctIndex);
  const avgDistractor = distractors.length
    ? distractors.reduce((a, c) => a + c.length, 0) / distractors.length
    : 0;
  let lengthBias: QcFlags['lengthBias'] = 'none';
  if (avgDistractor > 0 && correct.length - avgDistractor >= 8) {
    const ratio = correct.length / avgDistractor;
    if (ratio > 1.85) lengthBias = 'severe';
    else if (ratio > 1.5) lengthBias = 'mild';
  }
  const correctNorm = norm(correct);
  const hintContainsAnswer =
    correctNorm.length >= 3 && norm(hint).includes(correctNorm);
  const nearDuplicate = (stemKeyCounts.get(stemKey) ?? 0) > 1;
  return { lengthBias, hintContainsAnswer, nearDuplicate };
}

/** Stem key ignoring numbers/punctuation so number-variant repeats group. */
export const stemKeyOf = (stem: string): string =>
  norm(stem.replace(/[0-9๐-๙]+/g, '#'));

/* ---------------- helpers ---------------- */

interface QRow {
  id: string; code: string; subject: string; topic: string; subtopic: string;
  difficulty: string; grade_level: string | null; question_text: string;
  choices_json: string; correct_index: number; explanation: string;
  hint: string; active: number; qc_status: string; qc_notes_json: string;
}

const COLUMNS =
  'id, code, subject, topic, subtopic, difficulty, grade_level, question_text, ' +
  'choices_json, correct_index, explanation, hint, active, qc_status, qc_notes_json';

function parseChoices(json: string): string[] {
  try {
    const p = JSON.parse(json) as unknown;
    return Array.isArray(p) ? p.map(String) : [];
  } catch {
    return [];
  }
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Stratified pick: allocate the batch across grade×difficulty cells
 * proportionally (largest remainder), then take from each cell.
 */
export function stratifiedPick<T extends { grade_level: string | null; difficulty: string }>(
  rows: T[],
  size: number,
  mode: 'random' | 'sequential'
): T[] {
  if (rows.length <= size) return mode === 'random' ? shuffle(rows) : rows;
  const cells = new Map<string, T[]>();
  for (const r of rows) {
    const key = `${r.grade_level ?? 'P6'}|${r.difficulty}`;
    const list = cells.get(key) ?? [];
    list.push(r);
    cells.set(key, list);
  }
  const allocations = [...cells.entries()].map(([key, list]) => {
    const exact = (list.length / rows.length) * size;
    return { key, list, take: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  let assigned = allocations.reduce((a, x) => a + x.take, 0);
  allocations.sort((a, b) => b.frac - a.frac);
  for (const alloc of allocations) {
    if (assigned >= size) break;
    if (alloc.take < alloc.list.length) { alloc.take++; assigned++; }
  }
  const picked: T[] = [];
  for (const alloc of allocations) {
    const ordered = mode === 'random' ? shuffle(alloc.list) : alloc.list;
    picked.push(...ordered.slice(0, Math.min(alloc.take, ordered.length)));
  }
  // Top up if rounding/caps left us short.
  if (picked.length < size) {
    const chosen = new Set(picked);
    const rest = rows.filter((r) => !chosen.has(r));
    picked.push(...(mode === 'random' ? shuffle(rest) : rest).slice(0, size - picked.length));
  }
  return mode === 'random' ? shuffle(picked.slice(0, size)) : picked.slice(0, size);
}

/**
 * Guided sample pick for one subject: exactly `size` questions (when the
 * pool allows), stratified across grade×difficulty, mixing AI_QC_FIXED
 * (about 3, so the reviewer sees what AI changed) with AI_QC_PASSED.
 * AI_QC_SUSPECT questions are never sampled — they need individual
 * decisions, not a sample-based bulk approval.
 */
export function pickGuidedSample<T extends { grade_level: string | null; difficulty: string; aiStatus?: string | null }>(
  rows: T[],
  size = MIN_SAMPLE_FOR_REST
): T[] {
  const eligible = rows.filter((r) => r.aiStatus !== 'AI_QC_SUSPECT');
  if (eligible.length <= size) return stratifiedPick(eligible, size, 'random');
  const fixed = eligible.filter((r) => r.aiStatus === 'AI_QC_FIXED');
  const passed = eligible.filter((r) => r.aiStatus === 'AI_QC_PASSED');
  const fixedQuota = Math.min(3, fixed.length, size);
  const picked: T[] = [
    ...stratifiedPick(fixed, fixedQuota, 'random'),
    ...stratifiedPick(passed, size - fixedQuota, 'random'),
  ];
  if (picked.length < size) {
    const chosen = new Set(picked);
    const rest = eligible.filter((r) => !chosen.has(r));
    picked.push(...stratifiedPick(rest, size - picked.length, 'random'));
  }
  return shuffle(picked.slice(0, size));
}

/* ---------------- routes ---------------- */

export function registerQcBatchRoutes(router: Router, deps: AdminOverviewDeps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  ensureQcBatchSchema(db);

  const fail = (res: Parameters<RequestHandler>[1], status: number, error: string, code: string) =>
    res.status(status).json({ ok: false, error, code });

  const requireAdmin = (req: AdminRequest, res: Parameters<RequestHandler>[1]): boolean => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) { fail(res, 401, 'กรุณาเข้าสู่ระบบก่อน', 'UNAUTHORIZED'); return false; }
    if (principal.role !== 'ADMIN' && principal.role !== 'SUPER_ADMIN') {
      logAudit({
        actorUserId: principal.id, actorRole: principal.role ?? null,
        eventType: 'ADMIN_API_DENIED', status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `Non-admin role ${principal.role ?? '-'} attempted ${req.method} ${req.path}`,
      });
      fail(res, 403, 'เฉพาะแอดมินเท่านั้น', 'FORBIDDEN');
      return false;
    }
    return true;
  };

  const tableExists = (): boolean =>
    Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='protected_questions'").get());

  function stats() {
    const empty = {
      total: 0, remaining: 0, approved: 0, rejected: 0, percentReviewed: 0,
      bySubject: {} as Record<string, { total: number; remaining: number; approved: number; rejected: number; suspectRemaining: number; willApprove: number; sampleApproved: number; samplePending: number; sampleRejected: number; sampleDone: boolean }>,
      byGrade: {} as Record<string, number>,
      byDifficulty: {} as Record<string, number>,
      byStatus: {} as Record<string, number>,
      aiQc: {
        total: 0, passed: 0, fixed: 0, suspect: 0,
        bySubject: {} as Record<string, { total: number; passed: number; fixed: number; suspect: number }>,
      },
    };
    if (!tableExists()) return empty;
    const rows = db.prepare(
      `SELECT subject, grade_level, difficulty, qc_status, COUNT(*) AS n
       FROM protected_questions GROUP BY subject, grade_level, difficulty, qc_status`
    ).all() as unknown as Array<{ subject: string; grade_level: string | null; difficulty: string; qc_status: string; n: number }>;
    const out = structuredClone(empty);
    for (const s of SUBJECTS) out.bySubject[s] = { total: 0, remaining: 0, approved: 0, rejected: 0, suspectRemaining: 0, willApprove: 0, sampleApproved: 0, samplePending: 0, sampleRejected: 0, sampleDone: false };
    for (const r of rows) {
      out.total += r.n;
      out.byStatus[r.qc_status] = (out.byStatus[r.qc_status] ?? 0) + r.n;
      const subj = out.bySubject[r.subject] ?? (out.bySubject[r.subject] = { total: 0, remaining: 0, approved: 0, rejected: 0, suspectRemaining: 0, willApprove: 0, sampleApproved: 0, samplePending: 0, sampleRejected: 0, sampleDone: false });
      subj.total += r.n;
      if (r.qc_status === 'REVIEW_REQUIRED') {
        out.remaining += r.n;
        subj.remaining += r.n;
        const grade = r.grade_level ?? 'P6';
        out.byGrade[grade] = (out.byGrade[grade] ?? 0) + r.n;
        out.byDifficulty[r.difficulty] = (out.byDifficulty[r.difficulty] ?? 0) + r.n;
      } else if (r.qc_status === 'APPROVED' || r.qc_status === 'PUBLISHED') {
        out.approved += r.n; subj.approved += r.n;
      } else if (r.qc_status === 'REJECTED') {
        out.rejected += r.n; subj.rejected += r.n;
      }
    }
    // AI QC re-review records (separate from Human QC; qc_status untouched).
    try {
      const aiRows = db.prepare(
        'SELECT subject, status, COUNT(*) AS n FROM ai_qc_reviews GROUP BY subject, status'
      ).all() as unknown as Array<{ subject: string; status: string; n: number }>;
      for (const subj of SUBJECTS) {
        out.aiQc.bySubject[subj] = { total: 0, passed: 0, fixed: 0, suspect: 0 };
      }
      for (const r of aiRows) {
        const bucket = out.aiQc.bySubject[r.subject] ??
          (out.aiQc.bySubject[r.subject] = { total: 0, passed: 0, fixed: 0, suspect: 0 });
        out.aiQc.total += r.n;
        bucket.total += r.n;
        if (r.status === 'AI_QC_PASSED') { out.aiQc.passed += r.n; bucket.passed += r.n; }
        else if (r.status === 'AI_QC_FIXED') { out.aiQc.fixed += r.n; bucket.fixed += r.n; }
        else if (r.status === 'AI_QC_SUSPECT') { out.aiQc.suspect += r.n; bucket.suspect += r.n; }
      }
    } catch { /* ai_qc_reviews may not exist on very old DBs */ }
    // Suspect questions still awaiting an individual human decision, and
    // guided-sample progress per subject (sample done = >=10 approved).
    try {
      const suspectRows = db.prepare(
        `SELECT q.subject AS subject, COUNT(*) AS n
         FROM protected_questions q JOIN ai_qc_reviews a ON a.question_id = q.id
         WHERE q.qc_status = 'REVIEW_REQUIRED' AND a.status = 'AI_QC_SUSPECT'
         GROUP BY q.subject`
      ).all() as unknown as Array<{ subject: string; n: number }>;
      for (const r of suspectRows) {
        if (out.bySubject[r.subject]) out.bySubject[r.subject].suspectRemaining = r.n;
      }
      const sampleRows = db.prepare(
        `SELECT g.subject AS subject, q.qc_status AS qc_status, COUNT(*) AS n
         FROM qc_guided_sample g JOIN protected_questions q ON q.id = g.question_id
         GROUP BY g.subject, q.qc_status`
      ).all() as unknown as Array<{ subject: string; qc_status: string; n: number }>;
      for (const r of sampleRows) {
        const bucket = out.bySubject[r.subject];
        if (!bucket) continue;
        if (r.qc_status === 'APPROVED' || r.qc_status === 'PUBLISHED') bucket.sampleApproved += r.n;
        else if (r.qc_status === 'REVIEW_REQUIRED') bucket.samplePending += r.n;
        else if (r.qc_status === 'REJECTED') bucket.sampleRejected += r.n;
      }
    } catch { /* tables may not exist on very old DBs */ }
    for (const bucket of Object.values(out.bySubject)) {
      bucket.willApprove = Math.max(0, bucket.remaining - bucket.suspectRemaining);
      bucket.sampleDone = bucket.sampleApproved >= MIN_SAMPLE_FOR_REST;
    }
    const reviewed = out.approved + out.rejected;
    out.percentReviewed = out.total ? Math.round((reviewed / out.total) * 1000) / 10 : 0;
    return out;
  }

  router.get('/admin/qc/stats', requireVerifiedUser({ bypassCache: true }), (req: AdminRequest, res) => {
    if (!requireAdmin(req, res)) return;
    const history = db.prepare(
      `SELECT id, reviewer_id, reviewer_name, action, subject, mode,
              count_changed, count_skipped, attestation, created_at
       FROM qc_batch_reviews ORDER BY created_at DESC LIMIT 20`
    ).all();
    return res.json({
      ok: true,
      stats: stats(),
      reviewer: {
        id: req.verifiedPrincipal!.id,
        name: req.verifiedPrincipal!.displayName ?? '',
      },
      history,
    });
  });

  /** Map question rows to the review payload (stem/choices/correct/explanation/AI note/flags). */
  function toQuestionPayload(rows: QRow[]) {
    const aiQcById = new Map<string, { status: string; note: string; reviewer: string }>();
    try {
      const aiRows = db.prepare(
        'SELECT question_id, status, note, reviewer FROM ai_qc_reviews'
      ).all() as unknown as Array<{ question_id: string; status: string; note: string; reviewer: string }>;
      for (const r of aiRows) aiQcById.set(r.question_id, r);
    } catch { /* table may not exist yet */ }
    const stemRows = db.prepare(
      'SELECT subject, question_text FROM protected_questions'
    ).all() as unknown as Array<{ subject: string; question_text: string }>;
    const stemKeyCounts = new Map<string, number>();
    for (const r of stemRows) {
      const key = `${r.subject}|${stemKeyOf(r.question_text)}`;
      stemKeyCounts.set(key, (stemKeyCounts.get(key) ?? 0) + 1);
    }
    return rows.map((row) => {
      const choices = parseChoices(row.choices_json);
      return {
        id: row.id, code: row.code, subject: row.subject,
        topic: row.topic, subtopic: row.subtopic,
        difficulty: row.difficulty, gradeLevel: row.grade_level ?? 'P6',
        stem: row.question_text, choices, correctIndex: row.correct_index,
        explanation: row.explanation, hint: row.hint,
        qcStatus: row.qc_status,
        aiQc: aiQcById.get(row.id) ?? null,
        flags: computeFlags(choices, row.correct_index, row.hint,
          `${row.subject}|${stemKeyOf(row.question_text)}`, stemKeyCounts),
      };
    });
  }

  router.get('/admin/qc/batch', requireVerifiedUser({ bypassCache: true }), (req: AdminRequest, res) => {
    if (!requireAdmin(req, res)) return;
    const q = req.query as Record<string, unknown>;
    const subject = typeof q.subject === 'string' ? q.subject.trim() : '';
    const grade = typeof q.grade === 'string' ? q.grade.trim() : '';
    const difficulty = typeof q.difficulty === 'string' ? q.difficulty.trim() : '';
    const mode = q.mode === 'sequential' ? 'sequential' : 'random';
    const aiQcFilter = typeof q.aiQc === 'string' ? q.aiQc.trim() : '';
    const AI_QC_FILTERS: Record<string, string> = {
      suspect: 'AI_QC_SUSPECT', fixed: 'AI_QC_FIXED', passed: 'AI_QC_PASSED',
    };
    if (aiQcFilter && !AI_QC_FILTERS[aiQcFilter]) {
      return fail(res, 400, 'ตัวกรอง AI QC ไม่ถูกต้อง (suspect/fixed/passed)', 'INVALID_AI_QC_FILTER');
    }
    const sizeRaw = Number(q.size ?? 20);
    const size = BATCH_SIZES.includes(sizeRaw) ? sizeRaw : 20;
    if (subject && !SUBJECTS.includes(subject)) return fail(res, 400, 'วิชาไม่ถูกต้อง', 'INVALID_SUBJECT');
    if (grade && !GRADES.includes(grade)) return fail(res, 400, 'ระดับชั้นไม่ถูกต้อง (P4/P5/P6)', 'INVALID_GRADE');
    if (!tableExists()) return res.json({ ok: true, questions: [], remaining: 0, size, mode });

    const where = ["qc_status = 'REVIEW_REQUIRED'"];
    const binds: string[] = [];
    if (subject) { where.push('subject = ?'); binds.push(subject); }
    if (grade) { where.push('grade_level = ?'); binds.push(grade); }
    if (difficulty) { where.push('difficulty = ?'); binds.push(difficulty); }
    if (aiQcFilter) {
      where.push('id IN (SELECT question_id FROM ai_qc_reviews WHERE status = ?)');
      binds.push(AI_QC_FILTERS[aiQcFilter]);
    }
    const rows = db.prepare(
      `SELECT ${COLUMNS} FROM protected_questions WHERE ${where.join(' AND ')} ORDER BY code ASC`
    ).all(...binds) as unknown as QRow[];

    const picked = stratifiedPick(rows, size, mode);
    const questions = toQuestionPayload(picked);
    return res.json({ ok: true, questions, remaining: rows.length, size, mode, subject: subject || null });
  });

  interface ReviewOutcome { changedIds: string[]; skippedIds: string[] }

  function applyReview(
    req: AdminRequest,
    action: 'approve' | 'reject',
    ids: string[],
    notes: Record<string, string>,
    subject: string | null,
    mode: string
  ): ReviewOutcome {
    const qcStatus = action === 'approve' ? 'APPROVED' : 'REJECTED';
    const active = action === 'approve' ? 1 : 0;
    const now = nowFn();
    const nowIso = new Date(now).toISOString();
    const reviewerId = req.verifiedPrincipal!.id;
    const reviewerName = req.verifiedPrincipal!.displayName ?? '';
    const changedIds: string[] = [];
    const skippedIds: string[] = [];

    const nested = (db as unknown as { isTransaction?: boolean }).isTransaction === true;
    if (!nested) db.exec('BEGIN IMMEDIATE');
    try {
      const select = db.prepare(
        `SELECT id, code, qc_status, qc_notes_json FROM protected_questions WHERE id = ?`
      );
      const update = db.prepare(
        `UPDATE protected_questions SET qc_status = ?, active = ?, qc_notes_json = ?, updated_at = ?
         WHERE id = ? AND qc_status = 'REVIEW_REQUIRED'`
      );
      for (const id of ids) {
        const row = select.get(id) as unknown as
          | { id: string; code: string; qc_status: string; qc_notes_json: string }
          | undefined;
        if (!row || row.qc_status !== 'REVIEW_REQUIRED') { skippedIds.push(id); continue; }
        let qcNotes: string[] = [];
        try {
          const parsed = JSON.parse(row.qc_notes_json || '[]') as unknown;
          if (Array.isArray(parsed)) qcNotes = parsed.map(String);
        } catch { qcNotes = []; }
        const note = typeof notes[id] === 'string' ? notes[id].trim().slice(0, 500) : '';
        qcNotes.unshift(
          `[${nowIso.slice(0, 10)}] Human QC ${action} by ${reviewerName || reviewerId}` +
          (note ? ` — ${note}` : '')
        );
        const result = update.run(qcStatus, active, JSON.stringify(qcNotes.slice(0, 20)), nowIso, id);
        if (Number(result.changes) > 0) changedIds.push(id);
        else skippedIds.push(id);
      }
      db.prepare(
        `INSERT INTO qc_batch_reviews
         (id, reviewer_id, reviewer_name, action, subject, mode, count_changed, count_skipped, ids_json, attestation, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(
        crypto.randomUUID(), reviewerId, reviewerName, action, subject, mode,
        changedIds.length, skippedIds.length, JSON.stringify(changedIds), now
      );
      if (!nested) db.exec('COMMIT');
    } catch (err) {
      if (!nested) { try { db.exec('ROLLBACK'); } catch { /* ignore */ } }
      throw err;
    }

    logAudit({
      actorUserId: reviewerId,
      actorRole: req.verifiedPrincipal!.role ?? null,
      eventType: 'ADMIN_QC_BATCH_REVIEWED',
      targetId: subject,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail:
        `Human QC ${action} (${mode}) by ${reviewerName || reviewerId} at ${nowIso}: ` +
        `changed=${changedIds.length} skipped=${skippedIds.length} ids=${changedIds.join(',')}`,
    });
    return { changedIds, skippedIds };
  }

  function readAttestation(req: AdminRequest, res: Parameters<RequestHandler>[1]): Record<string, unknown> | null {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.attestation !== true) {
      fail(res, 400, 'กรุณาติ๊กยืนยันว่าตรวจทานข้อสอบชุดนี้ด้วยตนเองก่อนบันทึกผล', 'ATTESTATION_REQUIRED');
      return null;
    }
    return body;
  }

  /**
   * Guided sample: exactly 10 questions per subject (60 total) to review
   * first. The assignment is persisted, so reloading returns the same
   * pending questions; rejected sample questions are topped up with fresh
   * ones until 10 per subject are approved. AI_QC_SUSPECT is excluded.
   */
  router.get('/admin/qc/guided-sample', requireVerifiedUser({ bypassCache: true }), (req: AdminRequest, res) => {
    if (!requireAdmin(req, res)) return;
    if (!tableExists()) {
      return res.json({ ok: true, questions: [], progress: stats().bySubject, samplePerSubject: MIN_SAMPLE_FOR_REST });
    }
    const prefixed = COLUMNS.split(', ').map((c) => `q.${c}`).join(', ');
    for (const subject of SUBJECTS) {
      const assigned = db.prepare(
        `SELECT q.qc_status AS qc_status, COUNT(*) AS n
         FROM qc_guided_sample g JOIN protected_questions q ON q.id = g.question_id
         WHERE g.subject = ? GROUP BY q.qc_status`
      ).all(subject) as unknown as Array<{ qc_status: string; n: number }>;
      let approved = 0;
      let pending = 0;
      for (const r of assigned) {
        if (r.qc_status === 'APPROVED' || r.qc_status === 'PUBLISHED') approved += r.n;
        else if (r.qc_status === 'REVIEW_REQUIRED') pending += r.n;
      }
      const need = MIN_SAMPLE_FOR_REST - approved - pending;
      if (need <= 0) continue;
      const candidates = db.prepare(
        `SELECT ${prefixed}, a.status AS ai_status
         FROM protected_questions q
         LEFT JOIN ai_qc_reviews a ON a.question_id = q.id
         WHERE q.subject = ? AND q.qc_status = 'REVIEW_REQUIRED'
           AND (a.status IS NULL OR a.status != 'AI_QC_SUSPECT')
           AND q.id NOT IN (SELECT question_id FROM qc_guided_sample)
         ORDER BY q.code ASC`
      ).all(subject) as unknown as Array<QRow & { ai_status: string | null }>;
      const picked = pickGuidedSample(
        candidates.map((r) => ({ ...r, aiStatus: r.ai_status })), need
      );
      const insert = db.prepare(
        `INSERT OR IGNORE INTO qc_guided_sample (question_id, subject, assigned_by, assigned_at)
         VALUES (?, ?, ?, ?)`
      );
      for (const q of picked) {
        insert.run(q.id, subject, req.verifiedPrincipal!.id, nowFn());
      }
    }
    const pendingRows = (db.prepare(
      `SELECT ${prefixed}
       FROM qc_guided_sample g JOIN protected_questions q ON q.id = g.question_id
       WHERE q.qc_status = 'REVIEW_REQUIRED'
       ORDER BY q.code ASC`
    ).all() as unknown as QRow[])
      .sort((a, b) => SUBJECTS.indexOf(a.subject) - SUBJECTS.indexOf(b.subject));
    return res.json({
      ok: true,
      questions: toQuestionPayload(pendingRows),
      progress: stats().bySubject,
      samplePerSubject: MIN_SAMPLE_FOR_REST,
      totalSample: MIN_SAMPLE_FOR_REST * SUBJECTS.length,
      reviewer: {
        id: req.verifiedPrincipal!.id,
        name: req.verifiedPrincipal!.displayName ?? '',
      },
    });
  });

  router.post('/admin/qc/batch-review', requireVerifiedUser({ bypassCache: true }), (req: AdminRequest, res) => {
    if (!requireAdmin(req, res)) return;
    const body = readAttestation(req, res);
    if (!body) return;
    const action = body.action;
    if (action !== 'approve' && action !== 'reject') {
      return fail(res, 400, 'action ต้องเป็น approve หรือ reject', 'INVALID_ACTION');
    }
    const rawIds = Array.isArray(body.ids) ? body.ids : [];
    const ids = [...new Set(rawIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && x.length <= 128))];
    if (!ids.length) return fail(res, 400, 'กรุณาเลือกข้อสอบอย่างน้อย 1 ข้อ', 'NO_QUESTIONS_SELECTED');
    if (ids.length > MAX_BATCH_IDS) return fail(res, 400, `เลือกได้สูงสุด ${MAX_BATCH_IDS} ข้อต่อครั้ง`, 'BATCH_TOO_LARGE');
    const notes = (body.notes && typeof body.notes === 'object' && !Array.isArray(body.notes))
      ? (body.notes as Record<string, string>) : {};
    const subject = typeof body.subject === 'string' && SUBJECTS.includes(body.subject) ? body.subject : null;
    if (!tableExists()) return fail(res, 404, 'ไม่พบคลังข้อสอบ', 'QUESTION_NOT_FOUND');
    const mode = body.mode === 'guided_sample' ? 'guided_sample' : 'batch';
    const outcome = applyReview(req, action, ids, notes, subject, mode);
    return res.json({
      ok: true, action,
      changed: outcome.changedIds.length, skipped: outcome.skippedIds.length,
      changedIds: outcome.changedIds, skippedIds: outcome.skippedIds,
      stats: stats(),
    });
  });

  router.post('/admin/qc/approve-rest', requireVerifiedUser({ bypassCache: true }), (req: AdminRequest, res) => {
    if (!requireAdmin(req, res)) return;
    const body = readAttestation(req, res);
    if (!body) return;
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    if (!SUBJECTS.includes(subject)) return fail(res, 400, 'กรุณาเลือกวิชาก่อนอนุมัติส่วนที่เหลือ', 'INVALID_SUBJECT');
    if (body.confirm !== true) {
      return fail(res, 400, 'กรุณายืนยันการอนุมัติส่วนที่เหลือของวิชานี้อย่างชัดเจน', 'CONFIRM_REQUIRED');
    }
    const sampleIds = [...new Set(
      (Array.isArray(body.sampleIds) ? body.sampleIds : [])
        .filter((x): x is string => typeof x === 'string' && x.length <= 128)
    )];
    if (!tableExists()) return fail(res, 404, 'ไม่พบคลังข้อสอบ', 'QUESTION_NOT_FOUND');
    // Proof the human reviewed a sample of this subject, either the guided
    // sample persisted server-side (>=10 approved) or sample ids supplied
    // by the client that are genuinely APPROVED in this subject.
    const guidedRow = db.prepare(
      `SELECT COUNT(*) AS n FROM qc_guided_sample g
       JOIN protected_questions q ON q.id = g.question_id
       WHERE g.subject = ? AND q.qc_status IN ('APPROVED', 'PUBLISHED')`
    ).get(subject) as unknown as { n: number };
    let suppliedReviewed = 0;
    if (sampleIds.length) {
      const placeholders = sampleIds.map(() => '?').join(',');
      const sampleRows = db.prepare(
        `SELECT id, subject, qc_status FROM protected_questions WHERE id IN (${placeholders})`
      ).all(...sampleIds) as unknown as Array<{ id: string; subject: string; qc_status: string }>;
      suppliedReviewed = sampleRows.filter(
        (r) => r.subject === subject && (r.qc_status === 'APPROVED' || r.qc_status === 'PUBLISHED')
      ).length;
    }
    const sampleReviewed = Math.max(guidedRow.n, suppliedReviewed);
    if (sampleReviewed < MIN_SAMPLE_FOR_REST) {
      if (sampleIds.length > 0 && sampleIds.length < MIN_SAMPLE_FOR_REST) {
        return fail(res, 400, `ต้องตรวจตัวอย่างอย่างน้อย ${MIN_SAMPLE_FOR_REST} ข้อก่อนอนุมัติส่วนที่เหลือ`, 'SAMPLE_TOO_SMALL');
      }
      return fail(res, 409,
        'ตัวอย่างที่ตรวจแล้วยังไม่ครบ กรุณาตรวจและอนุมัติชุดตัวอย่างของวิชานี้ก่อน',
        'SAMPLE_NOT_REVIEWED');
    }
    // AI_QC_SUSPECT questions are NEVER bulk-approved: they stay
    // REVIEW_REQUIRED for an individual human decision.
    const suspectRow = db.prepare(
      `SELECT COUNT(*) AS n FROM protected_questions q
       JOIN ai_qc_reviews a ON a.question_id = q.id
       WHERE q.subject = ? AND q.qc_status = 'REVIEW_REQUIRED' AND a.status = 'AI_QC_SUSPECT'`
    ).get(subject) as unknown as { n: number };
    const rest = db.prepare(
      `SELECT id FROM protected_questions
       WHERE subject = ? AND qc_status = 'REVIEW_REQUIRED'
         AND id NOT IN (SELECT question_id FROM ai_qc_reviews WHERE status = 'AI_QC_SUSPECT')
       ORDER BY code ASC`
    ).all(subject) as unknown as Array<{ id: string }>;
    const outcome = applyReview(req, 'approve', rest.map((r) => r.id), {}, subject, 'approve_rest');
    return res.json({
      ok: true, action: 'approve', subject,
      sampleReviewed,
      suspectExcluded: suspectRow.n,
      changed: outcome.changedIds.length, skipped: outcome.skippedIds.length,
      stats: stats(),
    });
  });

  router.get('/admin/qc/export.csv', requireVerifiedUser({ bypassCache: true }), (req: AdminRequest, res) => {
    if (!requireAdmin(req, res)) return;
    const s = stats();
    const esc = (v: string | number): string => {
      const text = String(v);
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines: string[] = ['section,key,total,remaining_review_required,approved,rejected'];
    lines.push(['overall', 'all', s.total, s.remaining, s.approved, s.rejected].map(esc).join(','));
    for (const [subject, v] of Object.entries(s.bySubject)) {
      lines.push(['subject', subject, v.total, v.remaining, v.approved, v.rejected].map(esc).join(','));
    }
    for (const [grade, n] of Object.entries(s.byGrade)) {
      lines.push(['remaining_by_grade', grade, '', n, '', ''].map(esc).join(','));
    }
    for (const [difficulty, n] of Object.entries(s.byDifficulty)) {
      lines.push(['remaining_by_difficulty', difficulty, '', n, '', ''].map(esc).join(','));
    }
    for (const [status, n] of Object.entries(s.byStatus)) {
      lines.push(['by_status', status, n, '', '', ''].map(esc).join(','));
    }
    lines.push('');
    lines.push('reviewed_at,reviewer_id,reviewer_name,action,subject,mode,count_changed,count_skipped');
    const history = db.prepare(
      `SELECT reviewer_id, reviewer_name, action, subject, mode, count_changed, count_skipped, created_at
       FROM qc_batch_reviews ORDER BY created_at ASC`
    ).all() as unknown as Array<Record<string, string | number | null>>;
    for (const h of history) {
      lines.push([
        new Date(Number(h.created_at)).toISOString(), h.reviewer_id ?? '', h.reviewer_name ?? '',
        h.action ?? '', h.subject ?? '', h.mode ?? '', h.count_changed ?? 0, h.count_skipped ?? 0,
      ].map((v) => esc(v as string | number)).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="qc-progress.csv"');
    return res.send(`\uFEFF${lines.join('\n')}\n`);
  });
}
