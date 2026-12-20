import React, { useState } from 'react';
import {
  Sparkles,
  CheckCircle2,
  XCircle,
  Layers,
  CloudUpload,
  CheckCheck,
} from 'lucide-react';
import {
  AppDatabase,
  DIFFICULTY_ORDER,
  Difficulty,
  MAX_QUESTION_BANK_CAPACITY,
  Question,
  SUBJECTS,
  SUBJECT_MAP,
  SubjectKey,
} from '../types/exam';
import { EXPANSION_TEMPLATES, generateValidatedQuestionBatch } from '../lib/expansionEngine';
import { QuestionIllustration } from './QuestionIllustration';

interface QuestionExpansionPanelProps {
  db: AppDatabase;
  canSyncCloud: boolean;
  onQueueGeneratedBatch: (batch: Question[]) => void;
  onApprovePending: (questionId: string) => void;
  onRejectPending: (questionId: string) => void;
  onApproveAllPending: () => void;
  onIncrementalSheetsSync?: () => Promise<void>;
}

export const QuestionExpansionPanel: React.FC<QuestionExpansionPanelProps> = ({
  db,
  canSyncCloud,
  onQueueGeneratedBatch,
  onApprovePending,
  onRejectPending,
  onApproveAllPending,
  onIncrementalSheetsSync,
}) => {
  const [subject, setSubject] = useState<SubjectKey | 'all'>('all');
  const [difficulty, setDifficulty] = useState<Difficulty | 'all'>('all');
  const [batchSize, setBatchSize] = useState<number>(12);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const pending = db.expansion.pendingQuestions;
  const totalCount = db.questions.length + pending.length;
  const capacityPct = Math.min(100, (totalCount / MAX_QUESTION_BANK_CAPACITY) * 100);
  const syncedSet = new Set(db.expansion.syncedQuestionIds);
  const unsyncedApprovedCount = db.questions.filter(
    (q) => (q.reviewStatus ?? 'approved') === 'approved' && !syncedSet.has(q.id)
  ).length;

  const handleGenerate = () => {
    const res = generateValidatedQuestionBatch({
      existingQuestions: db.questions,
      pendingQuestions: pending,
      subject,
      difficulty,
      batchSize,
      seedOffset: db.questions.length + db.expansion.totalGeneratedCount + pending.length,
    });
    if (res.generated.length > 0) {
      onQueueGeneratedBatch(res.generated);
    }
    setNotice(
      res.capacityReached
        ? `ถึงขีดจำกัดสูงสุด ${MAX_QUESTION_BANK_CAPACITY.toLocaleString()} ข้อแล้ว`
        : `สร้างชุดข้อสอบ SVG สำเร็จ ${res.generated.length} ข้อ (ป้องกันซ้ำ ${res.skippedDuplicates} ข้อ) — ส่งเข้าคิวตรวจสอบ (Review Queue) แล้ว`
    );
  };

  const handleSyncDelta = async () => {
    if (!onIncrementalSheetsSync) return;
    setIsSyncing(true);
    try {
      await onIncrementalSheetsSync();
      setNotice('ซิงก์ข้อสอบใหม่แบบ Incremental (Batch 500 แถว) ลง Google Sheets สำเร็จ');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'ไม่สามารถซิงก์แบบ Incremental ได้');
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#0F4C81]" />
            <h2 className="text-base font-semibold text-slate-900">
              Question Bank Expansion Engine (รองรับสูงสุด {MAX_QUESTION_BANK_CAPACITY.toLocaleString()} ข้อ)
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-600">
            สร้างข้อสอบเพิ่มเป็นชุด (Batch) จากเทมเพลต SVG มาตรฐาน {EXPANSION_TEMPLATES.length} แบบ พร้อมระบบกันซ้ำอัตโนมัติ คิวตรวจสอบก่อนเปิดใช้งาน และซิงก์แบบ Incremental ลง Google Sheets
          </p>
        </div>

        <div className="text-right font-mono text-xs text-slate-600 tabular-nums">
          <div className="font-semibold text-slate-900">
            {totalCount.toLocaleString()} / {MAX_QUESTION_BANK_CAPACITY.toLocaleString()} ข้อ
          </div>
          <div>คิวรอตรวจ {pending.length} ข้อ</div>
        </div>
      </div>

      {/* Capacity bar */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div className="h-full bg-[#0F4C81]" style={{ width: `${Math.max(1.5, capacityPct)}%` }} />
      </div>

      {/* Batch Controls */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <select
          value={subject}
          onChange={(e) => setSubject(e.target.value as SubjectKey | 'all')}
          aria-label="เลือกวิชาสำหรับสร้างชุดข้อสอบ"
          className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs"
        >
          <option value="all">กระจายครบ 6 วิชา</option>
          {SUBJECTS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.nameTh}
            </option>
          ))}
        </select>

        <select
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value as Difficulty | 'all')}
          aria-label="เลือกระดับความยาก"
          className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs"
        >
          <option value="all">กระจาย 5 ระดับความยาก</option>
          {DIFFICULTY_ORDER.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        <select
          value={batchSize}
          onChange={(e) => setBatchSize(Number(e.target.value))}
          aria-label="จำนวนข้อต่อชุด"
          className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs"
        >
          {[6, 12, 24, 50, 100].map((n) => (
            <option key={n} value={n}>
              สร้างชุดละ {n} ข้อ
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={handleGenerate}
          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
        >
          <Sparkles className="h-3.5 w-3.5" />
          สร้างเข้าคิว Review
        </button>
      </div>

      {/* Incremental Sync Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs">
        <span className="text-slate-600">
          ข้อสอบที่อนุมัติแล้วและรอซิงก์แบบ Incremental:{' '}
          <strong className="font-mono text-slate-900">{unsyncedApprovedCount} ข้อ</strong>
        </span>
        {onIncrementalSheetsSync && (
          <button
            type="button"
            disabled={!canSyncCloud || isSyncing || unsyncedApprovedCount === 0}
            onClick={handleSyncDelta}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1 font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-45"
          >
            <CloudUpload className="h-3.5 w-3.5 text-[#0F4C81]" />
            {isSyncing ? 'กำลังซิงก์...' : 'ซิงก์เฉพาะข้อใหม่ลง Sheets'}
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-900">
          {notice}
        </div>
      )}

      {/* Review Workflow Queue */}
      {pending.length > 0 && (
        <div className="border-t border-slate-100 pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              คิวตรวจสอบคุณภาพก่อนเข้าคลัง (Review Workflow: {pending.length} ข้อ)
            </h3>
            <button
              type="button"
              onClick={onApproveAllPending}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              อนุมัติทั้งหมด ({pending.length} ข้อ)
            </button>
          </div>

          <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
            {pending.slice(0, 10).map((q) => (
              <div key={q.id} className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-slate-600">
                    <span className="font-mono font-semibold text-slate-900">{q.code}</span>
                    <span>·</span>
                    <span>{SUBJECT_MAP[q.subject].nameTh}</span>
                    <span>·</span>
                    <span className="font-mono">{q.difficulty}</span>
                    <span>·</span>
                    <span className="text-slate-500">{q.sourceTag}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onApprovePending(q.id)}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      อนุมัติ
                    </button>
                    <button
                      type="button"
                      onClick={() => onRejectPending(q.id)}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded border border-red-200 bg-white px-2.5 py-1 font-medium text-red-700 hover:bg-red-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      ปฏิเสธ
                    </button>
                  </div>
                </div>
                <p className="font-medium text-slate-900">{q.question}</p>
                {q.illustration_type !== 'none' && q.illustration_data && (
                  <QuestionIllustration type={q.illustration_type} data={q.illustration_data} compact />
                )}
                <div className="text-emerald-800">
                  <strong>เฉลย:</strong>{' '}
                  {typeof q.correctIndex === 'number' ? q.choices[q.correctIndex] : '-'} —{' '}
                  {q.explanation ?? ''}
                </div>
              </div>
            ))}
            {pending.length > 10 && (
              <div className="text-center text-xs text-slate-500">
                แสดง 10 ข้อแรกจากทั้งหมด {pending.length} ข้อในคิวตรวจสอบ
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
