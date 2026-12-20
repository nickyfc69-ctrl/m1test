import { firebaseAuth } from './firebaseClient';
import type { IllustrationType } from '../types/exam';

/**
 * Practice-game question client (main bank, no-repeat cycles).
 * Bomb Defusal statements come from the server bank; the server remembers
 * which question ids each user has seen per deck and never repeats them
 * until the deck pool is exhausted (then it resets the cycle and flags it).
 */

export type BombDeckKey = 'all' | 'math' | 'science' | 'lang';

export interface BombStatement {
  id: string;
  subject: string;
  subjectLabel: string;
  statement: string;
  isTrue: boolean;
  explanationTh: string;
  illustration_type: IllustrationType;
  illustration_data: Record<string, unknown> | null;
}

export interface BombBatch {
  statements: BombStatement[];
  poolSize: number;
  seenInCycle: number;
  cycleReset: boolean;
}

export async function fetchBombStatements(
  deck: BombDeckKey,
  count: number,
  seenIds: string[]
): Promise<BombBatch> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new Error('โหมดกู้ระเบิดต้องเข้าสู่ระบบก่อน กรุณาเข้าสู่ระบบแล้วลองอีกครั้ง');
  }
  let idToken: string;
  try {
    idToken = await user.getIdToken();
  } catch {
    throw new Error('ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง');
  }
  let res: Response;
  try {
    res = await fetch('/api/game/bomb/statements', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SmartM1Client',
        Authorization: `Bearer ${idToken}`,
      },
      credentials: 'include',
      body: JSON.stringify({ deck, count, seenIds: seenIds.slice(0, 2000) }),
    });
  } catch {
    throw new Error('เชื่อมต่อเซิร์ฟเวอร์เกมไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
  }
  const data = (await res.json().catch(() => null)) as
    | (BombBatch & { ok: boolean; error?: string })
    | null;
  if (!res.ok || !data || data.ok === false || !Array.isArray(data.statements)) {
    if (res.status === 401 || res.status === 403) {
      throw new Error('เซสชันหมดอายุหรือบัญชีไม่มีสิทธิ์เล่น กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง');
    }
    if (res.status === 429) {
      throw new Error('เรียกคำถามถี่เกินไป กรุณารอสักครู่แล้วลองใหม่');
    }
    throw new Error(data?.error || 'โหลดคำถามจากคลังข้อสอบไม่สำเร็จ กรุณาลองใหม่');
  }
  return {
    statements: data.statements,
    poolSize: data.poolSize ?? 0,
    seenInCycle: data.seenInCycle ?? 0,
    cycleReset: Boolean(data.cycleReset),
  };
}
