import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DIFFICULTY_LABELS,
  DIFFICULTY_ORDER,
  Difficulty,
  SUBJECTS,
  SubjectKey,
} from '../types/exam';
import {
  ImportQuestionDraft,
  downloadQuestionCsvTemplate,
  parsePlainExamText,
  parseSpreadsheetOrJsonQuestions,
} from '../lib/questionCsvParser';
import {
  bulkImportAdminQuestions,
  extractAdminQuestionsFromMedia,
} from '../lib/secureExamClient';

interface QuestionImportModalProps {
  open: boolean;
  initialMode?: 'spreadsheet' | 'media';
  onClose: () => void;
  onImported: (importedCount: number) => void;
}

const CHOICE_LABELS = ['ก', 'ข', 'ค', 'ง'] as const;
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์จากเครื่องได้'));
    reader.readAsDataURL(file);
  });
}

export const QuestionImportModal: React.FC<QuestionImportModalProps> = ({
  open,
  initialMode = 'spreadsheet',
  onClose,
  onImported,
}) => {
  const [mode, setMode] = useState<'spreadsheet' | 'media'>(initialMode);
  const [defaultSubject, setDefaultSubject] = useState<SubjectKey | 'auto'>('auto');
  const [defaultDifficulty, setDefaultDifficulty] = useState<Difficulty | 'auto'>('auto');

  useEffect(() => {
    if (open) {
      setMode(initialMode);
    }
  }, [open, initialMode]);
  const [sourceTag, setSourceTag] = useState('ONET-P6-IMPORT');
  const [defaultQcStatus, setDefaultQcStatus] = useState<'REVIEW_REQUIRED' | 'APPROVED'>(
    'REVIEW_REQUIRED'
  );

  // Spreadsheet / paste inputs
  const [pasteText, setPasteText] = useState('');
  const [plainExamPaste, setPlainExamPaste] = useState('');
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaFileInputRef = useRef<HTMLInputElement | null>(null);

  // Draft preview state
  const [drafts, setDrafts] = useState<ImportQuestionDraft[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!open) return null;

  const fallbackSubject: SubjectKey = defaultSubject === 'auto' ? 'math' : defaultSubject;
  const fallbackDifficulty: Difficulty =
    defaultDifficulty === 'auto' ? 'NORMAL' : defaultDifficulty;

  const handleSpreadsheetFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const content = await file.text();
      const parsed = parseSpreadsheetOrJsonQuestions(content, {
        defaultSubject: fallbackSubject,
        defaultDifficulty: fallbackDifficulty,
        sourceTag: sourceTag.trim() || file.name,
      });
      if (parsed.length === 0) {
        setErrorMsg('ไม่พบแถวข้อสอบในไฟล์ กรุณาตรวจสอบหัวตารางตามไฟล์ตัวอย่าง CSV');
        return;
      }
      setDrafts(parsed);
      setSuccessMsg(`อ่านไฟล์ "${file.name}" สำเร็จ พบ ${parsed.length} ข้อ — กรุณาตรวจสอบก่อนกดบันทึกเข้าคลัง`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ได้');
    }
  };

  const handleParsePastedSpreadsheet = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const parsed = parseSpreadsheetOrJsonQuestions(pasteText, {
      defaultSubject: fallbackSubject,
      defaultDifficulty: fallbackDifficulty,
      sourceTag: sourceTag.trim() || 'SHEETS_PASTE',
    });
    if (parsed.length === 0) {
      setErrorMsg('ไม่พบแถวข้อมูลที่รองรับ (รองรับ CSV, ตารางที่คัดลอกจาก Excel/Google Sheets หรือ JSON)');
      return;
    }
    setDrafts(parsed);
    setSuccessMsg(`แยกข้อมูลจากตารางสำเร็จ ${parsed.length} ข้อ — ตรวจสอบและแก้ไขได้ก่อนบันทึก`);
  };

  const handleMediaFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setErrorMsg('รองรับเฉพาะไฟล์ PDF, PNG, JPG/JPEG และ WebP เท่านั้น');
      return;
    }
    if (file.size > MAX_MEDIA_BYTES) {
      setErrorMsg('ไฟล์มีขนาดเกิน 10 MB กรุณาแยกหน้าหรือลดขนาดไฟล์ก่อนอัปโหลด');
      return;
    }

    setExtracting(true);
    try {
      const base64Data = await readFileAsBase64(file);
      const res = await extractAdminQuestionsFromMedia({
        fileName: file.name,
        mimeType: file.type,
        base64Data,
        defaultSubject,
        defaultDifficulty,
        sourceTag: sourceTag.trim() || file.name,
      });
      if (!res.drafts || res.drafts.length === 0) {
        setErrorMsg('ไม่พบข้อสอบปรนัย 4 ตัวเลือกในไฟล์นี้ ลองใช้ภาพที่คมชัดขึ้นหรือวางข้อความด้านล่าง');
        return;
      }
      const nextDrafts: ImportQuestionDraft[] = res.drafts.map((d, idx) => ({
        localId: `media-${Date.now()}-${idx}`,
        selected: true,
        subject: d.subject,
        topic: d.topic,
        subtopic: d.subtopic,
        difficulty: d.difficulty,
        question: d.question,
        choices: d.choices,
        correctIndex: d.correctIndex,
        explanation: d.explanation,
        hint: d.hint,
        sourceTag: d.sourceTag,
        confidenceNote: d.confidenceNote,
      }));
      setDrafts(nextDrafts);
      setSuccessMsg(
        `ถอดข้อสอบจาก "${file.name}" สำเร็จ ${nextDrafts.length} ข้อ กรุณาตรวจทานเฉลยก่อนกดนำเข้าคลัง`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถถอดข้อสอบจากไฟล์ได้ กรุณาลองใหม่อีกครั้ง'
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleParsePlainExamText = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const parsed = parsePlainExamText(plainExamPaste, {
      defaultSubject: fallbackSubject,
      defaultDifficulty: fallbackDifficulty,
      sourceTag: sourceTag.trim() || 'PDF_TEXT_PASTE',
    });
    if (parsed.length === 0) {
      setErrorMsg(
        'ไม่พบรูปแบบข้อสอบที่รองรับ (ตัวอย่าง: 1. โจทย์... แล้วขึ้นบรรทัดใหม่ด้วย ก. ข. ค. ง. และ เฉลย: ก)'
      );
      return;
    }
    setDrafts(parsed);
    setSuccessMsg(`ถอดข้อสอบจากข้อความที่วางสำเร็จ ${parsed.length} ข้อ`);
  };

  const updateDraft = (localId: string, patch: Partial<ImportQuestionDraft>) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.localId !== localId) return d;
        const merged = { ...d, ...patch };
        let validationError: string | undefined;
        if (!merged.question.trim() || merged.question.trim().length < 4) {
          validationError = 'โจทย์ว่างหรือสั้นเกินไป';
        } else if (merged.choices.some((c) => !c.trim())) {
          validationError = 'ตัวเลือก ก–ง ไม่ครบ 4 ข้อ';
        }
        return { ...merged, validationError };
      })
    );
  };

  const removeDraft = (localId: string) => {
    setDrafts((prev) => prev.filter((d) => d.localId !== localId));
  };

  const selectedValidDrafts = drafts.filter((d) => d.selected && !d.validationError);

  const handleCommitImport = async () => {
    if (selectedValidDrafts.length === 0) {
      setErrorMsg('กรุณาเลือกข้อสอบที่ข้อมูลสมบูรณ์อย่างน้อย 1 ข้อ');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await bulkImportAdminQuestions({
        sourceTag: sourceTag.trim() || 'BULK_IMPORT',
        defaultQcStatus,
        questions: selectedValidDrafts.map((d) => ({
          subject: d.subject,
          topic: d.topic,
          subtopic: d.subtopic,
          difficulty: d.difficulty,
          question: d.question,
          choices: d.choices,
          correctIndex: d.correctIndex,
          explanation: d.explanation,
          hint: d.hint,
          sourceTag: d.sourceTag,
        })),
      });
      if (res.importedCount > 0) {
        onImported(res.importedCount);
        setDrafts([]);
        setPasteText('');
        setPlainExamPaste('');
        setSuccessMsg(
          `นำเข้าข้อสอบเข้าคลังสำเร็จ ${res.importedCount} ข้อ${
            res.skippedCount > 0 ? ` (ข้าม ${res.skippedCount} ข้อ)` : ''
          }`
        );
      } else {
        setErrorMsg(
          res.errors?.[0]?.message || 'ไม่สามารถนำเข้าข้อสอบได้ กรุณาตรวจสอบข้อมูลอีกครั้ง'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดระหว่างบันทึกข้อสอบ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-4">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 sm:text-lg">
              นำเข้าข้อสอบจริงเข้าคลัง (Bulk Import & PDF/Image Digitizer)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              รองรับทั้งการนำเข้าทีละหลายสิบข้อจาก Excel/CSV/Google Sheets และอัปโหลดไฟล์ PDF/รูปภาพแนวข้อสอบเพื่อถอดโจทย์อัตโนมัติ
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Mode Switcher */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setMode('spreadsheet');
                setErrorMsg(null);
              }}
              className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition ${
                mode === 'spreadsheet'
                  ? 'border-[#0F4C81] bg-sky-50/70 ring-1 ring-[#0F4C81]'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-900 sm:text-sm">
                  1. นำเข้าจาก Excel / CSV / Google Sheets
                </div>
                <div className="text-[11px] text-slate-600">
                  นำเข้าได้ทีละสูงสุด 300 ข้อ พร้อมไฟล์ตัวอย่าง CSV และวางจากตารางได้ทันที
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('media');
                setErrorMsg(null);
              }}
              className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition ${
                mode === 'media'
                  ? 'border-[#0F4C81] bg-sky-50/70 ring-1 ring-[#0F4C81]'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-900 sm:text-sm">
                  2. นำเข้าจากไฟล์ PDF / รูปภาพข้อสอบ
                </div>
                <div className="text-[11px] text-slate-600">
                  อัปโหลดชีทข้อสอบ (PDF/PNG/JPG) ให้ระบบถอดโจทย์–ช้อยส์–เฉลย แล้วรอตรวจอนุมัติ
                </div>
              </div>
            </button>
          </div>

          {/* Shared Batch Defaults */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 sm:grid-cols-4">
            <label className="block text-xs">
              <span className="font-medium text-slate-700">วิชาเริ่มต้น</span>
              <select
                value={defaultSubject}
                onChange={(e) => setDefaultSubject(e.target.value as SubjectKey | 'auto')}
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
              >
                <option value="auto">ให้ระบบตรวจจับอัตโนมัติ</option>
                {SUBJECTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.nameTh}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="font-medium text-slate-700">ระดับความยากเริ่มต้น</span>
              <select
                value={defaultDifficulty}
                onChange={(e) => setDefaultDifficulty(e.target.value as Difficulty | 'auto')}
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
              >
                <option value="auto">ให้ระบบประเมินอัตโนมัติ</option>
                {DIFFICULTY_ORDER.map((d) => (
                  <option key={d} value={d}>
                    {DIFFICULTY_LABELS[d]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="font-medium text-slate-700">ป้ายแหล่งที่มา / หมวดสนามสอบ</span>
              <input
                type="text"
                value={sourceTag}
                onChange={(e) => setSourceTag(e.target.value)}
                placeholder="เช่น TRACK_PRETEST, TRACK_GIFTED"
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {(
                  [
                    { tag: 'TRACK_PRETEST', label: 'Pre-Test' },
                    { tag: 'TRACK_GENERAL', label: 'รอบทั่วไป' },
                    { tag: 'TRACK_GIFTED', label: 'Gifted' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.tag}
                    type="button"
                    onClick={() => setSourceTag(preset.tag)}
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                      sourceTag === preset.tag
                        ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </label>

            <label className="block text-xs">
              <span className="font-medium text-slate-700">สถานะหลังนำเข้า</span>
              <select
                value={defaultQcStatus}
                onChange={(e) =>
                  setDefaultQcStatus(e.target.value as 'REVIEW_REQUIRED' | 'APPROVED')
                }
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
              >
                <option value="REVIEW_REQUIRED">รอตรวจทาน (REVIEW_REQUIRED)</option>
                <option value="APPROVED">อนุมัติใช้สอบทันที (APPROVED)</option>
              </select>
            </label>
          </div>

          {/* Alerts */}
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* TAB 1: SPREADSHEET / CSV / SHEETS */}
          {mode === 'spreadsheet' && (
            <div className="space-y-4 rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    อัปโหลดไฟล์ CSV / JSON หรือคัดลอกจาก Google Sheets / Excel มาวางด้านล่าง
                  </div>
                  <div className="text-[11px] text-slate-500">
                    หัวตารางรองรับทั้งภาษาอังกฤษ (<span className="font-mono">subject, topic, question, choice_a..d, correct_answer, explanation</span>) และภาษาไทย (วิชา, โจทย์, ก–ง, เฉลย)
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={downloadQuestionCsvTemplate}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    ดาวน์โหลดไฟล์ตัวอย่าง CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => csvFileInputRef.current?.click()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    เลือกไฟล์ .CSV / .JSON
                  </button>
                  <input
                    ref={csvFileInputRef}
                    type="file"
                    accept=".csv,.tsv,.txt,.json,text/csv,application/json"
                    onChange={(e) => void handleSpreadsheetFileChange(e)}
                    className="hidden"
                  />
                </div>
              </div>

              <div>
                <textarea
                  rows={5}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="หรือคัดลอกตารางจาก Google Sheets / Excel (Ctrl+C) แล้ววางที่นี่ (Ctrl+V) ได้เลย..."
                  className="w-full rounded-lg border border-slate-200 p-2.5 font-mono text-xs text-slate-800 focus:border-[#0F4C81] focus:outline-none"
                />
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    disabled={!pasteText.trim()}
                    onClick={handleParsePastedSpreadsheet}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    ตรวจสอบข้อมูลที่วาง
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PDF / IMAGE EXAM DIGITIZER */}
          {mode === 'media' && (
            <div className="space-y-4">
              <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/60 p-6 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-indigo-100 text-indigo-700">
                  {extracting ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : (
                    <FileUp className="h-6 w-6" />
                  )}
                </div>
                <h3 className="mt-3 text-sm font-bold text-slate-900">
                  {extracting
                    ? 'กำลังถอดโจทย์ ตัวเลือก และเฉลยจากไฟล์... (อาจใช้เวลา 10–30 วินาที)'
                    : 'อัปโหลดไฟล์ PDF หรือรูปภาพข้อสอบ (PNG, JPG, WebP)'}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  ขนาดไฟล์สูงสุด 10 MB · แนะนำภาพชัดเจนหรือไฟล์ PDF ข้อสอบ O-NET / แนวข้อสอบ ป.6 เข้า ม.1
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={extracting}
                    onClick={() => mediaFileInputRef.current?.click()}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
                  >
                    <ImageIcon className="h-4 w-4" />
                    {extracting ? 'กำลังประมวลผล...' : 'เลือกไฟล์ PDF / รูปภาพเพื่อถอดข้อสอบ'}
                  </button>
                  <input
                    ref={mediaFileInputRef}
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleMediaFileChange(e)}
                    className="hidden"
                  />
                </div>
              </div>

              {/* Offline / No-API Text Fallback */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <FileText className="h-4 w-4 text-slate-500" />
                  ทางเลือกเสริม: วางข้อความข้อสอบที่คัดลอกจาก PDF / Word (แปลงทันทีโดยไม่ต้องใช้ API)
                </div>
                <textarea
                  rows={4}
                  value={plainExamPaste}
                  onChange={(e) => setPlainExamPaste(e.target.value)}
                  placeholder={`1. จำนวนเฉพาะที่อยู่ระหว่าง 10 ถึง 20 มีกี่จำนวน\nก. 3 จำนวน\nข. 4 จำนวน\nค. 5 จำนวน\nง. 6 จำนวน\nเฉลย: ข\nคำอธิบาย: ได้แก่ 11, 13, 17, 19 รวม 4 จำนวน`}
                  className="w-full rounded-lg border border-slate-200 p-2.5 text-xs text-slate-800 focus:border-[#0F4C81] focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!plainExamPaste.trim()}
                    onClick={handleParsePlainExamText}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
                  >
                    แยกข้อสอบจากข้อความ
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* PREVIEW & EDITABLE DRAFT LIST */}
          {drafts.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-slate-900">
                  รายการตรวจสอบก่อนนำเข้า ({selectedValidDrafts.length} / {drafts.length} ข้อที่พร้อมบันทึก)
                </div>
                <button
                  type="button"
                  onClick={() => setDrafts([])}
                  className="text-xs font-medium text-slate-500 hover:text-red-600"
                >
                  ล้างรายการทั้งหมด
                </button>
              </div>

              <div className="space-y-3">
                {drafts.map((d, idx) => (
                  <div
                    key={d.localId}
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      d.validationError
                        ? 'border-red-200 bg-red-50/40'
                        : d.selected
                          ? 'border-slate-200 bg-white'
                          : 'border-slate-200 bg-slate-50 opacity-60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800">
                        <input
                          type="checkbox"
                          checked={d.selected}
                          onChange={(e) => updateDraft(d.localId, { selected: e.target.checked })}
                          className="h-4 w-4 rounded border-slate-300 text-[#0F4C81]"
                        />
                        ข้อที่ {idx + 1}
                        {d.validationError && (
                          <span className="rounded bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                            {d.validationError}
                          </span>
                        )}
                        {d.confidenceNote && (
                          <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                            หมายเหตุ: {d.confidenceNote}
                          </span>
                        )}
                      </label>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={d.subject}
                          onChange={(e) =>
                            updateDraft(d.localId, { subject: e.target.value as SubjectKey })
                          }
                          className="h-8 rounded border border-slate-200 bg-white px-2 text-[11px]"
                        >
                          {SUBJECTS.map((s) => (
                            <option key={s.key} value={s.key}>
                              {s.nameTh}
                            </option>
                          ))}
                        </select>
                        <select
                          value={d.difficulty}
                          onChange={(e) =>
                            updateDraft(d.localId, { difficulty: e.target.value as Difficulty })
                          }
                          className="h-8 rounded border border-slate-200 bg-white px-2 text-[11px]"
                        >
                          {DIFFICULTY_ORDER.map((diff) => (
                            <option key={diff} value={diff}>
                              {DIFFICULTY_LABELS[diff]}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={d.topic}
                          onChange={(e) =>
                            updateDraft(d.localId, {
                              topic: e.target.value,
                              subtopic: e.target.value,
                            })
                          }
                          placeholder="หัวข้อ"
                          className="h-8 w-36 rounded border border-slate-200 px-2 text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => removeDraft(d.localId)}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          title="ลบข้อนี้ออกจากรายการนำเข้า"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      value={d.question}
                      onChange={(e) => updateDraft(d.localId, { question: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-900"
                      placeholder="ข้อความโจทย์"
                    />

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {([0, 1, 2, 3] as const).map((ci) => (
                        <div key={ci} className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateDraft(d.localId, { correctIndex: ci })}
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-xs font-bold ${
                              d.correctIndex === ci
                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                            }`}
                            title="คลิกเพื่อตั้งเป็นคำตอบที่ถูกต้อง"
                          >
                            {CHOICE_LABELS[ci]}
                          </button>
                          <input
                            type="text"
                            value={d.choices[ci]}
                            onChange={(e) => {
                              const next: [string, string, string, string] = [...d.choices];
                              next[ci] = e.target.value;
                              updateDraft(d.localId, { choices: next });
                            }}
                            placeholder={`ตัวเลือก ${CHOICE_LABELS[ci]}`}
                            className="h-8 flex-1 rounded border border-slate-200 px-2 text-xs text-slate-800"
                          />
                        </div>
                      ))}
                    </div>

                    <input
                      type="text"
                      value={d.explanation}
                      onChange={(e) => updateDraft(d.localId, { explanation: e.target.value })}
                      placeholder="คำอธิบายเฉลย (ไม่บังคับ — หากเว้นว่างระบบจะสร้างข้อความเฉลยเบื้องต้นให้)"
                      className="h-8 w-full rounded border border-slate-200 px-2.5 text-xs text-slate-700"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="text-xs text-slate-600">
            คลิกปุ่มตัวอักษร <span className="font-bold text-emerald-700">ก ข ค ง</span> หน้าตัวเลือกเพื่อเปลี่ยนเฉลยได้ทันที
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              ปิดหน้าต่าง
            </button>
            <button
              type="button"
              disabled={saving || selectedValidDrafts.length === 0}
              onClick={() => void handleCommitImport()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {saving
                ? 'กำลังบันทึกเข้าคลัง...'
                : `นำเข้าคลัง (${selectedValidDrafts.length} ข้อ)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
