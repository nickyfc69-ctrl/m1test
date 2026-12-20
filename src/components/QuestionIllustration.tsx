import React, { useState } from 'react';
import { ZoomIn, ZoomOut, X, Maximize2 } from 'lucide-react';
import { IllustrationType } from '../types/exam';

interface QuestionIllustrationProps {
  type: IllustrationType;
  data?: Record<string, unknown>;
  caption?: string;
  compact?: boolean;
}

/* ------------------------------------------------------------------ */
/* Helpers — every renderer is data-driven and defensive: missing or  */
/* invalid data degrades to a generic fallback, numbers are clamped,  */
/* and all text goes through React (auto-escaped).                    */
/*                                                                    */
/* Common data fields (all illustration types):                       */
/*   title      heading shown inside the figure                       */
/*   altText    screen-reader label (falls back to title)             */
/*   caption    caption under the figure                              */
/*   note       small note line inside the figure                     */
/*   notToScale true -> shows "ภาพไม่ตามมาตราส่วน" under the figure    */
/*   unit       unit appended to numeric dimension labels             */
/* ------------------------------------------------------------------ */

const str = (v: unknown, fallback = ''): string =>
  v === undefined || v === null ? fallback : String(v);
const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (v: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, Number.isFinite(v) ? v : min));
const trunc = (s: string, max = 46): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const objList = (v: unknown): Array<Record<string, unknown>> =>
  asArr(v).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x));
const strList = (v: unknown): string[] => asArr(v).map((x) => str(x)).filter((x) => x !== '');
const altOf = (data: Record<string, unknown>, fallback: string): string =>
  trunc(str(data.altText) || str(data.title, fallback), 140);
const safeColor = (v: unknown, fallback: string): string =>
  typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : fallback;
/** Dimension label: numbers get the unit appended, strings pass through. */
const dim = (v: unknown, fallback: string, unit = ''): string => {
  if (v === undefined || v === null || v === '') return fallback;
  if (typeof v === 'number' && Number.isFinite(v)) return unit ? `${v} ${unit}` : String(v);
  return str(v, fallback);
};

const PALETTE = ['#0284C7', '#059669', '#D97706', '#7C3AED', '#DC2626', '#0891B2', '#65A30D', '#DB2777'];
const INK = '#0F172A';
const BLUE = '#0F4C81';
const RED = '#DC2626';
const FILL = '#E0F2FE';

/** Shared SVG shell for new variants: bg, title, optional note. */
function Shell({
  data,
  fallbackTitle,
  height = 215,
  children,
  showTitle = true,
}: {
  data: Record<string, unknown>;
  fallbackTitle: string;
  height?: number;
  children: React.ReactNode;
  showTitle?: boolean;
}): React.ReactNode {
  const title = str(data.title, fallbackTitle);
  const note = str(data.note, '');
  return (
    <svg viewBox={`0 0 440 ${height}`} className="h-auto w-full" role="img" aria-label={altOf(data, fallbackTitle)}>
      <rect width="440" height={height} fill="#F8FAFC" rx="8" />
      {showTitle && title && (
        <text x="18" y="25" fill={INK} fontSize="13" fontWeight="600">
          {trunc(title, 54)}
        </text>
      )}
      {children}
      {note && (
        <text x="220" y={height - 12} textAnchor="middle" fill="#475569" fontSize="12">
          {trunc(note, 62)}
        </text>
      )}
    </svg>
  );
}

/** Graceful generic fallback — never crash on bad data. */
function renderFallbackSvg(data: Record<string, unknown>, fallbackTitle = 'แผนภาพประกอบโจทย์'): React.ReactNode {
  const title = str(data.title, fallbackTitle);
  return (
    <svg viewBox="0 0 440 170" className="h-auto w-full" role="img" aria-label={altOf(data, fallbackTitle)}>
      <rect width="440" height="170" fill="#F8FAFC" rx="8" />
      <rect x="150" y="38" width="140" height="84" rx="10" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.8" strokeDasharray="6,4" />
      <circle cx="188" cy="66" r="11" fill={FILL} stroke={BLUE} strokeWidth="1.8" />
      <polygon points="168,112 212,76 242,102 262,84 282,112" fill="#DBEAFE" stroke={BLUE} strokeWidth="1.8" />
      <text x="220" y="148" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">
        {trunc(title, 54)}
      </text>
    </svg>
  );
}

const polyPoints = (cx: number, cy: number, r: number, sides: number, rotDeg = -90): string =>
  Array.from({ length: sides })
    .map((_, i) => {
      const t = ((rotDeg + (360 * i) / sides) * Math.PI) / 180;
      return `${(cx + r * Math.cos(t)).toFixed(1)},${(cy + r * Math.sin(t)).toFixed(1)}`;
    })
    .join(' ');

const starPoints = (cx: number, cy: number, rOuter: number, rInner = rOuter * 0.45, rotDeg = -90): string =>
  Array.from({ length: 10 })
    .map((_, i) => {
      const r = i % 2 === 0 ? rOuter : rInner;
      const t = ((rotDeg + i * 36) * Math.PI) / 180;
      return `${(cx + r * Math.cos(t)).toFixed(1)},${(cy + r * Math.sin(t)).toFixed(1)}`;
    })
    .join(' ');

/** Small shape glyph used by aptitude patterns and scene banners. */
function ShapeGlyph({
  shape,
  cx,
  cy,
  size,
  fill,
  stroke,
  rotation = 0,
}: {
  shape: string;
  cx: number;
  cy: number;
  size: number;
  fill: string;
  stroke: string;
  rotation?: number;
}): React.ReactNode {
  const s = shape.toLowerCase();
  const common = { fill, stroke, strokeWidth: 1.8 };
  let body: React.ReactNode;
  if (s === 'circle') body = <circle cx={cx} cy={cy} r={size} {...common} />;
  else if (s === 'square' || s === 'rectangle')
    body = <rect x={cx - size} y={cy - size} width={size * 2} height={size * 2} rx="2" {...common} />;
  else if (s === 'triangle') body = <polygon points={polyPoints(cx, cy, size * 1.15, 3)} {...common} />;
  else if (s === 'star') body = <polygon points={starPoints(cx, cy, size * 1.15)} {...common} />;
  else if (s === 'diamond') body = <polygon points={`${cx},${cy - size * 1.2} ${cx + size},${cy} ${cx},${cy + size * 1.2} ${cx - size},${cy}`} {...common} />;
  else if (s === 'pentagon') body = <polygon points={polyPoints(cx, cy, size * 1.1, 5)} {...common} />;
  else if (s === 'hexagon') body = <polygon points={polyPoints(cx, cy, size * 1.1, 6)} {...common} />;
  else if (s === 'heart')
    body = (
      <path
        d={`M ${cx} ${cy + size} C ${cx - size * 1.5} ${cy} ${cx - size * 0.9} ${cy - size * 1.2} ${cx} ${cy - size * 0.35} C ${cx + size * 0.9} ${cy - size * 1.2} ${cx + size * 1.5} ${cy} ${cx} ${cy + size} Z`}
        {...common}
      />
    );
  else if (s === 'cross' || s === 'plus') {
    const a = size * 0.38;
    body = (
      <polygon
        points={`${cx - a},${cy - size} ${cx + a},${cy - size} ${cx + a},${cy - a} ${cx + size},${cy - a} ${cx + size},${cy + a} ${cx + a},${cy + a} ${cx + a},${cy + size} ${cx - a},${cy + size} ${cx - a},${cy + a} ${cx - size},${cy + a} ${cx - size},${cy - a} ${cx - a},${cy - a}`}
        {...common}
      />
    );
  } else if (s === 'arrow')
    body = (
      <g transform={`rotate(${rotation} ${cx} ${cy})`}>
        <line x1={cx} y1={cy + size} x2={cx} y2={cy - size * 0.55} stroke={stroke} strokeWidth="3" strokeLinecap="round" />
        <polygon points={`${cx},${cy - size * 1.15} ${cx - size * 0.45},${cy - size * 0.4} ${cx + size * 0.45},${cy - size * 0.4}`} fill={stroke} />
      </g>
    );
  else body = <circle cx={cx} cy={cy} r={size} {...common} />;
  if (rotation && s !== 'arrow') return <g transform={`rotate(${rotation} ${cx} ${cy})`}>{body}</g>;
  return body;
}

/* ------------------------------------------------------------------ */
/* GEOMETRY — data.shape selects the figure.                          */
/* Legacy shapes (unchanged schema): trapezoid{top,bottom,height}     */
/* circle/semicircle{radiusLabel} annulus{outerRadiusLabel,           */
/* innerRadiusLabel} regular_polygon{sides,label}                     */
/* right_triangle{base,height,hyp} cuboid{l,w,h,fillRatio}            */
/* parallel_angles{angle1,angle2} rectangle{width,height,            */
/* shadedTriangle}                                                    */
/* New shapes: square{side,showDiagonal} triangle{kind: general|     */
/* isosceles|equilateral|right, base,leftSide,rightSide,height,       */
/* showHeight,vertices[3],angleLabels[3]} parallelogram{base,height,  */
/* side} rhombus{side,diagonal1,diagonal2} kite{sideA,sideB,          */
/* diagonal1,diagonal2} angle{degrees|angleType: acute|right|obtuse|  */
/* straight|reflex, label} coordinate_grid{points:[{x,y,label}],      */
/* xMax,yMax,xLabel,yLabel} cube{side} cylinder{radiusLabel,height}   */
/* cone{radiusLabel,height,slantLabel} sphere{radiusLabel}            */
/* pyramid{base,height,slantLabel} prism{base,height,length}          */
/* net{kind: cube|cuboid, faces[6], w,h,depth}                        */
/* composite_l{width,height,notchWidth,notchHeight}                   */
/* line_segments{segments:[{label,length}] | points[],distances[]}    */
/* transversal / parallel_lines{angle1,angle2} (alias of legacy)      */
/* ------------------------------------------------------------------ */

function renderGeometrySvg(data: Record<string, unknown>): React.ReactNode {
  const rawShape = str(data.shape, data.width !== undefined || data.height !== undefined ? 'rectangle' : '');
  const shape = ({ rect: 'rectangle', l_shape: 'composite_l', composite: 'composite_l', parallel_lines: 'parallel_angles', transversal: 'parallel_angles', triangular_prism: 'prism', square_pyramid: 'pyramid', net_cube: 'net', net_cuboid: 'net' } as Record<string, string>)[rawShape] || rawShape;
  const title = str(data.title, 'แผนภาพเรขาคณิต');
  const unit = str(data.unit, '');

  if (shape === 'trapezoid') {
    const top = dim(data.top, 'a', unit);
    const bottom = dim(data.bottom, 'b', unit);
    const height = dim(data.height, 'h = ?', unit);
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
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
    const label = dim(data.radiusLabel ?? data.radius, 'r', unit);
    const note = str(data.note, '');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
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
    const label = dim(data.radiusLabel ?? data.radius, 'r', unit);
    const note = str(data.note, '');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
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
    const outerLabel = dim(data.outerRadiusLabel, 'R', unit);
    const innerLabel = dim(data.innerRadiusLabel, 'r', unit);
    const note = str(data.note, '');
    return (
      <svg viewBox="0 0 420 210" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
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
    const pts = polyPoints(cx, cy, r, sides);
    return (
      <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
        <rect width="420" height="205" fill="#F8FAFC" rx="8" />
        <text x="210" y="22" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="600">{label}</text>
        <polygon points={pts} fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.4" />
        <circle cx={cx} cy={cy} r="2.8" fill="#64748B" />
        <text x={cx} y={cy + 6} textAnchor="middle" fill="#0F4C81" fontSize="12.5" fontWeight="700">n = {sides}</text>
        {note && <text x="210" y="188" textAnchor="middle" fill="#DC2626" fontSize="12.5" fontWeight="600">{note}</text>}
      </svg>
    );
  }

  if (shape === 'right_triangle' || (shape === 'triangle' && str(data.kind) === 'right')) {
    const base = dim(data.base, 'a', unit);
    const height = dim(data.height, 'b', unit);
    const hyp = dim(data.hyp ?? data.hypotenuse, 'c', unit);
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <polygon points="105,158 315,158 105,42" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <rect x="105" y="144" width="14" height="14" fill="none" stroke="#0F4C81" strokeWidth="1.8" />
        <text x="210" y="178" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="600">{base}</text>
        <text x="94" y="106" textAnchor="end" fill="#0F172A" fontSize="14" fontWeight="600">{height}</text>
        <text x="228" y="92" fill="#0F4C81" fontSize="14" fontWeight="600">{hyp}</text>
      </svg>
    );
  }

  if (shape === 'triangle') {
    const kind = str(data.kind ?? data.subtype, 'general');
    const apexX = kind === 'general' ? 165 : 220;
    const base = dim(data.base, 'ฐาน', unit);
    const left = dim(data.leftSide ?? data.side, '', unit);
    const right = dim(data.rightSide ?? (kind === 'general' ? '' : data.side), '', unit);
    const height = dim(data.height, '', unit);
    const showHeight = Boolean(data.showHeight) || height !== '';
    const vertices = strList(data.vertices);
    const angleLabels = strList(data.angleLabels);
    return (
      <Shell data={data} fallbackTitle="รูปสามเหลี่ยม" height={218}>
        <polygon points={`${apexX},48 92,168 348,168`} fill={FILL} stroke={BLUE} strokeWidth="2.5" />
        {showHeight && (
          <>
            <line x1={apexX} y1="48" x2={apexX} y2="168" stroke={RED} strokeWidth="2" strokeDasharray="5,4" />
            <rect x={apexX} y="156" width="12" height="12" fill="none" stroke={RED} strokeWidth="1.5" />
            {height && <text x={apexX + 8} y="112" fill={RED} fontSize="13" fontWeight="600">{height}</text>}
          </>
        )}
        {left && <text x={(apexX + 92) / 2 - 14} y="104" textAnchor="end" fill={INK} fontSize="13.5" fontWeight="600">{left}</text>}
        {right && <text x={(apexX + 348) / 2 + 14} y="104" fill={INK} fontSize="13.5" fontWeight="600">{right}</text>}
        <text x="220" y="192" textAnchor="middle" fill={INK} fontSize="14" fontWeight="600">{base}</text>
        {vertices[0] && <text x={apexX} y="38" textAnchor="middle" fill={BLUE} fontSize="13" fontWeight="700">{vertices[0]}</text>}
        {vertices[1] && <text x="80" y="184" textAnchor="middle" fill={BLUE} fontSize="13" fontWeight="700">{vertices[1]}</text>}
        {vertices[2] && <text x="360" y="184" textAnchor="middle" fill={BLUE} fontSize="13" fontWeight="700">{vertices[2]}</text>}
        {angleLabels[0] && <text x={apexX} y="78" textAnchor="middle" fill="#7C3AED" fontSize="12" fontWeight="600">{angleLabels[0]}</text>}
        {angleLabels[1] && <text x="122" y="158" fill="#7C3AED" fontSize="12" fontWeight="600">{angleLabels[1]}</text>}
        {angleLabels[2] && <text x="312" y="158" textAnchor="end" fill="#7C3AED" fontSize="12" fontWeight="600">{angleLabels[2]}</text>}
      </Shell>
    );
  }

  if (shape === 'square') {
    const side = dim(data.side ?? data.width, 'ด้าน', unit);
    return (
      <Shell data={data} fallbackTitle="รูปสี่เหลี่ยมจัตุรัส" height={218}>
        <rect x="150" y="44" width="140" height="140" fill={FILL} stroke={BLUE} strokeWidth="2.5" />
        {Boolean(data.showDiagonal) && <line x1="150" y1="184" x2="290" y2="44" stroke={RED} strokeWidth="2" strokeDasharray="5,4" />}
        {str(data.diagonalLabel) && <text x="232" y="108" fill={RED} fontSize="13" fontWeight="600">{str(data.diagonalLabel)}</text>}
        <text x="220" y="206" textAnchor="middle" fill={INK} fontSize="14" fontWeight="600">{side}</text>
        <text x="140" y="118" textAnchor="end" fill={INK} fontSize="14" fontWeight="600">{side}</text>
      </Shell>
    );
  }

  if (shape === 'parallelogram') {
    const base = dim(data.base ?? data.width, 'ฐาน', unit);
    const height = dim(data.height, 'สูง', unit);
    const side = dim(data.side, '', unit);
    return (
      <Shell data={data} fallbackTitle="รูปสี่เหลี่ยมด้านขนาน" height={218}>
        <polygon points="150,52 352,52 292,172 90,172" fill={FILL} stroke={BLUE} strokeWidth="2.5" />
        <line x1="150" y1="52" x2="150" y2="172" stroke={RED} strokeWidth="2" strokeDasharray="5,4" />
        <rect x="150" y="160" width="12" height="12" fill="none" stroke={RED} strokeWidth="1.5" />
        <text x="160" y="116" fill={RED} fontSize="13" fontWeight="600">{height}</text>
        {side && <text x="322" y="108" fill={INK} fontSize="13.5" fontWeight="600">{side}</text>}
        <text x="220" y="196" textAnchor="middle" fill={INK} fontSize="14" fontWeight="600">{base}</text>
      </Shell>
    );
  }

  if (shape === 'rhombus' || shape === 'kite') {
    const isKite = shape === 'kite';
    const pts = isKite ? '220,40 312,118 220,196 128,118' : '220,42 330,116 220,190 110,116';
    const d1 = dim(data.diagonal1, '', unit);
    const d2 = dim(data.diagonal2, '', unit);
    const sideA = dim(data.sideA ?? data.side, '', unit);
    const sideB = dim(data.sideB ?? (isKite ? '' : data.side), '', unit);
    return (
      <Shell data={data} fallbackTitle={isKite ? 'รูปสี่เหลี่ยมรูปว่าว' : 'รูปสี่เหลี่ยมขนมเปียกปูน'} height={224}>
        <polygon points={pts} fill={FILL} stroke={BLUE} strokeWidth="2.5" />
        <line x1="220" y1={isKite ? 40 : 42} x2="220" y2={isKite ? 196 : 190} stroke={RED} strokeWidth="1.8" strokeDasharray="5,4" />
        <line x1={isKite ? 128 : 110} y1={isKite ? 118 : 116} x2={isKite ? 312 : 330} y2={isKite ? 118 : 116} stroke="#059669" strokeWidth="1.8" strokeDasharray="5,4" />
        {d1 && <text x="230" y="86" fill={RED} fontSize="12.5" fontWeight="600">{d1}</text>}
        {d2 && <text x="262" y={isKite ? 112 : 110} fill="#059669" fontSize="12.5" fontWeight="600">{d2}</text>}
        {sideA && <text x="282" y="72" fill={INK} fontSize="13" fontWeight="600">{sideA}</text>}
        {sideB && <text x="282" y="168" fill={INK} fontSize="13" fontWeight="600">{sideB}</text>}
      </Shell>
    );
  }

  if (shape === 'angle') {
    const typeDeg: Record<string, number> = { acute: 45, right: 90, obtuse: 125, straight: 180, reflex: 270 };
    const degrees = clamp(num(data.degrees ?? data.angle, typeDeg[str(data.angleType ?? data.kind)] ?? 60), 1, 359);
    const label = str(data.label, data.degrees !== undefined || data.angle !== undefined ? `${degrees}°` : 'x°');
    const vx = degrees > 180 ? 220 : 150;
    const vy = 158;
    const len = 150;
    const rad = (degrees * Math.PI) / 180;
    const x2 = vx + len * Math.cos(rad);
    const y2 = vy - len * Math.sin(rad);
    const arcR = 46;
    const ax = vx + arcR * Math.cos(rad);
    const ay = vy - arcR * Math.sin(rad);
    const largeArc = degrees > 180 ? 1 : 0;
    const midRad = rad / 2;
    const lx = vx + (arcR + 26) * Math.cos(midRad);
    const ly = vy - (arcR + 26) * Math.sin(midRad);
    return (
      <Shell data={data} fallbackTitle="มุม" height={218}>
        <line x1={vx} y1={vy} x2={vx + len + 34} y2={vy} stroke={BLUE} strokeWidth="2.6" strokeLinecap="round" />
        <line x1={vx} y1={vy} x2={x2} y2={y2} stroke={BLUE} strokeWidth="2.6" strokeLinecap="round" />
        {degrees === 90 ? (
          <rect x={vx} y={vy - 22} width="22" height="22" fill="none" stroke={RED} strokeWidth="2" />
        ) : (
          <path d={`M ${vx + arcR} ${vy} A ${arcR} ${arcR} 0 ${largeArc} 0 ${ax.toFixed(1)} ${ay.toFixed(1)}`} fill="none" stroke={RED} strokeWidth="2.2" />
        )}
        <circle cx={vx} cy={vy} r="3.5" fill={BLUE} />
        <text x={lx} y={ly + 5} textAnchor="middle" fill={RED} fontSize="15" fontWeight="700">{label}</text>
        {str(data.vertexLabel) && <text x={vx - 12} y={vy + 20} textAnchor="end" fill={INK} fontSize="13" fontWeight="600">{str(data.vertexLabel)}</text>}
      </Shell>
    );
  }

  if (shape === 'coordinate_grid') {
    const rawPts = asArr(data.points);
    const points = rawPts
      .map((p, i) => {
        if (Array.isArray(p)) return { x: num(p[0], NaN), y: num(p[1], NaN), label: str(p[2], '') };
        const o = (p ?? {}) as Record<string, unknown>;
        return { x: num(o.x, NaN), y: num(o.y, NaN), label: str(o.label, String.fromCharCode(65 + i)) };
      })
      .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      .slice(0, 12);
    if (points.length === 0) return renderFallbackSvg(data, title);
    const xMax = clamp(Math.ceil(num(data.xMax, Math.max(...points.map((p) => p.x), 1) + 1)), 2, 20);
    const yMax = clamp(Math.ceil(num(data.yMax, Math.max(...points.map((p) => p.y), 1) + 1)), 2, 20);
    const x0 = 64;
    const y0 = 182;
    const plotW = 320;
    const plotH = 138;
    const sx = (x: number) => x0 + (clamp(x, 0, xMax) / xMax) * plotW;
    const sy = (y: number) => y0 - (clamp(y, 0, yMax) / yMax) * plotH;
    const showCoords = data.showCoordinates !== false;
    return (
      <Shell data={data} fallbackTitle="กราฟพิกัด" height={224}>
        {Array.from({ length: xMax + 1 }).map((_, i) => (
          <g key={`x${i}`}>
            <line x1={sx(i)} y1={y0 - plotH} x2={sx(i)} y2={y0} stroke="#E2E8F0" strokeWidth="1" />
            <text x={sx(i)} y={y0 + 16} textAnchor="middle" fill="#64748B" fontSize="10">{i}</text>
          </g>
        ))}
        {Array.from({ length: yMax + 1 }).map((_, i) => (
          <g key={`y${i}`}>
            <line x1={x0} y1={sy(i)} x2={x0 + plotW} y2={sy(i)} stroke="#E2E8F0" strokeWidth="1" />
            <text x={x0 - 8} y={sy(i) + 3} textAnchor="end" fill="#64748B" fontSize="10">{i}</text>
          </g>
        ))}
        <line x1={x0} y1={y0} x2={x0 + plotW + 10} y2={y0} stroke={INK} strokeWidth="2" />
        <line x1={x0} y1={y0} x2={x0} y2={y0 - plotH - 8} stroke={INK} strokeWidth="2" />
        {Boolean(data.connectPoints) && points.length > 1 && (
          <polyline points={points.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')} fill="none" stroke="#7C3AED" strokeWidth="2" strokeDasharray="5,3" />
        )}
        {points.map((p, i) => (
          <g key={i}>
            <circle cx={sx(p.x)} cy={sy(p.y)} r="5" fill={RED} stroke="#FFFFFF" strokeWidth="1.6" />
            <text x={sx(p.x) + 9} y={sy(p.y) - 7} fill={INK} fontSize="12" fontWeight="700">
              {p.label}{showCoords && p.label ? ` (${p.x}, ${p.y})` : showCoords ? `(${p.x}, ${p.y})` : ''}
            </text>
          </g>
        ))}
        <text x={x0 + plotW} y={y0 + 30} textAnchor="end" fill="#475569" fontSize="11">{str(data.xLabel, 'แกน x')}</text>
        <text x={x0 - 8} y={y0 - plotH - 14} textAnchor="end" fill="#475569" fontSize="11">{str(data.yLabel, 'แกน y')}</text>
      </Shell>
    );
  }

  if (shape === 'cuboid' || shape === 'cube') {
    const isCube = shape === 'cube';
    const w = dim(isCube ? data.side : data.w, isCube ? 'ด้าน' : 'W', unit);
    const l = dim(isCube ? data.side : data.l, isCube ? 'ด้าน' : 'L', unit);
    const h = dim(isCube ? data.side : data.h, isCube ? 'ด้าน' : 'H', unit);
    const fillRatio = clamp(num(data.fillRatio, 0), 0, 1);
    const waterHeight = Math.round(78 * fillRatio);
    return (
      <svg viewBox="0 0 420 210" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
        <rect width="420" height="210" fill="#F8FAFC" rx="8" />
        <polygon points="145,42 305,42 305,120 145,120" fill="#F1F5F9" stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="4,4" />
        {fillRatio > 0 && (
          <polygon points={`105,${158 - waterHeight} 265,${158 - waterHeight} 265,158 105,158`} fill="#BAE6FD" opacity="0.8" />
        )}
        <polygon points="105,80 265,80 265,158 105,158" fill={fillRatio > 0 ? 'none' : '#E0F2FE'} stroke="#0F4C81" strokeWidth="2.2" />
        <polygon points="105,80 145,42 305,42 265,80" fill="#DBEAFE" opacity="0.55" stroke="#0F4C81" strokeWidth="2" />
        <polygon points="265,80 305,42 305,120 265,158" fill="#BFDBFE" opacity="0.55" stroke="#0F4C81" strokeWidth="2" />
        <text x="185" y="178" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="600">{l}</text>
        <text x="298" y="152" fill="#0F172A" fontSize="13" fontWeight="600">{w}</text>
        <text x="95" y="122" textAnchor="end" fill="#0F172A" fontSize="13" fontWeight="600">{h}</text>
      </svg>
    );
  }

  if (shape === 'cylinder' || shape === 'cone' || shape === 'sphere') {
    const radius = dim(data.radiusLabel ?? data.radius, 'r', unit);
    const height = dim(data.height, 'h', unit);
    return (
      <Shell data={data} fallbackTitle={shape === 'cylinder' ? 'ทรงกระบอก' : shape === 'cone' ? 'กรวย' : 'ทรงกลม'} height={224}>
        {shape === 'cylinder' && (
          <>
            <path d="M 150 62 L 150 172 A 70 18 0 0 0 290 172 L 290 62" fill={FILL} stroke={BLUE} strokeWidth="2.4" />
            <ellipse cx="220" cy="62" rx="70" ry="18" fill="#DBEAFE" stroke={BLUE} strokeWidth="2.4" />
            <line x1="220" y1="62" x2="290" y2="62" stroke={RED} strokeWidth="2.2" />
            <text x="255" y="54" textAnchor="middle" fill={RED} fontSize="13" fontWeight="700">{radius}</text>
            <text x="302" y="122" fill={INK} fontSize="13.5" fontWeight="600">{height}</text>
          </>
        )}
        {shape === 'cone' && (
          <>
            <polygon points="220,42 140,176 300,176" fill={FILL} stroke={BLUE} strokeWidth="2.4" />
            <ellipse cx="220" cy="176" rx="80" ry="17" fill="#DBEAFE" stroke={BLUE} strokeWidth="2.4" />
            <line x1="220" y1="42" x2="220" y2="176" stroke={RED} strokeWidth="2" strokeDasharray="5,4" />
            <line x1="220" y1="176" x2="300" y2="176" stroke="#059669" strokeWidth="2.2" />
            <text x="230" y="112" fill={RED} fontSize="13" fontWeight="600">{height}</text>
            <text x="260" y="168" textAnchor="middle" fill="#059669" fontSize="13" fontWeight="700">{radius}</text>
            {str(data.slantLabel) && <text x="282" y="104" fill={INK} fontSize="13" fontWeight="600">{dim(data.slantLabel, '', unit)}</text>}
          </>
        )}
        {shape === 'sphere' && (
          <>
            <circle cx="220" cy="118" r="72" fill={FILL} stroke={BLUE} strokeWidth="2.4" />
            <ellipse cx="220" cy="118" rx="72" ry="20" fill="none" stroke="#7DD3FC" strokeWidth="1.8" strokeDasharray="5,4" />
            <circle cx="220" cy="118" r="3.5" fill={BLUE} />
            <line x1="220" y1="118" x2="292" y2="118" stroke={RED} strokeWidth="2.2" />
            <text x="256" y="108" textAnchor="middle" fill={RED} fontSize="13" fontWeight="700">{radius}</text>
          </>
        )}
      </Shell>
    );
  }

  if (shape === 'pyramid' || shape === 'prism') {
    const base = dim(data.base ?? data.l, 'ฐาน', unit);
    const height = dim(data.height ?? data.h, 'สูง', unit);
    return (
      <Shell data={data} fallbackTitle={shape === 'pyramid' ? 'พีระมิดฐานสี่เหลี่ยม' : 'ปริซึมสามเหลี่ยม'} height={224}>
        {shape === 'pyramid' ? (
          <>
            <polygon points="220,44 110,178 270,178" fill={FILL} stroke={BLUE} strokeWidth="2.4" />
            <polygon points="220,44 270,178 340,148" fill="#BFDBFE" opacity="0.7" stroke={BLUE} strokeWidth="2.2" />
            <polygon points="110,178 270,178 340,148 180,148" fill="#DBEAFE" opacity="0.55" stroke={BLUE} strokeWidth="2" />
            <line x1="220" y1="44" x2="225" y2="163" stroke={RED} strokeWidth="2" strokeDasharray="5,4" />
            <text x="234" y="108" fill={RED} fontSize="13" fontWeight="600">{height}</text>
            <text x="190" y="200" textAnchor="middle" fill={INK} fontSize="13.5" fontWeight="600">{base}</text>
            {str(data.slantLabel) && <text x="292" y="100" fill={INK} fontSize="13" fontWeight="600">{dim(data.slantLabel, '', unit)}</text>}
          </>
        ) : (
          <>
            <polygon points="120,178 230,178 175,74" fill={FILL} stroke={BLUE} strokeWidth="2.4" />
            <polygon points="230,178 330,146 275,42 175,74" fill="#DBEAFE" opacity="0.6" stroke={BLUE} strokeWidth="2.2" />
            <polygon points="120,178 230,178 330,146" fill="none" stroke={BLUE} strokeWidth="2" />
            <line x1="175" y1="74" x2="175" y2="178" stroke={RED} strokeWidth="2" strokeDasharray="5,4" />
            <text x="162" y="130" textAnchor="end" fill={RED} fontSize="13" fontWeight="600">{height}</text>
            <text x="175" y="200" textAnchor="middle" fill={INK} fontSize="13.5" fontWeight="600">{base}</text>
            <text x="292" y="176" fill={INK} fontSize="13.5" fontWeight="600">{dim(data.length ?? data.l, 'ยาว', unit)}</text>
          </>
        )}
      </Shell>
    );
  }

  if (shape === 'net') {
    const kind = str(data.kind, rawShape === 'net_cuboid' ? 'cuboid' : 'cube');
    const faces = strList(data.faces);
    const coords: Array<[number, number]> = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2], [1, 3]];
    const cellW = kind === 'cuboid' ? 62 : 44;
    const cellH = 40;
    const xStart = 220 - cellW * 1.5;
    return (
      <Shell data={data} fallbackTitle={kind === 'cuboid' ? 'รูปคลี่ทรงสี่เหลี่ยมมุมฉาก' : 'รูปคลี่ลูกบาศก์'} height={236}>
        {coords.map(([cx, cy], idx) => {
          const x = xStart + cx * cellW;
          const y = 36 + cy * cellH;
          return (
            <g key={idx}>
              <rect x={x} y={y} width={cellW} height={cellH} fill={idx === 2 ? '#DBEAFE' : '#FFFFFF'} stroke={BLUE} strokeWidth="1.8" />
              {faces[idx] && (
                <text x={x + cellW / 2} y={y + cellH / 2 + 5} textAnchor="middle" fill={INK} fontSize="13" fontWeight="600">
                  {trunc(faces[idx], 10)}
                </text>
              )}
            </g>
          );
        })}
        {kind === 'cuboid' && (
          <text x="220" y="224" textAnchor="middle" fill={INK} fontSize="12.5" fontWeight="600">
            {`กว้าง ${dim(data.w, 'w', unit)} · ยาว ${dim(data.l, 'l', unit)} · สูง ${dim(data.h ?? data.depth, 'h', unit)}`}
          </text>
        )}
        {kind !== 'cuboid' && data.side !== undefined && (
          <text x="220" y="224" textAnchor="middle" fill={INK} fontSize="12.5" fontWeight="600">
            {`ด้านละ ${dim(data.side, '', unit)}`}
          </text>
        )}
      </Shell>
    );
  }

  if (shape === 'composite_l') {
    const wLabel = dim(data.width, 'กว้างทั้งหมด', unit);
    const hLabel = dim(data.height, 'สูงทั้งหมด', unit);
    const nwLabel = dim(data.notchWidth, '', unit);
    const nhLabel = dim(data.notchHeight, '', unit);
    const nw = clamp(num(data.notchRatio, 0.42), 0.15, 0.8);
    const nh = clamp(num(data.notchHeightRatio, 0.45), 0.15, 0.8);
    const x0 = 110;
    const y0 = 44;
    const W = 220;
    const H = 132;
    const nx = x0 + W * (1 - nw);
    const ny = y0 + H * nh;
    return (
      <Shell data={data} fallbackTitle="รูปประกอบตัว L" height={222}>
        <polygon
          points={`${x0},${y0} ${nx},${y0} ${nx},${ny} ${x0 + W},${ny} ${x0 + W},${y0 + H} ${x0},${y0 + H}`}
          fill={FILL}
          stroke={BLUE}
          strokeWidth="2.5"
        />
        {Boolean(data.showSplit) && <line x1={x0} y1={ny} x2={nx} y2={ny} stroke={RED} strokeWidth="1.8" strokeDasharray="5,4" />}
        <text x={x0 + W / 2} y={y0 + H + 22} textAnchor="middle" fill={INK} fontSize="13.5" fontWeight="600">{wLabel}</text>
        <text x={x0 - 10} y={y0 + H / 2} textAnchor="end" fill={INK} fontSize="13.5" fontWeight="600">{hLabel}</text>
        {nwLabel && <text x={(nx + x0 + W) / 2} y={ny - 8} textAnchor="middle" fill={RED} fontSize="12.5" fontWeight="600">{nwLabel}</text>}
        {nhLabel && <text x={nx + 8} y={(y0 + ny) / 2} fill={RED} fontSize="12.5" fontWeight="600">{nhLabel}</text>}
      </Shell>
    );
  }

  if (shape === 'line_segments') {
    const segments = objList(data.segments).slice(0, 5);
    if (segments.length > 0) {
      const maxLen = Math.max(1, ...segments.map((s) => Math.abs(num(s.length, 1))));
      const height = 64 + segments.length * 38;
      return (
        <Shell data={data} fallbackTitle="ส่วนของเส้นตรง" height={height}>
          {segments.map((s, i) => {
            const y = 62 + i * 38;
            const lenPx = 90 + (Math.abs(num(s.length, 1)) / maxLen) * 190;
            const label = str(s.label, `เส้นที่ ${i + 1}`);
            const lenLabel = dim(s.lengthLabel ?? s.length, '', unit);
            return (
              <g key={i}>
                <text x="18" y={y + 4} fill="#334155" fontSize="12" fontWeight="600">{trunc(label, 14)}</text>
                <line x1="110" y1={y} x2={110 + lenPx} y2={y} stroke={BLUE} strokeWidth="2.6" strokeLinecap="round" />
                <circle cx="110" cy={y} r="3.5" fill={BLUE} />
                <circle cx={110 + lenPx} cy={y} r="3.5" fill={BLUE} />
                {lenLabel && <text x={110 + lenPx / 2} y={y - 8} textAnchor="middle" fill={INK} fontSize="12.5" fontWeight="600">{lenLabel}</text>}
              </g>
            );
          })}
        </Shell>
      );
    }
    const points = strList(data.points).slice(0, 6);
    const distances = asArr(data.distances).map((d) => dim(d, '', unit));
    if (points.length >= 2) {
      const x0 = 60;
      const step = 320 / (points.length - 1);
      return (
        <Shell data={data} fallbackTitle="จุดบนเส้นตรง" height={170}>
          <line x1={x0 - 18} y1="96" x2={x0 + 320 + 18} y2="96" stroke={BLUE} strokeWidth="2.6" strokeLinecap="round" />
          {points.map((p, i) => (
            <g key={i}>
              <circle cx={x0 + i * step} cy="96" r="5" fill={RED} stroke="#FFFFFF" strokeWidth="1.6" />
              <text x={x0 + i * step} y="76" textAnchor="middle" fill={INK} fontSize="14" fontWeight="700">{p}</text>
              {distances[i] && i < points.length - 1 && (
                <text x={x0 + (i + 0.5) * step} y="122" textAnchor="middle" fill="#334155" fontSize="12.5" fontWeight="600">{distances[i]}</text>
              )}
            </g>
          ))}
        </Shell>
      );
    }
    return renderFallbackSvg(data, title);
  }

  if (shape === 'parallel_angles') {
    const a1 = str(data.angle1, 'x°');
    const a2 = str(data.angle2, 'y°');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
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

  if (shape === 'rectangle') {
    const w = dim(data.width, 'กว้าง', unit);
    const h = dim(data.height, 'ยาว', unit);
    const shaded = Boolean(data.shadedTriangle);
    const cutout = data.cutout && typeof data.cutout === 'object' ? (data.cutout as Record<string, unknown>) : null;
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <rect x="95" y="42" width="230" height="114" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="2.5" />
        {shaded && <polygon points="95,156 325,156 210,42" fill="#BAE6FD" stroke="#0284C7" strokeWidth="2" />}
        {Boolean(data.showDiagonal) && <line x1="95" y1="156" x2="325" y2="42" stroke={RED} strokeWidth="2" strokeDasharray="5,4" />}
        {cutout && (
          <>
            <rect x="255" y="96" width="70" height="60" fill="#F8FAFC" stroke={RED} strokeWidth="2" strokeDasharray="5,3" />
            <text x="290" y="130" textAnchor="middle" fill={RED} fontSize="11.5" fontWeight="600">
              {trunc(str(cutout.label, 'ส่วนที่ตัดออก'), 16)}
            </text>
          </>
        )}
        <text x="210" y="176" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="600">{w}</text>
        <text x="84" y="102" textAnchor="end" fill="#0F172A" fontSize="14" fontWeight="600">{h}</text>
        {shaded && <text x="210" y="128" textAnchor="middle" fill="#0F4C81" fontSize="12" fontWeight="600">พื้นที่แรเงา = ?</text>}
      </svg>
    );
  }

  return renderFallbackSvg(data, title);
}

/* ------------------------------------------------------------------ */
/* FRACTIONS / RATIO / PERCENT — usable from bar_model and            */
/* fraction_number_line via data.kind:                                */
/*   fraction_bar{numerator,denominator,label?,hideLabel?}            */
/*   fraction_circle{numerator,denominator,label?}                    */
/*   mixed_number{whole,numerator,denominator,label?}                 */
/*   ratio_bar{parts:[{label,value,color}],totalLabel}                */
/*   percent_bar{percent,label,hideValue?}                            */
/* The numeric fraction is only printed when data.label is given,     */
/* so a "what fraction is shaded?" question is not spoiled.           */
/* ------------------------------------------------------------------ */

function renderFractionKindSvg(data: Record<string, unknown>): React.ReactNode | null {
  const kind = str(data.kind ?? data.variant, '');
  const den = clamp(Math.round(num(data.denominator ?? data.divisions ?? data.parts, 0)), 0, 24);
  const numerator = clamp(Math.round(num(data.numerator ?? data.shaded ?? data.highlightStep, 0)), 0, 48);

  if (kind === 'fraction_bar' || kind === 'fraction') {
    if (den < 2) return renderFallbackSvg(data, 'แถบเศษส่วน');
    const shaded = clamp(numerator, 0, den);
    const x0 = 50;
    const w = 340 / den;
    return (
      <Shell data={data} fallbackTitle="แถบเศษส่วน" height={165}>
        {Array.from({ length: den }).map((_, i) => (
          <rect key={i} x={x0 + i * w} y="58" width={w} height="46" fill={i < shaded ? '#38BDF8' : '#FFFFFF'} stroke={BLUE} strokeWidth="1.6" />
        ))}
        {str(data.label) && (
          <text x="220" y="138" textAnchor="middle" fill={INK} fontSize="16" fontWeight="700">{str(data.label)}</text>
        )}
      </Shell>
    );
  }

  if (kind === 'fraction_circle') {
    if (den < 2) return renderFallbackSvg(data, 'วงกลมเศษส่วน');
    const shaded = clamp(numerator, 0, den);
    const cx = 220;
    const cy = 112;
    const r = 66;
    return (
      <Shell data={data} fallbackTitle="วงกลมเศษส่วน" height={212}>
        {Array.from({ length: den }).map((_, i) => {
          const a0 = -Math.PI / 2 + (2 * Math.PI * i) / den;
          const a1 = -Math.PI / 2 + (2 * Math.PI * (i + 1)) / den;
          const large = den === 1 ? 1 : 0;
          const d = `M ${cx} ${cy} L ${(cx + r * Math.cos(a0)).toFixed(1)} ${(cy + r * Math.sin(a0)).toFixed(1)} A ${r} ${r} 0 ${large} 1 ${(cx + r * Math.cos(a1)).toFixed(1)} ${(cy + r * Math.sin(a1)).toFixed(1)} Z`;
          return <path key={i} d={d} fill={i < shaded ? '#38BDF8' : '#FFFFFF'} stroke={BLUE} strokeWidth="1.6" />;
        })}
        {str(data.label) && (
          <text x="220" y="202" textAnchor="middle" fill={INK} fontSize="16" fontWeight="700">{str(data.label)}</text>
        )}
      </Shell>
    );
  }

  if (kind === 'mixed_number') {
    if (den < 2) return renderFallbackSvg(data, 'จำนวนคละ');
    const whole = clamp(Math.round(num(data.whole, 1)), 0, 5);
    const shaded = clamp(numerator, 0, den);
    const groups = whole + 1;
    const groupW = Math.min(120, 340 / groups);
    const x0 = 220 - (groups * groupW) / 2;
    const cellW = groupW / den;
    return (
      <Shell data={data} fallbackTitle="จำนวนคละ" height={170}>
        {Array.from({ length: groups }).map((_, g) =>
          Array.from({ length: den }).map((_, i) => (
            <rect
              key={`${g}-${i}`}
              x={x0 + g * groupW + i * cellW}
              y="58"
              width={cellW}
              height="46"
              fill={g < whole || i < shaded ? '#38BDF8' : '#FFFFFF'}
              stroke={BLUE}
              strokeWidth="1.4"
            />
          ))
        )}
        {str(data.label) && (
          <text x="220" y="140" textAnchor="middle" fill={INK} fontSize="16" fontWeight="700">{str(data.label)}</text>
        )}
      </Shell>
    );
  }

  if (kind === 'ratio_bar' || kind === 'ratio') {
    const parts = objList(data.parts).slice(0, 6);
    const values = parts.map((p) => Math.max(0, num(p.value ?? p.units, 0)));
    const total = values.reduce((a, b) => a + b, 0);
    if (parts.length === 0 || total <= 0) return renderFallbackSvg(data, 'แถบอัตราส่วน');
    let cursor = 50;
    return (
      <Shell data={data} fallbackTitle="แถบอัตราส่วน" height={175}>
        {parts.map((p, i) => {
          const w = (values[i] / total) * 340;
          const x = cursor;
          cursor += w;
          return (
            <g key={i}>
              <rect x={x} y="58" width={w} height="44" fill={safeColor(p.color, PALETTE[i % PALETTE.length])} opacity="0.85" stroke="#FFFFFF" strokeWidth="2" />
              {w > 34 && (
                <text x={x + w / 2} y="85" textAnchor="middle" fill="#FFFFFF" fontSize="13" fontWeight="700">
                  {trunc(str(p.label, String(values[i])), 12)}
                </text>
              )}
              <text x={x + w / 2} y="124" textAnchor="middle" fill="#334155" fontSize="11.5">
                {trunc(str(p.note, ''), 16)}
              </text>
            </g>
          );
        })}
        {str(data.totalLabel) && (
          <text x="220" y="152" textAnchor="middle" fill={BLUE} fontSize="12.5" fontWeight="600">{trunc(str(data.totalLabel), 56)}</text>
        )}
      </Shell>
    );
  }

  if (kind === 'percent_bar' || kind === 'percent') {
    const percent = clamp(num(data.percent ?? data.value, 0), 0, 100);
    const fillW = (percent / 100) * 340;
    return (
      <Shell data={data} fallbackTitle="แถบร้อยละ" height={175}>
        <rect x="50" y="58" width="340" height="44" rx="6" fill="#FFFFFF" stroke={BLUE} strokeWidth="2" />
        {fillW > 0 && <rect x="50" y="58" width={fillW} height="44" rx="6" fill="#38BDF8" />}
        {[25, 50, 75].map((p) => (
          <g key={p}>
            <line x1={50 + (p / 100) * 340} y1="58" x2={50 + (p / 100) * 340} y2="102" stroke={BLUE} strokeWidth="1.2" strokeDasharray="3,3" />
            <text x={50 + (p / 100) * 340} y="120" textAnchor="middle" fill="#64748B" fontSize="10.5">{p}%</text>
          </g>
        ))}
        <text x="50" y="120" textAnchor="middle" fill="#64748B" fontSize="10.5">0%</text>
        <text x="390" y="120" textAnchor="middle" fill="#64748B" fontSize="10.5">100%</text>
        <text x="220" y="150" textAnchor="middle" fill={INK} fontSize="14" fontWeight="700">
          {str(data.label) || (data.hideValue ? '' : `${percent}%`)}
        </text>
      </Shell>
    );
  }

  return null;
}

/* BAR MODEL — legacy: bars[{label,units,note,color,isUnknown,       */
/* valuePercent}], proportionalMode, totalLabel.                      */
function renderBarModelSvg(data: Record<string, unknown>): React.ReactNode {
  const fractionKind = renderFractionKindSvg(data);
  if (fractionKind) return fractionKind;
  const title = str(data.title, 'Singapore Math Bar Model');
  const proportionalMode = Boolean(data.proportionalMode);
  const rawBars = Array.isArray(data.bars) ? objList(data.bars).slice(0, 8) : null;
  if (rawBars && rawBars.length === 0) return renderFallbackSvg(data, title);
  const bars = rawBars ?? [
    { label: 'ส่วนที่ 1', units: 3, note: '?' },
    { label: 'ส่วนที่ 2', units: 5, note: '?' },
  ];
  const totalLabel = str(data.totalLabel, '');
  const svgHeight = Math.max(150, 56 + bars.length * 46);

  if (proportionalMode) {
    const maxPct = Math.max(100, ...bars.map((b) => num(b.valuePercent ?? b.units, 100)));
    const maxBarPx = 200;
    return (
      <svg viewBox={`0 0 440 ${svgHeight}`} className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
        <rect width="440" height={svgHeight} fill="#F8FAFC" rx="8" />
        <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{trunc(title, 54)}</text>
        {bars.map((b, idx) => {
          const y = 46 + idx * 44;
          const pct = Math.max(10, num(b.valuePercent ?? b.units, 100));
          const barW = Math.round((pct / maxPct) * maxBarPx);
          const isUnknown = Boolean(b.isUnknown);
          const fill = isUnknown ? '#FEF3C7' : safeColor(b.color, idx === 0 ? '#E0F2FE' : '#DCFCE7');
          const stroke = isUnknown ? '#D97706' : idx === 0 ? '#0284C7' : '#059669';
          return (
            <g key={idx}>
              <text x="18" y={y + 19} fill="#334155" fontSize="12" fontWeight="600">{trunc(str(b.label), 12)}</text>
              <rect x={92} y={y} width={isUnknown ? 120 : barW} height="28" rx="4" fill={fill} stroke={stroke} strokeWidth="1.8" strokeDasharray={isUnknown ? '5,3' : undefined} />
              {isUnknown && (
                <text x={152} y={y + 19} textAnchor="middle" fill="#B45309" fontSize="13" fontWeight="700">?</text>
              )}
              {str(b.note) && (
                <text x={92 + (isUnknown ? 120 : barW) + 8} y={y + 19} fill="#0F172A" fontSize="11.5" fontWeight="600">
                  {trunc(str(b.note), 22)}
                </text>
              )}
            </g>
          );
        })}
        {totalLabel && (
          <text x="422" y={svgHeight - 14} textAnchor="end" fill="#0F4C81" fontSize="12" fontWeight="600">
            {trunc(totalLabel, 56)}
          </text>
        )}
      </svg>
    );
  }

  const maxUnits = Math.max(1, ...bars.map((b) => num(b.units, 1)));
  const unitWidth = Math.min(44, Math.floor(230 / maxUnits));

  return (
    <svg viewBox={`0 0 440 ${svgHeight}`} className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
      <rect width="440" height={svgHeight} fill="#F8FAFC" rx="8" />
      <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{trunc(title, 54)}</text>
      {bars.map((b, idx) => {
        const y = 46 + idx * 44;
        const uCount = clamp(Math.round(num(b.units, 1)), 1, 12);
        const fill = safeColor(b.color, idx % 2 === 0 ? '#E0F2FE' : '#DCFCE7');
        const stroke = idx % 2 === 0 ? '#0284C7' : '#059669';
        return (
          <g key={idx}>
            <text x="18" y={y + 19} fill="#334155" fontSize="12" fontWeight="600">{trunc(str(b.label), 12)}</text>
            {Array.from({ length: uCount }).map((_, u) => (
              <rect key={u} x={108 + u * unitWidth} y={y} width={unitWidth} height="28" fill={fill} stroke={stroke} strokeWidth="1.6" />
            ))}
            {str(b.note) && (
              <text x={116 + uCount * unitWidth} y={y + 19} fill="#0F172A" fontSize="12" fontWeight="600">
                {trunc(str(b.note), 22)}
              </text>
            )}
          </g>
        );
      })}
      {totalLabel && (
        <text x="422" y={svgHeight - 14} textAnchor="end" fill="#0F4C81" fontSize="12" fontWeight="600">
          {trunc(totalLabel, 56)}
        </text>
      )}
    </svg>
  );
}

/* FRACTION NUMBER LINE — legacy: start,end,divisions,highlightStep,  */
/* markerLabel. New: markers[{step,label}], fraction kinds above.     */
function renderFractionNumberLineSvg(data: Record<string, unknown>): React.ReactNode {
  const fractionKind = renderFractionKindSvg(data);
  if (fractionKind) return fractionKind;
  const title = str(data.title, 'เส้นจำนวนและเศษส่วน');
  const start = str(data.start, '0');
  const end = str(data.end, '1');
  const divisions = clamp(Math.round(num(data.divisions, 8)), 2, 16);
  const highlightStep = clamp(num(data.highlightStep, Math.floor(divisions / 2)), 0, divisions);
  const markerLabel = str(data.markerLabel, 'P = ?');
  const markers = objList(data.markers).slice(0, 6);

  const x0 = 46;
  const x1 = 374;
  const stepPx = (x1 - x0) / divisions;
  const mx = x0 + stepPx * highlightStep;

  return (
    <svg viewBox="0 0 420 155" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
      <rect width="420" height="155" fill="#F8FAFC" rx="8" />
      <text x="20" y="28" fill="#0F172A" fontSize="13" fontWeight="600">{trunc(title, 54)}</text>
      {Array.from({ length: divisions }).map((_, i) => (
        <rect key={i} x={x0 + i * stepPx} y="46" width={stepPx} height="22" fill={i < highlightStep ? '#BAE6FD' : '#FFFFFF'} stroke="#0F4C81" strokeWidth="1.4" />
      ))}
      <line x1={x0} y1="108" x2={x1} y2="108" stroke="#0F172A" strokeWidth="2.2" />
      {Array.from({ length: divisions + 1 }).map((_, i) => {
        const tx = x0 + i * stepPx;
        return (
          <line key={i} x1={tx} y1="101" x2={tx} y2="115" stroke="#0F172A" strokeWidth={i === 0 || i === divisions ? '2.2' : '1.4'} />
        );
      })}
      <circle cx={mx} cy="108" r="5" fill="#DC2626" />
      <text x={mx} y="92" textAnchor="middle" fill="#DC2626" fontSize="12" fontWeight="700">{markerLabel}</text>
      {markers.map((m, i) => {
        const px = x0 + stepPx * clamp(num(m.step, 0), 0, divisions);
        return (
          <g key={i}>
            <circle cx={px} cy="108" r="4.5" fill="#7C3AED" />
            <text x={px} y="92" textAnchor="middle" fill="#7C3AED" fontSize="11.5" fontWeight="700">{trunc(str(m.label), 14)}</text>
          </g>
        );
      })}
      <text x={x0} y="135" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="600">{start}</text>
      <text x={x1} y="135" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="600">{end}</text>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* CHART / TABLE — data.kind: bar|horizontal_bar|line|pie|pictograph| */
/* table. Series from bars[{label,value,color}] OR labels[]+values[]. */
/* unit appended in title area; showValues:false hides value labels;  */
/* pie showPercent:true adds % in legend; pictograph perIcon + icon:  */
/* star|circle|square|triangle|apple|person. Legacy: bars -> bar      */
/* chart, headers+rows -> table.                                      */
/* ------------------------------------------------------------------ */

function chartSeries(data: Record<string, unknown>): Array<{ label: string; value: number; color?: unknown }> {
  const bars = objList(data.bars);
  if (bars.length > 0) {
    return bars.slice(0, 8).map((b, i) => ({
      label: str(b.label, `รายการ ${i + 1}`),
      value: Math.max(0, num(b.value, 0)),
      color: b.color,
    }));
  }
  const labels = strList(data.labels);
  const values = asArr(data.values).map((v) => Math.max(0, num(v, 0)));
  return labels.slice(0, 8).map((label, i) => ({ label, value: values[i] ?? 0 }));
}

function renderChartTableSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'ตารางและแผนภูมิข้อมูล');
  const kind = str(data.kind ?? data.chartType, '');
  const unit = str(data.unit, '');
  const series = chartSeries(data);
  const showValues = data.showValues !== false;
  const hasTable = Array.isArray(data.headers) || Array.isArray(data.rows);

  const wantTable = kind === 'table' || (!kind && series.length === 0 && hasTable);
  if (!wantTable && series.length > 0) {
    const maxVal = Math.max(1, ...series.map((s) => s.value));
    const unitNote = unit ? ` (หน่วย: ${unit})` : '';

    if (kind === 'line' || kind === 'line_chart') {
      const x0 = 56;
      const y0 = 168;
      const plotW = 330;
      const plotH = 112;
      const stepX = series.length > 1 ? plotW / (series.length - 1) : 0;
      const px = (i: number) => x0 + i * stepX;
      const py = (v: number) => y0 - (v / maxVal) * plotH;
      return (
        <Shell data={{ ...data, note: '' }} fallbackTitle={title} height={222}>
          <line x1={x0} y1={y0} x2={x0 + plotW + 8} y2={y0} stroke="#334155" strokeWidth="1.8" />
          <line x1={x0} y1={44} x2={x0} y2={y0} stroke="#334155" strokeWidth="1.8" />
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <g key={f}>
              <line x1={x0} y1={py(maxVal * f)} x2={x0 + plotW} y2={py(maxVal * f)} stroke="#E2E8F0" strokeWidth="1" />
              <text x={x0 - 6} y={py(maxVal * f) + 3} textAnchor="end" fill="#64748B" fontSize="10">
                {Math.round(maxVal * f)}
              </text>
            </g>
          ))}
          <polyline points={series.map((s, i) => `${px(i)},${py(s.value)}`).join(' ')} fill="none" stroke="#0284C7" strokeWidth="2.6" />
          {series.map((s, i) => (
            <g key={i}>
              <circle cx={px(i)} cy={py(s.value)} r="4.5" fill="#0284C7" stroke="#FFFFFF" strokeWidth="1.6" />
              {showValues && (
                <text x={px(i)} y={py(s.value) - 10} textAnchor="middle" fill={INK} fontSize="11.5" fontWeight="600">{s.value}</text>
              )}
              <text x={px(i)} y={y0 + 18} textAnchor="middle" fill="#475569" fontSize="11">{trunc(s.label, 12)}</text>
            </g>
          ))}
          {unitNote && <text x="422" y="25" textAnchor="end" fill="#64748B" fontSize="11">{unitNote}</text>}
        </Shell>
      );
    }

    if (kind === 'pie' || kind === 'pie_chart') {
      const total = series.reduce((a, s) => a + s.value, 0);
      if (total <= 0) return renderFallbackSvg(data, title);
      const cx = 150;
      const cy = 122;
      const r = 76;
      let acc = -Math.PI / 2;
      const slices = series.map((s, i) => {
        const sweep = (s.value / total) * 2 * Math.PI;
        const a0 = acc;
        const a1 = acc + sweep;
        acc = a1;
        const large = sweep > Math.PI ? 1 : 0;
        const d =
          series.length === 1
            ? ''
            : `M ${cx} ${cy} L ${(cx + r * Math.cos(a0)).toFixed(1)} ${(cy + r * Math.sin(a0)).toFixed(1)} A ${r} ${r} 0 ${large} 1 ${(cx + r * Math.cos(a1)).toFixed(1)} ${(cy + r * Math.sin(a1)).toFixed(1)} Z`;
        return { ...s, d, color: safeColor(s.color, PALETTE[i % PALETTE.length]) };
      });
      return (
        <Shell data={{ ...data, note: '' }} fallbackTitle={title} height={224}>
          {series.length === 1 ? (
            <circle cx={cx} cy={cy} r={r} fill={slices[0].color} stroke="#FFFFFF" strokeWidth="2" />
          ) : (
            slices.map((s, i) => <path key={i} d={s.d} fill={s.color} stroke="#FFFFFF" strokeWidth="2" />)
          )}
          {slices.map((s, i) => (
            <g key={i}>
              <rect x="252" y={52 + i * 24} width="14" height="14" rx="3" fill={s.color} />
              <text x="274" y={64 + i * 24} fill="#1E293B" fontSize="12">
                {trunc(s.label, 16)}
                {showValues ? `  ${s.value}${unit ? ` ${unit}` : ''}` : ''}
                {data.showPercent ? ` (${Math.round((s.value / total) * 100)}%)` : ''}
              </text>
            </g>
          ))}
        </Shell>
      );
    }

    if (kind === 'pictograph' || kind === 'picture_graph') {
      const icon = str(data.icon, 'star');
      let perIcon = Math.max(0.5, num(data.perIcon, 0));
      if (!data.perIcon) {
        perIcon = [1, 2, 5, 10, 20, 50, 100].find((p) => maxVal / p <= 10) ?? 100;
      }
      const height = 84 + series.length * 34;
      return (
        <Shell data={{ ...data, note: '' }} fallbackTitle={title} height={height}>
          {series.map((s, i) => {
            const y = 58 + i * 34;
            const full = Math.floor(s.value / perIcon);
            const partial = s.value / perIcon - full > 0.05;
            const count = clamp(full + (partial ? 1 : 0), 0, 14);
            return (
              <g key={i}>
                <text x="18" y={y + 5} fill="#334155" fontSize="12" fontWeight="600">{trunc(s.label, 14)}</text>
                {Array.from({ length: count }).map((_, k) => (
                  <g key={k} opacity={partial && k === count - 1 ? 0.35 : 1}>
                    {icon === 'person' ? (
                      <g>
                        <circle cx={128 + k * 24} cy={y - 7} r="5" fill="#0284C7" />
                        <rect x={122 + k * 24} y={y - 1} width="12" height="13" rx="4" fill="#0284C7" />
                      </g>
                    ) : icon === 'apple' ? (
                      <g>
                        <circle cx={128 + k * 24} cy={y + 2} r="8" fill="#DC2626" />
                        <path d={`M ${128 + k * 24} ${y - 5} q 3 -7 9 -7 q -1 7 -9 7`} fill="#059669" />
                      </g>
                    ) : (
                      <ShapeGlyph shape={icon} cx={128 + k * 24} cy={y} size={9} fill="#F59E0B" stroke="#B45309" />
                    )}
                  </g>
                ))}
                {showValues && (
                  <text x={136 + count * 24} y={y + 5} fill={INK} fontSize="12" fontWeight="600">{s.value}</text>
                )}
              </g>
            );
          })}
          <text x="18" y={height - 14} fill="#475569" fontSize="11.5">
            {`สัญลักษณ์ 1 รูป แทน ${perIcon}${unit ? ` ${unit}` : ''}`}
          </text>
        </Shell>
      );
    }

    if (kind === 'horizontal_bar') {
      const height = 70 + series.length * 36;
      return (
        <Shell data={{ ...data, note: '' }} fallbackTitle={title} height={height}>
          {series.map((s, i) => {
            const y = 46 + i * 36;
            const w = (s.value / maxVal) * 230;
            return (
              <g key={i}>
                <text x="18" y={y + 17} fill="#334155" fontSize="12" fontWeight="600">{trunc(s.label, 14)}</text>
                <rect x="118" y={y} width={Math.max(2, w)} height="24" rx="3" fill={safeColor(s.color, PALETTE[i % PALETTE.length])} />
                {showValues && (
                  <text x={126 + w} y={y + 17} fill={INK} fontSize="12" fontWeight="600">{s.value}</text>
                )}
              </g>
            );
          })}
          {unitNote && <text x="422" y="25" textAnchor="end" fill="#64748B" fontSize="11">{unitNote}</text>}
        </Shell>
      );
    }

    // Default vertical bar chart (legacy bars behaviour).
    const barW = Math.min(54, Math.floor(320 / series.length) - 14);
    const gap = (340 - barW * series.length) / (series.length + 1);
    return (
      <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
        <rect width="420" height="205" fill="#F8FAFC" rx="8" />
        <text x="18" y="24" fill="#0F172A" fontSize="13" fontWeight="600">{trunc(title, 48)}{unitNote}</text>
        <line x1="48" y1="164" x2="390" y2="164" stroke="#334155" strokeWidth="1.8" />
        <line x1="48" y1="42" x2="48" y2="164" stroke="#334155" strokeWidth="1.8" />
        {series.map((s, i) => {
          const h = Math.round((s.value / maxVal) * 104);
          const x = 48 + gap + i * (barW + gap);
          const y = 164 - h;
          return (
            <g key={i}>
              <rect x={x} y={y} width={barW} height={h} fill={safeColor(s.color, '#0284C7')} rx="3" />
              {showValues && (
                <text x={x + barW / 2} y={y - 6} textAnchor="middle" fill="#0F172A" fontSize="11.5" fontWeight="600">{s.value}</text>
              )}
              <text x={x + barW / 2} y="182" textAnchor="middle" fill="#475569" fontSize="11">{trunc(s.label, 12)}</text>
            </g>
          );
        })}
      </svg>
    );
  }

  if (hasTable) {
    const headers = strList(data.headers).slice(0, 8);
    const rows = asArr(data.rows)
      .slice(0, 14)
      .map((r) => (Array.isArray(r) ? r.map((c) => str(c)) : [str(r)]));
    const cols = Math.max(headers.length, ...rows.map((r) => r.length), 1);
    return (
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">
          {title}
          {unit ? ` (หน่วย: ${unit})` : ''}
        </div>
        <table className="w-full border-collapse text-left text-xs">
          {headers.length > 0 && (
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600">
                {Array.from({ length: cols }).map((_, i) => (
                  <th key={i} className="px-3 py-2 font-semibold">{headers[i] ?? ''}</th>
                ))}
              </tr>
            </thead>
          )}
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, rIdx) => (
              <tr key={rIdx}>
                {Array.from({ length: cols }).map((_, cIdx) => (
                  <td key={cIdx} className="px-3 py-2 font-mono text-slate-800 tabular-nums">{r[cIdx] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {str(data.note) && <div className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">{str(data.note)}</div>}
      </div>
    );
  }

  return renderFallbackSvg(data, title);
}

/* ------------------------------------------------------------------ */
/* CIRCUIT — legacy: mode series|parallel|series_parallel, voltage.   */
/* New: bulbs:["A","B",...] or bulbCount, batteryCount (1-4),         */
/* switch:"open"|"closed" (or switchClosed bool), switchLabel,        */
/* lit:[true,false] per-bulb on/off shading (only if provided).       */
/* ------------------------------------------------------------------ */

function renderCircuitSvg(data: Record<string, unknown>): React.ReactNode {
  const mode = str(data.mode, 'parallel');
  const title = str(data.title, 'แผนภาพวงจรไฟฟ้า');
  const voltage = str(data.voltage, '3V');
  const note = str(data.note, '');
  const batteryCount = clamp(Math.round(num(data.batteryCount ?? data.batteries, 1)), 1, 4);
  const bulbLabels = strList(data.bulbs);
  const bulbCount = clamp(Math.round(num(data.bulbCount, bulbLabels.length || 2)), 1, 4);
  const labels = Array.from({ length: bulbCount }, (_, i) => bulbLabels[i] ?? `L${i + 1}`);
  const lit = asArr(data.lit);
  const switchState = str(data.switch, data.switchClosed === true ? 'closed' : data.switchClosed === false ? 'open' : '');
  const hasSwitch = switchState === 'open' || switchState === 'closed';

  const bulb = (cx: number, cy: number, label: string, idx: number) => {
    const isLit = lit.length === 0 ? true : Boolean(lit[idx]);
    return (
      <g key={`${label}-${idx}`}>
        <circle cx={cx} cy={cy} r="16" fill={isLit ? '#FEF9C3' : '#E2E8F0'} stroke={isLit ? '#CA8A04' : '#64748B'} strokeWidth="2" />
        <path d={`M ${cx - 7} ${cy + 6} L ${cx - 3} ${cy - 5} L ${cx + 2} ${cy + 3} L ${cx + 7} ${cy - 6}`} fill="none" stroke={isLit ? '#CA8A04' : '#94A3B8'} strokeWidth="1.6" />
        <text x={cx} y={cy + 30} textAnchor="middle" fill="#854D0E" fontSize="11.5" fontWeight="700">{trunc(label, 8)}</text>
      </g>
    );
  };

  const switchEl = hasSwitch ? (
    <g>
      <rect x="196" y="146" width="48" height="18" fill="#F8FAFC" />
      <circle cx="202" cy="155" r="3" fill={INK} />
      <circle cx="238" cy="155" r="3" fill={INK} />
      <line x1="202" y1="155" x2={switchState === 'closed' ? 238 : 232} y2={switchState === 'closed' ? 155 : 138} stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
      <text x="220" y="182" textAnchor="middle" fill="#475569" fontSize="11">{str(data.switchLabel, 'สวิตช์')}</text>
    </g>
  ) : null;

  const batteries = (
    <g>
      <line x1="65" y1="60" x2="65" y2={92 - batteryCount * 4} stroke="#0F172A" strokeWidth="2.2" />
      {Array.from({ length: batteryCount }).map((_, i) => {
        const y = 92 - batteryCount * 4 + i * 13;
        return (
          <g key={i}>
            <line x1="50" y1={y} x2="80" y2={y} stroke="#0F4C81" strokeWidth="3" />
            <line x1="57" y1={y + 7} x2="73" y2={y + 7} stroke="#0F4C81" strokeWidth="2" />
          </g>
        );
      })}
      <line x1="65" y1={92 + batteryCount * 9} x2="65" y2="155" stroke="#0F172A" strokeWidth="2.2" />
      <text x="44" y="112" textAnchor="end" fill="#0F4C81" fontSize="12" fontWeight="600">{voltage}</text>
      {batteryCount > 1 && (
        <text x="44" y="128" textAnchor="end" fill="#475569" fontSize="10.5">{`ถ่าน ${batteryCount} ก้อน`}</text>
      )}
    </g>
  );

  return (
    <svg viewBox="0 0 440 205" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
      <rect width="440" height="205" fill="#F8FAFC" rx="8" />
      <text x="18" y="24" fill="#0F172A" fontSize="13" fontWeight="600">{trunc(title, 54)}</text>
      {batteries}
      {mode === 'series_parallel' ? (
        <>
          <line x1="65" y1="60" x2="215" y2="60" stroke="#0F172A" strokeWidth="2.2" />
          {bulb(140, 60, labels[0] ?? 'A', 0)}
          <line x1="215" y1="60" x2="215" y2="122" stroke="#0F172A" strokeWidth="2" />
          <line x1="215" y1="60" x2="360" y2="60" stroke="#0F172A" strokeWidth="2" />
          <line x1="215" y1="122" x2="360" y2="122" stroke="#0F172A" strokeWidth="2" />
          {bulb(288, 60, labels[1] ?? 'B', 1)}
          {bulb(288, 122, labels[2] ?? 'C', 2)}
          <line x1="360" y1="60" x2="360" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="65" y1="155" x2="360" y2="155" stroke="#0F172A" strokeWidth="2.2" />
        </>
      ) : mode === 'parallel' ? (
        <>
          <line x1="65" y1="60" x2="365" y2="60" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="65" y1="155" x2="365" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="365" y1="60" x2="365" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          {labels.map((label, i) => {
            const x = bulbCount === 1 ? 225 : 150 + i * (215 / Math.max(1, bulbCount - 1)) * (bulbCount > 2 ? 0.72 : 1) + (bulbCount > 2 ? 20 : 0);
            const bx = clamp(x, 130, 340);
            return (
              <g key={i}>
                <line x1={bx} y1="60" x2={bx} y2="155" stroke="#0F172A" strokeWidth="2" />
                {bulb(bx, 104, label, i)}
              </g>
            );
          })}
        </>
      ) : (
        <>
          <line x1="65" y1="60" x2="365" y2="60" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="365" y1="60" x2="365" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="65" y1="155" x2="365" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          {labels.map((label, i) => {
            const x = bulbCount === 1 ? 215 : 140 + i * (220 / Math.max(1, bulbCount - 1));
            return bulb(clamp(x, 120, 345), 60, label, i);
          })}
        </>
      )}
      {switchEl}
      {note && !hasSwitch && (
        <text x="220" y="190" textAnchor="middle" fill="#475569" fontSize="12">{trunc(note, 62)}</text>
      )}
      {note && hasSwitch && (
        <text x="368" y="190" textAnchor="end" fill="#475569" fontSize="11.5">{trunc(note, 34)}</text>
      )}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* SCIENCE — legacy compare: leftLabel/leftDetail/rightLabel/         */
/* rightDetail. New data.kind: plant_growth{stages:[{label,height}],  */
/* unit} water_cycle{labels:{evaporation,condensation,precipitation, */
/* collection}} evaporation|condensation{label} food_chain{items[]}   */
/* force{direction:push|pull,label} or forces[{label,direction}]      */
/* magnet{objects[]} shadow_light{lightLabel,objectLabel}             */
/* states_of_matter{labels[3]} lever{leftLabel,rightLabel}            */
/* pulley{loadLabel}                                                  */
/* ------------------------------------------------------------------ */

const arrowHead = (x: number, y: number, angleDeg: number, color: string, size = 9): React.ReactNode => {
  const a = (angleDeg * Math.PI) / 180;
  const p1 = `${x},${y}`;
  const p2 = `${(x - size * Math.cos(a - 0.45)).toFixed(1)},${(y - size * Math.sin(a - 0.45)).toFixed(1)}`;
  const p3 = `${(x - size * Math.cos(a + 0.45)).toFixed(1)},${(y - size * Math.sin(a + 0.45)).toFixed(1)}`;
  return <polygon points={`${p1} ${p2} ${p3}`} fill={color} />;
};

function renderScienceExperimentSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'ชุดการทดลองวิทยาศาสตร์');
  const kind = str(data.kind ?? data.variant, '');

  if (kind === 'plant_growth' || kind === 'plant') {
    const stages = objList(data.stages).slice(0, 5);
    const labels = stages.length ? stages.map((s) => str(s.label)) : strList(data.labels).slice(0, 5);
    const heights = stages.length
      ? stages.map((s) => Math.max(0, num(s.height ?? s.value, 0)))
      : asArr(data.values).map((v) => Math.max(0, num(v, 0)));
    const n = Math.max(labels.length, heights.length, 3);
    const maxH = Math.max(1, ...heights);
    const unit = str(data.unit, '');
    return (
      <Shell data={data} fallbackTitle="การเจริญเติบโตของพืช" height={228}>
        <line x1="36" y1="188" x2="404" y2="188" stroke="#92400E" strokeWidth="3" />
        {Array.from({ length: n }).map((_, i) => {
          const cx = 70 + i * (300 / Math.max(1, n - 1 || 1)) * (n === 1 ? 0 : 1) + (n === 1 ? 150 : 0);
          const hVal = heights[i] ?? (i + 1) * 3;
          const stemH = 26 + (hVal / maxH) * 96;
          const topY = 188 - stemH;
          return (
            <g key={i}>
              <path d={`M ${cx - 20} 188 L ${cx + 20} 188 L ${cx + 14} 204 L ${cx - 14} 204 Z`} fill="#D97706" opacity="0.75" />
              <line x1={cx} y1="188" x2={cx} y2={topY} stroke="#059669" strokeWidth="3.4" strokeLinecap="round" />
              <ellipse cx={cx - 13} cy={topY + 12} rx="14" ry="7" fill="#34D399" transform={`rotate(-32 ${cx - 13} ${topY + 12})`} />
              <ellipse cx={cx + 13} cy={topY + 4} rx="14" ry="7" fill="#10B981" transform={`rotate(32 ${cx + 13} ${topY + 4})`} />
              <circle cx={cx} cy={topY - 4} r="6" fill="#F59E0B" />
              <text x={cx} y={topY - 18} textAnchor="middle" fill={INK} fontSize="11.5" fontWeight="600">
                {heights[i] !== undefined ? `${hVal}${unit ? ` ${unit}` : ''}` : ''}
              </text>
              <text x={cx} y="220" textAnchor="middle" fill="#334155" fontSize="11.5" fontWeight="600">
                {trunc(labels[i] ?? `ระยะที่ ${i + 1}`, 16)}
              </text>
            </g>
          );
        })}
      </Shell>
    );
  }

  if (kind === 'water_cycle' || kind === 'evaporation' || kind === 'condensation') {
    const labels = (data.labels && typeof data.labels === 'object' ? data.labels : {}) as Record<string, unknown>;
    const evap = str(labels.evaporation, 'การระเหย');
    const cond = str(labels.condensation, 'การควบแน่น');
    const precip = str(labels.precipitation, 'ฝนตก');
    const collect = str(labels.collection, 'แหล่งน้ำ');
    return (
      <Shell data={data} fallbackTitle="วัฏจักรน้ำ" height={232}>
        <circle cx="382" cy="58" r="24" fill="#FDE68A" stroke="#D97706" strokeWidth="2.2" />
        <text x="382" y="63" textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="700">ดวงอาทิตย์</text>
        <polygon points="36,196 130,96 224,196" fill="#A7F3D0" stroke="#059669" strokeWidth="2" />
        <path d="M 196 196 Q 260 176 320 190 T 420 186 L 420 214 L 36 214 Z" fill="#7DD3FC" opacity="0.8" />
        <text x="320" y="208" textAnchor="middle" fill="#075985" fontSize="12" fontWeight="600">{collect}</text>
        <g fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.8">
          <ellipse cx="190" cy="66" rx="52" ry="22" />
          <ellipse cx="228" cy="54" rx="36" ry="20" />
          <ellipse cx="152" cy="54" rx="30" ry="17" />
        </g>
        <text x="190" y="70" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="700">เมฆ</text>
        <path d="M 300 178 Q 286 128 248 96" fill="none" stroke="#0284C7" strokeWidth="2.6" strokeDasharray="5,4" />
        {arrowHead(248, 96, -128, '#0284C7')}
        <text x="302" y="132" fill="#0369A1" fontSize="12" fontWeight="600">{evap}</text>
        <text x="190" y="104" textAnchor="middle" fill="#0369A1" fontSize="12" fontWeight="600">{cond}</text>
        {[150, 180, 210].map((x) => (
          <g key={x}>
            <line x1={x} y1="92" x2={x - 8} y2="128" stroke="#0284C7" strokeWidth="2.2" strokeLinecap="round" />
            {arrowHead(x - 8, 130, 102, '#0284C7', 7)}
          </g>
        ))}
        <text x="112" y="122" fill="#0369A1" fontSize="12" fontWeight="600">{precip}</text>
      </Shell>
    );
  }

  if (kind === 'food_chain') {
    const items = (strList(data.items).length ? strList(data.items) : strList(data.chain)).slice(0, 5);
    if (items.length < 2) return renderFallbackSvg(data, title);
    const boxW = Math.min(92, 400 / items.length - 16);
    const totalW = items.length * boxW + (items.length - 1) * 18;
    const x0 = 220 - totalW / 2;
    return (
      <Shell data={data} fallbackTitle="โซ่อาหาร" height={180}>
        {items.map((item, i) => {
          const x = x0 + i * (boxW + 18);
          return (
            <g key={i}>
              <rect x={x} y="66" width={boxW} height="56" rx="9" fill={i === 0 ? '#DCFCE7' : '#FFFFFF'} stroke={i === 0 ? '#059669' : BLUE} strokeWidth="1.9" />
              <text x={x + boxW / 2} y="99" textAnchor="middle" fill={INK} fontSize="12.5" fontWeight="600">{trunc(item, 12)}</text>
              {i < items.length - 1 && (
                <g>
                  <line x1={x + boxW + 2} y1="94" x2={x + boxW + 16} y2="94" stroke={RED} strokeWidth="2.4" />
                  {arrowHead(x + boxW + 18, 94, 0, RED)}
                </g>
              )}
            </g>
          );
        })}
        <text x="220" y="152" textAnchor="middle" fill="#475569" fontSize="11.5">ลูกศรชี้จากผู้ถูกกินไปยังผู้กิน (ทิศทางการถ่ายทอดพลังงาน)</text>
      </Shell>
    );
  }

  if (kind === 'force' || kind === 'push_pull') {
    const forces = objList(data.forces).slice(0, 3);
    const list = forces.length
      ? forces.map((f) => ({ label: str(f.label, 'แรง'), direction: str(f.direction, 'push') }))
      : [{ label: str(data.label, str(data.direction) === 'pull' ? 'แรงดึง' : 'แรงผลัก'), direction: str(data.direction, 'push') }];
    return (
      <Shell data={data} fallbackTitle="แรงผลักและแรงดึง" height={205}>
        <line x1="36" y1="168" x2="404" y2="168" stroke="#94A3B8" strokeWidth="2.4" />
        <rect x="180" y="104" width="84" height="64" rx="6" fill="#FDE68A" stroke="#B45309" strokeWidth="2.2" />
        <text x="222" y="141" textAnchor="middle" fill="#92400E" fontSize="13" fontWeight="700">{str(data.objectLabel, 'วัตถุ')}</text>
        {list.map((f, i) => {
          const y = 86 + i * 30;
          const isPull = f.direction === 'pull';
          const fromLeft = i % 2 === 0;
          const x1 = fromLeft ? 52 : 392;
          const x2 = fromLeft ? (isPull ? 96 : 172) : isPull ? 348 : 272;
          const angle = x2 > x1 ? 0 : 180;
          return (
            <g key={i}>
              <line x1={x1} y1={y} x2={x2} y2={y} stroke={RED} strokeWidth="3.2" strokeLinecap="round" />
              {arrowHead(x2, y, angle, RED, 11)}
              <text x={(x1 + x2) / 2} y={y - 10} textAnchor="middle" fill={RED} fontSize="12.5" fontWeight="700">{trunc(f.label, 20)}</text>
            </g>
          );
        })}
      </Shell>
    );
  }

  if (kind === 'magnet') {
    const objects = strList(data.objects).slice(0, 4);
    return (
      <Shell data={data} fallbackTitle="แม่เหล็ก" height={215}>
        <path d="M 150 58 L 150 128 A 70 52 0 0 0 290 128 L 290 58 L 238 58 L 238 122 A 18 14 0 0 1 202 122 L 202 58 Z" fill="#FCA5A5" stroke="#B91C1C" strokeWidth="2.4" />
        <rect x="150" y="58" width="52" height="30" fill="#DC2626" />
        <rect x="238" y="58" width="52" height="30" fill="#2563EB" />
        <text x="176" y="79" textAnchor="middle" fill="#FFFFFF" fontSize="15" fontWeight="800">N</text>
        <text x="264" y="79" textAnchor="middle" fill="#FFFFFF" fontSize="15" fontWeight="800">S</text>
        {[0, 1, 2].map((i) => (
          <path key={i} d={`M ${176 - i * 14} 52 Q 220 ${18 - i * 2} ${264 + i * 14} 52`} fill="none" stroke="#94A3B8" strokeWidth="1.4" strokeDasharray="4,4" />
        ))}
        {objects.map((o, i) => {
          const x = 84 + i * 92;
          return (
            <g key={i}>
              <circle cx={x} cy="182" r="15" fill="#E2E8F0" stroke="#64748B" strokeWidth="1.8" />
              <text x={x} y="186" textAnchor="middle" fill="#334155" fontSize="10.5" fontWeight="600">{trunc(o, 8)}</text>
            </g>
          );
        })}
      </Shell>
    );
  }

  if (kind === 'shadow_light' || kind === 'shadow' || kind === 'light') {
    return (
      <Shell data={data} fallbackTitle="แสงและเงา" height={215}>
        <circle cx="66" cy="86" r="24" fill="#FDE68A" stroke="#D97706" strokeWidth="2.2" />
        <text x="66" y="132" textAnchor="middle" fill="#92400E" fontSize="11.5" fontWeight="600">{str(data.lightLabel, 'แหล่งกำเนิดแสง')}</text>
        {[58, 86, 114].map((y) => (
          <g key={y}>
            <line x1="94" y1={y} x2="352" y2={y + (y - 86) * 0.9} stroke="#F59E0B" strokeWidth="2" strokeDasharray="6,4" />
            {arrowHead(352, y + (y - 86) * 0.9, Math.atan2((y - 86) * 0.9, 258) * (180 / Math.PI), '#D97706', 8)}
          </g>
        ))}
        <rect x="196" y="58" width="34" height="104" rx="5" fill="#334155" />
        <text x="213" y="182" textAnchor="middle" fill="#1E293B" fontSize="11.5" fontWeight="600">{str(data.objectLabel, 'วัตถุทึบแสง')}</text>
        <rect x="356" y="40" width="12" height="140" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="1.6" />
        <rect x="356" y="66" width="12" height="74" fill="#475569" opacity="0.75" />
        <text x="362" y="198" textAnchor="middle" fill="#334155" fontSize="11.5" fontWeight="600">{str(data.screenLabel, 'ฉากรับเงา')}</text>
        <polygon points="230,58 356,66 356,140 230,162" fill="#0F172A" opacity="0.12" />
      </Shell>
    );
  }

  if (kind === 'states_of_matter' || kind === 'particles') {
    const labels = strList(data.labels);
    const names = [labels[0] ?? 'ของแข็ง', labels[1] ?? 'ของเหลว', labels[2] ?? 'แก๊ส'];
    const particle = (box: number, i: number): [number, number] => {
      const x0 = 42 + box * 132;
      if (box === 0) return [x0 + 24 + (i % 4) * 24, 78 + Math.floor(i / 4) * 26];
      if (box === 1) return [x0 + 20 + ((i * 29) % 84), 122 + ((i * 17) % 42)];
      return [x0 + 16 + ((i * 37) % 92), 62 + ((i * 43) % 104)];
    };
    return (
      <Shell data={data} fallbackTitle="อนุภาคของสสาร 3 สถานะ" height={222}>
        {names.map((name, box) => (
          <g key={box}>
            <rect x={42 + box * 132} y="48" width="116" height="128" rx="8" fill="#FFFFFF" stroke={BLUE} strokeWidth="2" />
            {box === 1 && <rect x={42 + box * 132} y="118" width="116" height="58" fill="#BAE6FD" opacity="0.65" />}
            {Array.from({ length: 12 }).map((_, i) => {
              const [cx, cy] = particle(box, i);
              return <circle key={i} cx={cx} cy={cy} r="7" fill={PALETTE[box]} opacity="0.85" />;
            })}
            <text x={100 + box * 132} y="200" textAnchor="middle" fill={INK} fontSize="13" fontWeight="700">{name}</text>
          </g>
        ))}
      </Shell>
    );
  }

  if (kind === 'lever') {
    return (
      <Shell data={data} fallbackTitle="คาน" height={215}>
        <polygon points="220,118 188,176 252,176" fill="#94A3B8" stroke="#475569" strokeWidth="2" />
        <text x="220" y="196" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="600">{str(data.fulcrumLabel, 'จุดหมุน')}</text>
        <line x1="66" y1="96" x2="374" y2="122" stroke="#B45309" strokeWidth="7" strokeLinecap="round" />
        <rect x="78" y="58" width="52" height="38" rx="5" fill="#FCA5A5" stroke="#B91C1C" strokeWidth="2" />
        <text x="104" y="82" textAnchor="middle" fill="#7F1D1D" fontSize="12" fontWeight="700">{trunc(str(data.leftLabel, 'น้ำหนัก'), 10)}</text>
        <line x1="336" y1="52" x2="336" y2="104" stroke={RED} strokeWidth="3.2" />
        {arrowHead(336, 108, 90, RED, 11)}
        <text x="336" y="44" textAnchor="middle" fill={RED} fontSize="12.5" fontWeight="700">{trunc(str(data.rightLabel, 'แรงกด'), 14)}</text>
      </Shell>
    );
  }

  if (kind === 'pulley') {
    return (
      <Shell data={data} fallbackTitle="รอก" height={228}>
        <line x1="120" y1="40" x2="330" y2="40" stroke="#475569" strokeWidth="5" strokeLinecap="round" />
        <circle cx="220" cy="82" r="34" fill="#E2E8F0" stroke="#475569" strokeWidth="2.6" />
        <circle cx="220" cy="82" r="7" fill="#475569" />
        {[0, 60, 120].map((a) => (
          <line
            key={a}
            x1={220 - 30 * Math.cos((a * Math.PI) / 180)}
            y1={82 - 30 * Math.sin((a * Math.PI) / 180)}
            x2={220 + 30 * Math.cos((a * Math.PI) / 180)}
            y2={82 + 30 * Math.sin((a * Math.PI) / 180)}
            stroke="#94A3B8"
            strokeWidth="2.4"
          />
        ))}
        <line x1="186" y1="82" x2="186" y2="158" stroke="#B45309" strokeWidth="3" />
        <line x1="254" y1="82" x2="254" y2="150" stroke="#B45309" strokeWidth="3" />
        {arrowHead(254, 156, 90, RED, 11)}
        <rect x="156" y="158" width="60" height="42" rx="5" fill="#FCA5A5" stroke="#B91C1C" strokeWidth="2" />
        <text x="186" y="184" textAnchor="middle" fill="#7F1D1D" fontSize="12" fontWeight="700">{trunc(str(data.loadLabel, 'ของหนัก'), 10)}</text>
        <text x="282" y="150" fill={RED} fontSize="12.5" fontWeight="700">{str(data.pullLabel, 'แรงดึง')}</text>
      </Shell>
    );
  }

  // Legacy two-condition comparison.
  const leftLabel = str(data.leftLabel, 'ชุดทดลอง A');
  const rightLabel = str(data.rightLabel, 'ชุดทดลอง B');
  const leftDetail = str(data.leftDetail, 'เงื่อนไข 1');
  const rightDetail = str(data.rightDetail, 'เงื่อนไข 2');
  const note = str(data.note, '');
  if (kind && !data.leftLabel && !data.rightLabel) return renderFallbackSvg(data, title);

  return (
    <svg viewBox="0 0 420 190" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
      <rect width="420" height="190" fill="#F8FAFC" rx="8" />
      <text x="18" y="24" fill="#0F172A" fontSize="13" fontWeight="600">{trunc(title, 54)}</text>
      <rect x="65" y="54" width="110" height="82" rx="6" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2" />
      <text x="120" y="88" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="700">{trunc(leftLabel, 18)}</text>
      <text x="120" y="110" textAnchor="middle" fill="#334155" fontSize="11">{trunc(leftDetail, 26)}</text>
      <text x="210" y="100" textAnchor="middle" fill="#64748B" fontSize="16" fontWeight="700">vs</text>
      <rect x="245" y="54" width="110" height="82" rx="6" fill="#DCFCE7" stroke="#059669" strokeWidth="2" />
      <text x="300" y="88" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="700">{trunc(rightLabel, 18)}</text>
      <text x="300" y="110" textAnchor="middle" fill="#334155" fontSize="11">{trunc(rightDetail, 26)}</text>
      {note && <text x="210" y="168" textAnchor="middle" fill="#475569" fontSize="12">{trunc(note, 62)}</text>}
    </svg>
  );
}

/* HUMAN BODY — legacy: steps[], highlightIndex, note.               */
function renderHumanBodySvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'แผนภาพระบบร่างกาย / ชีววิทยา');
  const rawSteps = strList(data.steps);
  const steps = (rawSteps.length ? rawSteps : ['อวัยวะที่ 1', 'อวัยวะที่ 2', 'อวัยวะที่ 3', 'อวัยวะที่ 4']).slice(0, 4);
  const highlightIndex = num(data.highlightIndex, -1);

  return (
    <svg viewBox="0 0 440 165" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
      <rect width="440" height="165" fill="#F8FAFC" rx="8" />
      <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{trunc(title, 54)}</text>
      {steps.map((step, i) => {
        const x = 18 + i * 104;
        const isHi = i === highlightIndex;
        return (
          <g key={i}>
            <rect x={x} y="56" width="86" height="60" rx="8" fill={isHi ? '#FEE2E2' : '#FFFFFF'} stroke={isHi ? '#DC2626' : '#0F4C81'} strokeWidth={isHi ? '2.2' : '1.6'} />
            <text x={x + 43} y="90" textAnchor="middle" fill="#0F172A" fontSize="11.5" fontWeight="600">
              {trunc(step, 16)}
            </text>
            {i < steps.length - 1 && (
              <g>
                <line x1={x + 88} y1="86" x2={x + 99} y2="86" stroke="#64748B" strokeWidth="2" />
                {arrowHead(x + 102, 86, 0, '#64748B', 6)}
              </g>
            )}
          </g>
        );
      })}
      <text x="220" y="144" textAnchor="middle" fill="#475569" fontSize="11.5">
        {trunc(str(data.note, 'พิจารณาลำดับและหน้าที่ของโครงสร้างที่ระบุในแผนภาพ'), 62)}
      </text>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* MAP / TIMELINE — legacy: events[{year,label}]. New data.kind:      */
/* compass{direction|highlight, centerLabel}                          */
/* map{places:[{label,x,y}] (x,y = 0-100), riverLabel?}              */
/* timeline{events:[{year|date,label}]} (up to 6)                     */
/* region{regions:[{label,color}], riverLabel}                        */
/* ------------------------------------------------------------------ */

function renderMapTimelineSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'เส้นเวลา / แผนภาพภูมิศาสตร์');
  const kind = str(data.kind ?? data.variant, '');
  const places = objList(data.places).slice(0, 10);
  const regions = objList(data.regions).slice(0, 6);
  const eventsRaw = objList(data.events).slice(0, 6);

  if (kind === 'compass' || kind === 'directions') {
    const dirs: Array<[string, string, number]> = [
      ['N', 'เหนือ', -90],
      ['NE', 'ตะวันออกเฉียงเหนือ', -45],
      ['E', 'ตะวันออก', 0],
      ['SE', 'ตะวันออกเฉียงใต้', 45],
      ['S', 'ใต้', 90],
      ['SW', 'ตะวันตกเฉียงใต้', 135],
      ['W', 'ตะวันตก', 180],
      ['NW', 'ตะวันตกเฉียงเหนือ', -135],
    ];
    const highlight = str(data.direction ?? data.highlight, '').toUpperCase();
    const cx = 220;
    const cy = 128;
    return (
      <Shell data={data} fallbackTitle="ทิศทั้งแปด" height={248}>
        <circle cx={cx} cy={cy} r="86" fill="#FFFFFF" stroke={BLUE} strokeWidth="2" />
        <circle cx={cx} cy={cy} r="58" fill="none" stroke="#E2E8F0" strokeWidth="1.4" />
        {dirs.map(([code, thai, deg]) => {
          const a = (deg * Math.PI) / 180;
          const isHi = highlight === code || highlight === thai;
          const x2 = cx + 78 * Math.cos(a);
          const y2 = cy + 78 * Math.sin(a);
          const lx = cx + 100 * Math.cos(a);
          const ly = cy + 100 * Math.sin(a);
          return (
            <g key={code}>
              <line x1={cx} y1={cy} x2={x2} y2={y2} stroke={isHi ? RED : '#94A3B8'} strokeWidth={isHi ? 3.4 : 1.8} />
              {arrowHead(x2, y2, deg, isHi ? RED : '#64748B', isHi ? 11 : 8)}
              <text x={lx} y={ly + 4} textAnchor="middle" fill={isHi ? RED : '#1E293B'} fontSize={thai.length > 8 ? 10.5 : 12} fontWeight={isHi ? 800 : 600}>
                {thai}
              </text>
            </g>
          );
        })}
        <circle cx={cx} cy={cy} r="17" fill={FILL} stroke={BLUE} strokeWidth="1.8" />
        <text x={cx} y={cy + 4} textAnchor="middle" fill={BLUE} fontSize="10.5" fontWeight="700">
          {trunc(str(data.centerLabel, 'จุดอ้างอิง'), 10)}
        </text>
      </Shell>
    );
  }

  if (kind === 'map' || (kind === '' && places.length > 0)) {
    if (places.length === 0) return renderFallbackSvg(data, title);
    const riverLabel = str(data.riverLabel, '');
    return (
      <Shell data={data} fallbackTitle="แผนที่อย่างง่าย" height={252}>
        <rect x="36" y="40" width="368" height="182" rx="10" fill="#ECFDF5" stroke="#059669" strokeWidth="2" />
        <path d="M 36 176 Q 130 140 210 168 T 404 150 L 404 222 L 36 222 Z" fill="#BAE6FD" opacity="0.75" />
        {Boolean(riverLabel || data.river) && (
          <>
            <path d="M 70 40 Q 150 96 220 118 T 380 196" fill="none" stroke="#0284C7" strokeWidth="5" opacity="0.65" strokeLinecap="round" />
            {riverLabel && <text x="238" y="112" fill="#0369A1" fontSize="11.5" fontWeight="600">{trunc(riverLabel, 24)}</text>}
          </>
        )}
        {places.map((p, i) => {
          const x = 36 + (clamp(num(p.x, 50), 2, 98) / 100) * 368;
          const y = 40 + (clamp(num(p.y, 50), 4, 96) / 100) * 182;
          return (
            <g key={i}>
              <circle cx={x} cy={y} r="6" fill={RED} stroke="#FFFFFF" strokeWidth="1.8" />
              <text x={x + 10} y={y + 4} fill={INK} fontSize="12" fontWeight="600">{trunc(str(p.label, `สถานที่ ${i + 1}`), 20)}</text>
            </g>
          );
        })}
        <g>
          <circle cx="382" cy="62" r="17" fill="#FFFFFF" stroke={BLUE} strokeWidth="1.6" />
          <polygon points="382,50 387,66 382,62 377,66" fill={RED} />
          <text x="382" y="92" textAnchor="middle" fill={BLUE} fontSize="10" fontWeight="700">เหนือ</text>
        </g>
      </Shell>
    );
  }

  if (kind === 'region' || kind === 'river_region' || (kind === '' && regions.length > 0)) {
    const list = regions.length ? regions : [{ label: 'ภาคเหนือ' }, { label: 'ภาคกลาง' }, { label: 'ภาคตะวันออกเฉียงเหนือ' }, { label: 'ภาคใต้' }];
    const cols = list.length <= 3 ? list.length : 3;
    const cellW = 368 / cols;
    const rowsN = Math.ceil(list.length / cols);
    const cellH = 168 / rowsN;
    return (
      <Shell data={data} fallbackTitle="แผนภาพภูมิภาค" height={244}>
        {list.map((r, i) => {
          const x = 36 + (i % cols) * cellW;
          const y = 42 + Math.floor(i / cols) * cellH;
          return (
            <g key={i}>
              <rect x={x + 3} y={y + 3} width={cellW - 6} height={cellH - 6} rx="12" fill={safeColor(r.color, PALETTE[i % PALETTE.length])} opacity="0.28" stroke={safeColor(r.color, PALETTE[i % PALETTE.length])} strokeWidth="2" />
              <text x={x + cellW / 2} y={y + cellH / 2 + 5} textAnchor="middle" fill={INK} fontSize="13" fontWeight="700">
                {trunc(str(r.label, `ภูมิภาค ${i + 1}`), 22)}
              </text>
            </g>
          );
        })}
        <path d="M 60 42 Q 180 110 250 150 T 396 206" fill="none" stroke="#0284C7" strokeWidth="5" opacity="0.55" strokeLinecap="round" />
        {str(data.riverLabel) && (
          <text x="262" y="142" fill="#0369A1" fontSize="11.5" fontWeight="600">{trunc(str(data.riverLabel), 24)}</text>
        )}
      </Shell>
    );
  }

  // Timeline (legacy default).
  const events = eventsRaw.length
    ? eventsRaw.map((e) => ({ year: str(e.year ?? e.date), label: str(e.label) }))
    : [
        { year: 'พ.ศ. 1792', label: 'สุโขทัย' },
        { year: 'พ.ศ. 1893', label: 'อยุธยา' },
        { year: 'พ.ศ. 2310', label: 'ธนบุรี' },
        { year: 'พ.ศ. 2325', label: 'รัตนโกสินทร์' },
      ];
  const n = events.length;
  const x0 = 48;
  const step = n > 1 ? 344 / (n - 1) : 0;
  return (
    <svg viewBox="0 0 440 170" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
      <rect width="440" height="170" fill="#F8FAFC" rx="8" />
      <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{trunc(title, 54)}</text>
      <line x1="30" y1="92" x2="402" y2="92" stroke="#0F4C81" strokeWidth="2.5" />
      {arrowHead(410, 92, 0, BLUE, 10)}
      {events.map((ev, i) => {
        const cx = n === 1 ? 220 : x0 + i * step;
        const above = n > 4 ? i % 2 === 0 : true;
        return (
          <g key={i}>
            <circle cx={cx} cy="92" r="7" fill="#0F4C81" stroke="#FFFFFF" strokeWidth="2" />
            <text x={cx} y={above ? 66 : 122} textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="700">
              {trunc(ev.year, 16)}
            </text>
            <text x={cx} y={above ? 50 : 140} textAnchor="middle" fill="#1E293B" fontSize="11.5" fontWeight="600">
              {trunc(ev.label, 18)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* ENGLISH SCENE / THAI READING — legacy cards kept. Optional         */
/* data.scene keyword adds a simple picture banner (no answer text):  */
/* zoo garden school canteen party postcard library park weather      */
/* market bus clock home beach hospital farm book sea mountain temple */
/* river nature animal food sport music                               */
/* ------------------------------------------------------------------ */

function SceneBanner({ scene }: { scene: string }): React.ReactNode {
  const s = scene.toLowerCase();
  const has = (...keys: string[]) => keys.some((k) => s.includes(k));
  return (
    <svg viewBox="0 0 440 76" className="h-auto w-full" role="img" aria-label="ภาพประกอบฉาก">
      <rect width="440" height="76" fill="#E0F2FE" rx="6" />
      <circle cx="396" cy="20" r="13" fill="#FDE68A" stroke="#D97706" strokeWidth="1.8" />
      <ellipse cx="70" cy="18" rx="30" ry="10" fill="#FFFFFF" opacity="0.9" />
      <ellipse cx="300" cy="14" rx="24" ry="8" fill="#FFFFFF" opacity="0.8" />
      <rect y="58" width="440" height="18" fill={has('sea', 'beach', 'river', 'ทะเล', 'แม่น้ำ') ? '#7DD3FC' : '#A7F3D0'} />
      {(has('mountain', 'ภูเขา', 'nature', 'ธรรมชาติ', 'farm', 'ไร่') || (!has('school', 'library', 'bus', 'canteen', 'hospital', 'market', 'home', 'temple', 'zoo'))) && (
        <>
          <polygon points="20,58 78,18 136,58" fill="#6EE7B7" stroke="#059669" strokeWidth="1.6" />
          <polygon points="100,58 148,28 196,58" fill="#A7F3D0" stroke="#059669" strokeWidth="1.6" />
        </>
      )}
      {/* tree */}
      <g>
        <rect x="216" y="40" width="7" height="20" fill="#92400E" />
        <circle cx="220" cy="32" r="17" fill="#34D399" stroke="#059669" strokeWidth="1.6" />
        {has('garden', 'flower', 'สวน', 'ดอกไม้', 'zoo', 'animal', 'สัตว์') &&
          [196, 240, 262].map((x) => (
            <g key={x}>
              <line x1={x} y1="58" x2={x} y2="48" stroke="#059669" strokeWidth="2" />
              <circle cx={x} cy="45" r="5" fill="#F472B6" />
              <circle cx={x} cy="45" r="2" fill="#FDE68A" />
            </g>
          ))}
      </g>
      {has('school', 'library', 'home', 'hospital', 'market', 'canteen', 'temple', 'โรงเรียน', 'ห้องสมุด', 'บ้าน', 'วัด', 'ตลาด') && (
        <g>
          <rect x="286" y="30" width="72" height="30" fill="#FFFFFF" stroke={BLUE} strokeWidth="1.8" />
          <polygon points="280,32 322,12 364,32" fill={has('temple', 'วัด') ? '#D97706' : '#DC2626'} />
          <rect x="314" y="42" width="16" height="18" fill="#93C5FD" stroke={BLUE} strokeWidth="1.4" />
          <rect x="292" y="38" width="13" height="11" fill="#DBEAFE" stroke={BLUE} strokeWidth="1.2" />
          <rect x="339" y="38" width="13" height="11" fill="#DBEAFE" stroke={BLUE} strokeWidth="1.2" />
          {has('hospital', 'โรงพยาบาล') && (
            <path d="M 318 18 h8 v5 h5 v8 h-5 v5 h-8 v-5 h-5 v-8 h5 Z" fill="#DC2626" transform="translate(0,-6) scale(0.9) translate(36,2)" />
          )}
        </g>
      )}
      {has('bus', 'transport', 'รถ', 'park', 'bicycle', 'สวนสาธารณะ') && (
        <g>
          <rect x="288" y="26" width="84" height="28" rx="7" fill="#F59E0B" stroke="#B45309" strokeWidth="1.8" />
          {[296, 316, 336].map((x) => (
            <rect key={x} x={x} y="32" width="15" height="11" rx="2" fill="#E0F2FE" />
          ))}
          <circle cx="308" cy="56" r="7" fill="#334155" />
          <circle cx="352" cy="56" r="7" fill="#334155" />
        </g>
      )}
      {has('party', 'birthday', 'cake', 'วันเกิด', 'food', 'canteen', 'อาหาร') && (
        <g>
          <rect x="300" y="42" width="56" height="18" rx="3" fill="#F9A8D4" stroke="#DB2777" strokeWidth="1.8" />
          <rect x="308" y="30" width="40" height="14" rx="3" fill="#FBCFE8" stroke="#DB2777" strokeWidth="1.6" />
          {[316, 328, 340].map((x) => (
            <g key={x}>
              <line x1={x} y1="30" x2={x} y2="22" stroke="#7C3AED" strokeWidth="2.4" />
              <circle cx={x} cy="19" r="3" fill="#F59E0B" />
            </g>
          ))}
        </g>
      )}
      {has('book', 'library', 'reading', 'หนังสือ', 'อ่าน', 'postcard', 'letter', 'จดหมาย') && (
        <g>
          <path d="M 322 24 Q 302 16 288 22 L 288 54 Q 302 48 322 56 Q 342 48 356 54 L 356 22 Q 342 16 322 24 Z" fill="#FFFFFF" stroke={BLUE} strokeWidth="1.8" />
          <line x1="322" y1="24" x2="322" y2="56" stroke={BLUE} strokeWidth="1.6" />
          <line x1="296" y1="30" x2="314" y2="27" stroke="#94A3B8" strokeWidth="1.6" />
          <line x1="296" y1="38" x2="314" y2="35" stroke="#94A3B8" strokeWidth="1.6" />
          <line x1="330" y1="27" x2="348" y2="30" stroke="#94A3B8" strokeWidth="1.6" />
          <line x1="330" y1="35" x2="348" y2="38" stroke="#94A3B8" strokeWidth="1.6" />
        </g>
      )}
      {has('clock', 'time', 'weather', 'เวลา', 'อากาศ') && (
        <g>
          <circle cx="328" cy="36" r="21" fill="#FFFFFF" stroke={BLUE} strokeWidth="2.2" />
          <line x1="328" y1="36" x2="328" y2="23" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
          <line x1="328" y1="36" x2="338" y2="41" stroke={RED} strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}
      {has('zoo', 'animal', 'farm', 'สัตว์') && (
        <g>
          <ellipse cx="322" cy="46" rx="24" ry="14" fill="#FDE68A" stroke="#B45309" strokeWidth="1.8" />
          <circle cx="348" cy="36" r="10" fill="#FDE68A" stroke="#B45309" strokeWidth="1.8" />
          <polygon points="342,28 338,18 348,24" fill="#FDE68A" stroke="#B45309" strokeWidth="1.4" />
          <polygon points="354,28 358,18 350,24" fill="#FDE68A" stroke="#B45309" strokeWidth="1.4" />
          <circle cx="351" cy="35" r="1.8" fill={INK} />
          <line x1="306" y1="58" x2="306" y2="66" stroke="#B45309" strokeWidth="3" />
          <line x1="336" y1="58" x2="336" y2="66" stroke="#B45309" strokeWidth="3" />
        </g>
      )}
      {has('sea', 'beach', 'river', 'ทะเล', 'แม่น้ำ', 'ชายหาด') && (
        <g>
          <path d="M 286 50 L 356 50 L 344 62 L 298 62 Z" fill="#B45309" />
          <line x1="321" y1="50" x2="321" y2="20" stroke="#92400E" strokeWidth="2.6" />
          <polygon points="321,20 321,46 344,46" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.4" />
        </g>
      )}
    </svg>
  );
}

function renderEnglishSceneCard(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'NOTICE');
  const lines = strList(data.lines);
  const footer = str(data.footer, '');
  const scene = str(data.scene, '');
  const headers = strList(data.headers);
  const rows = asArr(data.rows).map((r) => (Array.isArray(r) ? r.map((c) => str(c)) : [str(r)]));
  return (
    <div className="rounded-lg border border-slate-300 bg-white p-4">
      {scene && (
        <div className="mb-3 overflow-hidden rounded-md">
          <SceneBanner scene={scene} />
        </div>
      )}
      <div className="border-b border-slate-200 pb-2 text-center font-display text-sm font-bold tracking-wide text-[#0F4C81]">
        {title}
      </div>
      {lines.length > 0 && (
        <div className="mt-2.5 space-y-1 text-xs leading-relaxed text-slate-800 sm:text-sm">
          {lines.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      )}
      {rows.length > 0 && (
        <table className="mt-2.5 w-full border-collapse text-left text-xs sm:text-sm">
          {headers.length > 0 && (
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                {headers.map((h, i) => (
                  <th key={i} className="px-2 py-1.5 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
          )}
          <tbody className="divide-y divide-slate-100">
            {rows.slice(0, 12).map((r, rIdx) => (
              <tr key={rIdx}>
                {r.map((cell, cIdx) => (
                  <td key={cIdx} className="px-2 py-1.5 text-slate-800">{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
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
  const passage = str(data.passage, '') || strList(data.lines).join('\n');
  const subnote = str(data.note, '');
  const scene = str(data.scene, '');
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-4">
      {scene && (
        <div className="mb-3 overflow-hidden rounded-md">
          <SceneBanner scene={scene} />
        </div>
      )}
      <div className="text-xs font-semibold text-amber-900">{title}</div>
      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-900">{passage}</p>
      {subnote && <div className="mt-2 text-xs text-slate-600">{subnote}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* APTITUDE — legacy variants: number_matrix{rows},                   */
/* rotation_sequence{angles}, dot_growth{counts,askStep},             */
/* cube_net{faces,highlight}, spatial_grid{markedRow,markedCol,       */
/* opLabel}. New: shape_sequence{sequence:[{shape,count,color,        */
/* rotation}|"circle"|"?"], askLast} mirror{shape,axis}               */
/* number_pattern{numbers[],operators[]} dot_pattern{counts}          */
/* counting_shapes{shapes:[{shape,count,color}]}                      */
/* ------------------------------------------------------------------ */

function renderAptitudePatternSvg(data: Record<string, unknown>): React.ReactNode {
  const variant = str(data.variant ?? data.kind, 'number_matrix');
  const title = str(data.title, 'แผนภาพความถนัดและเหตุผล');

  if (variant === 'number_matrix') {
    const rows = asArr(data.rows).map((r) => (Array.isArray(r) ? r.map((c) => str(c)) : [str(r)]));
    if (rows.length === 0) return renderFallbackSvg(data, title);
    return (
      <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
        <rect width="420" height="205" fill="#F8FAFC" rx="8" />
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">
          {trunc(title, 54)}
        </text>
        {rows.slice(0, 3).map((row, r) =>
          row.slice(0, 3).map((cell, c) => {
            const x = 105 + c * 70;
            const y = 38 + r * 48;
            const isUnknown = cell === '?';
            return (
              <g key={`${r}-${c}`}>
                <rect x={x} y={y} width="64" height="42" rx="6" fill={isUnknown ? '#EDE9FE' : '#FFFFFF'} stroke={isUnknown ? '#7C3AED' : '#94A3B8'} strokeWidth={isUnknown ? 2.4 : 1.5} />
                <text x={x + 32} y={y + 27} textAnchor="middle" fill={isUnknown ? '#6D28D9' : '#0F172A'} fontSize="16" fontWeight="700">
                  {trunc(cell, 8)}
                </text>
              </g>
            );
          })
        )}
      </svg>
    );
  }

  if (variant === 'number_pattern' || variant === 'number_sequence') {
    const numbers = asArr(data.numbers ?? data.sequence).map((v) => str(v)).slice(0, 7);
    if (numbers.length === 0) return renderFallbackSvg(data, title);
    const operators = strList(data.operators);
    const boxW = Math.min(62, 380 / numbers.length - 12);
    const totalW = numbers.length * boxW + (numbers.length - 1) * 20;
    const x0 = 220 - totalW / 2;
    return (
      <Shell data={data} fallbackTitle="แบบรูปจำนวน" height={175}>
        {numbers.map((n, i) => {
          const x = x0 + i * (boxW + 20);
          const isQ = n === '?';
          return (
            <g key={i}>
              <rect x={x} y="58" width={boxW} height="56" rx="9" fill={isQ ? '#EDE9FE' : '#FFFFFF'} stroke={isQ ? '#7C3AED' : '#94A3B8'} strokeWidth={isQ ? 2.4 : 1.6} />
              <text x={x + boxW / 2} y="94" textAnchor="middle" fill={isQ ? '#6D28D9' : INK} fontSize="17" fontWeight="700">
                {trunc(n, 7)}
              </text>
              {i < numbers.length - 1 && (
                <text x={x + boxW + 10} y="94" textAnchor="middle" fill="#64748B" fontSize="15" fontWeight="700">
                  {operators[i] ?? '→'}
                </text>
              )}
            </g>
          );
        })}
      </Shell>
    );
  }

  if (variant === 'shape_sequence' || variant === 'shape_pattern') {
    const rawSeq = asArr(data.sequence ?? data.items ?? data.shapes).slice(0, 6);
    if (rawSeq.length === 0) return renderFallbackSvg(data, title);
    const items = rawSeq.map((item, i) => {
      if (typeof item === 'string') return { shape: item, count: 1, color: PALETTE[i % PALETTE.length], rotation: 0 };
      const o = (item ?? {}) as Record<string, unknown>;
      return {
        shape: str(o.shape, '?'),
        count: clamp(Math.round(num(o.count, 1)), 1, 9),
        color: safeColor(o.color, PALETTE[i % PALETTE.length]),
        rotation: num(o.rotation ?? o.angle, 0),
      };
    });
    const boxW = Math.min(76, 404 / items.length - 10);
    const totalW = items.length * boxW + (items.length - 1) * 12;
    const x0 = 220 - totalW / 2;
    return (
      <Shell data={data} fallbackTitle="แบบรูปรูปทรง" height={190}>
        {items.map((item, i) => {
          const x = x0 + i * (boxW + 12);
          const isQ = item.shape === '?';
          const cols = Math.ceil(Math.sqrt(item.count));
          const cell = Math.min(24, (boxW - 14) / cols);
          return (
            <g key={i}>
              <rect x={x} y="48" width={boxW} height="84" rx="10" fill={isQ ? '#EDE9FE' : '#FFFFFF'} stroke={isQ ? '#7C3AED' : '#CBD5E1'} strokeWidth={isQ ? 2.4 : 1.6} />
              {isQ ? (
                <text x={x + boxW / 2} y="102" textAnchor="middle" fill="#6D28D9" fontSize="28" fontWeight="700">?</text>
              ) : (
                Array.from({ length: item.count }).map((_, k) => {
                  const r = Math.floor(k / cols);
                  const c = k % cols;
                  const cx = x + boxW / 2 + (c - (cols - 1) / 2) * cell;
                  const cy = 90 + (r - (Math.ceil(item.count / cols) - 1) / 2) * cell;
                  return (
                    <ShapeGlyph key={k} shape={item.shape} cx={cx} cy={cy} size={cell * 0.36} fill={item.color} stroke="#334155" rotation={item.rotation} />
                  );
                })
              )}
              <text x={x + boxW / 2} y="152" textAnchor="middle" fill="#64748B" fontSize="11" fontWeight="600">
                ภาพที่ {i + 1}
              </text>
            </g>
          );
        })}
      </Shell>
    );
  }

  if (variant === 'counting_shapes') {
    const groups = objList(data.shapes).slice(0, 4);
    if (groups.length === 0) return renderFallbackSvg(data, title);
    let seed = 7;
    const rand = () => {
      seed = (seed * 37 + 11) % 997;
      return seed / 997;
    };
    const placed: Array<{ shape: string; color: string; x: number; y: number }> = [];
    groups.forEach((g, gi) => {
      const count = clamp(Math.round(num(g.count, 0)), 0, 14);
      for (let k = 0; k < count; k++) {
        placed.push({
          shape: str(g.shape, 'circle'),
          color: safeColor(g.color, PALETTE[gi % PALETTE.length]),
          x: 52 + rand() * 336,
          y: 56 + rand() * 118,
        });
      }
    });
    return (
      <Shell data={data} fallbackTitle="นับรูปทรง" height={212}>
        <rect x="36" y="42" width="368" height="148" rx="10" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.6" />
        {placed.slice(0, 40).map((p, i) => (
          <ShapeGlyph key={i} shape={p.shape} cx={p.x} cy={p.y} size={11} fill={p.color} stroke="#334155" />
        ))}
      </Shell>
    );
  }

  if (variant === 'mirror' || variant === 'reflection') {
    const shape = str(data.shape, 'triangle');
    const axis = str(data.axis, 'vertical');
    const color = safeColor(data.color, '#7C3AED');
    return (
      <Shell data={data} fallbackTitle="ภาพสะท้อนในกระจก" height={205}>
        <rect x="52" y="48" width="120" height="112" rx="10" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.6" />
        <ShapeGlyph shape={shape} cx={100} cy={104} size={30} fill={color} stroke="#4C1D95" rotation={num(data.rotation, 24)} />
        <circle cx="142" cy="72" r="7" fill={RED} />
        <text x="112" y="182" textAnchor="middle" fill="#475569" fontSize="11.5" fontWeight="600">ภาพต้นแบบ</text>
        {axis === 'horizontal' ? (
          <line x1="196" y1="104" x2="244" y2="104" stroke="#0284C7" strokeWidth="3" strokeDasharray="7,4" />
        ) : (
          <line x1="220" y1="44" x2="220" y2="166" stroke="#0284C7" strokeWidth="3" strokeDasharray="7,4" />
        )}
        <text x="220" y="38" textAnchor="middle" fill="#0369A1" fontSize="11.5" fontWeight="700">กระจกเงา</text>
        <rect x="268" y="48" width="120" height="112" rx="10" fill="#EDE9FE" stroke="#7C3AED" strokeWidth="2.2" />
        <text x="328" y="116" textAnchor="middle" fill="#6D28D9" fontSize="30" fontWeight="700">?</text>
        <text x="328" y="182" textAnchor="middle" fill="#6D28D9" fontSize="11.5" fontWeight="600">ภาพในกระจก</text>
      </Shell>
    );
  }

  if (variant === 'rotation_sequence' || variant === 'rotation') {
    const angles = asArr(data.angles).map((a) => num(a, 0));
    const shape = str(data.shape, 'arrow');
    return (
      <svg viewBox="0 0 420 175" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
        <rect width="420" height="175" fill="#F8FAFC" rx="8" />
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">
          {trunc(title, 54)}
        </text>
        {[0, 1, 2, 3].map((idx) => {
          const cx = 62 + idx * 98;
          const cy = 96;
          const isQ = idx === 3;
          const deg = angles[idx] ?? idx * 90;
          return (
            <g key={idx}>
              <rect x={cx - 38} y={cy - 38} width="76" height="76" rx="10" fill={isQ ? '#EDE9FE' : '#FFFFFF'} stroke={isQ ? '#7C3AED' : '#CBD5E1'} strokeWidth={isQ ? 2.2 : 1.5} />
              {isQ ? (
                <text x={cx} y={cy + 8} textAnchor="middle" fill="#6D28D9" fontSize="24" fontWeight="700">?</text>
              ) : shape === 'arrow' ? (
                <g transform={`rotate(${deg} ${cx} ${cy})`}>
                  <circle cx={cx} cy={cy} r="24" fill="#F5F3FF" stroke="#C4B5FD" strokeWidth="1.2" />
                  <line x1={cx} y1={cy + 16} x2={cx} y2={cy - 14} stroke="#5B21B6" strokeWidth="3.2" strokeLinecap="round" />
                  <polygon points={`${cx},${cy - 22} ${cx - 7},${cy - 10} ${cx + 7},${cy - 10}`} fill="#7C3AED" />
                </g>
              ) : (
                <ShapeGlyph shape={shape} cx={cx} cy={cy} size={24} fill="#C4B5FD" stroke="#5B21B6" rotation={deg} />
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

  if (variant === 'dot_growth' || variant === 'dot_pattern') {
    const counts = asArr(data.counts).map((c) => clamp(Math.round(num(c, 0)), 0, 60));
    const list = counts.length ? counts.slice(0, 4) : [1, 3, 6, 10];
    const askStep = num(data.askStep, list.length + 2);
    const showCounts = data.showCounts !== false;
    return (
      <svg viewBox="0 0 420 180" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
        <rect width="420" height="180" fill="#F8FAFC" rx="8" />
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="12.5" fontWeight="600">
          {trunc(title, 54)}
        </text>
        {list.map((cnt, idx) => {
          const x = 22 + idx * 78;
          const drawDots = Math.min(cnt, 16);
          const cols = Math.max(1, Math.ceil(Math.sqrt(drawDots)));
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
              {showCounts && (
                <text x={x + 34} y="146" textAnchor="middle" fill="#0F172A" fontSize="12" fontWeight="700">{cnt}</text>
              )}
              <text x={x + 34} y="162" textAnchor="middle" fill="#64748B" fontSize="10.5">
                รูปที่ {idx + 1}
              </text>
            </g>
          );
        })}
        <g>
          <rect x="336" y="40" width="68" height="86" rx="8" fill="#EDE9FE" stroke="#7C3AED" strokeWidth="2" />
          <text x="370" y="92" textAnchor="middle" fill="#6D28D9" fontSize="22" fontWeight="700">?</text>
          <text x="370" y="146" textAnchor="middle" fill="#6D28D9" fontSize="11.5" fontWeight="700">
            รูปที่ {askStep}
          </text>
        </g>
      </svg>
    );
  }

  if (variant === 'cube_net' || variant === 'net') {
    const faces = strList(data.faces);
    const list = faces.length ? faces : ['1', '2', '3', '4', '5', '6'];
    const highlight = str(data.highlight, list[0]);
    const coords: Array<[number, number]> = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2], [1, 3]];
    return (
      <svg viewBox="0 0 420 225" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
        <rect width="420" height="225" fill="#F8FAFC" rx="8" />
        <text x="210" y="22" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">
          {trunc(title, 54)}
        </text>
        {coords.map(([cx, cy], idx) => {
          const x = 144 + cx * 44;
          const y = 34 + cy * 44;
          const f = list[idx] ?? '';
          const isHl = f === highlight && highlight !== '';
          return (
            <g key={idx}>
              <rect x={x} y={y} width="44" height="44" fill={isHl ? '#EDE9FE' : '#FFFFFF'} stroke={isHl ? '#7C3AED' : '#334155'} strokeWidth={isHl ? 2.5 : 1.6} />
              <text x={x + 22} y={y + 28} textAnchor="middle" fill={isHl ? '#6D28D9' : '#0F172A'} fontSize="16" fontWeight="700">
                {trunc(f, 4)}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }

  if (variant === 'spatial_grid' || variant === 'grid') {
    const markedRow = clamp(Math.round(num(data.markedRow, 0)), 0, 2);
    const markedCol = clamp(Math.round(num(data.markedCol, 0)), 0, 2);
    const cells = asArr(data.cells)
      .map((c) => (Array.isArray(c) ? [num(c[0], -1), num(c[1], -1)] : [-1, -1]))
      .filter(([r, c]) => r >= 0 && r <= 2 && c >= 0 && c <= 2);
    const opLabel = str(data.opLabel, '');
    return (
      <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={altOf(data, title)}>
        <rect width="420" height="205" fill="#F8FAFC" rx="8" />
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="12.5" fontWeight="600">
          {trunc(title, 54)}
        </text>
        {[0, 1, 2].map((r) =>
          [0, 1, 2].map((c) => {
            const x = 144 + c * 44;
            const y = 40 + r * 44;
            const marked = cells.length ? cells.some(([cr, cc]) => cr === r && cc === c) : r === markedRow && c === markedCol;
            return (
              <rect key={`${r}-${c}`} x={x} y={y} width="44" height="44" fill={marked ? '#7C3AED' : '#FFFFFF'} stroke="#475569" strokeWidth="1.5" />
            );
          })
        )}
        {opLabel && (
          <text x="210" y="192" textAnchor="middle" fill="#5B21B6" fontSize="11.5" fontWeight="600">
            การแปลง: {trunc(opLabel, 44)}
          </text>
        )}
      </svg>
    );
  }

  return renderFallbackSvg(data, title);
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
    try {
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
          return renderFallbackSvg(data);
      }
    } catch {
      return renderFallbackSvg(data);
    }
  };

  return (
    <>
      <div className={`rounded-xl border border-slate-200 bg-slate-50/60 ${compact ? 'p-2.5' : 'p-3.5'}`}>
        <div className="mx-auto max-w-[460px]">{renderBody()}</div>
        {Boolean(data.notToScale) && (
          <div className="mt-1.5 text-center text-[11px] italic text-slate-400">ภาพไม่ตามมาตราส่วน</div>
        )}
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
              {Boolean(data.notToScale) && (
                <div className="mt-1.5 text-center text-[11px] italic text-slate-400">ภาพไม่ตามมาตราส่วน</div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
