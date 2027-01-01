import React from 'react';

/**
 * Renders fractions (5/8) and mixed numbers (3 1/4) as a real stacked
 * fraction: numerator above a horizontal bar, denominator below.
 * Plain text around the fraction is left untouched. Dates (24/12/2026),
 * classroom labels (ป.6/2), counters (ข้อ 1/10, คะแนน 8/10) and codes
 * are not converted. Adapted from upstream MathText for explanations
 * and result tables (our renderer previously showed raw "5/8" text).
 */
const FRACTION_PATTERN =
  /(?<![\d.A-Za-zก-๛/])(\d{1,3})\s+(\d{1,3})\/(\d{1,3})(?![\d/])|(?<![\d.A-Za-zก-๛/])(\d{1,3})\/(\d{1,3})(?![\d/])/g;

const SKIP_LABEL_PREFIX_RE =
  /(?:หน้า|ข้อที่|ข้อ|บทที่|รุ่น|เวอร์ชัน|ระดับ|ชุดที่|คะแนน|รอบที่|ห้อง|ตอนที่)\s*$/i;

const StackedFraction: React.FC<{ numerator: string; denominator: string }> = ({
  numerator,
  denominator,
}) => (
  <span
    className="mx-[0.12em] inline-flex translate-y-[0.18em] flex-col items-center align-baseline leading-none"
    role="img"
    aria-label={`เศษ ${numerator} ส่วน ${denominator}`}
  >
    <span className="border-b border-current px-[0.18em] pb-[0.08em] text-[0.78em] leading-none">
      {numerator}
    </span>
    <span className="px-[0.18em] pt-[0.08em] text-[0.78em] leading-none">{denominator}</span>
  </span>
);

const UNICODE_FRAC_MAP: Record<string, string> = {
  '½': '1/2',
  '⅓': '1/3',
  '⅔': '2/3',
  '¼': '1/4',
  '¾': '3/4',
  '⅕': '1/5',
  '⅖': '2/5',
  '⅗': '3/5',
  '⅘': '4/5',
  '⅙': '1/6',
  '⅚': '5/6',
  '⅛': '1/8',
  '⅜': '3/8',
  '⅝': '5/8',
  '⅞': '7/8',
};

const UNICODE_FRAC_RE = /[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g;

export const MathText: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  if (!text) return null;
  const normalized = text.replace(UNICODE_FRAC_RE, (ch) => UNICODE_FRAC_MAP[ch] ?? ch);
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  FRACTION_PATTERN.lastIndex = 0;
  let key = 0;
  while ((match = FRACTION_PATTERN.exec(normalized)) !== null) {
    const [full, whole, mixedNum, mixedDen, num, den] = match;
    const numerator = mixedNum ?? num;
    const denominator = mixedDen ?? den;
    const before = normalized.slice(Math.max(0, match.index - 14), match.index);
    // Skip non-math counters such as "ข้อ 1/10", "หน้า 2/5", or "คะแนน 8/10"
    if (SKIP_LABEL_PREFIX_RE.test(before)) continue;
    // A mixed number must have numerator < denominator; otherwise the
    // leading number is a separate quantity.
    if (whole && Number(numerator) >= Number(denominator)) continue;
    if (Number(denominator) === 0) continue;
    if (match.index > lastIndex) parts.push(normalized.slice(lastIndex, match.index));
    if (whole) parts.push(<span key={key++}>{whole}</span>);
    parts.push(
      <StackedFraction key={key++} numerator={numerator} denominator={denominator} />
    );
    lastIndex = match.index + full.length;
  }
  if (parts.length === 0) return <span className={className}>{normalized}</span>;
  if (lastIndex < normalized.length) parts.push(normalized.slice(lastIndex));
  return <span className={className}>{parts}</span>;
};
