/**
 * AI QC re-review of MATH REVIEW_REQUIRED questions, 2026-12-22.
 *
 * Paul approved an AI review. This is NOT Human QC: applying these fixes
 * must NOT change qcStatus — every item stays REVIEW_REQUIRED until a
 * human reviewer approves it.
 *
 * Method: seeded an in-memory DB (getAuthDatabase(':memory:') +
 * ensureProtectedQuestionBankSeeded), dumped subject='math' AND
 * qc_status='REVIEW_REQUIRED' to /tmp/aiqc-math.json (550 items:
 * P4 177, P5 183, P6 190; keyed positions 166/96/114/174), and
 * reviewed every item — independently re-solving from stem + choices
 * before trusting correct_index, recomputing arithmetic/algebra/
 * geometry/statistics programmatically where parseable (pure-expression
 * stems, equivalent-value choice detection, explanation equality and
 * unit-conversion checks) and reading all remaining items in chunks.
 * Checked: wrong key, multiple/no correct answer, ambiguity,
 * explanation correctness, hint leaks, grade appropriateness, and
 * unit/rounding issues. Illustration data was checked for the
 * bar-model / number-line / parallel-angle / bar-chart items whose
 * stem refers to material outside question_text (q-mat-021..030,
 * 041, 042, 047..054, 091, 092, 094); the illustrations exist and
 * match the keyed answers, so those items pass as-is.
 *
 * Only clear errors are fixed below. No fix moves correctIndex:
 * answer-position balance is preserved by editing choice text / stem /
 * explanation / hint instead. Equivalent-value distractors that are
 * only wrong because the stem asks for lowest terms (e.g.
 * q-x26-mat-010, q-x26-mat-089) are legitimate and were left alone.
 * No hint contained the exact correct-choice text. Enrichment topics
 * above nominal grade level (negative integers, quadrants, probability
 * without replacement, mixtures) were judged intentional M.1-entrance
 * bridge content for this bank, not grade errors.
 */

export interface AiQcMathFix {
  questionText?: string;
  choices?: [string, string, string, string];
  correctIndex?: 0 | 1 | 2 | 3;
  explanation?: string;
  hint?: string;
  note: string;
}

export const AI_QC_MATH_REVIEWED_COUNT = 550;

export const AI_QC_MATH_FIXES: Record<string, AiQcMathFix> = {
  // No correct choice existed: in 9,057,364 the digit 5 is in the
  // ten-thousands place (หลักหมื่น) worth 50,000, but the keyed choice
  // said หลักพัน/5,000 and no choice paired หลักหมื่น with 50,000.
  'q-x1000-mat-003': {
    choices: ['หลักหมื่น มีค่า 5,000', 'หลักพัน มีค่า 50,000', 'หลักหมื่น มีค่า 50,000', 'หลักร้อย มีค่า 5,000'],
    explanation: 'ไล่หลักจากขวาไปซ้าย: 4 หน่วย, 6 สิบ, 3 ร้อย, 7 พัน, 5 หมื่น ดังนั้นเลขโดด 5 อยู่ในหลักหมื่น จึงมีค่า 50,000',
    note: 'No correct choice: 5 in 9,057,364 is หลักหมื่น worth 50,000; keyed choice text and explanation corrected in place (correctIndex unchanged).',
  },
  // Explanation multiplied numerator and denominator by 5 then reduced
  // back — roundabout and misleading as the taught method.
  'q-x1000-mat-010': {
    explanation: 'หารทั้งตัวเศษและตัวส่วนของ 4/6 ด้วย 2 ได้ 2/3 ดังนั้น 4/6 มีค่าเท่ากับ 2/3',
    note: 'Explanation taught a multiply-then-reduce detour; replaced with direct reduction. Answer unchanged.',
  },
  'q-x1000-mat-011': {
    explanation: 'หารทั้งตัวเศษและตัวส่วนของ 6/9 ด้วย 3 ได้ 2/3 ดังนั้น 6/9 มีค่าเท่ากับ 2/3',
    note: 'Explanation taught a multiply-then-reduce detour; replaced with direct reduction. Answer unchanged.',
  },
  // Hint said convert large unit to small, but the item converts
  // metres to kilometres + metres (small to large).
  'q-x1000-mat-024': {
    hint: 'ทุก 1,000 เมตรเท่ากับ 1 กิโลเมตร แยกจำนวนเต็มพันออกจากเศษที่เหลือ',
    note: 'Hint described the reverse conversion direction; corrected. Answer unchanged.',
  },
  // Generic hint did not fit a "list all factors" item.
  'q-x1000-mat-028': {
    hint: 'ไล่หาคู่จำนวนที่คูณกันได้ 18 เช่น 1 × 18, 2 × 9 แล้วรวบรวมทุกตัว',
    note: 'Hint was a generic template that does not match the item; replaced. Answer unchanged.',
  },
  // Generic hint did not fit an LCM item.
  'q-x1000-mat-029': {
    hint: 'ไล่ตัวคูณของ 4 และของ 6 แล้วหาตัวคูณร่วมที่น้อยที่สุด',
    note: 'Hint was a generic template that does not match the item; replaced. Answer unchanged.',
  },
  // Distractor wording "เป็นจำนวนเฉพาะเท่านั้น" is unnatural and not
  // parallel to the same template in q-x1000-mat-079..081.
  'q-x1000-mat-082': {
    choices: ['เป็นจำนวนเฉพาะ', 'เป็นจำนวนคู่เสมอ', 'หารด้วยห้าลงตัว', 'ไม่เป็นจำนวนเฉพาะ'],
    note: 'Distractor wording corrected to the plain statement used in the sibling items. Answer unchanged.',
  },
  // Combined template hint mentioned both week cycles and clock faces.
  'q-x1000-mat-108': {
    hint: 'หนึ่งสัปดาห์มี 7 วัน หารจำนวนวันด้วย 7 แล้วดูเศษที่เหลือเพื่อนับวันต่อไป',
    note: 'Hint was a combined template mentioning clock faces; narrowed to this item. Answer unchanged.',
  },
  'q-x1000-mat-109': {
    hint: 'หน้าปัดนาฬิกาแบ่งเป็น 12 ช่องเท่า ๆ กัน นับจำนวนช่องระหว่างเข็มทั้งสอง',
    note: 'Hint was a combined template mentioning week cycles; narrowed to this item. Answer unchanged.',
  },
  // Distractor 1034 is a four-digit number in a three-digit item, so it
  // can be eliminated without any mathematics.
  'q-x1000-mat-110': {
    choices: ['449', '845', '854', '944'],
    note: 'Implausible four-digit distractor replaced with a three-digit distractor (845: digit sum 17 and tens digit 4, but hundreds-units difference is 3). Answer unchanged.',
  },
  // 4.6 / 3.5 = 1.314285..., so 1.3143 is a rounded value; the stem
  // asked for the exact value with no rounding instruction.
  'q-x1000-mat-142': {
    questionText: 'ค่าประมาณของ 4.6 ÷ 3.5 เป็นทศนิยมสี่ตำแหน่งเท่ากับข้อใด',
    explanation: 'เลื่อนจุดทศนิยมของตัวตั้งและตัวหารให้ตัวหารเป็นจำนวนเต็ม ได้ 46 ÷ 35 = 1.314285... ประมาณเป็นทศนิยมสี่ตำแหน่งได้ 1.3143',
    note: 'Rounding issue: keyed value is rounded, stem now asks for a four-decimal approximation. Answer unchanged.',
  },
  // 40 x 30 x 18 = 21,600 cm^3 = 21.6 litres, not 21; no correct choice.
  'q-x1000-mat-186': {
    choices: ['30 ลิตร', '18 ลิตร', '24 ลิตร', '21.6 ลิตร'],
    explanation: 'ปริมาตรน้ำเท่ากับ 40 × 30 × 18 = 21,600 ลูกบาศก์เซนติเมตร เปลี่ยนเป็นลิตรโดยหารด้วย 1,000 ได้ 21.6 ลิตร',
    note: 'Truncation error: 21,600 cm^3 is 21.6 litres; keyed choice text and explanation corrected in place (correctIndex unchanged).',
  },
  // 60 x 45 x 28 = 75,600 cm^3 = 75.6 litres, not 75; no correct choice.
  'q-x1000-mat-188': {
    choices: ['94 ลิตร', '75.6 ลิตร', '72 ลิตร', '78 ลิตร'],
    explanation: 'ปริมาตรน้ำเท่ากับ 60 × 45 × 28 = 75,600 ลูกบาศก์เซนติเมตร เปลี่ยนเป็นลิตรโดยหารด้วย 1,000 ได้ 75.6 ลิตร',
    note: 'Truncation error: 75,600 cm^3 is 75.6 litres; keyed choice text and explanation corrected in place (correctIndex unchanged).',
  },
  // Combined template hints that do not match the specific item.
  'q-x1000-mat-229': {
    hint: 'แยกตัวประกอบของ 91 ออกเป็นจำนวนเฉพาะสองจำนวน แล้วนำมาบวกกัน',
    note: 'Hint was a combined template; narrowed to this item. Answer unchanged.',
  },
  'q-x1000-mat-230': {
    hint: 'เริ่มจากจำนวนสามหลักที่มากที่สุด แล้วตรวจว่าหารด้วย 9 ลงตัวหรือไม่ ถ้าไม่ลงตัวให้ลดลงทีละหนึ่ง',
    note: 'Hint was a combined template; narrowed to this item. Answer unchanged.',
  },
  // With pi = 22/7 the area is 314.285..., not 314. The keyed value is
  // exact for pi = 3.14, so the stem now states that approximation.
  'q-x1000-mat-245': {
    questionText: 'วงกลมมีรัศมียาว 10 เซนติเมตร พื้นที่ของวงกลมนี้ประมาณกี่ตารางเซนติเมตร (ใช้ค่า π ประมาณ 3.14)',
    explanation: 'พื้นที่วงกลมประมาณเท่ากับ 3.14 × 10 × 10 = 314 ตารางเซนติเมตร',
    note: 'Rounding issue: (22/7) x 10 x 10 = 314.285..., not 314; stem/explanation now use pi approx 3.14 and say approximate. Answer unchanged.',
  },
  // Radius was truncated: side 21 gives radius 10.5, circle area
  // (22/7) x 10.5 x 10.5 = 346.5, remainder 441 - 346.5 = 94.5.
  // Keyed 127 came from radius 10; no correct choice existed.
  'q-x1000-mat-273': {
    choices: ['346.5 ตารางเซนติเมตร', '94.5 ตารางเซนติเมตร', '113 ตารางเซนติเมตร', '141 ตารางเซนติเมตร'],
    explanation: 'วงกลมที่ใหญ่ที่สุดมีเส้นผ่านศูนย์กลางเท่ากับด้านของสี่เหลี่ยมคือ 21 เซนติเมตร รัศมี 10.5 เซนติเมตร พื้นที่วงกลมเท่ากับ (22/7) × 10.5 × 10.5 = 346.5 ตารางเซนติเมตร พื้นที่สี่เหลี่ยมเท่ากับ 441 ตารางเซนติเมตร ส่วนที่เหลือเท่ากับ 441 − 346.5 = 94.5 ตารางเซนติเมตร',
    note: 'Truncation error: radius is 10.5 not 10, remainder is 94.5 not 127; keyed choice text (and the circle-area distractor) and explanation corrected in place (correctIndex unchanged).',
  },
  // Combined template hints that do not match the specific item.
  'q-x1000-mat-290': {
    hint: 'หา ค.ร.น. ของตัวหารทั้งสามก่อน แล้วบวกเศษที่ต้องการ',
    note: 'Hint was a combined template; narrowed to this item. Answer unchanged.',
  },
  'q-x1000-mat-291': {
    hint: 'ไล่คู่เลขโดดที่คูณกันได้ 36 แล้วตรวจว่าคู่ใดบวกกันได้ 13 จากนั้นสร้างจำนวนสองหลักทั้งสองแบบ',
    note: 'Hint was a combined template; narrowed to this item. Answer unchanged.',
  },
  'q-x1000-mat-292': {
    hint: 'ไล่จำนวนคี่ระหว่าง 50 กับ 60 แล้วตรวจว่าแต่ละจำนวนมีตัวประกอบอื่นหรือไม่',
    note: 'Hint was a combined template; narrowed to this item. Answer unchanged.',
  },
  // Multiple correct answers: distractor 3/12 equals keyed 1/4 and the
  // stem does not ask for lowest terms.
  'q-x26-mat-011': {
    choices: ['2/12', '5/12', '1/3', '1/4'],
    note: 'Multiple correct: 3/12 = 1/4; distractor changed to 2/12 so only the keyed choice is correct (correctIndex unchanged).',
  },
  // Ambiguous classification: a rectangle also has both pairs of
  // opposite sides parallel and equal, and "angles need not be right"
  // does not exclude it. Stem now excludes right angles explicitly.
  'q-x26-mat-030': {
    questionText: 'รูปสี่เหลี่ยมที่มีด้านตรงข้ามขนานกันและยาวเท่ากันทั้งสองคู่ แต่มุมทุกมุมไม่เป็นมุมฉาก คือรูปใด',
    explanation: 'รูปสี่เหลี่ยมด้านขนานมีด้านตรงข้ามขนานและเท่ากันทั้งสองคู่ และมุมไม่จำเป็นต้องเป็นมุมฉาก ต่างจากสี่เหลี่ยมผืนผ้าที่ทุกมุมเป็นมุมฉาก ส่วนสี่เหลี่ยมคางหมูและรูปว่าวไม่มีด้านตรงข้ามขนานกันครบทั้งสองคู่',
    note: 'Ambiguity: rectangle also satisfied the original stem; stem now requires no right angles so only parallelogram fits. Answer unchanged.',
  },
  // Leap-year rule stated as simply "divisible by 4", which is
  // incomplete in general (century years). Choices were unaffected.
  'q-x26-mat-044': {
    explanation: 'ปีอธิกสุรทินคือปีที่หารด้วย 4 ลงตัว ยกเว้นปีที่หารด้วย 100 ลงตัวแต่หารด้วย 400 ไม่ลงตัว ในตัวเลือกมีเพียง ค.ศ. 2028 ที่หารด้วย 4 ลงตัว ส่วนปีอื่นหารด้วย 4 ไม่ลงตัว',
    hint: 'ตรวจสอบว่าปีใดหารด้วยสี่ลงตัว และระวังข้อยกเว้นของปีที่ลงท้ายด้วย 00',
    note: 'Explanation/hint stated an incomplete leap-year rule; century exception added. Answer unchanged.',
  },
  // Multiple correct answers: distractor 48/4 equals keyed 12.
  'q-x26-mat-065': {
    choices: ['9', '16', '40/4', '12'],
    note: 'Multiple correct: 48/4 = 12; distractor changed to 40/4 (= 10) so only the keyed choice is correct (correctIndex unchanged).',
  },
};

/**
 * No item was left as an unfixable suspect: every clear error found
 * could be corrected by editing choice text / stem / explanation /
 * hint without moving correctIndex, and the remaining items passed
 * independent re-solving. Diagram-dependent items were verified
 * against their illustration data (see header) rather than flagged.
 */
export const AI_QC_MATH_SUSPECTS: Record<string, string> = {};
