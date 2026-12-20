import { AppDatabase, SUBJECT_MAP } from '../types/exam';
import { AuthUser } from '../types/auth';
import {
  computePerformanceAnalytics,
  formatDateTimeTh,
  formatSeconds,
} from './storageEngine';
import { computeReadinessAssessment, getDueReviewEntries } from './adaptiveEngine';
import { computeP3MasteryReport } from './masteryEngine';
import { BANGKOK_TIMEZONE, getBangkokDateKey } from './dateUtils';
import { APP_BRAND_NAME, APP_VERSION_TAG } from './appVersion';
import { computeParentWeeklySummary } from './parentWeeklySummary';

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;
const CANVAS_W = 1240;
const CANVAS_H = 1754;

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Packages one or more A4 JPEG pages into a standards-compliant PDF 1.4 binary Blob.
 * Using HTML5 Canvas + browser native Thai font rendering guarantees 100% crisp Thai script
 * without broken glyph boxes or external font bundles.
 */
function buildPdfFromJpegPages(pages: Array<{ bytes: Uint8Array; width: number; height: number }>): Blob {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // index 0 unused (PDF object numbers start at 1)
  let totalLength = 0;

  const pushStr = (s: string) => {
    const b = encoder.encode(s);
    chunks.push(b);
    totalLength += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    totalLength += b.length;
  };
  const startObj = (objNum: number) => {
    offsets[objNum] = totalLength;
    pushStr(`${objNum} 0 obj\n`);
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  // Object 1: Catalog, Object 2: Pages
  // For each page i:
  //   pageObj = 3 + i * 3
  //   imgObj  = 4 + i * 3
  //   cntObj  = 5 + i * 3
  const pageObjNums = pages.map((_, i) => 3 + i * 3);

  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  startObj(2);
  pushStr(
    `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`
  );

  pages.forEach((page, i) => {
    const pageObj = 3 + i * 3;
    const imgObj = 4 + i * 3;
    const cntObj = 5 + i * 3;
    const contentStream = `q\n${A4_WIDTH_PT.toFixed(2)} 0 0 ${A4_HEIGHT_PT.toFixed(2)} 0 0 cm\n/Im${i} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);

    startObj(pageObj);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_WIDTH_PT.toFixed(2)} ${A4_HEIGHT_PT.toFixed(2)}] ` +
        `/Resources << /XObject << /Im${i} ${imgObj} 0 R >> >> /Contents ${cntObj} 0 R >>\nendobj\n`
    );

    startObj(imgObj);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.bytes.length} >>\nstream\n`
    );
    pushBytes(page.bytes);
    pushStr('\nendstream\nendobj\n');

    startObj(cntObj);
    pushStr(`<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr('endstream\nendobj\n');
  });

  const xrefOffset = totalLength;
  const totalObjs = 2 + pages.length * 3;
  pushStr(`xref\n0 ${totalObjs + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i <= totalObjs; i += 1) {
    const off = String(offsets[i] ?? 0).padStart(10, '0');
    pushStr(`${off} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 3 && ctx.measureText(`${cut}...`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}...`;
}

export async function downloadParentProgressPdf(params: {
  viewDb: AppDatabase;
  authUser: AuthUser;
  timeframeLabel: string;
  timeframeSummary: {
    attempts: number;
    sessionCount: number;
    accuracy: number | null;
    avgTimeSec: number | null;
    totalSec: number;
    activeDays: number;
    windowDays: number;
    consistencyPct: number;
  };
}): Promise<void> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading timeout
    }
  }

  const { viewDb, authUser, timeframeLabel, timeframeSummary } = params;
  const analytics = computePerformanceAnalytics(viewDb);
  const readiness = computeReadinessAssessment(viewDb);
  const p3Report = computeP3MasteryReport(viewDb);
  const weakTopics = analytics.topicStats.filter((t) => t.status === 'weak');
  const totalStudySec = viewDb.history.reduce((acc, h) => acc + h.elapsedSec, 0);
  const unmasteredWrong = Object.values(viewDb.wrongBook).filter((w) => !w.mastered).length;
  const dueReviewCount = getDueReviewEntries(viewDb.wrongBook).length;

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('ไม่สามารถสร้างเอกสาร PDF บนเบราว์เซอร์นี้ได้');
  }

  const fontStack = "'IBM Plex Sans Thai', 'Plus Jakarta Sans', system-ui, sans-serif";
  const monoStack = "'JetBrains Mono', ui-monospace, monospace";

  // Page Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Top Header Banner
  const headerGrad = ctx.createLinearGradient(0, 0, CANVAS_W, 180);
  headerGrad.addColorStop(0, '#0F4C81');
  headerGrad.addColorStop(1, '#0284C7');
  ctx.fillStyle = headerGrad;
  ctx.fillRect(0, 0, CANVAS_W, 178);

  ctx.fillStyle = '#BAE6FD';
  ctx.font = `600 18px ${fontStack}`;
  ctx.fillText(`${APP_BRAND_NAME} · รายงานสรุปผลการเรียนสำหรับผู้ปกครอง`, 60, 52);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 36px ${fontStack}`;
  ctx.fillText(`รายงานพัฒนาการ: ${viewDb.profile.name}`, 60, 102);

  ctx.fillStyle = '#E0F2FE';
  ctx.font = `400 20px ${fontStack}`;
  ctx.fillText(
    `ระดับชั้น ${viewDb.profile.grade} · เป้าหมาย: ${viewDb.profile.targetSchool}`,
    60,
    140
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#E0F2FE';
  ctx.font = `500 18px ${fontStack}`;
  ctx.fillText(
    `วันที่ออกรายงาน: ${new Date().toLocaleDateString('th-TH', { timeZone: BANGKOK_TIMEZONE, dateStyle: 'long' })}`,
    CANVAS_W - 60,
    52
  );
  ctx.fillText(`ผู้ปกครอง: ${authUser.displayName}`, CANVAS_W - 60, 84);
  ctx.fillText(`ช่วงเวลาวิเคราะห์: ${timeframeLabel}`, CANVAS_W - 60, 116);
  ctx.fillText(`วันสอบเป้าหมาย: ${viewDb.studyPlan.examDate || '-'}`, CANVAS_W - 60, 148);
  ctx.textAlign = 'left';

  // KPI Strip (4 Cards)
  let y = 212;
  const kpiCards = [
    {
      label: 'ดัชนีความพร้อมสอบ ม.1',
      value:
        readiness.hasSufficientData && readiness.overallScore !== null
          ? `${readiness.overallScore}/100`
          : 'รอข้อมูลเพิ่ม',
      sub:
        readiness.hasSufficientData
          ? readiness.statusLabel
          : `ทำแล้ว ${readiness.currentAttempts}/${readiness.minimumAttemptsRequired} ข้อ`,
      color: '#0F4C81',
      bg: '#F0F9FF',
      border: '#BAE6FD',
    },
    {
      label: `ข้อที่ทำ (${timeframeLabel})`,
      value: `${timeframeSummary.attempts} ข้อ`,
      sub: `${timeframeSummary.sessionCount} ชุด · สะสมรวม ${analytics.totalAttempts} ข้อ`,
      color: '#0F172A',
      bg: '#F8FAFC',
      border: '#E2E8F0',
    },
    {
      label: 'ความแม่นยำเฉลี่ยรวม',
      value: analytics.totalAttempts > 0 ? `${analytics.overallAccuracy}%` : 'ไม่มีข้อมูล',
      sub: `ช่วงนี้ ${timeframeSummary.accuracy !== null ? `${timeframeSummary.accuracy}%` : '-'} · เวลาสะสม ${formatSeconds(totalStudySec)}`,
      color:
        analytics.totalAttempts === 0
          ? '#475569'
          : analytics.overallAccuracy >= 75
            ? '#047857'
            : '#B45309',
      bg:
        analytics.totalAttempts === 0
          ? '#F8FAFC'
          : analytics.overallAccuracy >= 75
            ? '#ECFDF5'
            : '#FFFBEB',
      border:
        analytics.totalAttempts === 0
          ? '#E2E8F0'
          : analytics.overallAccuracy >= 75
            ? '#A7F3D0'
            : '#FDE68A',
    },
    {
      label: 'วินัย & สมุดข้อผิด SR',
      value: `Streak ${viewDb.dailyPretest.currentStreak} วัน`,
      sub: `ค้างทบทวน ${unmasteredWrong} ข้อ · ครบวันนี้ ${dueReviewCount} ข้อ`,
      color: '#B91C1C',
      bg: '#FEF2F2',
      border: '#FECACA',
    },
  ];

  const cardGap = 20;
  const cardW = (CANVAS_W - 120 - cardGap * 3) / 4;
  kpiCards.forEach((card, idx) => {
    const cx = 60 + idx * (cardW + cardGap);
    drawRoundedRect(ctx, cx, y, cardW, 132, 14);
    ctx.fillStyle = card.bg;
    ctx.fill();
    ctx.strokeStyle = card.border;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = `600 17px ${fontStack}`;
    ctx.fillText(card.label, cx + 18, y + 34);

    ctx.fillStyle = card.color;
    ctx.font = `700 32px ${fontStack}`;
    ctx.fillText(truncateText(ctx, card.value, cardW - 36), cx + 18, y + 80);

    ctx.fillStyle = '#64748B';
    ctx.font = `400 15px ${fontStack}`;
    ctx.fillText(truncateText(ctx, card.sub, cardW - 36), cx + 18, y + 112);
  });

  // Section 1: 6-Subject Accuracy Bars & Table
  y += 172;
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 24px ${fontStack}`;
  ctx.fillText('1. สรุปความแม่นยำและเวลาเฉลี่ยครบทั้ง 6 วิชาหลัก', 60, y);

  y += 22;
  drawRoundedRect(ctx, 60, y, CANVAS_W - 120, 360, 14);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Table header
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(62, y + 2, CANVAS_W - 124, 46);
  ctx.fillStyle = '#475569';
  ctx.font = `700 17px ${fontStack}`;
  ctx.fillText('วิชา', 84, y + 32);
  ctx.fillText('ความแม่นยำ (%)', 340, y + 32);
  ctx.textAlign = 'right';
  ctx.fillText('ทำแล้ว', 865, y + 32);
  ctx.fillText('เวลาเฉลี่ย/ข้อ', 1005, y + 32);
  ctx.fillText('สถานะประเมิน', 1152, y + 32);
  ctx.textAlign = 'left';

  let rowY = y + 84;
  analytics.subjectStats.forEach((s, idx) => {
    if (idx > 0) {
      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(80, rowY - 30);
      ctx.lineTo(CANVAS_W - 80, rowY - 30);
      ctx.stroke();
    }

    ctx.fillStyle = '#0F172A';
    ctx.font = `600 19px ${fontStack}`;
    ctx.fillText(s.nameTh, 84, rowY);

    // Horizontal progress bar
    const barX = 340;
    const barW = 340;
    const barH = 18;
    drawRoundedRect(ctx, barX, rowY - 15, barW, barH, 9);
    ctx.fillStyle = '#E2E8F0';
    ctx.fill();

    if (s.attempted > 0) {
      const fillW = Math.max(10, Math.round((Math.min(100, s.accuracy) / 100) * barW));
      drawRoundedRect(ctx, barX, rowY - 15, fillW, barH, 9);
      ctx.fillStyle =
        s.accuracy >= 75 ? '#10B981' : s.accuracy >= 60 ? '#0284C7' : '#EF4444';
      ctx.fill();
    }

    ctx.fillStyle = '#0F172A';
    ctx.font = `700 18px ${monoStack}`;
    ctx.fillText(s.attempted > 0 ? `${s.accuracy}%` : '-', barX + barW + 18, rowY);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    ctx.font = `600 18px ${monoStack}`;
    ctx.fillText(`${s.attempted} ข้อ`, 865, rowY);
    ctx.fillText(s.attempted > 0 ? `${s.avgTimeSec}s` : '-', 1005, rowY);

    const statusText =
      s.attempted < 3
        ? 'รอข้อมูลเพิ่ม'
        : s.accuracy >= 75
          ? 'จุดแข็ง'
          : s.accuracy < 65
            ? 'ควรทบทวน'
            : 'ปานกลาง';
    ctx.fillStyle =
      s.attempted < 3
        ? '#94A3B8'
        : s.accuracy >= 75
          ? '#047857'
          : s.accuracy < 65
            ? '#DC2626'
            : '#B45309';
    ctx.font = `700 18px ${fontStack}`;
    ctx.fillText(statusText, 1152, rowY);
    ctx.textAlign = 'left';

    rowY += 50;
  });

  // Section 2: Weak Topics + Integrity Summary (2 Columns)
  y += 404;
  const colW = (CANVAS_W - 144) / 2;

  // Left: Weak Topics
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 22px ${fontStack}`;
  ctx.fillText('2. บทเรียนจุดอ่อนที่ผู้ปกครองควรช่วยติดตาม', 60, y);

  drawRoundedRect(ctx, 60, y + 18, colW, 290, 14);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (weakTopics.length === 0) {
    ctx.fillStyle = '#475569';
    ctx.font = `500 18px ${fontStack}`;
    ctx.fillText('ยังไม่พบจุดอ่อนวิกฤตในขณะนี้', 84, y + 66);
    ctx.fillStyle = '#64748B';
    ctx.font = `400 16px ${fontStack}`;
    ctx.fillText('แนะนำให้นักเรียนทำ Daily Pretest หรือจำลองสอบอย่างน้อย 30 ข้อ', 84, y + 98);
    ctx.fillText('เพื่อให้ระบบวิเคราะห์จุดอ่อนและเวลาเฉลี่ยได้แม่นยำครบทุกวิชา', 84, y + 124);
  } else {
    weakTopics.slice(0, 5).forEach((w, idx) => {
      const wy = y + 58 + idx * 48;
      ctx.fillStyle = '#0F172A';
      ctx.font = `600 17px ${fontStack}`;
      ctx.fillText(
        truncateText(ctx, `${idx + 1}. [${SUBJECT_MAP[w.subject].nameTh}] ${w.topic}`, colW - 140),
        84,
        wy
      );
      ctx.textAlign = 'right';
      ctx.fillStyle = '#DC2626';
      ctx.font = `700 17px ${monoStack}`;
      ctx.fillText(`${w.accuracy}% (${w.avgTimeSec}s)`, 60 + colW - 22, wy);
      ctx.textAlign = 'left';
    });
  }

  // Right: P3 Real Understanding Evidence & Exam Transparency Summary
  const rightX = 60 + colW + 24;
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 22px ${fontStack}`;
  ctx.fillText('3. หลักฐานความเข้าใจจริง & ความโปร่งใส', rightX, y);

  drawRoundedRect(ctx, rightX, y + 18, colW, 290, 14);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  const recentIntegrity = viewDb.history.slice(0, 10).filter((h) => Boolean(h.integrity));
  const totalTabSwitches = recentIntegrity.reduce((a, h) => a + (h.integrity?.tabSwitchCount ?? 0), 0);
  const totalRapid = recentIntegrity.reduce((a, h) => a + (h.integrity?.rapidGuessCount ?? 0), 0);

  const integrityLines: Array<{ label: string; value: string; warn: boolean }> = [
    {
      label: 'ทำเองถูก / ถูกหลังคำใบ้ / กดไม่รู้',
      value: `${p3Report.evidence.independentCorrect} / ${p3Report.evidence.assistedCorrect} / ${p3Report.evidence.unknownSelfReported} ข้อ`,
      warn: false,
    },
    {
      label: 'คะแนนทั้งชุด vs เฉพาะข้อที่ตอบ (ข้าม)',
      value: `${p3Report.evidence.setScorePct !== null ? `${p3Report.evidence.setScorePct}%` : '-'} / ${p3Report.evidence.answeredAccuracyPct !== null ? `${p3Report.evidence.answeredAccuracyPct}%` : '-'} (${p3Report.evidence.skippedCount})`,
      warn: false,
    },
    {
      label: 'บทเรียนเข้าใจยืนยันแล้ว / ยังไม่ทดสอบ',
      value: `${p3Report.masteredTopicCount} / ${readiness.missingTopics.length} บท`,
      warn: false,
    },
    {
      label: 'ตอบเร็ว ≤4 วิ (ควรยืนยันความเข้าใจ)',
      value: `${totalRapid} ข้อ`,
      warn: totalRapid >= 3,
    },
    {
      label: 'เหตุการณ์สลับหน้าจอ (10 ชุดล่าสุด)',
      value: `${totalTabSwitches} ครั้ง`,
      warn: totalTabSwitches > 0,
    },
  ];

  integrityLines.forEach((line, idx) => {
    const ly = y + 58 + idx * 42;
    ctx.fillStyle = '#334155';
    ctx.font = `500 16px ${fontStack}`;
    ctx.fillText(truncateText(ctx, line.label, colW - 210), rightX + 20, ly);
    ctx.textAlign = 'right';
    ctx.fillStyle = line.warn ? '#B45309' : '#047857';
    ctx.font = `700 16px ${monoStack}`;
    ctx.fillText(line.value, rightX + colW - 20, ly);
    ctx.textAlign = 'left';
  });

  // Top supportive home guidance line inside Section 3 card footer
  const topGuidance = p3Report.parentGuidance[0];
  if (topGuidance) {
    ctx.fillStyle = '#0F4C81';
    ctx.font = `600 15px ${fontStack}`;
    ctx.fillText(
      truncateText(ctx, `คำแนะนำช่วยน้อง: ${topGuidance.titleTh}`, colW - 40),
      rightX + 20,
      y + 286
    );
  }

  // Section 4: Recent Completed Exams Table
  y += 348;
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 22px ${fontStack}`;
  const historyHeading = viewDb.historyScope?.hasMore
    ? `4. ประวัติการสอบล่าสุด (แสดง ${Math.min(8, viewDb.history.length)} ชุด จากที่โหลด ${viewDb.history.length} ชุด · มีประวัติเก่าเพิ่ม)`
    : viewDb.history.length > 8
      ? `4. ประวัติการสอบล่าสุด (แสดง 8 ชุดล่าสุด จากทั้งหมด ${viewDb.history.length} ชุด)`
      : `4. ประวัติการสอบล่าสุด (${viewDb.history.length} ชุดสะสม)`;
  ctx.fillText(truncateText(ctx, historyHeading, CANVAS_W - 120), 60, y);

  drawRoundedRect(ctx, 60, y + 18, CANVAS_W - 120, 440, 14);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(62, y + 20, CANVAS_W - 124, 44);
  ctx.fillStyle = '#475569';
  ctx.font = `700 17px ${fontStack}`;
  ctx.fillText('ชุดข้อสอบ', 84, y + 48);
  ctx.fillText('วันเวลาที่ส่ง', 610, y + 48);
  ctx.textAlign = 'right';
  ctx.fillText('คะแนน (%)', 945, y + 48);
  ctx.fillText('เวลาที่ใช้', 1055, y + 48);
  ctx.fillText('สถานะ', 1152, y + 48);
  ctx.textAlign = 'left';

  if (viewDb.history.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = `500 18px ${fontStack}`;
    ctx.fillText('ยังไม่มีรายการสอบที่กดส่งเรียบร้อยแล้ว', 84, y + 108);
  } else {
    viewDb.history.slice(0, 8).forEach((h, idx) => {
      const hy = y + 98 + idx * 45;
      if (idx > 0) {
        ctx.strokeStyle = '#F1F5F9';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(80, hy - 28);
        ctx.lineTo(CANVAS_W - 80, hy - 28);
        ctx.stroke();
      }
      ctx.fillStyle = '#0F172A';
      ctx.font = `600 17px ${fontStack}`;
      ctx.fillText(truncateText(ctx, h.title, 500), 84, hy);

      ctx.fillStyle = '#64748B';
      ctx.font = `400 16px ${fontStack}`;
      ctx.fillText(formatDateTimeTh(h.completedAt ?? h.updatedAt), 610, hy);

      ctx.textAlign = 'right';
      ctx.fillStyle = h.accuracy >= 75 ? '#047857' : h.accuracy >= 50 ? '#B45309' : '#DC2626';
      ctx.font = `700 17px ${monoStack}`;
      ctx.fillText(`${h.score}/${h.totalQuestions} (${h.accuracy}%)`, 945, hy);

      ctx.fillStyle = '#475569';
      ctx.font = `500 16px ${monoStack}`;
      ctx.fillText(formatSeconds(h.elapsedSec), 1055, hy);

      const statusTxt = h.integrity?.violationLocked
        ? 'ล็อก 3x'
        : h.integrity?.idleLocked
          ? 'ล็อก 5 น.'
          : h.integrity?.integrityLevel === 'WARNING'
            ? 'ตรวจสอบ'
            : 'ปกติ';
      ctx.fillStyle = statusTxt === 'ปกติ' ? '#047857' : '#DC2626';
      ctx.font = `700 16px ${fontStack}`;
      ctx.fillText(statusTxt, 1152, hy);
      ctx.textAlign = 'left';
    });
  }

  // Footer Disclaimer
  ctx.fillStyle = '#64748B';
  ctx.font = `400 15px ${fontStack}`;
  const scopeFooter = viewDb.historyScope?.hasMore
    ? ` (ขอบเขตข้อมูลที่โหลด: ${viewDb.history.length} ชุดจากสูงสุด ${viewDb.historyScope.maxLoadedCap} ชุด)`
    : '';
  ctx.fillText(
    truncateText(
      ctx,
      `หมายเหตุ: รายงานนี้สร้างจากผลการสอบจริงในระบบ ${APP_BRAND_NAME} เท่านั้น${scopeFooter}`,
      CANVAS_W - 220
    ),
    60,
    CANVAS_H - 42
  );
  ctx.textAlign = 'right';
  ctx.font = `600 14px ${monoStack}`;
  ctx.fillText(`หน้า 1 / 2 · ${APP_VERSION_TAG}`, CANVAS_W - 60, CANVAS_H - 42);
  ctx.textAlign = 'left';

  const page1Bytes = dataUrlToUint8Array(canvas.toDataURL('image/jpeg', 0.94));

  // ==================== PAGE 2: GRADE-LEVEL (ป.4–ป.6) & WEEKLY EXECUTIVE SUMMARY ====================
  const weekly = computeParentWeeklySummary(
    viewDb,
    analytics,
    viewDb.profile.name || authUser.displayName || 'นักเรียน'
  );

  const canvas2 = document.createElement('canvas');
  canvas2.width = CANVAS_W;
  canvas2.height = CANVAS_H;
  const ctx2 = canvas2.getContext('2d');

  const pages: Array<{ bytes: Uint8Array; width: number; height: number }> = [
    { bytes: page1Bytes, width: CANVAS_W, height: CANVAS_H },
  ];

  if (ctx2) {
    ctx2.fillStyle = '#FFFFFF';
    ctx2.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Page 2 Header Banner
    ctx2.fillStyle = '#0F4C81';
    ctx2.fillRect(0, 0, CANVAS_W, 138);
    ctx2.fillStyle = '#FFFFFF';
    ctx2.font = `700 30px ${fontStack}`;
    ctx2.fillText('สรุปรายสัปดาห์และพัฒนาการแยกระดับชั้น (ป.4 – ป.6)', 60, 62);
    ctx2.fillStyle = '#BAE6FD';
    ctx2.font = `500 19px ${fontStack}`;
    ctx2.fillText(
      `ช่วงวันที่ ${weekly.rangeLabel} · นักเรียน: ${viewDb.profile.name || authUser.displayName}`,
      60,
      102
    );
    ctx2.textAlign = 'right';
    ctx2.fillStyle = '#E0F2FE';
    ctx2.font = `600 17px ${monoStack}`;
    ctx2.fillText(APP_BRAND_NAME, CANVAS_W - 60, 62);
    ctx2.fillText(`หน้า 2 / 2`, CANVAS_W - 60, 102);
    ctx2.textAlign = 'left';

    // Weekly Executive KPI Strip (4 cards)
    let y2 = 172;
    const kpi2W = (CANVAS_W - 120 - 45) / 4;
    const weeklyKpis = [
      {
        label: 'ข้อที่ทำใน 7 วันล่าสุด',
        value: `${weekly.totalQuestionsLast7Days} ข้อ`,
        sub: `${weekly.sessionsLast7Days} ชุดสอบ`,
        accent: '#0F4C81',
      },
      {
        label: 'ความแม่นยำรายสัปดาห์',
        value: `${weekly.accuracyLast7Days}%`,
        sub: 'เฉลี่ย 7 วันล่าสุด',
        accent: weekly.accuracyLast7Days >= 75 ? '#047857' : '#B45309',
      },
      {
        label: 'ความสม่ำเสมอ (Active Days)',
        value: `${weekly.activeDaysCount}/7 วัน`,
        sub: weekly.activeDaysCount >= 5 ? 'วินัยดีเยี่ยม' : 'ควรฝึกเพิ่มอีกนิด',
        accent: '#0F4C81',
      },
      {
        label: 'เวลาฝึกสะสม 7 วัน',
        value: `${weekly.studyMinutesLast7Days} นาที`,
        sub: `เฉลี่ย ${Math.round(weekly.studyMinutesLast7Days / 7)} นาที/วัน`,
        accent: '#334155',
      },
    ];

    weeklyKpis.forEach((k, idx) => {
      const kx = 60 + idx * (kpi2W + 15);
      drawRoundedRect(ctx2, kx, y2, kpi2W, 120, 14);
      ctx2.fillStyle = '#F8FAFC';
      ctx2.fill();
      ctx2.strokeStyle = '#E2E8F0';
      ctx2.lineWidth = 2;
      ctx2.stroke();

      ctx2.fillStyle = '#475569';
      ctx2.font = `600 16px ${fontStack}`;
      ctx2.fillText(k.label, kx + 20, y2 + 34);

      ctx2.fillStyle = k.accent;
      ctx2.font = `700 32px ${monoStack}`;
      ctx2.fillText(k.value, kx + 20, y2 + 78);

      ctx2.fillStyle = '#64748B';
      ctx2.font = `500 15px ${fontStack}`;
      ctx2.fillText(k.sub, kx + 20, y2 + 104);
    });

    // Section 1: Grade-Level Performance Table (ป.4 / ป.5 / ป.6)
    y2 = 332;
    ctx2.fillStyle = '#0F172A';
    ctx2.font = `700 24px ${fontStack}`;
    ctx2.fillText('1. สรุปความคืบหน้าแยกตามระดับชั้น (ป.4 · ป.5 · ป.6)', 60, y2);

    y2 += 24;
    drawRoundedRect(ctx2, 60, y2, CANVAS_W - 120, 275, 14);
    ctx2.fillStyle = '#FFFFFF';
    ctx2.fill();
    ctx2.strokeStyle = '#E2E8F0';
    ctx2.lineWidth = 2;
    ctx2.stroke();

    ctx2.fillStyle = '#F8FAFC';
    ctx2.fillRect(62, y2 + 2, CANVAS_W - 124, 52);
    ctx2.fillStyle = '#475569';
    ctx2.font = `700 17px ${fontStack}`;
    ctx2.fillText('ระดับชั้น', 84, y2 + 34);
    ctx2.textAlign = 'right';
    ctx2.fillText('คลังข้อสอบ', 520, y2 + 34);
    ctx2.fillText('ทำแล้ว (ข้อ)', 690, y2 + 34);
    ctx2.fillText('ชุดสอบ', 815, y2 + 34);
    ctx2.fillText('ความแม่นยำ', 970, y2 + 34);
    ctx2.fillText('ครอบคลุมคลัง', 1148, y2 + 34);
    ctx2.textAlign = 'left';

    weekly.gradeBreakdown.forEach((row, idx) => {
      const ry = y2 + 96 + idx * 66;
      if (idx > 0) {
        ctx2.strokeStyle = '#F1F5F9';
        ctx2.lineWidth = 1.5;
        ctx2.beginPath();
        ctx2.moveTo(80, ry - 36);
        ctx2.lineTo(CANVAS_W - 80, ry - 36);
        ctx2.stroke();
      }
      ctx2.fillStyle = '#0F172A';
      ctx2.font = `700 19px ${fontStack}`;
      ctx2.fillText(row.fullLabel, 84, ry);

      ctx2.textAlign = 'right';
      ctx2.fillStyle = '#475569';
      ctx2.font = `600 18px ${monoStack}`;
      ctx2.fillText(`${row.bankTotal} ข้อ`, 520, ry);
      ctx2.fillText(`${row.attemptedQuestions} ข้อ`, 690, ry);
      ctx2.fillText(`${row.sessionsCount} ชุด`, 815, ry);

      ctx2.fillStyle =
        row.attemptedQuestions === 0
          ? '#94A3B8'
          : row.accuracy >= 75
            ? '#047857'
            : row.accuracy >= 50
              ? '#B45309'
              : '#DC2626';
      ctx2.font = `700 19px ${monoStack}`;
      ctx2.fillText(row.attemptedQuestions > 0 ? `${row.accuracy}%` : 'ยังไม่เริ่ม', 970, ry);

      ctx2.fillStyle = '#0F4C81';
      ctx2.font = `700 18px ${monoStack}`;
      ctx2.fillText(`${row.coveragePct}%`, 1148, ry);
      ctx2.textAlign = 'left';
    });

    // Section 2: 7-Day Daily Practice Bar Chart
    y2 += 318;
    ctx2.fillStyle = '#0F172A';
    ctx2.font = `700 24px ${fontStack}`;
    ctx2.fillText('2. กราฟปริมาณการฝึกทำข้อสอบรายวัน (7 วันล่าสุด)', 60, y2);

    y2 += 24;
    drawRoundedRect(ctx2, 60, y2, CANVAS_W - 120, 340, 14);
    ctx2.fillStyle = '#F8FAFC';
    ctx2.fill();
    ctx2.strokeStyle = '#E2E8F0';
    ctx2.lineWidth = 2;
    ctx2.stroke();

    const maxQ = Math.max(10, ...weekly.dailyActivity.map((d) => d.questionsAttempted));
    const chartLeft = 110;
    const chartBottom = y2 + 268;
    const chartHeight = 195;
    const slotW = (CANVAS_W - 220) / 7;

    // Horizontal grid lines
    ctx2.strokeStyle = '#E2E8F0';
    ctx2.lineWidth = 1.2;
    [0, 0.5, 1].forEach((ratio) => {
      const gy = chartBottom - ratio * chartHeight;
      ctx2.beginPath();
      ctx2.moveTo(chartLeft, gy);
      ctx2.lineTo(CANVAS_W - 100, gy);
      ctx2.stroke();
    });

    weekly.dailyActivity.forEach((day, idx) => {
      const barW = 72;
      const bx = chartLeft + idx * slotW + (slotW - barW) / 2;
      const barH =
        day.questionsAttempted > 0
          ? Math.max(14, Math.round((day.questionsAttempted / maxQ) * chartHeight))
          : 4;
      const by = chartBottom - barH;

      drawRoundedRect(ctx2, bx, by, barW, barH, 8);
      ctx2.fillStyle =
        day.questionsAttempted === 0
          ? '#CBD5E1'
          : day.accuracy >= 75
            ? '#0F4C81'
            : '#D97706';
      ctx2.fill();

      ctx2.textAlign = 'center';
      ctx2.fillStyle = '#0F172A';
      ctx2.font = `700 17px ${monoStack}`;
      ctx2.fillText(`${day.questionsAttempted}`, bx + barW / 2, by - 10);

      ctx2.fillStyle = '#334155';
      ctx2.font = `600 16px ${fontStack}`;
      ctx2.fillText(day.shortLabel, bx + barW / 2, chartBottom + 30);

      ctx2.fillStyle = '#64748B';
      ctx2.font = `500 14px ${monoStack}`;
      ctx2.fillText(
        day.questionsAttempted > 0 ? `${day.accuracy}% · ${day.studyMinutes}น.` : 'พักฝึก',
        bx + barW / 2,
        chartBottom + 52
      );
      ctx2.textAlign = 'left';
    });

    // Section 3: 3-Step Parent Weekly Action Plan
    y2 += 384;
    ctx2.fillStyle = '#0F172A';
    ctx2.font = `700 24px ${fontStack}`;
    ctx2.fillText('3. แผนคำแนะนำสำหรับผู้ปกครองประจำสัปดาห์ถัดไป (Action Plan)', 60, y2);

    y2 += 24;
    weekly.actionPlan.forEach((item, idx) => {
      const cardY = y2 + idx * 145;
      drawRoundedRect(ctx2, 60, cardY, CANVAS_W - 120, 128, 14);
      ctx2.fillStyle = '#FFFFFF';
      ctx2.fill();
      ctx2.strokeStyle = idx === 0 ? '#93C5FD' : '#E2E8F0';
      ctx2.lineWidth = 2;
      ctx2.stroke();

      const tagColor =
        item.priority === 'เร่งด่วน'
          ? '#B91C1C'
          : item.priority === 'เสริมความแม่น'
            ? '#0F4C81'
            : '#047857';

      ctx2.fillStyle = tagColor;
      ctx2.font = `700 16px ${fontStack}`;
      ctx2.fillText(`ขั้นที่ ${idx + 1} · ${item.priority}`, 88, cardY + 34);

      ctx2.fillStyle = '#0F172A';
      ctx2.font = `700 20px ${fontStack}`;
      ctx2.fillText(truncateText(ctx2, item.title, CANVAS_W - 180), 88, cardY + 68);

      ctx2.fillStyle = '#475569';
      ctx2.font = `400 17px ${fontStack}`;
      ctx2.fillText(truncateText(ctx2, item.detail, CANVAS_W - 180), 88, cardY + 102);
    });

    // Page 2 Footer
    ctx2.fillStyle = '#64748B';
    ctx2.font = `400 15px ${fontStack}`;
    ctx2.fillText(
      `รายงานสรุปผู้ปกครองรายสัปดาห์ · ${APP_BRAND_NAME} · สร้างเมื่อ ${formatDateTimeTh(new Date().toISOString())}`,
      60,
      CANVAS_H - 42
    );
    ctx2.textAlign = 'right';
    ctx2.font = `600 14px ${monoStack}`;
    ctx2.fillText(`หน้า 2 / 2 · ${APP_VERSION_TAG}`, CANVAS_W - 60, CANVAS_H - 42);
    ctx2.textAlign = 'left';

    const page2Bytes = dataUrlToUint8Array(canvas2.toDataURL('image/jpeg', 0.94));
    pages.push({ bytes: page2Bytes, width: CANVAS_W, height: CANVAS_H });
  }

  const pdfBlob = buildPdfFromJpegPages(pages);

  const safeName = (viewDb.profile.name || 'Student').replace(/[^\u0E00-\u0E7Fa-zA-Z0-9_-]+/g, '_');
  const url = URL.createObjectURL(pdfBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Parent_Report_${safeName}_${getBangkokDateKey()}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
