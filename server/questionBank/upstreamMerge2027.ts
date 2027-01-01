/**
 * Upstream merge 2027 — aggregate of the 939 imported questions.
 * Generated 2027-01-01 for the upstream bank merge (imm2tech/m1test rev.22)
 * from the upstream seeded bank; see merge-analysis-bank.md.
 * 940 upstream-only minus 1 stem duplicate (Q-DRV27-064, duplicate of
 * ours q-x26-sci-044) = 939. Per-subject counts: math 269, science 184, english 160, thai 118, social 123, aptitude 85.
 * New QC: REVIEW_REQUIRED 299 (FB/Drive "teacher review 0"),
 * APPROVED 640 (upstream provenance only). Answer positions of the
 * imported set after deterministic rebalancing: [237, 247, 239, 216]
 * (before: [233, 323, 231, 152]).
 */
import { UPSTREAM_MERGE_2027_MATH } from './upstreamMerge2027Math.ts';
import { UPSTREAM_MERGE_2027_SCIENCE } from './upstreamMerge2027Science.ts';
import { UPSTREAM_MERGE_2027_ENGLISH } from './upstreamMerge2027English.ts';
import { UPSTREAM_MERGE_2027_THAI } from './upstreamMerge2027Thai.ts';
import { UPSTREAM_MERGE_2027_SOCIAL } from './upstreamMerge2027Social.ts';
import { UPSTREAM_MERGE_2027_APTITUDE } from './upstreamMerge2027Aptitude.ts';

export const UPSTREAM_MERGE_2027_QUESTIONS = [
  ...UPSTREAM_MERGE_2027_MATH,
  ...UPSTREAM_MERGE_2027_SCIENCE,
  ...UPSTREAM_MERGE_2027_ENGLISH,
  ...UPSTREAM_MERGE_2027_THAI,
  ...UPSTREAM_MERGE_2027_SOCIAL,
  ...UPSTREAM_MERGE_2027_APTITUDE,
];

/** Stem duplicate dropped from the import; ours q-x26-sci-044 is kept. */
export const UPSTREAM_MERGE_DROPPED_STEM_DUP_ID = 'Q-DRV27-064';

/** Ids whose distractors were expanded to fix severe choice-length bias
 * (correct choice text and position unchanged). */
export const UPSTREAM_MERGE_SEVERE_LENGTH_FIX_IDS: readonly string[] = ["Q-DRV27-048","Q-DRV27-086","Q-DRV27-097","Q-DRV27-108","Q-DRV27-137","Q-FB27-C03","Q-FB27-C04","Q-FB27-S05","Q-FB27-S06","Q-FB27-S13","Q-FB27-S14","Q-GFT45-028","Q-GFT45-094","Q-M1DRV28-072","Q-M1DRV28-111","Q-V340-E20","Q-V340-S07","Q-V340-SO03","Q-V340-SO12","Q-V340-SO16"];

/** Ids whose choice order was swapped deterministically to balance
 * answer positions (correct choice text unchanged; order-sensitive,
 * all-numeric, meta-choice, letter-referencing and severe-fix items
 * were excluded from swapping). */
export const UPSTREAM_MERGE_REBALANCED_IDS: readonly string[] = ["Q-DRV27-002","Q-DRV27-006","Q-DRV27-010","Q-DRV27-014","Q-DRV27-022","Q-DRV27-026","Q-DRV27-027","Q-DRV27-030","Q-DRV27-031","Q-DRV27-035","Q-DRV27-038","Q-DRV27-039","Q-DRV27-041","Q-DRV27-042","Q-DRV27-045","Q-DRV27-046","Q-DRV27-049","Q-DRV27-050","Q-DRV27-054","Q-DRV27-058","Q-DRV27-062","Q-DRV27-075","Q-DRV27-078","Q-DRV27-079","Q-DRV27-082","Q-DRV27-089","Q-DRV27-090","Q-DRV27-093","Q-DRV27-094","Q-DRV27-098","Q-DRV27-102","Q-DRV27-106","Q-DRV27-110","Q-DRV27-115","Q-DRV27-119","Q-DRV27-126","Q-DRV27-130","Q-DRV27-134","Q-DRV27-138","Q-DRV27-141","Q-DRV27-142","Q-DRV27-146","Q-DRV27-149","Q-DRV27-150","Q-FB27-C07","Q-FB27-C08","Q-FB27-C11","Q-FB27-C12","Q-FB27-E04","Q-FB27-E08","Q-FB27-E16","Q-FB27-E20","Q-FB27-E24","Q-FB27-M26","Q-FB27-M27","Q-FB27-M30","Q-FB27-M82","Q-FB27-M83","Q-FB27-S04","Q-FB27-S08","Q-FB27-S12","Q-FB27-S16","Q-FB27-S20","Q-FB27-S24","Q-GFT45-003","Q-GFT45-007","Q-GFT45-022","Q-GFT45-026","Q-GFT45-030","Q-GFT45-034","Q-GFT45-037","Q-GFT45-038","Q-GFT45-042","Q-GFT45-045","Q-GFT45-046","Q-GFT45-066","Q-GFT45-070","Q-GFT45-074","Q-GFT45-085","Q-GFT45-086","Q-GFT45-089","Q-GFT45-090","Q-GFT45-093","Q-M1DRV28-003","Q-M1DRV28-011","Q-M1DRV28-018","Q-M1DRV28-027","Q-M1DRV28-038","Q-M1DRV28-042","Q-M1DRV28-046","Q-M1DRV28-101","Q-M1DRV28-104","Q-M1DRV28-108","Q-M1DRV28-112","Q-M1DRV28-116","Q-M1DRV28-119","Q-M1DRV28-127","Q-M1DRV28-128","Q-M1DRV28-131","Q-M1DRV28-132","Q-M1DRV28-135","Q-M1DRV28-136","Q-M1DRV28-139","Q-M1DRV28-149","Q-V340-A03","Q-V340-A04","Q-V340-A07","Q-V350-A03","Q-V350-A04","Q-V350-A06","Q-V350-A10","Q-V350-A18","Q-V360-A08","Q-V360-A12","Q-V360-A18"];

/** Normalized stem used for import dedupe: NFC, lower-case, Thai
 * digits to Arabic, whitespace/punctuation/symbols removed. */
export function normalizeQuestionStem(stem: string): string {
  return String(stem)
    .normalize('NFC')
    .toLowerCase()
    .replace(/[๐-๙]/g, (d) => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d)))
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}
