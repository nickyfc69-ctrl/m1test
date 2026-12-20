import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Coins,
  Flame,
  RotateCcw,
  Shield,
  Timer,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { BOMB_DEFUSAL_IMAGE_SRC } from '../../lib/gameArenaEngine';
import { CoinBreakdownItem } from '../../lib/activityMonitorClient';
import {
  playCorrectChime,
  playPowerUpSound,
  playTickUrgent,
  playVictoryFanfare,
  playWrongBuzz,
  playDefuseFailSound,
  playDefuseSuccessSound,
  playMatchStartSound,
  playStreakSound,
  playTimeoutSound,
} from '../../lib/gameSoundFx';

export type BombDeckKey = 'all' | 'math' | 'science' | 'lang';

interface BombStatement {
  id: string;
  deck: Exclude<BombDeckKey, 'all'>;
  subjectLabel: string;
  statement: string;
  isTrue: boolean;
  explanationTh: string;
}

export interface BombDefusalResult {
  deckKey: BombDeckKey;
  deckTitleTh: string;
  defusedCount: number;
  totalAttempted: number;
  maxCombo: number;
  wavesCleared: number;
  speedDefuses: number;
  activeSec: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown: CoinBreakdownItem[];
}

interface BombDefusalGameProps {
  initialDeck: BombDeckKey;
  bestBombScore: number;
  onComplete: (result: BombDefusalResult) => void;
  onExit: () => void;
}

export const BOMB_DECK_META: Array<{
  key: BombDeckKey;
  titleTh: string;
  subtitleTh: string;
}> = [
  {
    key: 'all',
    titleTh: 'รวมมิตร O-NET ป.6',
    subtitleTh: 'คละครบ คณิต · วิทย์ · ไทย · อังกฤษ คัดข้อลวงยอดฮิต',
  },
  {
    key: 'math',
    titleTh: 'คณิตศาสตร์ & สูตรเรขาคณิต',
    subtitleTh: 'จำนวนเฉพาะ เศษส่วน ร้อยละ มุม และพื้นที่รูปทรง',
  },
  {
    key: 'science',
    titleTh: 'วิทยาศาสตร์ ป.6',
    subtitleTh: 'ไฟฟ้า แสง ดาราศาสตร์ ระบบร่างกาย และสารรอบตัว',
  },
  {
    key: 'lang',
    titleTh: 'ภาษาไทย & ภาษาอังกฤษ',
    subtitleTh: 'คำราชาศัพท์ ไวยากรณ์ Tense คำศัพท์ และสำนวน O-NET',
  },
];

const BOMB_STATEMENTS: BombStatement[] = [
  // MATH (15 items)
  {
    id: 'bm-01',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: 'เลข 1 เป็นจำนวนเฉพาะ (Prime Number)',
    isTrue: false,
    explanationTh: 'เท็จ — จำนวนเฉพาะต้องมากกว่า 1 และมีตัวประกอบเพียง 2 ตัว (1 กับตัวมันเอง) จำนวนเฉพาะตัวแรกคือ 2',
  },
  {
    id: 'bm-02',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: 'เลข 2 เป็นจำนวนเฉพาะเพียงตัวเดียวที่เป็นจำนวนคู่',
    isTrue: true,
    explanationTh: 'จริง — 2 หารด้วย 1 และ 2 ลงตัวเท่านั้น ส่วนจำนวนคู่อื่นๆ เช่น 4, 6, 8 หารด้วย 2 ลงตัวทั้งหมด',
  },
  {
    id: 'bm-03',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: 'ผลบวกของมุมภายในรูปสามเหลี่ยมทุกรูปเท่ากับ 180 องศา',
    isTrue: true,
    explanationTh: 'จริง — ไม่ว่าจะเป็นสามเหลี่ยมมุมแหลม มุมฉาก หรือมุมป้าน มุมภายในรวมกันเท่ากับ 180° เสมอ',
  },
  {
    id: 'bm-04',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: 'เศษส่วน 3/4 มีค่ามากกว่า 0.8',
    isTrue: false,
    explanationTh: 'เท็จ — 3/4 = 0.75 ซึ่งน้อยกว่า 0.8 อยู่ 0.05',
  },
  {
    id: 'bm-05',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: 'ห.ร.ม. ของ 12 และ 18 คือ 6',
    isTrue: true,
    explanationTh: 'จริง — ตัวหารร่วมที่มากที่สุดที่หารทั้ง 12 และ 18 ลงตัวคือ 6 (12=6×2, 18=6×3)',
  },
  {
    id: 'bm-06',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: 'ค.ร.น. ของ 4 และ 6 คือ 24',
    isTrue: false,
    explanationTh: 'เท็จ — ตัวคูณร่วมน้อยที่สุดของ 4 และ 6 คือ 12 (ไม่ใช่ 24)',
  },
  {
    id: 'bm-07',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: 'พื้นที่รูปสี่เหลี่ยมจัตุรัสที่มีด้านยาว 7 ซม. เท่ากับ 49 ตร.ซม.',
    isTrue: true,
    explanationTh: 'จริง — พื้นที่จัตุรัส = ด้าน × ด้าน = 7 × 7 = 49 ตารางเซนติเมตร',
  },
  {
    id: 'bm-08',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: '25% ของ 200 เท่ากับ 50',
    isTrue: true,
    explanationTh: 'จริง — (25/100) × 200 = 50',
  },
  {
    id: 'bm-09',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: '1 กิโลเมตร เท่ากับ 100 เมตร',
    isTrue: false,
    explanationTh: 'เท็จ — 1 กิโลเมตร เท่ากับ 1,000 เมตร',
  },
  {
    id: 'bm-10',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: 'ผลบวกของมุมภายในรูปสี่เหลี่ยมเท่ากับ 360 องศา',
    isTrue: true,
    explanationTh: 'จริง — รูปสี่เหลี่ยมแบ่งเป็นสามเหลี่ยมได้ 2 รูป = 180° × 2 = 360°',
  },
  {
    id: 'bm-11',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: 'เส้นผ่านศูนย์กลางของวงกลมยาวเป็นครึ่งหนึ่งของรัศมี',
    isTrue: false,
    explanationTh: 'เท็จ — เส้นผ่านศูนย์กลางยาวเป็น 2 เท่าของรัศมี (d = 2r)',
  },
  {
    id: 'bm-12',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: 'จำนวน 51 เป็นจำนวนเฉพาะ',
    isTrue: false,
    explanationTh: 'เท็จ — 51 = 3 × 17 มีตัวประกอบมากกว่า 2 ตัว จึงไม่ใช่จำนวนเฉพาะ (ข้อลวงยอดฮิต O-NET!)',
  },
  {
    id: 'bm-13',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: 'สูตรพื้นที่รูปสามเหลี่ยมคือ (1/2) × ฐาน × สูง',
    isTrue: true,
    explanationTh: 'จริง — พื้นที่สามเหลี่ยมเป็นครึ่งหนึ่งของสี่เหลี่ยมด้านขนานที่มีฐานและความสูงเท่ากัน',
  },
  {
    id: 'bm-14',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: '0.5 × 0.5 เท่ากับ 2.5',
    isTrue: false,
    explanationTh: 'เท็จ — 0.5 × 0.5 = 0.25 (ทศนิยม 1 ตำแหน่งคูณ 1 ตำแหน่งได้ 2 ตำแหน่ง)',
  },
  {
    id: 'bm-15',
    deck: 'math',
    subjectLabel: 'คณิตศาสตร์',
    statement: 'ถ้า 3x + 4 = 19 แล้ว x มีค่าเท่ากับ 5',
    isTrue: true,
    explanationTh: 'จริง — 3x = 19 - 4 = 15 ดังนั้น x = 15 ÷ 3 = 5',
  },

  // SCIENCE (15 items)
  {
    id: 'bs-01',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'พืชสีเขียวสร้างอาหารด้วยกระบวนการสังเคราะห์ด้วยแสงและปล่อยแก๊สออกซิเจนออกมา',
    isTrue: true,
    explanationTh: 'จริง — พืชใช้แสง น้ำ และแก๊สคาร์บอนไดออกไซด์ สร้างน้ำตาลกลูโคสและปล่อยแก๊สออกซิเจน (O₂)',
  },
  {
    id: 'bs-02',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'สุริยุปราคาเกิดขึ้นเมื่อโลกโคจรมาอยู่ระหว่างดวงอาทิตย์และดวงจันทร์',
    isTrue: false,
    explanationTh: 'เท็จ — นั่นคือ “จันทรุปราคา” ส่วน “สุริยุปราคา” เกิดเมื่อดวงจันทร์อยู่ระหว่างดวงอาทิตย์กับโลก',
  },
  {
    id: 'bs-03',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'ทองแดงและเงินเป็นตัวนำไฟฟ้าที่ดี ส่วนยางและพลาสติกเป็นฉนวนไฟฟ้า',
    isTrue: true,
    explanationTh: 'จริง — โลหะอย่างทองแดง เงิน อะลูมิเนียมยอมให้กระแสไฟฟ้าไหลผ่านได้ดี ส่วนยาง/พลาสติกไม่นำไฟฟ้า',
  },
  {
    id: 'bs-04',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'เสียงสามารถเดินทางผ่านสุญญากาศในอวกาศได้เร็วกว่าในอากาศ',
    isTrue: false,
    explanationTh: 'เท็จ — เสียงต้องอาศัยตัวกลาง (ของแข็ง > ของเหลว > แก๊ส) จึงไม่สามารถเดินทางผ่านสุญญากาศได้',
  },
  {
    id: 'bs-05',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'กระเพาะอาหารเป็นอวัยวะหลักที่เริ่มย่อยโปรตีนด้วยเอนไซม์เพปซิน',
    isTrue: true,
    explanationTh: 'จริง — ปากเริ่มย่อยแป้ง (อะไมเลส) ส่วนกระเพาะอาหารหลั่งกรดและเพปซินเริ่มย่อยโปรตีน',
  },
  {
    id: 'bs-06',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'การต่อหลอดไฟแบบขนาน ถ้าหลอดหนึ่งขาด หลอดที่เหลือจะดับทั้งหมด',
    isTrue: false,
    explanationTh: 'เท็จ — แบบขนานมีทางเดินไฟฟ้าแยกกัน ถ้าหลอดหนึ่งขาด หลอดอื่นยังสว่างได้ (ที่ดับหมดคือแบบอนุกรม)',
  },
  {
    id: 'bs-07',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'หินตะกอนมักพบซากดึกดำบรรพ์ (ฟอสซิล) แทรกอยู่ในชั้นหิน',
    isTrue: true,
    explanationTh: 'จริง — หินตะกอนเกิดจากการทับถมของตะกอนและซากสิ่งมีชีวิตเป็นเวลานาน จึงพบฟอสซิลมากที่สุด',
  },
  {
    id: 'bs-08',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'ลมบกพัดจากทะเลเข้าสู่ฝั่งในเวลากลางวัน',
    isTrue: false,
    explanationTh: 'เท็จ — กลางวันคือ “ลมทะเล” (พัดจากทะเลเข้าฝั่ง) ส่วน “ลมบก” พัดจากฝั่งออกทะเลในเวลากลางคืน',
  },
  {
    id: 'bs-09',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'การแยกผงเหล็กออกจากทรายทำได้ดีที่สุดด้วยการใช้แม่เหล็กดึงดูด',
    isTrue: true,
    explanationTh: 'จริง — เหล็กเป็นสารแม่เหล็ก ส่วนทรายไม่ใช่ แม่เหล็กจึงแยกผงเหล็กออกได้ทันที',
  },
  {
    id: 'bs-10',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'ดาวศุกร์เป็นดาวเคราะห์ที่อยู่ใกล้ดวงอาทิตย์มากที่สุดในระบบสุริยะ',
    isTrue: false,
    explanationTh: 'เท็จ — ดาวพุธ (Mercury) อยู่ใกล้ดวงอาทิตย์มากที่สุด ส่วนดาวศุกร์เป็นลำดับที่ 2 แต่ร้อนที่สุด',
  },
  {
    id: 'bs-11',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'วิตามินซีช่วยป้องกันโรคเลือดออกตามไรฟัน (ลักปิดลักเปิด)',
    isTrue: true,
    explanationTh: 'จริง — การขาดวิตามินซีทำให้เกิดโรคเลือดออกตามไรฟัน พบมากในผลไม้รสเปรี้ยวและฝรั่ง',
  },
  {
    id: 'bs-12',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'การหลอมเหลวของน้ำแข็งเป็นน้ำคือการเปลี่ยนแปลงทางเคมี',
    isTrue: false,
    explanationTh: 'เท็จ — เป็นการเปลี่ยนแปลงทางกายภาพ (เปลี่ยนสถานะเท่านั้น ยังคงเป็นน้ำ H₂O เหมือนเดิมและผันกลับได้)',
  },
  {
    id: 'bs-13',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'แสงเดินทางเป็นเส้นตรงและเคลื่อนที่ผ่านสุญญากาศได้',
    isTrue: true,
    explanationTh: 'จริง — แสงเป็นคลื่นแม่เหล็กไฟฟ้า ไม่ต้องอาศัยตัวกลาง จึงเดินทางจากดวงอาทิตย์มาถึงโลกได้',
  },
  {
    id: 'bs-14',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'สัตว์เลี้ยงลูกด้วยนมทุกชนิดออกลูกเป็นตัว ไม่มีชนิดใดออกลูกเป็นไข่',
    isTrue: false,
    explanationTh: 'เท็จ — ตุ่นปากเป็ดและตัวกินมดหนาม (อิคิดนา) เป็นสัตว์เลี้ยงลูกด้วยนมที่ออกลูกเป็นไข่',
  },
  {
    id: 'bs-15',
    deck: 'science',
    subjectLabel: 'วิทยาศาสตร์',
    statement: 'ถุงลมในปอดทำหน้าที่แลกเปลี่ยนแก๊สออกซิเจนและคาร์บอนไดออกไซด์กับเลือด',
    isTrue: true,
    explanationTh: 'จริง — ผนังถุงลมบางมากและมีเส้นเลือดฝอยหุ้มรอบเพื่อแลกเปลี่ยนแก๊สโดยการแพร่',
  },

  // LANG: THAI & ENGLISH (15 items)
  {
    id: 'bl-01',
    deck: 'lang',
    subjectLabel: 'ภาษาอังกฤษ',
    statement: 'ประโยค “She go to school every day.” เขียนไวยากรณ์ถูกต้องแล้ว',
    isTrue: false,
    explanationTh: 'เท็จ — ประธานเอกพจน์ (She) ใน Present Simple ต้องเติม -es เป็น “She goes to school every day.”',
  },
  {
    id: 'bl-02',
    deck: 'lang',
    subjectLabel: 'ภาษาอังกฤษ',
    statement: 'คำว่า “generous” แปลว่า ใจกว้าง / มีน้ำใจเอื้อเฟื้อ',
    isTrue: true,
    explanationTh: 'จริง — generous = ใจกว้าง เอื้อเฟื้อเผื่อแผ่ (ตรงข้ามกับ stingy / selfish)',
  },
  {
    id: 'bl-03',
    deck: 'lang',
    subjectLabel: 'ภาษาอังกฤษ',
    statement: 'เราใช้ “an” นำหน้าคำว่า “hour” (an hour) แม้จะขึ้นต้นด้วยตัวอักษร h',
    isTrue: true,
    explanationTh: 'จริง — เพราะตัว h ในคำว่า hour ไม่ออกเสียง (อ่านว่า อาวเออร์) ขึ้นต้นด้วยเสียงสระ จึงใช้ an hour',
  },
  {
    id: 'bl-04',
    deck: 'lang',
    subjectLabel: 'ภาษาอังกฤษ',
    statement: 'รูปอดีต (V.2) ของคำว่า “buy” คือ “buyed”',
    isTrue: false,
    explanationTh: 'เท็จ — buy เป็นกริยาอปกติ (Irregular Verb) รูป V.2 และ V.3 คือ bought (buy - bought - bought)',
  },
  {
    id: 'bl-05',
    deck: 'lang',
    subjectLabel: 'ภาษาอังกฤษ',
    statement: 'คำว่า “How much” ใช้ถามราคาหรือปริมาณของคำนามนับไม่ได้',
    isTrue: true,
    explanationTh: 'จริง — How much ใช้กับนามนับไม่ได้ (water, sugar) และถามราคา ส่วน How many ใช้กับนามนับได้พหูพจน์',
  },
  {
    id: 'bl-06',
    deck: 'lang',
    subjectLabel: 'ภาษาอังกฤษ',
    statement: 'ถ้าเพื่อนพูดว่า “Thank you very much!” คำตอบที่สุภาพคือ “You are welcome.”',
    isTrue: true,
    explanationTh: 'จริง — You’re welcome / My pleasure เป็นการตอบรับคำขอบคุณอย่างสุภาพและถูกต้องตามมารยาท',
  },
  {
    id: 'bl-07',
    deck: 'lang',
    subjectLabel: 'ภาษาอังกฤษ',
    statement: 'ประโยค “Yesterday, I am very happy.” ใช้ Tense ถูกต้องแล้ว',
    isTrue: false,
    explanationTh: 'เท็จ — มีคำว่า Yesterday (เมื่อวาน) ต้องใช้ Past Simple เป็น “Yesterday, I was very happy.”',
  },
  {
    id: 'bl-08',
    deck: 'lang',
    subjectLabel: 'ภาษาไทย',
    statement: 'คำว่า “อนุญาต” ที่ถูกต้องไม่มีสระอิ (ไม่เขียน อนุญาติ)',
    isTrue: true,
    explanationTh: 'จริง — อนุญาต ไม่มีสระอิ ส่วนคำว่า “ญาติ” (เครือญาติ) จึงจะมีสระอิ',
  },
  {
    id: 'bl-09',
    deck: 'lang',
    subjectLabel: 'ภาษาไทย',
    statement: 'สำนวน “ขี่ช้างจับตั๊กแตน” หมายถึง การทำงานร่วมกันอย่างสามัคคี',
    isTrue: false,
    explanationTh: 'เท็จ — ขี่ช้างจับตั๊กแตน หมายถึง ลงทุนหรือลงแรงมาก แต่ได้ผลตอบแทนเพียงเล็กน้อย',
  },
  {
    id: 'bl-10',
    deck: 'lang',
    subjectLabel: 'ภาษาไทย',
    statement: 'อักษรกลางในภาษาไทยมี 9 ตัว ได้แก่ ก จ ด ต ฎ ฏ บ ป อ',
    isTrue: true,
    explanationTh: 'จริง — จำง่ายๆ ว่า “ไก่ จิก เด็ก ตาย เด็ก ตาย บน ปาก โอ่ง” ผันวรรณยุกต์ได้ครบ 5 เสียง',
  },
  {
    id: 'bl-11',
    deck: 'lang',
    subjectLabel: 'ภาษาไทย',
    statement: 'คำว่า “กราบ” เป็นคำเป็น เพราะมีแม่ กบ เป็นตัวสะกด',
    isTrue: false,
    explanationTh: 'เท็จ — แม่ กก กด กบ (กบฏ) เป็น “คำตาย” ดังนั้น “กราบ” จึงเป็นคำตาย',
  },
  {
    id: 'bl-12',
    deck: 'lang',
    subjectLabel: 'ภาษาไทย',
    statement: 'คำราชาศัพท์ว่า “เสวย” หมายถึง รับประทานอาหาร',
    isTrue: true,
    explanationTh: 'จริง — เสวย ใช้หมายถึง กิน/รับประทาน สำหรับพระมหากษัตริย์และพระบรมวงศานุวงศ์',
  },
  {
    id: 'bl-13',
    deck: 'lang',
    subjectLabel: 'ภาษาไทย',
    statement: 'กลอนสุภาพ (กลอนแปด) หนึ่งบทมีทั้งหมด 2 วรรค',
    isTrue: false,
    explanationTh: 'เท็จ — กลอนสุภาพ 1 บท มี 4 วรรค (สดับ รับ รอง ส่ง)',
  },
  {
    id: 'bl-14',
    deck: 'lang',
    subjectLabel: 'ภาษาอังกฤษ',
    statement: 'คำว่า “library” แปลว่า ร้านหนังสือที่ขายหนังสือ',
    isTrue: false,
    explanationTh: 'เท็จ — library แปลว่า ห้องสมุด (ยืม-อ่านหนังสือ) ส่วนร้านขายหนังสือคือ bookstore / bookshop',
  },
  {
    id: 'bl-15',
    deck: 'lang',
    subjectLabel: 'ภาษาไทย',
    statement: 'คำว่า “พยากรณ์” อ่านว่า พะ-ยา-กอน',
    isTrue: true,
    explanationTh: 'จริง — พยากรณ์ อ่านว่า พะ-ยา-กอน หมายถึง การทำนายหรือคาดการณ์ล่วงหน้า เช่น พยากรณ์อากาศ',
  },
];

const MAX_SHIELDS = 3;

function getFuseDurationForBomb(bombNumber: number): number {
  // Starts at 12s, scales gradually down to 6.5s for escalating tension
  return Math.max(6.5, Number((12 - Math.floor((bombNumber - 1) / 3) * 0.8).toFixed(1)));
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const BombDefusalGame: React.FC<BombDefusalGameProps> = ({
  initialDeck,
  bestBombScore,
  onComplete,
  onExit,
}) => {
  const [deckKey, setDeckKey] = useState<BombDeckKey>(initialDeck);
  const [gameState, setGameState] = useState<'TITLE_MENU' | 'PLAYING' | 'GAME_OVER'>('PLAYING');
  const [queue, setQueue] = useState<BombStatement[]>(() =>
    shuffleArray(
      initialDeck === 'all'
        ? BOMB_STATEMENTS
        : BOMB_STATEMENTS.filter((b) => b.deck === initialDeck)
    )
  );
  const [qIdx, setQIdx] = useState(0);
  const [shields, setShields] = useState(MAX_SHIELDS);
  const [defusedCount, setDefusedCount] = useState(0);
  const [attemptedCount, setAttemptedCount] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [speedDefuses, setSpeedDefuses] = useState(0);
  const [wavesCleared, setWavesCleared] = useState(0);
  const [fuseMax, setFuseMax] = useState(12);
  const [fuseLeft, setFuseLeft] = useState(12);
  const [baseCoinsAcc, setBaseCoinsAcc] = useState(0);
  const [speedCoinsAcc, setSpeedCoinsAcc] = useState(0);
  const [comboCoinsAcc, setComboCoinsAcc] = useState(0);
  const [waveCoinsAcc, setWaveCoinsAcc] = useState(0);
  const [xpAcc, setXpAcc] = useState(0);
  const [feedback, setFeedback] = useState<{
    outcome: 'defused' | 'wrong' | 'timeout';
    coinsDelta: number;
    speedBonus: boolean;
    waveJackpot: boolean;
    explanation: string;
  } | null>(null);
  const [finalResult, setFinalResult] = useState<BombDefusalResult | null>(null);
  const [bannerImgFailed, setBannerImgFailed] = useState(false);

  const startedAtMsRef = useRef<number>(Date.now());
  const submittedRef = useRef<boolean>(false);

  const currentDeckMeta = useMemo(
    () => BOMB_DECK_META.find((d) => d.key === deckKey) ?? BOMB_DECK_META[0],
    [deckKey]
  );

  const currentBomb = queue[qIdx] ?? null;

  const startFreshRun = useCallback((targetDeck: BombDeckKey) => {
    const pool =
      targetDeck === 'all'
        ? BOMB_STATEMENTS
        : BOMB_STATEMENTS.filter((b) => b.deck === targetDeck);
    setDeckKey(targetDeck);
    setQueue(shuffleArray(pool));
    setQIdx(0);
    setShields(MAX_SHIELDS);
    setDefusedCount(0);
    setAttemptedCount(0);
    setCombo(0);
    setMaxCombo(0);
    setSpeedDefuses(0);
    setWavesCleared(0);
    setFuseMax(12);
    setFuseLeft(12);
    setBaseCoinsAcc(0);
    setSpeedCoinsAcc(0);
    setComboCoinsAcc(0);
    setWaveCoinsAcc(0);
    setXpAcc(0);
    setFeedback(null);
    setFinalResult(null);
    startedAtMsRef.current = Date.now();
    submittedRef.current = false;
    playPowerUpSound();
    playMatchStartSound();
    setGameState('PLAYING');
  }, []);

  const finishRun = useCallback(
    (snapshot: {
      defused: number;
      attempted: number;
      maxComboVal: number;
      waves: number;
      speeds: number;
      baseCoins: number;
      speedCoins: number;
      comboCoins: number;
      waveCoins: number;
      totalXp: number;
    }) => {
      if (submittedRef.current) return;
      submittedRef.current = true;

      const activeSec = Math.max(5, Math.round((Date.now() - startedAtMsRef.current) / 1000));
      const breakdown: CoinBreakdownItem[] = [];
      if (snapshot.baseCoins > 0) {
        breakdown.push({
          label: `กู้ระเบิดสำเร็จ (${snapshot.defused} ลูก)`,
          coins: snapshot.baseCoins,
        });
      }
      if (snapshot.speedCoins > 0) {
        breakdown.push({
          label: `โบนัสกู้ไวสายฟ้า (${snapshot.speeds} ครั้ง)`,
          coins: snapshot.speedCoins,
        });
      }
      if (snapshot.comboCoins > 0) {
        breakdown.push({
          label: `โบนัสคอมโบต่อเนื่อง (สูงสุด x${snapshot.maxComboVal})`,
          coins: snapshot.comboCoins,
        });
      }
      if (snapshot.waveCoins > 0) {
        breakdown.push({
          label: `แจ็กพอตผ่านเวฟ (${snapshot.waves} เวฟ)`,
          coins: snapshot.waveCoins,
        });
      }
      const totalCoins =
        snapshot.baseCoins + snapshot.speedCoins + snapshot.comboCoins + snapshot.waveCoins;

      const res: BombDefusalResult = {
        deckKey,
        deckTitleTh: currentDeckMeta.titleTh,
        defusedCount: snapshot.defused,
        totalAttempted: snapshot.attempted,
        maxCombo: snapshot.maxComboVal,
        wavesCleared: snapshot.waves,
        speedDefuses: snapshot.speeds,
        activeSec,
        coinsEarned: totalCoins,
        xpEarned: snapshot.totalXp,
        coinBreakdown: breakdown,
      };
      setFinalResult(res);
      setGameState('GAME_OVER');
      if (snapshot.defused >= 5) {
        playVictoryFanfare();
      }
      onComplete(res);
    },
    [currentDeckMeta.titleTh, deckKey, onComplete]
  );

  const handleAnswer = useCallback(
    (pickedTrue: boolean | 'TIMEOUT') => {
      if (gameState !== 'PLAYING' || !currentBomb || feedback) return;

      const isTimeout = pickedTrue === 'TIMEOUT';
      const isCorrect = !isTimeout && pickedTrue === currentBomb.isTrue;
      const nextAttempted = attemptedCount + 1;
      setAttemptedCount(nextAttempted);

      if (isCorrect) {
        const nextDefused = defusedCount + 1;
        const nextCombo = combo + 1;
        const nextMaxCombo = Math.max(maxCombo, nextCombo);
        const isSpeed = fuseLeft >= fuseMax * 0.45;
        const isWaveClear = nextDefused % 5 === 0;

        const baseGain = 8;
        const speedGain = isSpeed ? 6 : 0;
        const comboGain = nextCombo >= 3 ? Math.min(14, nextCombo * 2) : 0;
        const waveGain = isWaveClear ? 30 : 0;
        const xpGain = 12 + (isSpeed ? 5 : 0) + (isWaveClear ? 25 : 0);

        setDefusedCount(nextDefused);
        setCombo(nextCombo);
        setMaxCombo(nextMaxCombo);
        if (isSpeed) setSpeedDefuses((s) => s + 1);
        if (isWaveClear) {
          setWavesCleared((w) => w + 1);
          setShields((sh) => Math.min(MAX_SHIELDS, sh + 1));
        }

        setBaseCoinsAcc((c) => c + baseGain);
        setSpeedCoinsAcc((c) => c + speedGain);
        setComboCoinsAcc((c) => c + comboGain);
        setWaveCoinsAcc((c) => c + waveGain);
        setXpAcc((x) => x + xpGain);

        if (isWaveClear) {
          playDefuseSuccessSound();
        } else {
          playCorrectChime(nextCombo);
          if (nextCombo >= 3) playStreakSound(nextCombo);
        }

        setFeedback({
          outcome: 'defused',
          coinsDelta: baseGain + speedGain + comboGain + waveGain,
          speedBonus: isSpeed,
          waveJackpot: isWaveClear,
          explanation: currentBomb.explanationTh,
        });
      } else {
        const nextShields = Math.max(0, shields - 1);
        setShields(nextShields);
        setCombo(0);
        setXpAcc((x) => x + 2);
        if (isTimeout) playTimeoutSound();
        playDefuseFailSound();
        setFeedback({
          outcome: isTimeout ? 'timeout' : 'wrong',
          coinsDelta: 0,
          speedBonus: false,
          waveJackpot: false,
          explanation: currentBomb.explanationTh,
        });
      }
    },
    [attemptedCount, combo, currentBomb, defusedCount, feedback, fuseLeft, fuseMax, gameState, maxCombo, shields]
  );

  // Smooth 100ms fuse countdown ticker
  useEffect(() => {
    if (gameState !== 'PLAYING' || feedback) return;
    const id = window.setInterval(() => {
      setFuseLeft((prev) => {
        const next = Math.max(0, Number((prev - 0.1).toFixed(1)));
        if (next > 0 && next <= 5.0 && Math.abs(next - Math.round(next)) < 0.01) {
          playTickUrgent();
        }
        if (next <= 0) {
          window.setTimeout(() => handleAnswer('TIMEOUT'), 0);
          return 0;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [gameState, feedback, handleAnswer]);

  const handleNextBomb = useCallback(() => {
    if (shields <= 0) {
      finishRun({
        defused: defusedCount,
        attempted: attemptedCount,
        maxComboVal: maxCombo,
        waves: wavesCleared,
        speeds: speedDefuses,
        baseCoins: baseCoinsAcc,
        speedCoins: speedCoinsAcc,
        comboCoins: comboCoinsAcc,
        waveCoins: waveCoinsAcc,
        totalXp: xpAcc,
      });
      return;
    }

    const nextIdx = qIdx + 1;
    if (nextIdx >= queue.length) {
      // Loop shuffled deck for endless survival or conclude if player already cleared 25+
      const pool =
        deckKey === 'all'
          ? BOMB_STATEMENTS
          : BOMB_STATEMENTS.filter((b) => b.deck === deckKey);
      setQueue(shuffleArray(pool));
      setQIdx(0);
    } else {
      setQIdx(nextIdx);
    }
    const nextFuse = getFuseDurationForBomb(attemptedCount + 1);
    setFuseMax(nextFuse);
    setFuseLeft(nextFuse);
    setFeedback(null);
  }, [
    attemptedCount,
    baseCoinsAcc,
    comboCoinsAcc,
    deckKey,
    defusedCount,
    finishRun,
    maxCombo,
    qIdx,
    queue.length,
    shields,
    speedCoinsAcc,
    speedDefuses,
    waveCoinsAcc,
    wavesCleared,
    xpAcc,
  ]);

  // Keyboard shortcuts: 1/T/ArrowLeft = TRUE, 2/F/ArrowRight = FALSE, Enter = Next
  useEffect(() => {
    if (gameState !== 'PLAYING') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!feedback) {
        if (e.key === '1' || e.key === 't' || e.key === 'T' || e.key === 'ArrowLeft') {
          e.preventDefault();
          handleAnswer(true);
        } else if (e.key === '2' || e.key === 'f' || e.key === 'F' || e.key === 'ArrowRight') {
          e.preventDefault();
          handleAnswer(false);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleNextBomb();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [feedback, gameState, handleAnswer, handleNextBomb]);

  const totalRunCoins = baseCoinsAcc + speedCoinsAcc + comboCoinsAcc + waveCoinsAcc;
  const fusePct = Math.max(0, Math.min(100, (fuseLeft / Math.max(1, fuseMax)) * 100));

  if (gameState === 'GAME_OVER' && finalResult) {
    const accuracy =
      finalResult.totalAttempted > 0
        ? Math.round((finalResult.defusedCount / finalResult.totalAttempted) * 100)
        : 0;

    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="text-center">
            <div className="text-xs font-semibold text-amber-700">
              สรุปภารกิจกู้ระเบิดความรู้ · {finalResult.deckTitleTh}
            </div>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">
              กู้ระเบิดสำเร็จ {finalResult.defusedCount} ลูก!
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              สถิติสูงสุดของบัญชีนี้:{' '}
              <span className="font-mono font-bold text-indigo-700 tabular-nums">
                {Math.max(bestBombScore, finalResult.defusedCount)} ลูก
              </span>
            </p>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 border-y border-slate-200 py-4 text-center sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">ความแม่นยำ</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-emerald-700 tabular-nums">
                {accuracy}%
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">คอมโบสูงสุด</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-orange-600 tabular-nums">
                x{finalResult.maxCombo}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">กู้ไวสายฟ้า</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-sky-700 tabular-nums">
                {finalResult.speedDefuses} ครั้ง
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">รางวัลรวม</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-amber-700 tabular-nums">
                +{finalResult.coinsEarned} เหรียญ · +{finalResult.xpEarned} XP
              </div>
            </div>
          </div>

          {/* Itemized Coin Receipt */}
          {finalResult.coinBreakdown.length > 0 && (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
              <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                <span>รายละเอียดการได้รับเหรียญรอบนี้ (บันทึกเข้าบัญชีเหรียญแล้ว)</span>
                <span className="font-mono tabular-nums">+{finalResult.coinsEarned} เหรียญ</span>
              </div>
              <ul className="mt-2.5 divide-y divide-amber-200/60 text-xs">
                {finalResult.coinBreakdown.map((item, idx) => (
                  <li key={idx} className="flex items-center justify-between py-1.5 text-slate-700">
                    <span>{item.label}</span>
                    <span className="font-mono font-bold text-amber-800 tabular-nums">
                      +{item.coins} เหรียญ
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => startFreshRun(deckKey)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              เล่นอีกครั้ง
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              กลับหน้าลานเกม
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {/* Compact Arcade HUD Bar */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              if (attemptedCount > 0) {
                finishRun({
                  defused: defusedCount,
                  attempted: attemptedCount,
                  maxComboVal: maxCombo,
                  waves: wavesCleared,
                  speeds: speedDefuses,
                  baseCoins: baseCoinsAcc,
                  speedCoins: speedCoinsAcc,
                  comboCoins: comboCoinsAcc,
                  waveCoins: waveCoinsAcc,
                  totalXp: xpAcc,
                });
              } else {
                onExit();
              }
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {attemptedCount > 0 ? 'เก็บเหรียญ & จบรอบ' : 'ออก'}
          </button>

          <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <Shield className="h-4 w-4" />
              โล่ป้องกัน {shields}/{MAX_SHIELDS}
            </div>
            <div className="flex items-center gap-1.5 font-semibold text-sky-300">
              <Trophy className="h-4 w-4" />
              กู้สำเร็จ {defusedCount} ลูก
            </div>
            <div className="flex items-center gap-1.5 font-semibold text-orange-300">
              <Flame className="h-4 w-4" />
              คอมโบ x{combo}
            </div>
            <div className="flex items-center gap-1.5 font-mono font-bold text-amber-300">
              <Coins className="h-4 w-4" />
              +{totalRunCoins} เหรียญ
            </div>
          </div>
        </div>

        {/* Fuse Countdown Bar */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs tabular-nums">
            <span className="font-semibold text-slate-200">
              ชนวนระเบิดลูกที่ {attemptedCount + 1} · {currentDeckMeta.titleTh}
            </span>
            <span
              className={`inline-flex items-center gap-1 font-mono font-bold ${
                fuseLeft <= 3 ? 'text-rose-400' : fuseLeft >= fuseMax * 0.45 ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              <Timer className="h-3.5 w-3.5" />
              {fuseLeft.toFixed(1)} วิ {fuseLeft >= fuseMax * 0.45 && !feedback ? '· ช่วงโบนัสกู้ไว +6 เหรียญ' : ''}
            </span>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-100 ${
                fuseLeft <= 3 ? 'bg-rose-500' : fuseLeft >= fuseMax * 0.45 ? 'bg-emerald-500' : 'bg-amber-400'
              }`}
              style={{ width: `${fusePct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Active Bomb Statement Card */}
      {currentBomb && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="grid grid-cols-1 items-stretch md:grid-cols-12">
            <div className="relative bg-slate-900 md:col-span-4">
              {!bannerImgFailed ? (
                <img
                  src={BOMB_DEFUSAL_IMAGE_SRC}
                  alt="เครื่องกู้ระเบิดความรู้"
                  referrerPolicy="no-referrer"
                  onError={() => setBannerImgFailed(true)}
                  className="h-40 w-full object-cover md:h-full"
                />
              ) : (
                <div className="flex h-40 w-full items-center justify-center bg-slate-800 text-amber-300 md:h-full">
                  <Zap className="h-10 w-10" />
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-transparent p-3 text-xs text-white">
                <div className="font-semibold text-amber-300">{currentBomb.subjectLabel}</div>
                <div className="text-[11px] text-slate-200">
                  กู้ครบทุก 5 ลูก รับแจ็กพอต +30 เหรียญ & ฟื้นโล่ +1
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between p-6 md:col-span-8">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  พิจารณาข้อความนี้ว่า “จริง (TRUE)” หรือ “เท็จ (FALSE)”
                </div>
                <h2 className="mt-2 text-xl font-bold leading-relaxed text-slate-900 sm:text-2xl">
                  “{currentBomb.statement}”
                </h2>
              </div>

              {!feedback ? (
                <div className="mt-6 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => handleAnswer(true)}
                    className="flex min-h-[64px] items-center justify-center gap-2 rounded-xl border-2 border-emerald-600 bg-emerald-600 px-4 py-3 text-base font-bold text-white transition-transform hover:bg-emerald-700 active:scale-[0.98]"
                  >
                    <Check className="h-5 w-5" />
                    จริง (TRUE)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAnswer(false)}
                    className="flex min-h-[64px] items-center justify-center gap-2 rounded-xl border-2 border-rose-600 bg-rose-600 px-4 py-3 text-base font-bold text-white transition-transform hover:bg-rose-700 active:scale-[0.98]"
                  >
                    <X className="h-5 w-5" />
                    เท็จ (FALSE)
                  </button>
                </div>
              ) : (
                <div className="mt-6 space-y-4 border-t border-slate-200 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      className={`text-base font-bold ${
                        feedback.outcome === 'defused' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {feedback.outcome === 'defused'
                        ? `กู้ระเบิดสำเร็จ! +${feedback.coinsDelta} เหรียญ${
                            feedback.speedBonus ? ' · กู้ไวสายฟ้า!' : ''
                          }${feedback.waveJackpot ? ' · แจ็กพอตผ่านเวฟ +30!' : ''}`
                        : feedback.outcome === 'timeout'
                        ? 'หมดเวลาชนวนระเบิด! เสียโล่ป้องกัน 1 ดวง'
                        : 'ตอบผิด! ระเบิดทำงาน เสียโล่ป้องกัน 1 ดวง'}
                    </div>
                  </div>
                  <p className="rounded-xl bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-700">
                    {feedback.explanation}
                  </p>
                  <button
                    type="button"
                    onClick={handleNextBomb}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800"
                  >
                    {shields <= 0 ? 'ดูสรุปเหรียญและผลคะแนน' : 'ลุยระเบิดลูกถัดไป (กด Enter)'}
                  </button>
                </div>
              )}

              {!feedback && (
                <div className="mt-3 text-center text-[11px] text-slate-400">
                  คีย์ลัด: กดปุ่ม 1 หรือ ← = จริง · กดปุ่ม 2 หรือ → = เท็จ
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
