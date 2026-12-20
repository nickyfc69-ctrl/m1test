import { Difficulty, SubjectKey } from '../types/exam';

export interface ImportQuestionDraft {
  localId: string;
  selected: boolean;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  question: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  hint: string;
  sourceTag: string;
  confidenceNote?: string;
  validationError?: string;
}

const VALID_SUBJECTS: SubjectKey[] = [
  'math',
  'science',
  'english',
  'thai',
  'social',
  'aptitude',
];

function makeLocalId(idx: number): string {
  return `draft-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizeImportedSubject(raw: unknown, fallback: SubjectKey = 'math'): SubjectKey {
  const v = String(raw ?? '').trim().toLowerCase();
  if ((VALID_SUBJECTS as string[]).includes(v)) return v as SubjectKey;
  if (v.includes('คณิต') || v.includes('math') || v === 'mat') return 'math';
  if (v.includes('วิทย') || v.includes('sci')) return 'science';
  if (v.includes('อังก') || v.includes('eng')) return 'english';
  if (v.includes('ไทย') || v.includes('thai') || v === 'tha') return 'thai';
  if (v.includes('สังค') || v.includes('soc')) return 'social';
  if (v.includes('ถนัด') || v.includes('ตรรก') || v.includes('apt') || v.includes('iq')) {
    return 'aptitude';
  }
  return fallback;
}

export function normalizeImportedDifficulty(
  raw: unknown,
  fallback: Difficulty = 'NORMAL'
): Difficulty {
  const v = String(raw ?? '').trim().toUpperCase();
  if (v === 'BASIC' || v === 'EASY' || v.includes('ง่าย') || v.includes('พื้น')) return 'BASIC';
  if (v === 'NORMAL' || v === 'MEDIUM' || v.includes('กลาง')) return 'NORMAL';
  if (v === 'EXPERT' || v.includes('ยากมาก') || v.includes('แข่งขัน') || v.includes('กิฟ')) {
    return 'EXPERT';
  }
  if (v === 'HARD' || v.includes('ยาก')) return 'HARD';
  return fallback;
}

export function parseCorrectAnswerIndex(
  raw: unknown,
  choices: [string, string, string, string]
): 0 | 1 | 2 | 3 {
  const v = String(raw ?? '').trim();
  if (!v) return 0;
  const upper = v.toUpperCase();
  if (upper === '0' || upper === 'A' || v === 'ก' || v === 'ก.' || upper === '1') {
    // Distinguish 0-based vs 1-based carefully: '1' -> 0 (choice 1), '0' -> 0
    return 0;
  }
  if (upper === 'B' || v === 'ข' || v === 'ข.' || upper === '2') return 1;
  if (upper === 'C' || v === 'ค' || v === 'ค.' || upper === '3') return 2;
  if (upper === 'D' || v === 'ง' || v === 'ง.' || upper === '4') return 3;

  // Match choice text directly if author wrote the answer text
  const lower = v.toLowerCase();
  const matchedIdx = choices.findIndex((c) => c.trim().toLowerCase() === lower);
  if (matchedIdx >= 0 && matchedIdx <= 3) return matchedIdx as 0 | 1 | 2 | 3;
  return 0;
}

/**
 * RFC-4180 compliant CSV / TSV parser supporting Thai UTF-8, quoted newlines, and Excel BOM.
 */
function parseDelimitedRows(input: string, delimiter: ',' | '\t'): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function validateDraft(d: Omit<ImportQuestionDraft, 'validationError'>): ImportQuestionDraft {
  let validationError: string | undefined;
  if (!d.question || d.question.trim().length < 4) {
    validationError = 'โจทย์ว่างหรือสั้นเกินไป';
  } else if (d.choices.some((c) => !c.trim())) {
    validationError = 'ตัวเลือก ก–ง ไม่ครบ 4 ข้อ';
  }
  return {
    ...d,
    selected: !validationError,
    validationError,
  };
}

function mapHeaderIndex(headers: string[], aliases: string[]): number {
  const normalized = headers.map((h) => h.trim().toLowerCase().replace(/[\s_-]+/g, ''));
  for (const alias of aliases) {
    const clean = alias.toLowerCase().replace(/[\s_-]+/g, '');
    const idx = normalized.indexOf(clean);
    if (idx !== -1) return idx;
  }
  return -1;
}

/**
 * Parses CSV, TSV (copy-pasted straight from Excel / Google Sheets), or JSON array into ImportQuestionDraft[].
 */
export function parseSpreadsheetOrJsonQuestions(
  rawText: string,
  options: {
    defaultSubject?: SubjectKey;
    defaultDifficulty?: Difficulty;
    sourceTag?: string;
  } = {}
): ImportQuestionDraft[] {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  const defaultSubject = options.defaultSubject ?? 'math';
  const defaultDifficulty = options.defaultDifficulty ?? 'NORMAL';
  const defaultSource = (options.sourceTag || 'SPREADSHEET_IMPORT').trim();

  // 1. Try JSON array first if input starts with '[' or '{'
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as { questions?: unknown[] })?.questions)
          ? (parsed as { questions: unknown[] }).questions
          : [];
      if (arr.length > 0) {
        return arr.map((item, idx) => {
          const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          const rawChoices = Array.isArray(obj.choices)
            ? obj.choices.map((c) => String(c ?? '').trim())
            : [
                String(obj.choice_a ?? obj.choiceA ?? obj.a ?? '').trim(),
                String(obj.choice_b ?? obj.choiceB ?? obj.b ?? '').trim(),
                String(obj.choice_c ?? obj.choiceC ?? obj.c ?? '').trim(),
                String(obj.choice_d ?? obj.choiceD ?? obj.d ?? '').trim(),
              ];
          const choices: [string, string, string, string] = [
            rawChoices[0] || '',
            rawChoices[1] || '',
            rawChoices[2] || '',
            rawChoices[3] || '',
          ];
          const correctIndex =
            typeof obj.correctIndex === 'number' && obj.correctIndex >= 0 && obj.correctIndex <= 3
              ? (obj.correctIndex as 0 | 1 | 2 | 3)
              : parseCorrectAnswerIndex(obj.correct_answer ?? obj.answer ?? obj.correct, choices);
          const topic = String(obj.topic ?? 'แนวข้อสอบนำเข้า').trim() || 'แนวข้อสอบนำเข้า';
          return validateDraft({
            localId: makeLocalId(idx),
            selected: true,
            subject: normalizeImportedSubject(obj.subject, defaultSubject),
            topic,
            subtopic: String(obj.subtopic ?? topic).trim() || topic,
            difficulty: normalizeImportedDifficulty(obj.difficulty, defaultDifficulty),
            question: String(obj.question ?? obj.stem ?? '').trim(),
            choices,
            correctIndex,
            explanation: String(obj.explanation ?? '').trim(),
            hint: String(obj.hint ?? '').trim(),
            sourceTag: String(obj.sourceTag ?? obj.source_tag ?? defaultSource).trim() || defaultSource,
          });
        });
      }
    } catch {
      // Fall through to CSV/TSV parsing
    }
  }

  // 2. Detect TSV vs CSV (Google Sheets / Excel copy-paste uses tabs)
  const firstLine = trimmed.split(/\r?\n/)[0] || '';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter: ',' | '\t' = tabCount >= 3 && tabCount >= commaCount ? '\t' : ',';

  const rows = parseDelimitedRows(trimmed, delimiter);
  if (rows.length === 0) return [];

  const headerRow = rows[0];
  const idxQuestion = mapHeaderIndex(headerRow, ['question', 'stem', 'โจทย์', 'คำถาม', 'ข้อสอบ']);
  const idxSubject = mapHeaderIndex(headerRow, ['subject', 'วิชา']);
  const idxTopic = mapHeaderIndex(headerRow, ['topic', 'หัวข้อ', 'บทเรียน']);
  const idxSubtopic = mapHeaderIndex(headerRow, ['subtopic', 'หัวข้อย่อย']);
  const idxDifficulty = mapHeaderIndex(headerRow, ['difficulty', 'level', 'ความยาก', 'ระดับ']);
  const idxA = mapHeaderIndex(headerRow, ['choice_a', 'choicea', 'choice1', 'a', 'ก', 'ตัวเลือกก', 'ตัวเลือก1']);
  const idxB = mapHeaderIndex(headerRow, ['choice_b', 'choiceb', 'choice2', 'b', 'ข', 'ตัวเลือกข', 'ตัวเลือก2']);
  const idxC = mapHeaderIndex(headerRow, ['choice_c', 'choicec', 'choice3', 'c', 'ค', 'ตัวเลือกค', 'ตัวเลือก3']);
  const idxD = mapHeaderIndex(headerRow, ['choice_d', 'choiced', 'choice4', 'd', 'ง', 'ตัวเลือกง', 'ตัวเลือก4']);
  const idxAns = mapHeaderIndex(headerRow, [
    'correct_answer',
    'correctanswer',
    'correctindex',
    'correct',
    'answer',
    'เฉลย',
    'คำตอบ',
  ]);
  const idxExp = mapHeaderIndex(headerRow, ['explanation', 'วิธีทำ', 'คำอธิบาย', 'เฉลยละเอียด']);
  const idxHint = mapHeaderIndex(headerRow, ['hint', 'คำใบ้']);
  const idxSource = mapHeaderIndex(headerRow, ['source_tag', 'sourcetag', 'source', 'แหล่งที่มา']);

  const hasHeader = idxQuestion !== -1 || (idxA !== -1 && idxB !== -1);
  const dataRows = hasHeader ? rows.slice(1) : rows;

  return dataRows.map((cols, idx) => {
    const get = (colIdx: number, fallbackIdx: number): string => {
      const target = hasHeader ? colIdx : fallbackIdx;
      return target >= 0 && target < cols.length ? cols[target].trim() : '';
    };

    const subject = normalizeImportedSubject(get(idxSubject, 0), defaultSubject);
    const topic = get(idxTopic, 1) || 'แนวข้อสอบนำเข้า';
    const subtopic = get(idxSubtopic, 2) || topic;
    const difficulty = normalizeImportedDifficulty(get(idxDifficulty, 3), defaultDifficulty);
    const question = get(idxQuestion, 4);
    const choices: [string, string, string, string] = [
      get(idxA, 5),
      get(idxB, 6),
      get(idxC, 7),
      get(idxD, 8),
    ];
    const correctIndex = parseCorrectAnswerIndex(get(idxAns, 9), choices);
    const explanation = get(idxExp, 10);
    const hint = get(idxHint, 11);
    const sourceTag = get(idxSource, 12) || defaultSource;

    return validateDraft({
      localId: makeLocalId(idx),
      selected: true,
      subject,
      topic,
      subtopic,
      difficulty,
      question,
      choices,
      correctIndex,
      explanation,
      hint,
      sourceTag,
    });
  });
}

/**
 * Fallback plain-text exam parser (e.g. copy-pasted text from PDF or Word exam sheet without API).
 * Supports numbered questions like:
 *   1. โจทย์...
 *   ก. ตัวเลือก 1
 *   ข. ตัวเลือก 2
 *   ค. ตัวเลือก 3
 *   ง. ตัวเลือก 4
 *   เฉลย: ข
 *   คำอธิบาย: ...
 */
export function parsePlainExamText(
  rawText: string,
  options: {
    defaultSubject?: SubjectKey;
    defaultDifficulty?: Difficulty;
    sourceTag?: string;
  } = {}
): ImportQuestionDraft[] {
  const defaultSubject = options.defaultSubject ?? 'math';
  const defaultDifficulty = options.defaultDifficulty ?? 'NORMAL';
  const defaultSource = (options.sourceTag || 'TEXT_IMPORT').trim();

  const blocks = rawText
    .replace(/\r\n/g, '\n')
    .split(/(?=^\s*(?:ข้อ(?:ที่)?\s*)?\d+\s*[.)]\s+)/m)
    .map((b) => b.trim())
    .filter((b) => b.length > 10);

  const drafts: ImportQuestionDraft[] = [];

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;

    let questionLines: string[] = [];
    const choicesMap: Partial<Record<0 | 1 | 2 | 3, string>> = {};
    let answerRaw = '';
    let explanation = '';
    let inChoices = false;

    for (const line of lines) {
      const ansMatch = line.match(/^(?:เฉลย|คำตอบ|Answer|Ans)\s*[:：]?\s*(.+)$/i);
      if (ansMatch) {
        answerRaw = ansMatch[1].trim();
        inChoices = true;
        continue;
      }
      const expMatch = line.match(/^(?:คำอธิบาย|วิธีทำ|เหตุผล|Explanation)\s*[:：]?\s*(.+)$/i);
      if (expMatch) {
        explanation = expMatch[1].trim();
        inChoices = true;
        continue;
      }

      const choiceMatch = line.match(/^([กขคงABCD1-4])[.)\]]\s*(.+)$/i);
      if (choiceMatch) {
        inChoices = true;
        const label = choiceMatch[1].toUpperCase();
        const text = choiceMatch[2].trim();
        if (label === 'ก' || label === 'A' || label === '1') choicesMap[0] = text;
        else if (label === 'ข' || label === 'B' || label === '2') choicesMap[1] = text;
        else if (label === 'ค' || label === 'C' || label === '3') choicesMap[2] = text;
        else if (label === 'ง' || label === 'D' || label === '4') choicesMap[3] = text;
        continue;
      }

      if (!inChoices) {
        questionLines.push(line.replace(/^(?:ข้อ(?:ที่)?\s*)?\d+\s*[.)]\s*/, ''));
      }
    }

    const question = questionLines.join(' ').trim();
    const choices: [string, string, string, string] = [
      choicesMap[0] || '',
      choicesMap[1] || '',
      choicesMap[2] || '',
      choicesMap[3] || '',
    ];
    if (!question || choices.filter(Boolean).length < 2) continue;

    const correctIndex = parseCorrectAnswerIndex(answerRaw.charAt(0) || answerRaw, choices);
    drafts.push(
      validateDraft({
        localId: makeLocalId(i),
        selected: true,
        subject: defaultSubject,
        topic: 'แนวข้อสอบนำเข้า',
        subtopic: 'แนวข้อสอบนำเข้า',
        difficulty: defaultDifficulty,
        question,
        choices,
        correctIndex,
        explanation,
        hint: '',
        sourceTag: defaultSource,
      })
    );
  }

  return drafts;
}

function csvEscape(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function downloadQuestionCsvTemplate(): void {
  const headers = [
    'subject',
    'topic',
    'subtopic',
    'difficulty',
    'question',
    'choice_a',
    'choice_b',
    'choice_c',
    'choice_d',
    'correct_answer',
    'explanation',
    'hint',
    'source_tag',
  ];

  const sampleRows = [
    [
      'math',
      'ห.ร.ม. และ ค.ร.น.',
      'โจทย์ปัญหา ค.ร.น.',
      'NORMAL',
      'รถเมล์สาย A ออกทุก 12 นาที และสาย B ออกทุก 18 นาที ถ้ารถทั้งสองสายออกพร้อมกันเวลา 07:00 น. จะออกพร้อมกันอีกครั้งเวลาใด',
      '07:24 น.',
      '07:36 น.',
      '07:48 น.',
      '08:00 น.',
      'ข',
      'หา ค.ร.น. ของ 12 และ 18 ได้ 36 นาที ดังนั้นจะออกพร้อมกันอีกครั้งเวลา 07:00 + 36 นาที = 07:36 น.',
      'ลองหาตัวคูณร่วมน้อยของ 12 และ 18',
      'ONET-P6-SAMPLE',
    ],
    [
      'science',
      'ไฟฟ้าเบื้องต้น',
      'การต่อหลอดไฟ',
      'BASIC',
      'หากต่อหลอดไฟฟ้า 2 ดวงแบบขนาน แล้วหลอดไฟดวงที่ 1 ขาด จะเกิดผลอย่างไรกับหลอดไฟดวงที่ 2',
      'ดับตามไปด้วย',
      'สว่างเหมือนเดิม',
      'สว่างน้อยลงครึ่งหนึ่ง',
      'กระพริบสลับกัน',
      'ข',
      'วงจรขนานมีเส้นทางเดินกระแสไฟฟ้าแยกอิสระ เมื่อหลอดหนึ่งขาดกระแสไฟฟ้ายังไหลผ่านอีกหลอดได้ปกติจึงสว่างเหมือนเดิม',
      'นึกถึงการเดินสายไฟภายในบ้าน',
      'ONET-P6-SAMPLE',
    ],
  ];

  const lines = [
    headers.join(','),
    ...sampleRows.map((r) => r.map(csvEscape).join(',')),
  ].join('\r\n');

  // Prepend UTF-8 BOM so Microsoft Excel on Windows displays Thai perfectly
  const blob = new Blob([`\uFEFF${lines}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'smart-m1-question-import-template.csv';
  a.click();
  URL.revokeObjectURL(url);
}
