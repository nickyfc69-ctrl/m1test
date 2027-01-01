/**
 * Upstream explanation upgrade 2027 — 2,788 core-identical shared questions.
 * Generated 2027-01-01 for the upstream bank merge (imm2tech/m1test rev.22)
 * from the upstream seeded bank; see merge-analysis-bank.md.
 * Per subject: math 517, science 493, english 573, thai 465, social 316, aptitude 424.
 */
import { UPSTREAM_EXPLANATION_UPGRADE_2027_MATH } from './upstreamExplanationUpgrade2027Math.ts';
import { UPSTREAM_EXPLANATION_UPGRADE_2027_SCIENCE } from './upstreamExplanationUpgrade2027Science.ts';
import { UPSTREAM_EXPLANATION_UPGRADE_2027_ENGLISH } from './upstreamExplanationUpgrade2027English.ts';
import { UPSTREAM_EXPLANATION_UPGRADE_2027_THAI } from './upstreamExplanationUpgrade2027Thai.ts';
import { UPSTREAM_EXPLANATION_UPGRADE_2027_SOCIAL } from './upstreamExplanationUpgrade2027Social.ts';
import { UPSTREAM_EXPLANATION_UPGRADE_2027_APTITUDE } from './upstreamExplanationUpgrade2027Aptitude.ts';

export const UPSTREAM_EXPLANATION_UPGRADE_2027_BY_SUBJECT: Readonly<
  Record<string, Readonly<Record<string, string>>>
> = {
  math: UPSTREAM_EXPLANATION_UPGRADE_2027_MATH,
  science: UPSTREAM_EXPLANATION_UPGRADE_2027_SCIENCE,
  english: UPSTREAM_EXPLANATION_UPGRADE_2027_ENGLISH,
  thai: UPSTREAM_EXPLANATION_UPGRADE_2027_THAI,
  social: UPSTREAM_EXPLANATION_UPGRADE_2027_SOCIAL,
  aptitude: UPSTREAM_EXPLANATION_UPGRADE_2027_APTITUDE,
};

export const UPSTREAM_EXPLANATION_UPGRADE_2027_COUNT = 2788;

/** Ids whose upstream detailed explanation was patched to preserve an
 * earlier AI QC explanation fix that the upstream text would have
 * reintroduced (unverified claims, a choice-letter reference,
 * thinking-aloud text, a wrong history clause, a mismatched example
 * sentence). The detailed format is kept; only the erroneous clause
 * was corrected to match our AI_QC_FIXED explanation. */
export const UPSTREAM_EXPLANATION_PATCHED_AI_QC_IDS: readonly string[] = ["q-eng-034","q-soc-065","q-tha-017","q-tha-019","q-tha-045","q-tha-059"];
