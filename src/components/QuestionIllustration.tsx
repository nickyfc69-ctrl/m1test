import React, { useState } from 'react';
import { ZoomIn, ZoomOut, X, Maximize2 } from 'lucide-react';
import { IllustrationType } from '../types/exam';

interface QuestionIllustrationProps {
  type: IllustrationType;
  data?: Record<string, unknown>;
  caption?: string;
  compact?: boolean;
}

const str = (v: unknown, fallback = ''): string => (v === undefined || v === null ? fallback : String(v));
const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

function renderGeometrySvg(data: Record<string, unknown>): React.ReactNode {
  const shape = str(data.shape, 'rectangle');
  const title = str(data.title, 'แผนภาพเรขาคณิต');

  if (shape === 'trapezoid') {
    const top = str(data.top, 'a');
    const bottom = str(data.bottom, 'b');
    const height = str(data.height, 'h = ?');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <polygon points="130,46 290,46 345,154 75,154" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <line x1="130" y1="46" x2="130" y2="154" stroke="#DC2626" strokeWidth="2" strokeDasharray="5,4" />
        <rect x="130" y="142" width="12" height="12" fill="none" stroke="#DC2626" strokeWidth="1.5" />
        <text x="210" y="34" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="600">{top}</text>
        <text x="210" y="176" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="600">{bottom}</text>
        <text x="142" y="106" fill="#DC2626" fontSize="13" fontWeight="600">{height}</text>
      </svg>
    );
  }

  if (shape === 'circle') {
    const label = str(data.radiusLabel, 'r');
    const note = str(data.note, '');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <circle cx="210" cy="100" r="68" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <circle cx="210" cy="100" r="3.5" fill="#0F4C81" />
        <line x1="210" y1="100" x2="278" y2="100" stroke="#DC2626" strokeWidth="2.2" />
        <text x="244" y="92" textAnchor="middle" fill="#DC2626" fontSize="13" fontWeight="600">{label}</text>
        {note && <text x="210" y="188" textAnchor="middle" fill="#334155" fontSize="12">{note}</text>}
      </svg>
    );
  }

  if (shape === 'semicircle') {
    const label = str(data.radiusLabel, 'r');
    const note = str(data.note, '');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <path d="M 110 142 A 100 100 0 0 1 310 142 Z" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <circle cx="210" cy="142" r="3.5" fill="#0F4C81" />
        <line x1="210" y1="142" x2="310" y2="142" stroke="#DC2626" strokeWidth="2.4" />
        <text x="260" y="132" textAnchor="middle" fill="#DC2626" fontSize="13" fontWeight="700">{label}</text>
        <text x="210" y="162" textAnchor="middle" fill="#475569" fontSize="11.5">เส้นผ่านศูนย์กลาง = 2r</text>
        {note && <text x="210" y="186" textAnchor="middle" fill="#334155" fontSize="12">{note}</text>}
      </svg>
    );
  }

  if (shape === 'annulus') {
    const outerLabel = str(data.outerRadiusLabel, 'R');
    const innerLabel = str(data.innerRadiusLabel, 'r');
    const note = str(data.note, '');
    return (
      <svg viewBox="0 0 420 210" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="210" fill="#F8FAFC" rx="8" />
        <circle cx="210" cy="100" r="74" fill="#BAE6FD" stroke="#0F4C81" strokeWidth="2.4" />
        <circle cx="210" cy="100" r="46" fill="#FFFFFF" stroke="#0284C7" strokeWidth="2" />
        <circle cx="210" cy="100" r="3.2" fill="#0F4C81" />
        <line x1="210" y1="100" x2="284" y2="100" stroke="#DC2626" strokeWidth="2.2" />
        <text x="258" y="92" textAnchor="middle" fill="#DC2626" fontSize="12" fontWeight="700">{outerLabel}</text>
        <line x1="210" y1="100" x2="210" y2="54" stroke="#0284C7" strokeWidth="2.2" />
        <text x="196" y="78" textAnchor="end" fill="#0284C7" fontSize="12" fontWeight="700">{innerLabel}</text>
        {note && <text x="210" y="196" textAnchor="middle" fill="#334155" fontSize="12">{note}</text>}
      </svg>
    );
  }

  if (shape === 'regular_polygon') {
    const sides = Math.max(3, Math.min(16, Math.round(num(data.sides, 6))));
    const label = str(data.label, `รูป ${sides} เหลี่ยมด้านเท่า`);
    const note = str(data.note, '');
    const cx = 210;
    const cy = 98;
    const r = 64;
    const pts = Array.from({ length: sides })
      .map((_, i) => {
        const theta = -Math.PI / 2 + (2 * Math.PI * i) / sides;
        return `${(cx + r * Math.cos(theta)).toFixed(1)},${(cy + r * Math.sin(theta)).toFixed(1)}`;
      })
      .join(' ');
    return (
      <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="205" fill="#F8FAFC" rx="8" />
        <text x="210" y="22" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="600">{label}</text>
        <polygon points={pts} fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.4" />
        <circle cx={cx} cy={cy} r="2.8" fill="#64748B" />
        <text x={cx} y={cy + 6} textAnchor="middle" fill="#0F4C81" fontSize="12.5" fontWeight="700">n = {sides}</text>
        {note && <text x="210" y="188" textAnchor="middle" fill="#DC2626" fontSize="12.5" fontWeight="600">{note}</text>}
      </svg>
    );
  }

  if (shape === 'right_triangle') {
    const base = str(data.base, 'a');
    const height = str(data.height, 'b');
    const hyp = str(data.hyp, 'c');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <polygon points="105,158 315,158 105,42" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <rect x="105" y="144" width="14" height="14" fill="none" stroke="#0F4C81" strokeWidth="1.8" />
        <text x="210" y="178" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="600">{base}</text>
        <text x="94" y="106" textAnchor="end" fill="#0F172A" fontSize="14" fontWeight="600">{height}</text>
        <text x="228" y="92" fill="#0F4C81" fontSize="14" fontWeight="600">{hyp}</text>
      </svg>
    );
  }

  if (shape === 'cuboid') {
    const w = str(data.w, 'W');
    const l = str(data.l, 'L');
    const h = str(data.h, 'H');
    const fillRatio = Math.max(0, Math.min(1, num(data.fillRatio, 0)));
    const waterHeight = Math.round(78 * fillRatio);
    return (
      <svg viewBox="0 0 420 210" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="210" fill="#F8FAFC" rx="8" />
        {/* Back face */}
        <polygon points="145,42 305,42 305,120 145,120" fill="#F1F5F9" stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="4,4" />
        {/* Optional water volume */}
        {fillRatio > 0 && (
          <polygon
            points={`105,${158 - waterHeight} 265,${158 - waterHeight} 265,158 105,158`}
            fill="#BAE6FD"
            opacity="0.8"
          />
        )}
        {/* Front & top & side */}
        <polygon points="105,80 265,80 265,158 105,158" fill={fillRatio > 0 ? 'none' : '#E0F2FE'} stroke="#0F4C81" strokeWidth="2.2" />
        <polygon points="105,80 145,42 305,42 265,80" fill="#DBEAFE" opacity="0.55" stroke="#0F4C81" strokeWidth="2" />
        <polygon points="265,80 305,42 305,120 265,158" fill="#BFDBFE" opacity="0.55" stroke="#0F4C81" strokeWidth="2" />
        <text x="185" y="178" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="600">{l}</text>
        <text x="298" y="152" fill="#0F172A" fontSize="13" fontWeight="600">{w}</text>
        <text x="95" y="122" textAnchor="end" fill="#0F172A" fontSize="13" fontWeight="600">{h}</text>
      </svg>
    );
  }

  if (shape === 'parallel_angles') {
    const a1 = str(data.angle1, 'x°');
    const a2 = str(data.angle2, 'y°');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <line x1="60" y1="68" x2="360" y2="68" stroke="#0F4C81" strokeWidth="2.5" />
        <line x1="60" y1="138" x2="360" y2="138" stroke="#0F4C81" strokeWidth="2.5" />
        <line x1="150" y1="24" x2="275" y2="180" stroke="#DC2626" strokeWidth="2.2" />
        <text x="206" y="60" fill="#0F172A" fontSize="14" fontWeight="600">{a1}</text>
        <text x="255" y="130" fill="#DC2626" fontSize="14" fontWeight="600">{a2}</text>
        <text x="345" y="60" fill="#475569" fontSize="11">L₁ // L₂</text>
      </svg>
    );
  }

  // Default: rectangle / shaded composite
  const w = str(data.width, 'กว้าง');
  const h = str(data.height, 'ยาว');
  const shaded = Boolean(data.shadedTriangle);
  return (
    <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height="200" fill="#F8FAFC" rx="8" />
      <rect x="95" y="42" width="230" height="114" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="2.5" />
      {shaded && (
        <polygon points="95,156 325,156 210,42" fill="#BAE6FD" stroke="#0284C7" strokeWidth="2" />
      )}
      <text x="210" y="176" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="600">{w}</text>
      <text x="84" y="102" textAnchor="end" fill="#0F172A" fontSize="14" fontWeight="600">{h}</text>
      {shaded && <text x="210" y="128" textAnchor="middle" fill="#0F4C81" fontSize="12" fontWeight="600">พื้นที่แรเงา = ?</text>}
    </svg>
  );
}

function renderBarModelSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'Singapore Math Bar Model');
  const proportionalMode = Boolean(data.proportionalMode);
  const bars = Array.isArray(data.bars)
    ? (data.bars as Array<{ label: string; units: number; valuePercent?: number; isUnknown?: boolean; note?: string; color?: string }>)
    : [
        { label: 'ส่วนที่ 1', units: 3, note: '?' },
        { label: 'ส่วนที่ 2', units: 5, note: '?' },
      ];
  const totalLabel = str(data.totalLabel, '');
  const svgHeight = Math.max(150, 56 + bars.length * 46);

  if (proportionalMode) {
    const maxPct = Math.max(100, ...bars.map((b) => num(b.valuePercent ?? b.units, 100)));
    const maxBarPx = 200;
    return (
      <svg viewBox={`0 0 440 ${svgHeight}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={svgHeight} fill="#F8FAFC" rx="8" />
        <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
        {bars.map((b, idx) => {
          const y = 46 + idx * 44;
          const pct = Math.max(10, num(b.valuePercent ?? b.units, 100));
          const barW = Math.round((pct / maxPct) * maxBarPx);
          const isUnknown = Boolean(b.isUnknown);
          const fill = isUnknown ? '#FEF3C7' : idx === 0 ? '#E0F2FE' : '#DCFCE7';
          const stroke = isUnknown ? '#D97706' : idx === 0 ? '#0284C7' : '#059669';
          return (
            <g key={idx}>
              <text x="18" y={y + 19} fill="#334155" fontSize="12" fontWeight="600">
                {b.label}
              </text>
              <rect
                x={92}
                y={y}
                width={isUnknown ? 120 : barW}
                height="28"
                rx="4"
                fill={fill}
                stroke={stroke}
                strokeWidth="1.8"
                strokeDasharray={isUnknown ? '5,3' : undefined}
              />
              {isUnknown && (
                <text x={152} y={y + 19} textAnchor="middle" fill="#B45309" fontSize="13" fontWeight="700">
                  ?
                </text>
              )}
              {b.note && (
                <text x={92 + (isUnknown ? 120 : barW) + 8} y={y + 19} fill="#0F172A" fontSize="11.5" fontWeight="600">
                  {b.note}
                </text>
              )}
            </g>
          );
        })}
        {totalLabel && (
          <text x="422" y={svgHeight - 14} textAnchor="end" fill="#0F4C81" fontSize="12" fontWeight="600">
            {totalLabel}
          </text>
        )}
      </svg>
    );
  }

  const maxUnits = Math.max(1, ...bars.map((b) => num(b.units, 1)));
  const unitWidth = Math.min(44, Math.floor(230 / maxUnits));

  return (
    <svg viewBox={`0 0 440 ${svgHeight}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={svgHeight} fill="#F8FAFC" rx="8" />
      <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
      {bars.map((b, idx) => {
        const y = 46 + idx * 44;
        const uCount = Math.max(1, Math.min(10, Math.round(num(b.units, 1))));
        const fill = b.color || (idx % 2 === 0 ? '#E0F2FE' : '#DCFCE7');
        const stroke = idx % 2 === 0 ? '#0284C7' : '#059669';
        return (
          <g key={idx}>
            <text x="18" y={y + 19} fill="#334155" fontSize="12" fontWeight="600">
              {b.label}
            </text>
            {Array.from({ length: uCount }).map((_, u) => (
              <rect
                key={u}
                x={108 + u * unitWidth}
                y={y}
                width={unitWidth}
                height="28"
                fill={fill}
                stroke={stroke}
                strokeWidth="1.6"
              />
            ))}
            {b.note && (
              <text x={116 + uCount * unitWidth} y={y + 19} fill="#0F172A" fontSize="12" fontWeight="600">
                {b.note}
              </text>
            )}
          </g>
        );
      })}
      {totalLabel && (
        <text x="422" y={svgHeight - 14} textAnchor="end" fill="#0F4C81" fontSize="12" fontWeight="600">
          {totalLabel}
        </text>
      )}
    </svg>
  );
}

function renderFractionNumberLineSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'เส้นจำนวนและเศษส่วน');
  const start = str(data.start, '0');
  const end = str(data.end, '1');
  const divisions = Math.max(2, Math.min(12, Math.round(num(data.divisions, 8))));
  const highlightStep = num(data.highlightStep, Math.floor(divisions / 2));
  const markerLabel = str(data.markerLabel, 'P = ?');

  const x0 = 46;
  const x1 = 374;
  const stepPx = (x1 - x0) / divisions;
  const mx = x0 + stepPx * Math.max(0, Math.min(divisions, highlightStep));

  return (
    <svg viewBox="0 0 420 155" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height="155" fill="#F8FAFC" rx="8" />
      <text x="20" y="28" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
      {/* Fraction bar */}
      {Array.from({ length: divisions }).map((_, i) => (
        <rect
          key={i}
          x={x0 + i * stepPx}
          y="46"
          width={stepPx}
          height="22"
          fill={i < highlightStep ? '#BAE6FD' : '#FFFFFF'}
          stroke="#0F4C81"
          strokeWidth="1.4"
        />
      ))}
      {/* Number line */}
      <line x1={x0} y1="108" x2={x1} y2="108" stroke="#0F172A" strokeWidth="2.2" />
      {Array.from({ length: divisions + 1 }).map((_, i) => {
        const tx = x0 + i * stepPx;
        return (
          <line key={i} x1={tx} y1="101" x2={tx} y2="115" stroke="#0F172A" strokeWidth={i === 0 || i === divisions ? '2.2' : '1.4'} />
        );
      })}
      <circle cx={mx} cy="108" r="5" fill="#DC2626" />
      <text x={mx} y="92" textAnchor="middle" fill="#DC2626" fontSize="12" fontWeight="700">{markerLabel}</text>
      <text x={x0} y="135" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="600">{start}</text>
      <text x={x1} y="135" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="600">{end}</text>
    </svg>
  );
}

function renderCircuitSvg(data: Record<string, unknown>): React.ReactNode {
  const mode = str(data.mode, 'parallel');
  const title = str(data.title, 'แผนภาพวงจรไฟฟ้า');
  const voltage = str(data.voltage, '3V');
  const note = str(data.note, '');

  return (
    <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height="200" fill="#F8FAFC" rx="8" />
      <text x="18" y="24" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
      {/* Battery on left */}
      <line x1="65" y1="60" x2="65" y2="95" stroke="#0F172A" strokeWidth="2.2" />
      <line x1="50" y1="95" x2="80" y2="95" stroke="#0F4C81" strokeWidth="3" />
      <line x1="57" y1="106" x2="73" y2="106" stroke="#0F4C81" strokeWidth="2" />
      <line x1="65" y1="106" x2="65" y2="155" stroke="#0F172A" strokeWidth="2.2" />
      <text x="44" y="104" textAnchor="end" fill="#0F4C81" fontSize="12" fontWeight="600">{voltage}</text>

      {mode === 'series_parallel' ? (
        <>
          {/* Top wire with series bulb A */}
          <line x1="65" y1="60" x2="215" y2="60" stroke="#0F172A" strokeWidth="2.2" />
          <circle cx="140" cy="60" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="140" y="64" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">A</text>
          {/* Parallel split to B (upper) and C (lower) */}
          <line x1="215" y1="60" x2="215" y2="122" stroke="#0F172A" strokeWidth="2" />
          <line x1="215" y1="60" x2="345" y2="60" stroke="#0F172A" strokeWidth="2" />
          <line x1="215" y1="122" x2="345" y2="122" stroke="#0F172A" strokeWidth="2" />
          <circle cx="280" cy="60" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="280" y="64" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">B</text>
          <circle cx="280" cy="122" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="280" y="126" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">C</text>
          {/* Rejoin & return wire */}
          <line x1="345" y1="60" x2="345" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="65" y1="155" x2="345" y2="155" stroke="#0F172A" strokeWidth="2.2" />
        </>
      ) : mode === 'parallel' ? (
        <>
          <line x1="65" y1="60" x2="340" y2="60" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="65" y1="155" x2="340" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          {/* Branch 1 */}
          <line x1="185" y1="60" x2="185" y2="155" stroke="#0F172A" strokeWidth="2" />
          <circle cx="185" cy="108" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="185" y="112" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">L1</text>
          {/* Branch 2 */}
          <line x1="305" y1="60" x2="305" y2="155" stroke="#0F172A" strokeWidth="2" />
          <circle cx="305" cy="108" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="305" y="112" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">L2</text>
        </>
      ) : (
        <>
          <line x1="65" y1="60" x2="340" y2="60" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="340" y1="60" x2="340" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="65" y1="155" x2="340" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          <circle cx="165" cy="60" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="165" y="64" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">L1</text>
          <circle cx="260" cy="60" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="260" y="64" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">L2</text>
        </>
      )}
      {note && <text x="210" y="185" textAnchor="middle" fill="#475569" fontSize="12">{note}</text>}
    </svg>
  );
}

function renderScienceExperimentSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'ชุดการทดลองวิทยาศาสตร์');
  const leftLabel = str(data.leftLabel, 'ชุดทดลอง A');
  const rightLabel = str(data.rightLabel, 'ชุดทดลอง B');
  const leftDetail = str(data.leftDetail, 'เงื่อนไข 1');
  const rightDetail = str(data.rightDetail, 'เงื่อนไข 2');
  const note = str(data.note, '');

  return (
    <svg viewBox="0 0 420 190" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height="190" fill="#F8FAFC" rx="8" />
      <text x="18" y="24" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
      {/* Beaker A */}
      <rect x="65" y="54" width="110" height="82" rx="6" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2" />
      <text x="120" y="88" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="700">{leftLabel}</text>
      <text x="120" y="110" textAnchor="middle" fill="#334155" fontSize="11">{leftDetail}</text>
      {/* Arrow */}
      <text x="210" y="100" textAnchor="middle" fill="#64748B" fontSize="16" fontWeight="700">vs</text>
      {/* Beaker B */}
      <rect x="245" y="54" width="110" height="82" rx="6" fill="#DCFCE7" stroke="#059669" strokeWidth="2" />
      <text x="300" y="88" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="700">{rightLabel}</text>
      <text x="300" y="110" textAnchor="middle" fill="#334155" fontSize="11">{rightDetail}</text>
      {note && <text x="210" y="168" textAnchor="middle" fill="#475569" fontSize="12">{note}</text>}
    </svg>
  );
}

function renderHumanBodySvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'แผนภาพระบบร่างกาย / ชีววิทยา');
  const steps = Array.isArray(data.steps)
    ? (data.steps as string[])
    : ['อวัยวะที่ 1', 'อวัยวะที่ 2', 'อวัยวะที่ 3', 'อวัยวะที่ 4'];
  const highlightIndex = num(data.highlightIndex, -1);

  return (
    <svg viewBox="0 0 440 165" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height="165" fill="#F8FAFC" rx="8" />
      <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
      {steps.slice(0, 4).map((step, i) => {
        const x = 18 + i * 104;
        const isHi = i === highlightIndex;
        return (
          <g key={i}>
            <rect
              x={x}
              y="56"
              width="86"
              height="60"
              rx="8"
              fill={isHi ? '#FEE2E2' : '#FFFFFF'}
              stroke={isHi ? '#DC2626' : '#0F4C81'}
              strokeWidth={isHi ? '2.2' : '1.6'}
            />
            <text x={x + 43} y="90" textAnchor="middle" fill="#0F172A" fontSize="11.5" fontWeight="600">
              {step}
            </text>
            {i < steps.slice(0, 4).length - 1 && (
              <line x1={x + 88} y1="86" x2={x + 101} y2="86" stroke="#64748B" strokeWidth="2" />
            )}
          </g>
        );
      })}
      <text x="220" y="144" textAnchor="middle" fill="#475569" fontSize="11.5">
        {str(data.note, 'พิจารณาลำดับและหน้าที่ของโครงสร้างที่ระบุในแผนภาพ')}
      </text>
    </svg>
  );
}

function renderChartTableSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'ตารางและแผนภูมิข้อมูล');
  const bars = Array.isArray(data.bars)
    ? (data.bars as Array<{ label: string; value: number }>)
    : null;

  if (bars && bars.length > 0) {
    const maxVal = Math.max(1, ...bars.map((b) => num(b.value, 0)));
    const barW = Math.min(54, Math.floor(300 / bars.length) - 10);
    return (
      <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="205" fill="#F8FAFC" rx="8" />
        <text x="18" y="24" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
        <line x1="48" y1="164" x2="390" y2="164" stroke="#334155" strokeWidth="1.8" />
        <line x1="48" y1="42" x2="48" y2="164" stroke="#334155" strokeWidth="1.8" />
        {bars.map((b, i) => {
          const h = Math.round((num(b.value, 0) / maxVal) * 104);
          const x = 66 + i * (barW + 18);
          const y = 164 - h;
          return (
            <g key={i}>
              <rect x={x} y={y} width={barW} height={h} fill="#0284C7" rx="3" />
              <text x={x + barW / 2} y={y - 6} textAnchor="middle" fill="#0F172A" fontSize="11.5" fontWeight="600">
                {b.value}
              </text>
              <text x={x + barW / 2} y="182" textAnchor="middle" fill="#475569" fontSize="11">
                {b.label}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }

  const headers = Array.isArray(data.headers) ? (data.headers as string[]) : ['รายการ', 'ค่าข้อมูล'];
  const rows = Array.isArray(data.rows) ? (data.rows as string[][]) : [];
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">
        {title}
      </div>
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600">
            {headers.map((h, i) => (
              <th key={i} className="px-3 py-2 font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r, rIdx) => (
            <tr key={rIdx}>
              {r.map((cell, cIdx) => (
                <td key={cIdx} className="px-3 py-2 font-mono text-slate-800 tabular-nums">{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function renderMapTimelineSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'เส้นเวลา / แผนภาพภูมิศาสตร์');
  const events = Array.isArray(data.events)
    ? (data.events as Array<{ year: string; label: string }>)
    : [
        { year: 'พ.ศ. 1792', label: 'สุโขทัย' },
        { year: 'พ.ศ. 1893', label: 'อยุธยา' },
        { year: 'พ.ศ. 2310', label: 'ธนบุรี' },
        { year: 'พ.ศ. 2325', label: 'รัตนโกสินทร์' },
      ];

  return (
    <svg viewBox="0 0 440 150" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height="150" fill="#F8FAFC" rx="8" />
      <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
      <line x1="36" y1="82" x2="404" y2="82" stroke="#0F4C81" strokeWidth="2.5" />
      {events.slice(0, 4).map((ev, i) => {
        const cx = 64 + i * 104;
        return (
          <g key={i}>
            <circle cx={cx} cy="82" r="7" fill="#0F4C81" />
            <text x={cx} y="62" textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="700">
              {ev.year}
            </text>
            <text x={cx} y="108" textAnchor="middle" fill="#1E293B" fontSize="11.5" fontWeight="600">
              {ev.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function renderEnglishSceneCard(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'NOTICE');
  const lines = Array.isArray(data.lines) ? (data.lines as string[]) : [];
  const footer = str(data.footer, '');
  return (
    <div className="rounded-lg border border-slate-300 bg-white p-4">
      <div className="border-b border-slate-200 pb-2 text-center font-display text-sm font-bold tracking-wide text-[#0F4C81]">
        {title}
      </div>
      <div className="mt-2.5 space-y-1 text-xs leading-relaxed text-slate-800 sm:text-sm">
        {lines.map((line, i) => (
          <div key={i}>{line}</div>
        ))}
      </div>
      {footer && (
        <div className="mt-2.5 border-t border-slate-100 pt-2 text-xs font-medium text-slate-500">
          {footer}
        </div>
      )}
    </div>
  );
}

function renderThaiReadingCard(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'บทอ่าน / ผังฉันทลักษณ์');
  const passage = str(data.passage, '');
  const subnote = str(data.note, '');
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-4">
      <div className="text-xs font-semibold text-amber-900">{title}</div>
      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-900">{passage}</p>
      {subnote && <div className="mt-2 text-xs text-slate-600">{subnote}</div>}
    </div>
  );
}

function renderAptitudePatternSvg(data: Record<string, unknown>): React.ReactNode {
  const variant = str(data.variant, 'number_matrix');
  const title = str(data.title, 'แผนภาพความถนัดและเหตุผล');

  if (variant === 'number_matrix') {
    const rows = Array.isArray(data.rows) ? (data.rows as string[][]) : [];
    return (
      <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="205" fill="#F8FAFC" rx="8" />
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">
          {title}
        </text>
        {rows.slice(0, 3).map((row, r) =>
          row.slice(0, 3).map((cell, c) => {
            const x = 105 + c * 70;
            const y = 38 + r * 48;
            const isUnknown = cell === '?';
            return (
              <g key={`${r}-${c}`}>
                <rect
                  x={x}
                  y={y}
                  width="64"
                  height="42"
                  rx="6"
                  fill={isUnknown ? '#EDE9FE' : '#FFFFFF'}
                  stroke={isUnknown ? '#7C3AED' : '#94A3B8'}
                  strokeWidth={isUnknown ? 2.4 : 1.5}
                />
                <text
                  x={x + 32}
                  y={y + 27}
                  textAnchor="middle"
                  fill={isUnknown ? '#6D28D9' : '#0F172A'}
                  fontSize="16"
                  fontWeight="700"
                >
                  {cell}
                </text>
              </g>
            );
          })
        )}
      </svg>
    );
  }

  if (variant === 'rotation_sequence') {
    const angles = Array.isArray(data.angles) ? (data.angles as number[]) : [0, 90, 180];
    return (
      <svg viewBox="0 0 420 175" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="175" fill="#F8FAFC" rx="8" />
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">
          {title}
        </text>
        {[0, 1, 2, 3].map((idx) => {
          const cx = 62 + idx * 98;
          const cy = 96;
          const isQ = idx === 3;
          const deg = angles[idx] ?? 0;
          return (
            <g key={idx}>
              <rect
                x={cx - 38}
                y={cy - 38}
                width="76"
                height="76"
                rx="10"
                fill={isQ ? '#EDE9FE' : '#FFFFFF'}
                stroke={isQ ? '#7C3AED' : '#CBD5E1'}
                strokeWidth={isQ ? 2.2 : 1.5}
              />
              {isQ ? (
                <text x={cx} y={cy + 8} textAnchor="middle" fill="#6D28D9" fontSize="24" fontWeight="700">
                  ?
                </text>
              ) : (
                <g transform={`rotate(${deg} ${cx} ${cy})`}>
                  <circle cx={cx} cy={cy} r="24" fill="#F5F3FF" stroke="#C4B5FD" strokeWidth="1.2" />
                  <line x1={cx} y1={cy + 16} x2={cx} y2={cy - 14} stroke="#5B21B6" strokeWidth="3.2" strokeLinecap="round" />
                  <polygon points={`${cx},${cy - 22} ${cx - 7},${cy - 10} ${cx + 7},${cy - 10}`} fill="#7C3AED" />
                </g>
              )}
              <text x={cx} y={156} textAnchor="middle" fill="#475569" fontSize="11" fontWeight="600">
                ภาพที่ {idx + 1}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }

  if (variant === 'dot_growth') {
    const counts = Array.isArray(data.counts) ? (data.counts as number[]) : [1, 3, 6, 10];
    const askStep = num(data.askStep, 6);
    return (
      <svg viewBox="0 0 420 180" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="180" fill="#F8FAFC" rx="8" />
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="12.5" fontWeight="600">
          {title}
        </text>
        {counts.slice(0, 4).map((cnt, idx) => {
          const x = 22 + idx * 78;
          const drawDots = Math.min(cnt, 16);
          const cols = Math.ceil(Math.sqrt(drawDots));
          return (
            <g key={idx}>
              <rect x={x} y="40" width="68" height="86" rx="8" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.4" />
              {Array.from({ length: drawDots }).map((_, di) => {
                const r = Math.floor(di / cols);
                const c = di % cols;
                const dx = x + 34 + (c - (cols - 1) / 2) * 12;
                const dy = 60 + r * 12;
                return <circle key={di} cx={dx} cy={dy} r="3.6" fill="#7C3AED" />;
              })}
              <text x={x + 34} y="146" textAnchor="middle" fill="#0F172A" fontSize="12" fontWeight="700">
                {cnt}
              </text>
              <text x={x + 34} y="162" textAnchor="middle" fill="#64748B" fontSize="10.5">
                รูปที่ {idx + 1}
              </text>
            </g>
          );
        })}
        <g>
          <rect x="336" y="40" width="68" height="86" rx="8" fill="#EDE9FE" stroke="#7C3AED" strokeWidth="2" />
          <text x="370" y="92" textAnchor="middle" fill="#6D28D9" fontSize="22" fontWeight="700">
            ?
          </text>
          <text x="370" y="146" textAnchor="middle" fill="#6D28D9" fontSize="11.5" fontWeight="700">
            รูปที่ {askStep}
          </text>
        </g>
      </svg>
    );
  }

  if (variant === 'cube_net') {
    const faces = Array.isArray(data.faces)
      ? (data.faces as string[])
      : ['1', '2', '3', '4', '5', '6'];
    const highlight = str(data.highlight, faces[0]);
    // Cross net: [top(1,0), left(0,1), center(1,1), right(2,1), bottom(1,2), farBottom(1,3)]
    const coords: Array<[number, number]> = [
      [1, 0],
      [0, 1],
      [1, 1],
      [2, 1],
      [1, 2],
      [1, 3],
    ];
    return (
      <svg viewBox="0 0 420 225" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="225" fill="#F8FAFC" rx="8" />
        <text x="210" y="22" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">
          {title}
        </text>
        {coords.map(([cx, cy], idx) => {
          const x = 144 + cx * 44;
          const y = 34 + cy * 44;
          const f = faces[idx] ?? '';
          const isHl = f === highlight;
          return (
            <g key={idx}>
              <rect
                x={x}
                y={y}
                width="44"
                height="44"
                fill={isHl ? '#EDE9FE' : '#FFFFFF'}
                stroke={isHl ? '#7C3AED' : '#334155'}
                strokeWidth={isHl ? 2.5 : 1.6}
              />
              <text
                x={x + 22}
                y={y + 28}
                textAnchor="middle"
                fill={isHl ? '#6D28D9' : '#0F172A'}
                fontSize="16"
                fontWeight="700"
              >
                {f}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }

  // spatial_grid (3x3)
  const markedRow = num(data.markedRow, 0);
  const markedCol = num(data.markedCol, 0);
  const opLabel = str(data.opLabel, '');
  return (
    <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height="205" fill="#F8FAFC" rx="8" />
      <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="12.5" fontWeight="600">
        {title}
      </text>
      {[0, 1, 2].map((r) =>
        [0, 1, 2].map((c) => {
          const x = 144 + c * 44;
          const y = 40 + r * 44;
          const marked = r === markedRow && c === markedCol;
          return (
            <rect
              key={`${r}-${c}`}
              x={x}
              y={y}
              width="44"
              height="44"
              fill={marked ? '#7C3AED' : '#FFFFFF'}
              stroke="#475569"
              strokeWidth="1.5"
            />
          );
        })
      )}
      {opLabel && (
        <text x="210" y="192" textAnchor="middle" fill="#5B21B6" fontSize="11.5" fontWeight="600">
          การแปลง: {opLabel}
        </text>
      )}
    </svg>
  );
}

export const QuestionIllustration: React.FC<QuestionIllustrationProps> = ({
  type,
  data,
  caption,
  compact = false,
}) => {
  const [zoomOpen, setZoomOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);

  if (type === 'none' || !data) return null;

  const renderBody = () => {
    switch (type) {
      case 'geometry':
        return renderGeometrySvg(data);
      case 'bar_model':
        return renderBarModelSvg(data);
      case 'fraction_number_line':
        return renderFractionNumberLineSvg(data);
      case 'circuit':
        return renderCircuitSvg(data);
      case 'science_experiment':
        return renderScienceExperimentSvg(data);
      case 'human_body':
        return renderHumanBodySvg(data);
      case 'chart_table':
        return renderChartTableSvg(data);
      case 'map_timeline':
        return renderMapTimelineSvg(data);
      case 'english_scene':
        return renderEnglishSceneCard(data);
      case 'thai_reading':
        return renderThaiReadingCard(data);
      case 'aptitude_pattern':
        return renderAptitudePatternSvg(data);
      default:
        return null;
    }
  };

  return (
    <>
      <div className={`rounded-xl border border-slate-200 bg-slate-50/60 ${compact ? 'p-2.5' : 'p-3.5'}`}>
        <div className="mx-auto max-w-[460px]">{renderBody()}</div>
        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500">
          <span className="truncate">{caption || str(data.caption, 'แผนภาพประกอบโจทย์ (แตะเพื่อขยาย)')}</span>
          <button
            type="button"
            onClick={() => {
              setZoomScale(1);
              setZoomOpen(true);
            }}
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            ขยายภาพ
          </button>
        </div>
      </div>

      {zoomOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-slate-900/80 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="ขยายแผนภาพประกอบโจทย์"
        >
          <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2 rounded-t-xl bg-white px-4 py-3">
            <span className="text-sm font-semibold text-slate-900">
              ขยายแผนภาพ ({Math.round(zoomScale * 100)}%)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoomScale((z) => Math.max(1, Math.round((z - 0.25) * 100) / 100))}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                aria-label="ย่อภาพ"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoomScale((z) => Math.min(2.25, Math.round((z + 0.25) * 100) / 100))}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                aria-label="ขยายภาพเพิ่ม"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                aria-label="ปิดหน้าต่างขยายภาพ"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mx-auto flex-1 w-full max-w-3xl overflow-auto rounded-b-xl bg-slate-50 p-4">
            <div
              style={{
                transform: `scale(${zoomScale})`,
                transformOrigin: 'top center',
              }}
              className="mx-auto max-w-xl transition-transform"
            >
              {renderBody()}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
