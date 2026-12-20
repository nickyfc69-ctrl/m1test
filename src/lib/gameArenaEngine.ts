import { GradeLevel, SubjectKey } from '../types/exam';
import { getBangkokDateKey } from './dateUtils';
import {
  BOMB_DEFUSAL_IMAGE,
  BOSS_MATH_IMAGE,
  BOSS_ONET_IMAGE,
  BOSS_SCIENCE_IMAGE,
  PET_COMPANION_IMAGE,
  PET_KNIGHT_IMAGE,
  PET_SAGE_IMAGE,
  TOWER_FORTRESS_IMAGE,
  TREASURE_CHEST_IMAGE,
} from './generatedGameImages';

export type PetAccessoryId =
  | 'scholar_cap'
  | 'science_goggles'
  | 'hero_cape'
  | 'onet_crown'
  | 'lucky_star'
  | 'headset_pro';

export type PowerUpKey = 'fiftyFifty' | 'heartTimeBoost' | 'hintRadar';

export type MatchDeckId = 'english_onet' | 'math_formulas' | 'science_facts';

export interface MatchPairCard {
  id: string;
  leftText: string;
  rightText: string;
  categoryTag: string;
}

export interface MatchDeckConfig {
  id: MatchDeckId;
  titleTh: string;
  subtitleTh: string;
  badgeColorClass: string;
  /** Full server pool size (pairs live server-side; client keeps only a sample). */
  poolSize: number;
  pairs: MatchPairCard[];
}

export interface PetEvolutionInfo {
  stage: 1 | 2 | 3;
  titleTh: string;
  perkTh: string;
  imageSrc: string;
  minLevel: number;
  nextStageLevel: number | null;
}

export interface ChestRewardResult {
  id: string;
  rarity: 'common' | 'rare' | 'epic';
  titleTh: string;
  detailTh: string;
  coinsAwarded: number;
  xpAwarded: number;
  powerUpAwarded?: Partial<Record<PowerUpKey, number>>;
  accessoryAwarded?: PetAccessoryId;
  xpBoostAdded?: number;
}

export interface ArenaBossConfig {
  id: string;
  nameTh: string;
  titleTh: string;
  subtitleTh: string;
  subject: SubjectKey | 'all';
  subjects?: SubjectKey[];
  sourceTag?: string;
  gradeLevel?: GradeLevel | 'all';
  maxHp: number;
  questionCount: number;
  rewardCoins: number;
  rewardXp: number;
  accentHex: string;
  badgeColorClass: string;
  imageSrc?: string;
  emblemType: 'owl' | 'dragon' | 'octopus' | 'thai' | 'english' | 'grand';
  tauntIntro: string;
  tauntVictory: string;
}

export interface PetAccessoryItem {
  id: PetAccessoryId;
  nameTh: string;
  descriptionTh: string;
  costCoins: number;
  visualTag: string;
}

export interface DailyQuestItem {
  id: string;
  titleTh: string;
  target: number;
  progress: number;
  rewardCoins: number;
  rewardXp: number;
  claimed: boolean;
}

export interface GameArenaProfile {
  xp: number;
  coins: number;
  petName: string;
  petMood: 'happy' | 'excited' | 'cheering' | 'proud';
  petAffection: number;
  petXpBoostRuns: number;
  equippedAccessory: PetAccessoryId | null;
  ownedAccessories: PetAccessoryId[];
  powerUps: Record<PowerUpKey, number>;
  bossDefeats: Record<string, number>;
  bossStars: Record<string, 1 | 2 | 3>;
  totalArenaCorrect: number;
  totalArenaAnswered: number;
  bestCombo: number;
  bestBlitzScore: number;
  bestTowerFloor: number;
  bestMatchScore: number;
  bestBombScore: number;
  lastDailyChestDate: string | null;
  dailyChestOpensToday: number;
  chestsOpened: number;
  dailyQuestDate: string;
  dailyQuests: DailyQuestItem[];
  unlockedBadges: string[];
  updatedAt: string;
}

export interface ArenaBadgeDef {
  id: string;
  titleTh: string;
  descTh: string;
  conditionCheck: (profile: GameArenaProfile) => boolean;
}

export const PET_IMAGE_SRC = PET_COMPANION_IMAGE;
export const PET_KNIGHT_IMAGE_SRC = PET_KNIGHT_IMAGE;
export const PET_SAGE_IMAGE_SRC = PET_SAGE_IMAGE;
export const TOWER_FORTRESS_IMAGE_SRC = TOWER_FORTRESS_IMAGE;
export const TREASURE_CHEST_IMAGE_SRC = TREASURE_CHEST_IMAGE;
export const BOMB_DEFUSAL_IMAGE_SRC = BOMB_DEFUSAL_IMAGE;

export const PET_EVOLUTIONS: PetEvolutionInfo[] = [
  {
    stage: 1,
    titleTh: 'ร่างที่ 1 · ลูกแมวนักเรียน',
    perkTh: 'พร้อมลุยติวข้อสอบและสะสมคอมโบ',
    imageSrc: PET_IMAGE_SRC,
    minLevel: 1,
    nextStageLevel: 3,
  },
  {
    stage: 2,
    titleTh: 'ร่างที่ 2 · อัศวินเหมียวนักปราชญ์',
    perkTh: 'ปลดล็อกที่ Lv.3 · ร่างอัศวินสุดเท่ (รางวัลเหรียญ/XP มาจากเซิร์ฟเวอร์เท่านั้น)',
    imageSrc: PET_KNIGHT_IMAGE_SRC,
    minLevel: 3,
    nextStageLevel: 6,
  },
  {
    stage: 3,
    titleTh: 'ร่างที่ 3 · มหาปราชญ์เหมียวเจ้าปัญญา',
    perkTh: 'ปลดล็อกที่ Lv.6 · ร่างมหาปราชญ์สูงสุด (รางวัลเหรียญ/XP มาจากเซิร์ฟเวอร์เท่านั้น)',
    imageSrc: PET_SAGE_IMAGE_SRC,
    minLevel: 6,
    nextStageLevel: null,
  },
];

export const ARENA_BOSSES: ArenaBossConfig[] = [
  {
    id: 'boss-onet-guardian',
    nameTh: 'มหาปราชญ์ฮูกศิลา O-NET ป.6',
    titleTh: 'ผู้พิทักษ์ 4 วิชา O-NET (400 ข้อ)',
    subtitleTh: 'คณิต · ไทย · วิทย์ · อังกฤษ ตามผัง สทศ.',
    subject: 'all',
    subjects: ['math', 'thai', 'science', 'english'],
    sourceTag: 'ONET_P6_BLUEPRINT_80',
    gradeLevel: 'P6',
    maxHp: 120,
    questionCount: 12,
    rewardCoins: 140,
    rewardXp: 180,
    accentHex: '#D97706',
    badgeColorClass: 'text-amber-700',
    imageSrc: BOSS_ONET_IMAGE,
    emblemType: 'owl',
    tauntIntro: 'มาวัดฝีมือ O-NET ป.6 ครบ 4 วิชากับข้ากันเถอะ!',
    tauntVictory: 'ยอดเยี่ยมมาก! เจ้าพิชิตคลัง O-NET ป.6 ได้อย่างสง่างาม!',
  },
  {
    id: 'boss-math-dragon',
    nameTh: 'มังกรจักรกลคณิตศาสตร์',
    titleTh: 'จ้าวแห่งตัวเลขและเรขาคณิต',
    subtitleTh: 'เศษส่วน · ร้อยละ · ห.ร.ม./ค.ร.น. · พื้นที่',
    subject: 'math',
    maxHp: 100,
    questionCount: 10,
    rewardCoins: 100,
    rewardXp: 130,
    accentHex: '#0284C7',
    badgeColorClass: 'text-sky-700',
    imageSrc: BOSS_MATH_IMAGE,
    emblemType: 'dragon',
    tauntIntro: 'เตรียมลับสมองคิดเลขไวให้พร้อม ฟันเฟืองของข้าไม่เคยพลาด!',
    tauntVictory: 'พลังคณิตศาสตร์ของเจ้าแม่นยำกว่าฟันเฟืองของข้าเสียอีก!',
  },
  {
    id: 'boss-science-octopus',
    nameTh: 'หมึกน้อยนักแปรธาตุวิทย์',
    titleTh: 'เจ้าแห่งห้องทดลองและระบบนิเวศ',
    subtitleTh: 'วงจรไฟฟ้า · การแยกสาร · ดาราศาสตร์ · สารอาหาร',
    subject: 'science',
    maxHp: 100,
    questionCount: 10,
    rewardCoins: 100,
    rewardXp: 130,
    accentHex: '#059669',
    badgeColorClass: 'text-emerald-700',
    imageSrc: BOSS_SCIENCE_IMAGE,
    emblemType: 'octopus',
    tauntIntro: 'ระวังน้ำยาวิทยาศาสตร์สูตรลับของข้าให้ดีนะนักสำรวจน้อย!',
    tauntVictory: 'สมองนักวิทย์ตัวจริง! เจ้าไขปริศนาห้องทดลองได้ครบทุกข้อ!',
  },
  {
    id: 'boss-thai-knight',
    nameTh: 'อัศวินอักษรศิลป์ภาษาไทย',
    titleTh: 'ผู้รักษาสำนวนและวรรณคดีไทย',
    subtitleTh: 'หลักภาษา · สำนวนสุภาษิต · อ่านจับใจความ · กาพย์กลอน',
    subject: 'thai',
    maxHp: 100,
    questionCount: 10,
    rewardCoins: 100,
    rewardXp: 130,
    accentHex: '#B45309',
    badgeColorClass: 'text-amber-800',
    emblemType: 'thai',
    tauntIntro: 'ภาษาไทยงดงามแต่มีกับดักซ่อนอยู่ เจ้าจะผ่านด่านข้าได้ไหม?',
    tauntVictory: 'อ่านแตก ฉะฉาน แม่นหลักภาษา ข้าขอคารวะ!',
  },
  {
    id: 'boss-english-captain',
    nameTh: 'กัปตันนักเดินทางภาษาอังกฤษ',
    titleTh: 'จ้าวแห่งบทสนทนาและ Grammar',
    subtitleTh: 'Everyday Dialogue · Vocabulary · Grammar · Reading',
    subject: 'english',
    maxHp: 100,
    questionCount: 10,
    rewardCoins: 100,
    rewardXp: 130,
    accentHex: '#4F46E5',
    badgeColorClass: 'text-indigo-700',
    emblemType: 'english',
    tauntIntro: 'Ready for takeoff? Let us see how sharp your English is!',
    tauntVictory: 'Brilliant work! You flew past every single English challenge!',
  },
  {
    id: 'boss-m1-grand',
    nameTh: 'จอมเวทหอคอยสอบเข้า ม.1',
    titleTh: 'บอสใหญ่รวมทุกวิชา (6 วิชาเต็ม)',
    subtitleTh: 'คณิต · วิทย์ · อังกฤษ · ไทย · สังคม · ความถนัด',
    subject: 'all',
    maxHp: 150,
    questionCount: 15,
    rewardCoins: 180,
    rewardXp: 240,
    accentHex: '#7C3AED',
    badgeColorClass: 'text-violet-700',
    emblemType: 'grand',
    tauntIntro: 'ด่านทดสอบสูงสุดก่อนเข้าห้องเรียน ม.1 พร้อมรับคำท้าหรือยัง?',
    tauntVictory: 'เจ้าคือผู้กล้าตัวจริง พร้อมลุยสนามสอบเข้า ม.1 แล้ว!',
  },
];

export const MATCH_DECKS: MatchDeckConfig[] = [
  {
    id: 'english_onet',
    titleTh: 'คำศัพท์อังกฤษ O-NET ป.6',
    subtitleTh: 'จับคู่คำศัพท์อังกฤษออกสอบบ่อยกับความหมายภาษาไทย ไม่ซ้ำจนกว่าจะครบคลัง',
    poolSize: 188,
    badgeColorClass: 'text-indigo-700',
    pairs: [
      { id: 'en-1', leftText: 'environment', rightText: 'สิ่งแวดล้อม', categoryTag: 'Vocab' },
      { id: 'en-2', leftText: 'ancient', rightText: 'โบราณ / เก่าแก่', categoryTag: 'Vocab' },
      { id: 'en-3', leftText: 'delicious', rightText: 'อร่อย', categoryTag: 'Vocab' },
      { id: 'en-4', leftText: 'borrow', rightText: 'ขอยืม', categoryTag: 'Vocab' },
      { id: 'en-5', leftText: 'dangerous', rightText: 'อันตราย', categoryTag: 'Vocab' },
      { id: 'en-6', leftText: 'celebrate', rightText: 'เฉลิมฉลอง', categoryTag: 'Vocab' },
      { id: 'en-7', leftText: 'convenient', rightText: 'สะดวกสบาย', categoryTag: 'Vocab' },
      { id: 'en-8', leftText: 'necessary', rightText: 'จำเป็น', categoryTag: 'Vocab' },
      { id: 'en-9', leftText: 'protect', rightText: 'ปกป้อง', categoryTag: 'Vocab' },
      { id: 'en-10', leftText: 'prepare', rightText: 'เตรียมพร้อม', categoryTag: 'Vocab' },
      { id: 'en-11', leftText: 'pollution', rightText: 'มลพิษ', categoryTag: 'Vocab' },
      { id: 'en-12', leftText: 'polite', rightText: 'สุภาพ', categoryTag: 'Vocab' },
      { id: 'en-13', leftText: 'experiment', rightText: 'การทดลอง', categoryTag: 'Vocab' },
      { id: 'en-14', leftText: 'medicine', rightText: 'ยารักษาโรค', categoryTag: 'Vocab' },
      { id: 'en-15', leftText: 'schedule', rightText: 'ตารางเวลา', categoryTag: 'Vocab' },
      { id: 'en-16', leftText: 'recycle', rightText: 'นำกลับมาใช้ใหม่', categoryTag: 'Vocab' },
      { id: 'en-17', leftText: 'passenger', rightText: 'ผู้โดยสาร', categoryTag: 'Vocab' },
      { id: 'en-18', leftText: 'volunteer', rightText: 'อาสาสมัคร', categoryTag: 'Vocab' },
    ],
  },
  {
    id: 'math_formulas',
    titleTh: 'สูตรคณิตสายฟ้า ป.6–ม.1',
    subtitleTh: 'จับคู่ชื่อสูตรเรขาคณิต ร้อยละ และสมบัติจำนวนกับสูตรจริง ไม่ซ้ำจนกว่าจะครบคลัง',
    poolSize: 86,
    badgeColorClass: 'text-sky-700',
    pairs: [
      { id: 'ma-1', leftText: 'พื้นที่สามเหลี่ยม', rightText: '½ × ฐาน × สูง', categoryTag: 'เรขาคณิต' },
      { id: 'ma-2', leftText: 'พื้นที่วงกลม', rightText: 'π × r²', categoryTag: 'เรขาคณิต' },
      { id: 'ma-3', leftText: 'เส้นรอบวงกลม', rightText: '2 × π × r', categoryTag: 'เรขาคณิต' },
      { id: 'ma-4', leftText: 'พื้นที่สี่เหลี่ยมคางหมู', rightText: '½ × ผลบวกด้านคู่ขนาน × สูง', categoryTag: 'เรขาคณิต' },
      { id: 'ma-5', leftText: 'พื้นที่ขนมเปียกปูน', rightText: '½ × ผลคูณเส้นทแยงมุม', categoryTag: 'เรขาคณิต' },
      { id: 'ma-6', leftText: 'ปริมาตรทรงสี่เหลี่ยม', rightText: 'กว้าง × ยาว × สูง', categoryTag: 'ปริมาตร' },
      { id: 'ma-7', leftText: 'มุมภายในสามเหลี่ยม', rightText: 'รวมกันได้ 180°', categoryTag: 'มุม' },
      { id: 'ma-8', leftText: 'มุมภายในสี่เหลี่ยม', rightText: 'รวมกันได้ 360°', categoryTag: 'มุม' },
      { id: 'ma-9', leftText: 'อัตราเร็ว (v)', rightText: 'ระยะทาง ÷ เวลา', categoryTag: 'โจทย์ปัญหา' },
      { id: 'ma-10', leftText: 'ร้อยละกำไร', rightText: '(กำไร ÷ ทุน) × 100', categoryTag: 'ร้อยละ' },
      { id: 'ma-11', leftText: 'จำนวนเฉพาะน้อยที่สุด', rightText: 'คือเลข 2', categoryTag: 'จำนวน' },
      { id: 'ma-12', leftText: 'ห.ร.ม. × ค.ร.น.', rightText: 'เท่ากับผลคูณของเลข 2 จำนวน', categoryTag: 'จำนวน' },
      { id: 'ma-13', leftText: '1 กิโลเมตร', rightText: 'เท่ากับ 1,000 เมตร', categoryTag: 'หน่วยวัด' },
      { id: 'ma-14', leftText: '1 ลิตร', rightText: 'เท่ากับ 1,000 มิลลิลิตร', categoryTag: 'หน่วยวัด' },
      { id: 'ma-15', leftText: 'มุมฉาก', rightText: 'มีขนาด 90 องศา', categoryTag: 'มุม' },
      { id: 'ma-16', leftText: 'เลขคู่ + เลขคี่', rightText: 'ได้ผลลัพธ์เป็นเลขคี่', categoryTag: 'จำนวน' },
    ],
  },
  {
    id: 'science_facts',
    titleTh: 'คลังหลักการวิทย์ ป.6',
    subtitleTh: 'จับคู่ปรากฏการณ์ วงจรไฟฟ้า การแยกสาร และดาราศาสตร์ ไม่ซ้ำจนกว่าจะครบคลัง',
    poolSize: 86,
    badgeColorClass: 'text-emerald-700',
    pairs: [
      { id: 'sc-1', leftText: 'การสังเคราะห์ด้วยแสง', rightText: 'สร้างน้ำตาลและออกซิเจน', categoryTag: 'พืช' },
      { id: 'sc-2', leftText: 'คลอโรฟิลล์', rightText: 'สารสีเขียวช่วยดูดกลืนแสง', categoryTag: 'พืช' },
      { id: 'sc-3', leftText: 'หยดไอโอดีนลงบนแป้ง', rightText: 'เปลี่ยนเป็นสีน้ำเงินเข้ม', categoryTag: 'สารอาหาร' },
      { id: 'sc-4', leftText: 'ต่อวงจรแบบอนุกรม', rightText: 'หลอดหนึ่งดับ ที่เหลือดับหมด', categoryTag: 'ไฟฟ้า' },
      { id: 'sc-5', leftText: 'ต่อวงจรแบบขนาน', rightText: 'หลอดหนึ่งดับ ที่เหลือยังสว่าง', categoryTag: 'ไฟฟ้า' },
      { id: 'sc-6', leftText: 'ตัวนำไฟฟ้า', rightText: 'ทองแดง เงิน เหล็ก', categoryTag: 'ไฟฟ้า' },
      { id: 'sc-7', leftText: 'ฉนวนไฟฟ้า', rightText: 'ยาง พลาสติก ไม้แห้ง', categoryTag: 'ไฟฟ้า' },
      { id: 'sc-8', leftText: 'การกรอง', rightText: 'แยกของแข็งไม่ละลายจากน้ำ', categoryTag: 'การแยกสาร' },
      { id: 'sc-9', leftText: 'ใช้แม่เหล็กดูด', rightText: 'แยกผงเหล็กออกจากทราย', categoryTag: 'การแยกสาร' },
      { id: 'sc-10', leftText: 'การระเหยแห้ง', rightText: 'แยกเกลือแกงออกจากน้ำเกลือ', categoryTag: 'การแยกสาร' },
      { id: 'sc-11', leftText: 'สุริยุปราคา', rightText: 'ดวงจันทร์อยู่กลางโลก-ดวงอาทิตย์', categoryTag: 'ดาราศาสตร์' },
      { id: 'sc-12', leftText: 'จันทรุปราคา', rightText: 'โลกอยู่กลางดวงอาทิตย์-ดวงจันทร์', categoryTag: 'ดาราศาสตร์' },
      { id: 'sc-13', leftText: 'แรงเสียดทาน', rightText: 'แรงต้านการเคลื่อนที่ของวัตถุ', categoryTag: 'แรง' },
      { id: 'sc-14', leftText: 'ผู้ผลิตในโซ่อาหาร', rightText: 'พืชสีเขียวสร้างอาหารเองได้', categoryTag: 'ระบบนิเวศ' },
      { id: 'sc-15', leftText: 'ดาวเคราะห์ชั้นใน', rightText: 'พุธ ศุกร์ โลก อังคาร', categoryTag: 'ดาราศาสตร์' },
      { id: 'sc-16', leftText: 'วิตามิน C', rightText: 'ป้องกันโรคเลือดออกตามไรฟัน', categoryTag: 'สารอาหาร' },
    ],
  },
];

export const PET_ACCESSORIES: PetAccessoryItem[] = [
  {
    id: 'scholar_cap',
    nameTh: 'หมวกบัณฑิตน้อย',
    descriptionTh: 'หมวกสี่เหลี่ยมพู่ทองสำหรับน้องเหมียวนักปราชญ์',
    costCoins: 80,
    visualTag: 'หมวกบัณฑิต',
  },
  {
    id: 'science_goggles',
    nameTh: 'แว่นตานักทดลอง',
    descriptionTh: 'แว่นทองเหลืองส่องสูตรคณิตและห้องแล็บวิทย์',
    costCoins: 120,
    visualTag: 'แว่นนักวิทย์',
  },
  {
    id: 'hero_cape',
    nameTh: 'ผ้าคลุมผู้กล้าสีคราม',
    descriptionTh: 'ผ้าคลุมพิชิตบอส สพฐ. เพิ่มราศีแชมป์',
    costCoins: 160,
    visualTag: 'ผ้าคลุมผู้กล้า',
  },
  {
    id: 'headset_pro',
    nameTh: 'หูฟังโปรนักฟังอังกฤษ',
    descriptionTh: 'หูฟังสำหรับฝึกฟังและโต้ตอบบทสนทนาภาษาอังกฤษ',
    costCoins: 180,
    visualTag: 'หูฟังโปร',
  },
  {
    id: 'lucky_star',
    nameTh: 'เข็มกลัดดาวนำโชค',
    descriptionTh: 'ตราดาวทองคำสำหรับสายคอมโบแม่นยำต่อเนื่อง',
    costCoins: 220,
    visualTag: 'ดาวนำโชค',
  },
  {
    id: 'onet_crown',
    nameTh: 'มงกุฎแชมป์ O-NET ป.6',
    descriptionTh: 'มงกุฎเกียรติยศสูงสุดของผู้พิชิตคลังข้อสอบ O-NET',
    costCoins: 300,
    visualTag: 'มงกุฎ O-NET',
  },
];

export const POWER_UP_SHOP: Array<{
  key: PowerUpKey;
  nameTh: string;
  shortDescTh: string;
  costCoins: number;
}> = [
  {
    key: 'fiftyFifty',
    nameTh: 'ตัดช้อยส์ 50:50',
    shortDescTh: 'ตัดตัวเลือกที่ผิดออก 2 ข้อทันที (เหลือ 2 ตัวเลือก)',
    costCoins: 35,
  },
  {
    key: 'heartTimeBoost',
    nameTh: 'หัวใจ +1 / เวลา +15 วิ',
    shortDescTh: 'ฟื้นหัวใจในโหมดบอสและหอคอย หรือบวกเวลา 15 วิใน Speed Blitz',
    costCoins: 40,
  },
  {
    key: 'hintRadar',
    nameTh: 'เรดาร์เปิดคำใบ้ฟรี',
    shortDescTh: 'เปิดคำใบ้วิธีคิดของข้อสอบทันทีโดยไม่เสียคอมโบ',
    costCoins: 25,
  },
];

export const ARENA_BADGES: ArenaBadgeDef[] = [
  {
    id: 'first-blood',
    titleTh: 'นักรบหน้าใหม่',
    descTh: 'ตอบถูกในลานเกมครบ 5 ข้อ',
    conditionCheck: (p) => p.totalArenaCorrect >= 5,
  },
  {
    id: 'combo-master',
    titleTh: 'เจ้าแห่งคอมโบ x5',
    descTh: 'ทำคอมโบตอบถูกติดกัน 5 ข้อขึ้นไป',
    conditionCheck: (p) => p.bestCombo >= 5,
  },
  {
    id: 'boss-slayer',
    titleTh: 'ผู้พิชิตบอสคนแรก',
    descTh: 'เอาชนะบอสในลานประลองอย่างน้อย 1 ตัว',
    conditionCheck: (p) => Object.values(p.bossDefeats).reduce((a, b) => a + b, 0) >= 1,
  },
  {
    id: 'onet-champion',
    titleTh: 'แชมป์พิชิต O-NET ป.6',
    descTh: 'เอาชนะบอสมหาปราชญ์ฮูกศิลา O-NET ป.6',
    conditionCheck: (p) => (p.bossDefeats['boss-onet-guardian'] ?? 0) >= 1,
  },
  {
    id: 'speed-runner',
    titleTh: 'สายฟ้า 60 วินาที',
    descTh: 'ทำคะแนน Speed Blitz ได้ตั้งแต่ 8 ข้อขึ้นไปใน 1 รอบ',
    conditionCheck: (p) => p.bestBlitzScore >= 8,
  },
  {
    id: 'tower-climber',
    titleTh: 'นักปีนหอคอยชั้น 5',
    descTh: 'พิชิตหอคอยนักปราชญ์ไปถึงชั้น 5 ขึ้นไป',
    conditionCheck: (p) => p.bestTowerFloor >= 5,
  },
  {
    id: 'tower-legend',
    titleTh: 'ตำนานหอคอยชั้น 10',
    descTh: 'พิชิตหอคอยนักปราชญ์ไปถึงชั้น 10 ขึ้นไป',
    conditionCheck: (p) => p.bestTowerFloor >= 10,
  },
  {
    id: 'match-blitz-pro',
    titleTh: 'ปรมาจารย์จับคู่สายฟ้า',
    descTh: 'ทำคะแนนจับคู่คำศัพท์/สูตรได้ 180 คะแนนขึ้นไป',
    conditionCheck: (p) => p.bestMatchScore >= 180,
  },
  {
    id: 'pet-evolved',
    titleTh: 'คู่หูพัฒนาร่างอัศวิน',
    descTh: 'อัปเลเวลคู่หูถึง Lv.3 เพื่อปลดล็อกร่างอัศวินเหมียว',
    conditionCheck: (p) => getLevelInfo(p.xp).level >= 3,
  },
  {
    id: 'chest-hunter',
    titleTh: 'นักล่าหีบสมบัติ',
    descTh: 'เปิดหีบสมบัติลานเกมครบ 3 ครั้งขึ้นไป',
    conditionCheck: (p) => p.chestsOpened >= 3,
  },
  {
    id: 'bomb-defuser',
    titleTh: 'หน่วยกู้ระเบิดอัจฉริยะ',
    descTh: 'กู้ระเบิดความรู้ ถูก-ผิด สำเร็จตั้งแต่ 8 ลูกขึ้นไปใน 1 รอบ',
    conditionCheck: (p) => p.bestBombScore >= 8,
  },
  {
    id: 'fashion-pet',
    titleTh: 'คู่หูแฟชั่นนิสต้า',
    descTh: 'ปลดล็อกไอเท็มแต่งตัวคู่หูอย่างน้อย 2 ชิ้น',
    conditionCheck: (p) => p.ownedAccessories.length >= 2,
  },
];

function buildFreshDailyQuests(): DailyQuestItem[] {
  return [
    {
      id: 'dq-correct-5',
      titleTh: 'ตอบถูกในลานเกมครบ 5 ข้อ',
      target: 5,
      progress: 0,
      rewardCoins: 0,
      rewardXp: 0,
      claimed: false,
    },
    {
      id: 'dq-combo-3',
      titleTh: 'ทำคอมโบถูกติดกัน 3 ข้อ (ปล่อยท่าไม้ตาย)',
      target: 3,
      progress: 0,
      rewardCoins: 0,
      rewardXp: 0,
      claimed: false,
    },
    {
      id: 'dq-finish-run',
      titleTh: 'เล่นโหมดใดก็ได้จนจบ 1 รอบ (บอส / หอคอย / จับคู่ / Speed Blitz)',
      target: 1,
      progress: 0,
      rewardCoins: 0,
      rewardXp: 0,
      claimed: false,
    },
  ];
}

export function getLevelInfo(xp: number): {
  level: number;
  titleTh: string;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
} {
  const safeXp = Math.max(0, Math.floor(xp));
  const level = Math.floor(safeXp / 150) + 1;
  const currentLevelXp = safeXp % 150;
  const nextLevelXp = 150;
  const titles = [
    'นักเรียนนักผจญภัย',
    'ผู้กล้าฝึกหัด',
    'นักสู้คลังโจทย์',
    'อัศวินสายฟ้า',
    'ปราชญ์น้อย ป.6',
    'ยอดฝีมือ O-NET',
    'ผู้พิชิตห้องเรียนพิเศษ',
    'ปรมาจารย์สอบเข้า ม.1',
  ];
  const titleTh = titles[Math.min(titles.length - 1, level - 1)];
  return {
    level,
    titleTh,
    currentLevelXp,
    nextLevelXp,
    progressPct: Math.min(100, Math.round((currentLevelXp / nextLevelXp) * 100)),
  };
}

export function getPetEvolution(xp: number): PetEvolutionInfo {
  const { level } = getLevelInfo(xp);
  if (level >= 6) return PET_EVOLUTIONS[2];
  if (level >= 3) return PET_EVOLUTIONS[1];
  return PET_EVOLUTIONS[0];
}

function getStorageKey(userId: string): string {
  return `smart_m1_game_arena_profile_v1_${userId || 'guest'}`;
}

/** ยอดล่าสุดจากเซิร์ฟเวอร์ (economy cache) ถ้ามี — ใช้ทับค่า legacy ในโปรไฟล์เสมอ */
function readServerWalletCache(userId: string): { coins: number; xp: number } | null {
  try {
    const raw = window.localStorage.getItem(`smart_m1_economy_cache_v1_${userId || 'guest'}`);
    if (!raw) return null;
    const wallet = (JSON.parse(raw) as { wallet?: { coins?: unknown; xp?: unknown } })?.wallet;
    if (!wallet || typeof wallet.xp !== 'number' || typeof wallet.coins !== 'number') return null;
    return { coins: Math.max(0, Math.floor(wallet.coins)), xp: Math.max(0, Math.floor(wallet.xp)) };
  } catch {
    return null;
  }
}

export function createInitialArenaProfile(): GameArenaProfile {
  return {
    xp: 0,
    coins: 90,
    petName: 'น้องส้มนักปราชญ์',
    petMood: 'happy',
    petAffection: 40,
    petXpBoostRuns: 0,
    equippedAccessory: null,
    ownedAccessories: [],
    powerUps: {
      fiftyFifty: 2,
      heartTimeBoost: 2,
      hintRadar: 3,
    },
    bossDefeats: {},
    bossStars: {},
    totalArenaCorrect: 0,
    totalArenaAnswered: 0,
    bestCombo: 0,
    bestBlitzScore: 0,
    bestTowerFloor: 0,
    bestMatchScore: 0,
    bestBombScore: 0,
    lastDailyChestDate: null,
    dailyChestOpensToday: 0,
    chestsOpened: 0,
    dailyQuestDate: getBangkokDateKey(),
    dailyQuests: buildFreshDailyQuests(),
    unlockedBadges: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadArenaProfile(userId: string): GameArenaProfile {
  const today = getBangkokDateKey();
  if (typeof window === 'undefined') return createInitialArenaProfile();
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId));
    const serverWallet = readServerWalletCache(userId);
    if (!raw) {
      const initial = createInitialArenaProfile();
      return serverWallet ? { ...initial, coins: serverWallet.coins, xp: serverWallet.xp } : initial;
    }
    const parsed = JSON.parse(raw) as Partial<GameArenaProfile>;
    const base = createInitialArenaProfile();
    const parsedChestDate = typeof parsed.lastDailyChestDate === 'string' ? parsed.lastDailyChestDate : null;
    const resolvedDailyOpens =
      parsedChestDate === today
        ? typeof parsed.dailyChestOpensToday === 'number'
          ? Math.max(1, Math.min(MAX_DAILY_CHEST_OPENS, Math.floor(parsed.dailyChestOpensToday)))
          : 1
        : 0;
    const merged: GameArenaProfile = {
      ...base,
      ...parsed,
      // ยอดเซิร์ฟเวอร์ชนะค่า legacy เสมอ; ถ้ายังไม่เคย sync ใช้เพดานกันยอดเฟ้อ
      // จากโหมดฝึกยุคเก่า (Lv.97/13,930) เป็นค่าแสดงผลชั่วคราว
      coins: serverWallet
        ? serverWallet.coins
        : Math.max(0, Math.min(1000, Math.floor(Number(parsed.coins) || 0))),
      xp: serverWallet
        ? serverWallet.xp
        : Math.max(0, Math.min(1500, Math.floor(Number(parsed.xp) || 0))),
      petAffection: typeof parsed.petAffection === 'number' ? Math.max(0, Math.min(100, parsed.petAffection)) : base.petAffection,
      petXpBoostRuns: typeof parsed.petXpBoostRuns === 'number' ? Math.max(0, parsed.petXpBoostRuns) : 0,
      bestTowerFloor: typeof parsed.bestTowerFloor === 'number' ? Math.max(0, parsed.bestTowerFloor) : 0,
      bestMatchScore: typeof parsed.bestMatchScore === 'number' ? Math.max(0, parsed.bestMatchScore) : 0,
      bestBombScore: typeof parsed.bestBombScore === 'number' ? Math.max(0, parsed.bestBombScore) : 0,
      chestsOpened: typeof parsed.chestsOpened === 'number' ? Math.max(0, parsed.chestsOpened) : 0,
      lastDailyChestDate: parsedChestDate,
      dailyChestOpensToday: resolvedDailyOpens,
      powerUps: { ...base.powerUps, ...(parsed.powerUps ?? {}) },
      bossDefeats: { ...(parsed.bossDefeats ?? {}) },
      bossStars: { ...(parsed.bossStars ?? {}) },
      ownedAccessories: Array.isArray(parsed.ownedAccessories) ? parsed.ownedAccessories : [],
      unlockedBadges: Array.isArray(parsed.unlockedBadges) ? parsed.unlockedBadges : [],
      dailyQuestDate: today,
      dailyQuests:
        parsed.dailyQuestDate === today && Array.isArray(parsed.dailyQuests) && parsed.dailyQuests.length > 0
          ? parsed.dailyQuests
          : buildFreshDailyQuests(),
    };
    return syncBadges(merged);
  } catch {
    return createInitialArenaProfile();
  }
}

export function saveArenaProfile(userId: string, profile: GameArenaProfile): GameArenaProfile {
  const synced = syncBadges({
    ...profile,
    // ไม่ clamp บน: ค่าที่บันทึกมาจากเซิร์ฟเวอร์ (sync) อาจเกินเพดาน legacy ได้อย่างถูกต้อง
    coins: Math.max(0, Math.floor(Number(profile.coins) || 0)),
    xp: Math.max(0, Math.floor(Number(profile.xp) || 0)),
    updatedAt: new Date().toISOString(),
  });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(getStorageKey(userId), JSON.stringify(synced));
    } catch {
      // ignore storage quota
    }
  }
  return synced;
}

export function syncBadges(profile: GameArenaProfile): GameArenaProfile {
  const unlocked = new Set(profile.unlockedBadges);
  for (const badge of ARENA_BADGES) {
    if (badge.conditionCheck(profile)) {
      unlocked.add(badge.id);
    }
  }
  return {
    ...profile,
    unlockedBadges: Array.from(unlocked),
  };
}

export function applyArenaAnswerProgress(
  profile: GameArenaProfile,
  params: { isCorrect: boolean; currentCombo: number; speedCrit?: boolean }
): GameArenaProfile {
  const today = getBangkokDateKey();
  const baseQuests =
    profile.dailyQuestDate === today ? profile.dailyQuests : buildFreshDailyQuests();

  const nextQuests = baseQuests.map((q) => {
    if (q.id === 'dq-correct-5' && params.isCorrect) {
      return { ...q, progress: Math.min(q.target, q.progress + 1) };
    }
    if (q.id === 'dq-combo-3' && params.isCorrect) {
      return { ...q, progress: Math.min(q.target, Math.max(q.progress, params.currentCombo)) };
    }
    return q;
  });

  // โหมดฝึกในเครื่องไม่ให้เหรียญ/XP (server-authoritative economy)
  // เก็บเฉพาะสถิติ คอมโบ เหรียญตรา และความคืบหน้าภารกิจเชิงตกแต่ง
  void params.speedCrit;
  return syncBadges({
    ...profile,
    totalArenaAnswered: profile.totalArenaAnswered + 1,
    totalArenaCorrect: profile.totalArenaCorrect + (params.isCorrect ? 1 : 0),
    bestCombo: Math.max(profile.bestCombo, params.currentCombo),
    petMood: params.isCorrect ? (params.currentCombo >= 3 ? 'excited' : 'cheering') : 'happy',
    dailyQuestDate: today,
    dailyQuests: nextQuests,
  });
}

export function applyArenaRunCompletion(
  profile: GameArenaProfile,
  params: {
    kind:
      | 'boss_victory'
      | 'boss_defeat'
      | 'blitz_finish'
      | 'tower_finish'
      | 'match_finish'
      | 'bomb_finish';
    bossId?: string;
    bossStarsEarned?: 1 | 2 | 3;
    bonusCoins: number;
    bonusXp: number;
    blitzScore?: number;
    towerFloor?: number;
    matchScore?: number;
    bombScore?: number;
    correctDelta?: number;
    maxComboInRun?: number;
  }
): GameArenaProfile {
  const today = getBangkokDateKey();
  const baseQuests =
    profile.dailyQuestDate === today ? profile.dailyQuests : buildFreshDailyQuests();

  const countsForQuest = params.kind !== 'boss_defeat';
  const nextQuests = baseQuests.map((q) => {
    if (q.id === 'dq-finish-run' && countsForQuest) {
      return { ...q, progress: Math.min(q.target, q.progress + 1) };
    }
    if (q.id === 'dq-correct-5' && params.correctDelta && params.correctDelta > 0) {
      return { ...q, progress: Math.min(q.target, q.progress + params.correctDelta) };
    }
    if (q.id === 'dq-combo-3' && params.maxComboInRun && params.maxComboInRun > 0) {
      return { ...q, progress: Math.min(q.target, Math.max(q.progress, params.maxComboInRun)) };
    }
    return q;
  });

  const nextBossDefeats = { ...profile.bossDefeats };
  const nextBossStars = { ...profile.bossStars };
  if (params.kind === 'boss_victory' && params.bossId) {
    nextBossDefeats[params.bossId] = (nextBossDefeats[params.bossId] ?? 0) + 1;
    if (params.bossStarsEarned) {
      const prevStars = nextBossStars[params.bossId] ?? 0;
      nextBossStars[params.bossId] = Math.max(prevStars, params.bossStarsEarned) as 1 | 2 | 3;
    }
  }

  // โหมดฝึกในเครื่องไม่ให้เหรียญ/XP: bonusCoins/bonusXp เป็นค่าแสดงผลเก่า ไม่นำไปบวกยอด
  // ยอดจริงเปลี่ยนเฉพาะจากเซิร์ฟเวอร์ (แมตช์/ภารกิจ/หีบ/ขนมคู่หู)
  void params.bonusCoins;
  void params.bonusXp;
  return syncBadges({
    ...profile,
    bossDefeats: nextBossDefeats,
    bossStars: nextBossStars,
    bestBlitzScore:
      params.blitzScore !== undefined
        ? Math.max(profile.bestBlitzScore, params.blitzScore)
        : profile.bestBlitzScore,
    bestTowerFloor:
      params.towerFloor !== undefined
        ? Math.max(profile.bestTowerFloor, params.towerFloor)
        : profile.bestTowerFloor,
    bestMatchScore:
      params.matchScore !== undefined
        ? Math.max(profile.bestMatchScore, params.matchScore)
        : profile.bestMatchScore,
    bestBombScore:
      params.bombScore !== undefined
        ? Math.max(profile.bestBombScore, params.bombScore)
        : profile.bestBombScore,
    bestCombo:
      params.maxComboInRun !== undefined
        ? Math.max(profile.bestCombo, params.maxComboInRun)
        : profile.bestCombo,
    totalArenaCorrect: profile.totalArenaCorrect + (params.correctDelta ?? 0),
    totalArenaAnswered: profile.totalArenaAnswered + (params.correctDelta ?? 0),
    petMood: countsForQuest ? 'proud' : 'happy',
    dailyQuestDate: today,
    dailyQuests: nextQuests,
  });
}

export function feedOrPlayWithPet(
  profile: GameArenaProfile,
  action: 'pet' | 'feed'
): { ok: boolean; reason?: string; nextProfile: GameArenaProfile } {
  if (action === 'pet') {
    // ลูบหัวเป็นความผูกพันเชิงตกแต่งในเครื่องเท่านั้น ไม่เกี่ยวกับเหรียญ/XP
    return {
      ok: true,
      nextProfile: syncBadges({
        ...profile,
        petAffection: Math.min(100, profile.petAffection + 10),
        petMood: 'cheering',
      }),
    };
  }
  // ให้ขนมต้องทำผ่านเซิร์ฟเวอร์ (POST /api/economy/pet/treat) เท่านั้น
  return {
    ok: false,
    reason: 'ต้องทำผ่านเซิร์ฟเวอร์ กรุณาเชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง',
    nextProfile: profile,
  };
}

export const CHEST_SPIN_COST = 80;
export const MAX_DAILY_CHEST_OPENS = 3; // 1 ฟรีประจำวัน + เปิดเพิ่มด้วยเหรียญสูงสุด 2 ครั้ง/วัน

export function getDailyChestQuota(profile: GameArenaProfile): {
  usedToday: number;
  maxPerDay: number;
  remainingToday: number;
  freeAvailable: boolean;
} {
  const today = getBangkokDateKey();
  const usedToday =
    profile.lastDailyChestDate === today
      ? Math.max(1, Math.min(MAX_DAILY_CHEST_OPENS, Math.floor(profile.dailyChestOpensToday || 1)))
      : 0;
  return {
    usedToday,
    maxPerDay: MAX_DAILY_CHEST_OPENS,
    remainingToday: Math.max(0, MAX_DAILY_CHEST_OPENS - usedToday),
    freeAvailable: usedToday === 0,
  };
}

export function isDailyFreeChestAvailable(profile: GameArenaProfile): boolean {
  return getDailyChestQuota(profile).freeAvailable;
}

export function openArenaTreasureChest(
  profile: GameArenaProfile
): {
  ok: boolean;
  reason?: string;
  nextProfile: GameArenaProfile;
  reward?: ChestRewardResult;
  usedFreeDaily?: boolean;
  costPaid?: number;
} {
  // หีบสมบัติเปิดผ่านเซิร์ฟเวอร์ (POST /api/economy/chest/open) เท่านั้น
  // ห้ามสุ่ม/ให้รางวัลในเครื่องอีกต่อไป
  return {
    ok: false,
    reason: 'ต้องทำผ่านเซิร์ฟเวอร์ กรุณาเชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง',
    nextProfile: profile,
  };
}

export interface LocalCoinLedgerEntry {
  id: string;
  direction: 'EARN' | 'SPEND';
  sourceType: string;
  sourceLabel: string;
  deltaCoins: number;
  deltaXp: number;
  balanceAfter: number;
  detail: string;
  breakdown: Array<{ label: string; coins: number }> | null;
  createdAt: string;
}

function getLocalLedgerKey(userId: string): string {
  return `smart_m1_coin_ledger_v1_${userId || 'guest'}`;
}

export function loadLocalCoinLedger(userId: string): LocalCoinLedgerEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getLocalLedgerKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalCoinLedgerEntry[]) : [];
  } catch {
    return [];
  }
}

export function appendLocalCoinLedger(
  userId: string,
  entry: Omit<LocalCoinLedgerEntry, 'id' | 'direction' | 'createdAt'>
): LocalCoinLedgerEntry {
  const full: LocalCoinLedgerEntry = {
    id: `lcoin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    direction: entry.deltaCoins < 0 ? 'SPEND' : 'EARN',
    ...entry,
    createdAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      const prev = loadLocalCoinLedger(userId);
      const next = [full, ...prev].slice(0, 200);
      window.localStorage.setItem(getLocalLedgerKey(userId), JSON.stringify(next));
    } catch {
      // ignore quota
    }
  }
  return full;
}
