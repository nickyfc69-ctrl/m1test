/**
 * AI QC re-review of ENGLISH REVIEW_REQUIRED questions, 2026-12-22.
 *
 * Paul approved an AI review. This is NOT Human QC: applying these fixes
 * must NOT change qcStatus — every item stays REVIEW_REQUIRED until a
 * human reviewer approves it.
 *
 * Method: seeded an in-memory DB (getAuthDatabase(':memory:') +
 * ensureProtectedQuestionBankSeeded), dumped subject='english' AND
 * qc_status='REVIEW_REQUIRED' (400 items: P4 150, P5 140, P6 110),
 * and reviewed every item — deciding the answer from stem + choices
 * before trusting correct_index, and checking grammar/vocab/dialogue/
 * reading correctness, multiple-or-no correct answer, ambiguity, Thai
 * explanation correctness, hint leaks, grade appropriateness, and
 * unnatural English. Illustration data (english_scene / chart_table)
 * was checked for the picture/notice/passage items whose stem refers
 * to material outside question_text; those illustrations exist and
 * support the keyed answers.
 *
 * Only clear errors are fixed below. No fix moves correctIndex:
 * answer-position balance (100/98/102/100 in this subset) is preserved
 * by editing choice text / stem / explanation / hint instead.
 * Rule-table hints that name competing forms (e.g. Despite/Although,
 * affect/effect, if/whether) are legitimate teaching hints, not leaks,
 * and were left alone.
 */

export interface AiQcEnglishFix {
  questionText?: string;
  choices?: [string, string, string, string];
  correctIndex?: 0 | 1 | 2 | 3;
  explanation?: string;
  hint?: string;
  note: string;
}

export const AI_QC_ENGLISH_REVIEWED_COUNT = 400;

export const AI_QC_ENGLISH_FIXES: Record<string, AiQcEnglishFix> = {
  // Keyed answer was B ("Never mind, maybe you'll win next time") for a
  // first-prize announcement, while the explanation correctly keys
  // "Congratulations!". Swap the A/B choice texts so B stays correct.
  'q-eng-020': {
    choices: [
      "Never mind, maybe you'll win next time.",
      "Congratulations! I'm so proud of you.",
      "I'm really sorry to hear that happened.",
      'Get well soon and take plenty of rest.',
    ],
    note: 'Wrong key: congratulations text was in A but correctIndex pointed at B; swapped A/B texts, correctIndex unchanged.',
  },
  // Explanation/hint quoted "Yes, I would like ..., please" which is not
  // the keyed choice text.
  'q-eng-034': {
    explanation:
      'เมื่อพนักงานถามว่าพร้อมสั่งอาหารหรือยัง (Are you ready to order?) คำตอบที่สุภาพและตรงบริบทคือการบอกเมนูที่ต้องการพร้อมคำว่า please',
    hint: 'เลือกประโยคที่สั่งอาหารอย่างสุภาพและลงท้ายด้วย please',
    note: 'Explanation/hint quoted a sentence that is not among the choices; aligned with keyed choice A.',
  },
  // "many useful advices" has two errors (many + advices); only advices
  // is meant to be the incorrect part.
  'q-eng-051': {
    questionText:
      'Which underlined part is GRAMMATICALLY INCORRECT? | "She gave me [A] some useful [B] advices about [C] how to prepare [D] for the interview."',
    choices: [
      '[A] some useful',
      '[B] advices',
      '[C] how to prepare',
      '[D] for the interview',
    ],
    note: 'Double error: "many" also cannot go with uncountable advice; changed many to some so advices is the sole error.',
  },
  // Label says "Adults & over 12 yrs" and "Children 6-12 yrs", so a
  // 12-year-old sits on the boundary; use a clearly-child age.
  'q-eng-067': {
    questionText:
      'Read the medicine label carefully. What is the MAXIMUM dosage a 10-year-old child should take in one day?',
    explanation:
      'เด็กอายุ 6–12 ปีทานครั้งละ 1–2 เม็ด ทุก 6 ชั่วโมง และมีคำเตือนสำคัญ "Do not exceed 6 tablets in 24 hours" ดังนั้นเด็กอายุ 10 ปีทานสูงสุดไม่เกิน 6 เม็ดต่อวัน',
    note: 'Age 12 is on the adult/child boundary of the label; changed to 10 so the child warning unambiguously applies.',
  },
  // Passage says "every evening" only; keyed choice added "after school".
  'q-x1000-eng-014': {
    choices: [
      'Every morning before class.',
      'Only on Saturday mornings.',
      'Every evening.',
      'Only when it rains hard.',
    ],
    note: 'Keyed choice added "after school", which the passage never states; removed the unsupported detail.',
  },
  // "boat shoe" is a shoe, not a vehicle; nonsense distractor.
  'q-x1000-eng-026': {
    choices: ['bicycle', 'boat', 'skateboard', 'train'],
    note: 'Distractor "boat shoe" is footwear, not transport; changed to "boat".',
  },
  // Distractors were ungrammatical phrases ("open loudly the door",
  // "knock hard the door"), so only the key was grammatical.
  'q-x1000-eng-047': {
    choices: ['shout at', 'close', 'knock hard on', 'bang on'],
    note: 'Distractors were ungrammatical in the blank; replaced with grammatical phrases that contradict "quietly".',
  },
  // "rise up hand your hand" duplicates "hand" in the blank.
  'q-x1000-eng-063': {
    choices: ['rise', 'put down', 'raise', 'shake off'],
    note: 'Distractor "rise up hand" duplicated the noun after the blank; shortened to "rise".',
  },
  // Stem gloss belonged to a different item (babies); choices spell
  // "because".
  'q-x1000-eng-119': {
    questionText:
      'Which word meaning "for the reason that" is spelled CORRECTLY?',
    note: 'Stem meaning "more than one baby" did not match the because-spelling choices; fixed the gloss.',
  },
  // Two-word adjective distractors ("excited happy", "relaxed calm")
  // are unnatural next to single-word key/distractor.
  'q-x1000-eng-128': {
    choices: ['scared', 'excited', 'proud', 'relaxed'],
    note: 'Unnatural two-word distractors "excited happy"/"relaxed calm"; shortened to single adjectives.',
  },
  // "turn up loud the lights" is unnatural; turn up alone is the
  // phrasal-verb distractor.
  'q-x1000-eng-184': {
    choices: ['turn off', 'turn up', 'look for', 'get up'],
    note: 'Distractor "turn up loud" is unnatural with "the lights"; shortened to "turn up".',
  },
  // Agreeing and disagreeing were both valid replies; the key and
  // explanation assume agreement, so say so in the stem.
  'q-x1000-eng-189': {
    questionText:
      'A: I think reading every day helps us learn new words. | B agrees and says: ______',
    note: 'Both "I agree" and "I disagree" were valid replies; stem now states B agrees.',
  },
  // "It was hot although we played outside happily" is grammatical,
  // giving a second defensible answer.
  'q-x1000-eng-193': {
    choices: [
      'Although it was hot, but we played outside.',
      'Although it was hot, we played outside.',
      'It was hot, although but we played outside.',
      'Although hot, we played but outside.',
    ],
    note: 'Choice C was grammatical, a second correct use of although; made it clearly incorrect.',
  },
  // "herself alone" is unnatural as a pronoun distractor.
  'q-x1000-eng-217': {
    choices: ['she', 'her', 'hers', 'herself'],
    note: 'Distractor "herself alone" is unnatural; shortened to "herself".',
  },
  // "taxi boat" is not standard English for this distractor.
  'q-x1000-eng-218': {
    choices: ['bicycle', 'motorcycle', 'bus', 'boat'],
    note: 'Distractor "taxi boat" is unnatural; changed to "boat".',
  },
  // "find out a solution" is the wrong collocation (find a solution /
  // find out what happened); keep find out and fix the stem.
  'q-x1000-eng-230': {
    questionText: 'We need to ______ what caused this problem together.',
    explanation:
      'ค้นหาว่าสาเหตุของปัญหาคืออะไรใช้ phrasal verb \'find out\' หมายถึงค้นพบหรือหาคำตอบ ส่วน find a solution ใช้เมื่อหาทางออกของปัญหา',
    note: '"find out a solution" is unnatural collocation; stem changed so find out takes a what-clause.',
  },
  // A rude disagreement was also a valid reply; explanation assumes
  // polite disagreement.
  'q-x1000-eng-235': {
    questionText:
      'A: I think cats make better pets than dogs. | B disagrees politely: ______',
    note: 'Stem did not ask for politeness, so the rude reply also fit; stem now specifies polite disagreement.',
  },
  // Only the key was a bare verb; distractors repeated "a decision",
  // cueing the answer by format/length.
  'q-x1000-eng-241': {
    choices: ['do', 'say', 'make', 'tell'],
    note: 'Distractors repeated "a decision" while the key did not, cueing by format; made all choices bare verbs.',
  },
  // Thailand is not simply "between Myanmar and Laos".
  'q-x1000-eng-256': {
    questionText: 'Thailand is in Southeast ______.',
    note: 'Removed inaccurate geography "between Myanmar and Laos" from the stem.',
  },
  // Refusing the loan was also a valid reply; key assumes agreement.
  'q-x1000-eng-259': {
    questionText:
      'A: Can I borrow your dictionary for a moment? | B agrees and says: ______',
    note: 'A refusal was also a valid reply; stem now states B agrees to lend it.',
  },
  // "Please enjoy your stay" was also a plausible receptionist reply;
  // key is the check-in/room reply.
  'q-x1000-eng-221': {
    questionText:
      'Guest: I have a reservation under the name Mali. | Receptionist checks the booking and tells her the room: ______',
    note: 'Another choice was a plausible receptionist reply; stem now asks for the check-in/room response.',
  },
  // Accepting more cake was also valid; key assumes a polite refusal
  // because the speaker is full.
  'q-x1000-eng-102': {
    questionText:
      'Friend: Would you like some more cake? | You are full and refuse politely: ______',
    note: 'Accepting the cake also fit the stem; stem now specifies a polite refusal.',
  },
  // A rude refusal was also valid; explanation assumes a polite
  // refusal with an alternative.
  'q-x1000-eng-283': {
    questionText:
      'Friend: Can you lend me your new bicycle for a week? | You refuse politely and offer an alternative: ______',
    note: 'Stem did not ask for politeness, so the rude refusal also fit; stem now specifies polite refusal with alternative.',
  },
  // Explanation claimed journey is a noun, not a verb; journey can be
  // a verb, it is just misused in the distractors.
  'q-x1000-eng-150': {
    explanation:
      'ในประโยคแรก journey เป็นคำนามหมายถึงการเดินทางไกลและใช้ถูกต้อง ส่วนตัวเลือกอื่นใช้ journey ผิดโครงสร้างประโยค เป็นการใช้คำตามชนิดคำ',
    hint: 'หาประโยคที่ใช้คำนี้เป็นคำนามหมายถึงการเดินทาง',
    note: 'Explanation wrongly implied journey cannot be a verb; corrected to misuse in distractors.',
  },
};

export const AI_QC_ENGLISH_SUSPECTS: Record<string, string> = {
  'q-eng-085':
    'Mandative subjunctive item ("recommended that the patient take..."): distractor "takes" is acceptable in informal British English, so a human should decide whether to keep it as a wrong option for this exam level.',
  'q-eng-030':
    '"less seats" is heard in informal English with countable nouns; keyed "a few" is the exam-standard answer, but a human may want a cleaner distractor than "less".',
  'q-x1000-eng-209':
    '"a few" vs "many" for three or four friends is a judgement call (many is relative); keyed "a few" is intended, but a human may want the number cue made stronger.',
};
