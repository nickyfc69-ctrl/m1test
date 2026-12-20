# SMART M.1 — สถานะและงานถัดไป

อัปเดตเอกสาร: 2026-12-12 Asia/Bangkok (Release Candidate v3.1.0 — ปิดงาน WP-01 ถึง WP-06 แล้ว · สถานะ Release: RELEASE CANDIDATE / NOT ACCEPTED)

---

## 1. แก้โค้ดแล้ว (Code Completed — P1)

> **หมายเหตุการตรวจข้อผิดพลาด `"Model produced a malformed edit that the agent was unable to apply"` จากรอบก่อน:**
> - ไม่สามารถอ่าน raw action log ของช่วงก่อน conversation compaction ได้ จึงระบุตรงๆ ว่าไม่สามารถยืนยันเหตุการณ์ก่อน compaction จาก log ได้ทั้งหมด
> - จากประวัติที่ตรวจสอบได้หลัง compaction พบการแก้ไฟล์ไม่ผ่าน 2 จุดจาก line-context mismatch (`src/lib/reportMetrics.ts` และ chunk 0 ของ `src/lib/adaptiveEngine.ts`) ซึ่งได้แก้ทดแทนสำเร็จทันทีในรอบนั้น
> - ตรวจสอบโค้ดจริงครบทุกไฟล์ในขอบเขต P1 แล้ว ไม่พบโค้ดค้าง/ขาดหาย/แก้ไม่ครบ

### เอกสารที่นำเข้าไว้ที่ Root ของโปรเจกต์
- `SPEC.md`, `PROGRESS.md`, `WORKFLOW.md`, `PROMPTS.md` (อยู่ที่ root ระดับเดียวกับ `package.json` แล้ว)
- `MATH_GUIDED_LEARNING.md` (ยังไม่อยู่ใน workspace รอบนี้ — เก็บเป็น **Backlog เท่านั้น** ยังไม่เริ่มออกแบบหรือเขียนโค้ดโมดูลช่วยสอน)
- เพิ่ม `public/assets/aistudio/` ใน `.gitignore` เพื่อไม่ให้ไฟล์แนบชั่วคราวติดขึ้น GitHub และคงไฟล์เดิม `security_spec.md` กับ `firestore.rules` ไว้ตามเดิม ไม่ลดหรือขยายสิทธิ์ใดๆ

### โค้ด P1 ที่แก้ไขและเพิ่มความแข็งแรงแล้ว
1. **Race-safe `exam_history` Sync & Pagination (`src/lib/examHistorySync.ts`, `src/lib/firestoreAuthStore.ts`, `src/types/auth.ts`, `src/types/exam.ts`, `src/App.tsx`)**
   - แก้ปัญหา `allow update: if false` ที่ `student_states/{uid}/exam_history/{sessionId}` ไม่ให้ทำลายการซิงก์ทั้งชุด และรองรับกรณี **สองคำขอ/สองแท็บอ่านว่าเอกสารยังไม่มีพร้อมกัน**:
     - ใช้ `runSerializedForUser` เรียงคิวการบันทึกต่อ `uid` ในแท็บเดียวกัน
     - เปลี่ยนการเขียน `exam_history` เป็นแบบ per-document idempotent (`syncExamHistoryItemsIdempotent`): ตรวจ `getDoc` → `setDoc` → หากชน `permission-denied`/`already-exists` จากคำขอที่วิ่งคู่ขนาน ให้ re-check `getDoc().exists()` ถ้าพบว่าเอกสารมีอยู่แล้วจะถือว่าซิงก์สำเร็จโดยไม่ซ้ำและไม่ล้ม (ส่วนกรณีไม่มีสิทธิ์จริงที่ `exists === false` จะโยน error แจ้งเตือนตามจริง)
   - เปลี่ยนการโหลดประวัติทั้งฝั่งนักเรียน (`loadStudentStateFirestore`) และผู้ปกครอง (`getParentChildrenFirestore`) เป็น **Cursor Pagination (`startAfter`, 100 ชุด/หน้า สูงสุด 10 หน้า = 1,000 ชุด ไม่ต้องสร้าง composite index เพิ่ม)** พร้อม probe 1 เอกสารท้ายเพดานเพื่อระบุ `historyScope: { loadedCount, hasMore, maxLoadedCap }`
   - แสดงขอบเขตข้อมูลอย่างโปร่งใสใน Student Dashboard, Parent Dashboard, รายงาน `.txt` และ PDF เมื่อ `historyScope.hasMore === true`
   - เพิ่มแบนเนอร์ `cloudSyncError` + ปุ่มกดซิงก์ซ้ำ, auto-backfill ประวัติจากเซิร์ฟเวอร์ที่ยังไม่ขึ้น Firestore, กู้ผลเมื่อกดส่งซ้ำ (`409 ALREADY_SUBMITTED` → `GET /result`), และ `await flushStudentStateToCloud(nextDb)` หลังส่งตรวจ
2. **วันเวลา `Asia/Bangkok` และความตรงกันของตัวเลขทุกหน้า (`src/lib/dateUtils.ts`, `src/lib/reportMetrics.ts`, `src/lib/storageEngine.ts`, `src/lib/adaptiveEngine.ts`, `src/lib/studyPlanner.ts`, `src/lib/reminderEngine.ts`, `src/views/DashboardView.tsx`, `src/views/ParentDashboardView.tsx`, `src/lib/parentReportPdf.ts`, `src/views/LearningModulesView.tsx`)**
   - รวมสูตรวันเวลา `Asia/Bangkok` (นับถอยหลัง 90 วัน, แปลง พ.ศ.→ค.ศ., ขอบสัปดาห์จันทร์–อาทิตย์, ชื่อไฟล์ส่งออก)
   - รวมสูตรนับข้อที่ทำ (`isAttemptCounted` / `summarizeSessionAttempts` / `computeTimeframeReport`) ครอบคลุม MCQ + เติมคำ (`textAnswer`) + ไม่ทราบ (`isUnknown`), ไม่ทิ้งคำตอบแม้ metadata ข้อสอบยังโหลดไม่ครบ, กันชุดส่งว่าง 0 ข้อไม่ให้บวกยอดรายวัน/Streak, แสดง `-`/`ไม่มีข้อมูล` แทน `0%` เมื่อยังไม่มีข้อที่ตอบ, และระบุชัดเจนเมื่อตารางแสดงบางส่วน (5 / 12 / 8 ชุดล่าสุด)
3. **ความเสถียรฝั่ง Server Exam & สถานะการบันทึก (`server/secureExamRoutes.ts`, `src/lib/secureExamClient.ts`, `src/components/ExamRunner.tsx`)**
   - คง `choiceOrders` เมื่อ `POST /api/exam/sessions/restore` หลังเซิร์ฟเวอร์รีสตาร์ต เพื่อให้ตรวจคะแนนตัวเลือกที่สุ่มได้ถูกต้อง
   - ป้องกัน multi-tab stale-blank ทับคำตอบที่เซิร์ฟเวอร์บันทึกไว้แล้วตอน `POST /submit`, คืน `updatedAt` ตอนบันทึกคำตอบ และคืนรหัส `409 ALREADY_SUBMITTED` / `SESSION_ALREADY_COMPLETED`
   - แสดงสถานะ `'กำลังบันทึกคำตอบ...'` → `'บันทึกบนเซิร์ฟเวอร์แล้ว'` เฉพาะเมื่อเซิร์ฟเวอร์ตอบรับจริง พร้อมลำดับ `saveSeqRef` กันคำตอบเก่าทับสถานะของคำตอบใหม่
4. **ความแข็งแรงของสิทธิ์และรหัสเชิญ (`P1-AUTH`: `server/routes.ts`, `src/lib/firestoreAuthStore.ts`)**
   - ทำให้ `POST /api/parent/link` บน SQLite เป็น **Atomic Transaction (`BEGIN IMMEDIATE` + conditional `UPDATE ... WHERE used_at IS NULL AND expires_at > ?`)** ป้องกันสองผู้ปกครอง redeem รหัสเดียวพร้อมกัน และคืนสถานะลิงก์เดิมที่เคย `REVOKED` อย่างสะอาดโดยไม่สร้างแถวซ้ำ
   - ปรับ `linkParentWithCodeFirestore` ให้ตรวจซ้ำเมื่อ `batch.commit()` ชน `permission-denied` จากการ redeem พร้อมกัน แล้วคืนข้อความภาษาไทยชัดเจน
5. **แยกเป้าหมายรายวัน/สัปดาห์ + วันเริ่มมีผล + ยืนยันก่อน–หลัง (`P1-DATE`, `P1-CONFIRM`: `src/types/exam.ts`, `src/views/DashboardView.tsx`, `src/views/ParentDashboardView.tsx`, `src/views/AccountSecurityView.tsx`, `src/components/ConfirmDialog.tsx`)**
   - บันทึก `dailyGoalEffectiveFrom` / `weeklyGoalEffectiveFrom` (ตามวัน `Asia/Bangkok`) และ `goalHistory` (ไม่เขียนทับสถิติช่วงที่จบแล้ว) ทั้งฝั่งนักเรียนและผู้ปกครอง พร้อมแปลงวันสอบ พ.ศ.→ค.ศ. ใน `PUT /api/parent/children/:studentId/goals`
   - แสดงรายละเอียด **ก่อน → หลัง** ครบทั้งโรงเรียนเป้าหมาย/เป้าหมายรายวัน/วันสอบ และเพิ่ม `ConfirmDialog` ก่อนสร้างรหัสเชิญผู้ปกครอง พร้อมรองรับกด `Escape` หรือคลิกนอกกรอบเพื่อยกเลิกโดยไม่เปลี่ยนแปลงข้อมูล
6. **ข้อมูลเวอร์ชันระบบและคลังข้อสอบ (`P1-VERSION`: `vite.config.ts`, `src/lib/appVersion.ts`, `server/routes.ts`, `src/views/AccountSecurityView.tsx`, `src/views/QuestionBankView.tsx`)**
   - เพิ่ม `GET /api/system/version` อ่านยอดจริงจากคลัง SQLite (`total`, `activeCount`, `retiredCount`, `Published/Draft/Review/Approved/Rejected`, `bankVersion`) แสดงเวอร์ชันแอป เวลา build commit และสภาพแวดล้อม (`AI Studio / Render / Local`) ในหน้า Account & Security
   - แสดงยอด `Published / Draft / Retired` และจำนวนข้อที่ตรงตามตัวกรองปัจจุบัน (`ตรงตามตัวกรอง X ข้อ จากคลังทั้งหมด Y ข้อ`) ในหน้าคลังข้อสอบ

### โค้ด P2 ที่เพิ่มและแก้ไขแล้ว (`SPEC.md` หัวข้อ 3: วัดความเข้าใจจริง — สถานะ `PARTIAL` ดูรายการงานค้าง WP-02..WP-04)
1. **ระดับความยาก 6 ระดับแบบไม่ทำลายข้อมูลเดิม (`P2-LEVEL`: `src/types/exam.ts`, `server/secureQuestionStore.ts`, `src/components/ExamRunner.tsx`)**
   - เพิ่มระดับ 6 ขั้น (`VERY_EASY` → `EASY` → `MEDIUM` → `HARD` → `VERY_HARD` → `CHALLENGE`) แยกจากสายสนามสอบ (`pretest`/`general`/`gifted`) และ map จากระดับเดิม (`BASIC`/`NORMAL`/`ADVANCED`/`HARD`/`EXPERT`) โดยคง `difficulty` เดิมไว้ ไม่เปลี่ยนความหมายคะแนนเก่า
2. **ตัวตรวจคำตอบตามกฎแบบ Deterministic ไม่ใช้ `eval()` และไม่พึ่ง AI + Exam UI Widgets ครบ 9 รูปแบบ (`P2-ANSWER` / `WP-02`: `src/lib/ruleAnswerGrader.ts`, `src/components/StructuredQuestionWidget.tsx`, `src/components/ExamRunner.tsx`, `src/components/FiveColumnResultTable.tsx`, `src/lib/reportMetrics.ts`, `server/secureExamRoutes.ts`, `server/secureQuestionStore.ts`)**
   - สร้าง `gradeRuleBasedAnswer` รองรับ `numeric`, `fraction` (เศษส่วน/จำนวนคละ, เทียบเท่า `1/2 = 2/4 = 0.5`, บังคับ `requireReduced` และ `allowDecimal`), `numeric_unit` (แปลงหน่วยไทย/SI + บังคับหน่วย), `short_answer` (allowlist เข้ม + แปลงเลขไทย `๐-๙` ไม่ใช้ fuzzy ลวกๆ), `step_fill`, `matching`, `ordering`, `answer_reason` พร้อมตัวอย่างอ้างอิงผ่าน QC 9 รูปแบบ (`QC_VERIFIED_P2_RULE_SAMPLES`) และตัด `answerCheckRule`/`acceptedAnswers` ออกจาก payload ก่อนส่ง/เฉลย
   - **WP-02:** เพิ่ม `StructuredQuestionWidget.tsx` สำหรับ 4 รูปแบบ (`step_fill`, `matching`, `ordering`, `answer_reason`) รองรับปุ่ม/อินพุตมือถือ (`min-h-[44px]`/`48px`), กู้คำตอบหลัง Refresh, ล็อก `firstAttempt.structuredAnswer` ในโหมดฝึก, ส่งเฉพาะ metadata ปลอดเฉลย (`buildSanitizedStructuredPrompt` สลับลำดับ `matching`/`ordering` ไม่รั่วเฉลย), นับคำตอบและรายงานผล P3 ครบใน `reportMetrics.ts` / `FiveColumnResultTable.tsx`, และเก็บ/โหลด `answerCheckRule` ฝั่งเซิร์ฟเวอร์ใน `accepted_answers_json` แบบย้อนหลังเข้ากันได้โดยไม่เปลี่ยน Data Schema หรือข้อสอบจริง 636 ข้อ
3. **หลักฐานความเข้าใจจริง + ความมั่นใจ + คำใบ้ 3 ขั้น (`P2-EVIDENCE`: `src/lib/ruleAnswerGrader.ts`, `server/secureExamRoutes.ts`, `src/lib/secureExamClient.ts`, `src/App.tsx`, `src/components/ExamRunner.tsx`)**
   - เพิ่มตัวเลือกความมั่นใจ (`มั่นใจ` / `ไม่แน่ใจ` / `เดา` — ไม่หักคะแนนเมื่อตอบตามจริง), แยก `"ไม่ทราบคำตอบ"` จาก `"ยังไม่ตอบ"`, และคำใบ้ 3 ขั้นในโหมดฝึก (`แนวคิดหลัก` → `วิธีเริ่มต้น` → `ขั้นตอนเพิ่มเติม`) บันทึก `hintsUsedCount` + `hintEvents` (ซ่อนและตัดคำใบ้ออกจากโหมดสอบจริง)
   - แยกสถานะหลักฐาน (`independent_correct` / `assisted_correct` / `incorrect` / `unknown_self_reported` / `unanswered`), คงความซื่อสัตย์กับข้อมูลเก่าก่อน P2 โดยจัดเป็น `assistanceStatus: 'unknown'` (`legacy_untracked_correct`) ไม่สมมติว่าทำเองโดยไม่ใช้ตัวช่วย, และใช้ข้อความเป็นกลาง `"ต้องยืนยันความเข้าใจ"` (`needsVerification: true`) สำหรับคำตอบ `<=4s` แทนการกล่าวหาว่าโกง
4. **ล็อกคำตอบครั้งแรกในโหมดฝึก แยกการทำซ้ำ และระบบจัดการข้อสอบใหม่ไม่พอ (`P2-ATTEMPT` / `WP-03`: `server/secureQuestionStore.ts`, `server/secureExamRoutes.ts`, `src/lib/secureExamClient.ts`, `src/components/UnseenShortfallDialog.tsx`, `src/components/ExamRunner.tsx`, `src/App.tsx`)**
   - โหมดฝึกบันทึก snapshot `firstAttempt` แบบแก้ไขไม่ได้เมื่อเปิดเฉลยครั้งแรก และแยกการลองตอบซ้ำ (`isRetryAfterReveal`, `retryCount`) พร้อมแจ้งชัดเจนบนการ์ดเฉลย; โหมดสอบจริงล็อกการแก้ไขหลังส่ง (`409`)
   - **WP-03:** เพิ่ม `selectQuestionsWithShortfallAnalysis` และ `getStudentSeenQuestionIds` ตรวจข้อสอบใหม่ที่ยังไม่เคยทำภายใต้เกณฑ์ QC เดิม (`active = 1 AND qc_status != 'REJECTED'` ไม่ลดเกณฑ์ QC), ใช้กติกากระจาย 6 วิชา (รวมเศษหารไม่ลงตัว) + กระจายหัวข้อ, คืน `409 UNSEEN_SHORTFALL_CONFIRMATION_REQUIRED` เมื่อข้อใหม่ไม่พอหรือหมด (ห้ามแอบใช้ข้อซ้ำหรือลดจำนวนเงียบ), แสดง `UnseenShortfallDialog` แยกนโยบาย Standard Exam (แนะนำเฉพาะข้อใหม่ + ปรับเวลาตามสัดส่วน) vs Practice (เสนอทบทวนข้อเดิมชัดเจน), คง `session.unseenShortfall` ใน `integrity_json` แบบไม่เปลี่ยน DB Schema และแสดงแบนเนอร์โปร่งใสใน `ExamRunner.tsx`
5. **เวลาสอบอ้างอิงเซิร์ฟเวอร์ + กันนับเหตุการณ์ซ้ำ (`P2-TIME`: `server/secureExamRoutes.ts`, `src/components/ExamRunner.tsx`, `src/App.tsx`)**
   - บังคับ `deadlineAt` (`startedAt + timeLimitSec`) ฝั่งเซิร์ฟเวอร์บน `POST /api/exam/sessions/:id/answer` (`409 EXAM_DEADLINE_EXCEEDED`) เพื่อกันการรีเฟรชหรือแก้นาฬิกาเครื่องต่อเวลาสอบ
   - ใช้หน้าต่าง dedup ร่วมกัน 2.5 วินาทีระหว่าง `visibilitychange`, `blur`, และ `fullscreenchange` เพื่อไม่ให้ Alt+Tab ออกจากเต็มจอถูกนับซ้ำเป็น 2 ครั้ง
    - **แยกนโยบาย `P2-TIME` ตาม `SPEC.md:108-110` และแจ้งเกณฑ์คะแนนก่อนสอบ (`SPEC.md:119`):** โหมดสอบมาตรฐานใช้ `strictPolicy = 'log_only'` เป็นค่าเริ่มต้น (บันทึกเหตุการณ์สลับแท็บ/ออกจากเต็มจออย่างเป็นกลางโดยไม่ล็อกอัตโนมัติ รองรับมือถือ) และแยก `'supervised_strict'` (ล็อกเมื่อสลับหน้าจอครบ 3 ครั้ง / หยุดนิ่ง 5 นาที) เป็นตัวเลือกชัดเจนบนหน้าเข้าสอบก่อนเริ่ม
6. **การถอนข้อสอบที่ผิดพลาดและปรับคะแนนย้อนหลังแบบมี Audit Trail (`WP-04`: `server/questionWithdrawalService.ts`, `server/secureExamRoutes.ts`, `server/secureQuestionStore.ts`, `src/types/exam.ts`, `src/lib/secureExamClient.ts`, `src/lib/reportMetrics.ts`, `src/lib/masteryEngine.ts`, `src/components/AcademicQualityControlPanel.tsx`, `src/components/FiveColumnResultTable.tsx`, `src/views/ParentDashboardView.tsx`)**
   - จำกัดสิทธิ์เฉพาะ `ADMIN`/`SUPER_ADMIN` ฝั่งเซิร์ฟเวอร์, รองรับ Read-Only Preview ไม่รั่วเฉลย, บังคับเหตุผล+ยืนยัน, รันใน SQLite Transaction (`BEGIN IMMEDIATE ... COMMIT` / `ROLLBACK`) พร้อม Idempotency, คงคำตอบ/คะแนนเดิม (`originalGradeSnapshot` + `regradeHistory`), บันทึก Audit Trail ใน `audit_logs` โดยไม่เปลี่ยน DB Schema และเชื่อมผลคะแนนกับ Report, Parent Dashboard, Wrong Book และ P3 Mastery

### โค้ด P3 ที่เพิ่มและแก้ไขแล้ว (`SPEC.md` หัวข้อ 4: คะแนน แดชบอร์ด และวงจรเรียนรู้ — ปิดงาน WP-05 และ WP-06 แล้ว)
1. **เอนจินวัดผล 3 มิติ + Topic Mastery มี Hysteresis + Readiness โปร่งใส + Versioned Admin MasteryPolicyConfig (`P3-METRICS` / `WP-05`: `src/lib/masteryEngine.ts`, `src/lib/adaptiveEngine.ts`, `src/types/exam.ts`, `server/masteryPolicyService.ts`, `server/secureExamRoutes.ts`, `src/lib/secureExamClient.ts`, `src/components/MasteryPolicyConfigPanel.tsx`, `src/views/AdminCenterView.tsx`, `src/App.tsx`)**
   - แยก 3 มิติชัดเจน: (1) คะแนนทั้งชุด (`setScorePct`) แยกจากความแม่นยำเฉพาะข้อที่ตอบ (`answeredAccuracyPct`) + แสดงจำนวนข้อข้าม (`skippedCount`), (2) ความเข้าใจจริงแบบทำเอง (`verifiedIndependentPct` จาก `independent_correct` เท่านั้น — ข้อมูลเก่า `legacy_untracked_correct` และ `assisted_correct` ไม่มาเพิ่มตัวเลข), (3) ความคล่องตัว (`independentMcqAvgSec` แยกจาก `independentTextAvgSec` เฉพาะข้อที่ทำเองถูก)
   - กำหนดนโยบาย Topic Mastery แบบมีเวอร์ชัน (`P3_MASTERY_POLICY_VERSION = '2026-12-12-p3.1'`) พร้อม Hysteresis (ต้องผ่านขั้นต่ำ 3 ข้อไม่ซ้ำ + 2 รอบ + ภายใน 30 วัน ไม่เลื่อนขั้นจากรอบเดียว และไม่หล่นจากระดับยืนยันแล้วเมื่อพลาดครั้งเดียว) พร้อมคำชี้แจงว่าเป็นเกณฑ์วางแผนการฝึก
   - **WP-05:** เพิ่มแท็บ `Mastery Policy (P3)` ใน `AdminCenterView.tsx` (`MasteryPolicyConfigPanel.tsx`) ใช้ตัวตรวจและสูตรร่วมกับ `masteryEngine.ts` (ไม่สร้างสูตรซ้ำ), ตรวจความถูกต้องและลำดับเกณฑ์ (`Proficient <= Demote < Promote` และช่องว่าง Hysteresis `>= 5%`) ทั้ง Client และ Server, จำกัดสิทธิ์ `ADMIN`/`SUPER_ADMIN` ฝั่งเซิร์ฟเวอร์, รองรับ Read-Only Preview / ยืนยัน / ยกเลิก / คืนค่าเริ่มต้น, เก็บ Policy Version + ผู้แก้ไข + Timestamp + เหตุผล + ค่าก่อน/หลังแบบ append-only ใน `audit_logs` (ไม่เปลี่ยน DB Schema และไม่แก้คะแนนสอบย้อนหลังของนักเรียนโดยอัตโนมัติ) และซิงก์นโยบายใช้งานจริงตอนเริ่มแอปใน `App.tsx`
   - อัปเกรด `computeReadinessAssessment` ให้คืน `formulaVersion`, `evidenceSummary`, `missingTopics`, `limitations` และคืน `null` (ไม่ใช่ `0%`) เมื่อข้อมูลไม่พอ ไม่ทำนาย "% โอกาสสอบติด"
2. **วงจรเรียนรู้ไร้ปุ่มค้าง (`P3-LEARNING`: `src/views/DashboardView.tsx`, `src/views/LearningModulesView.tsx`, `src/App.tsx`)**
   - **Student Dashboard:** แสดงหลักฐาน 3 มิติ และการ์ด **"ก้าวถัดไปที่แนะนำ (Recommended Next Action)"** 1 จุดที่เชื่อมต่อเข้าชุดฝึก/ทบทวนจริง
   - **Weak Point:** แสดงหลักฐานทำเอง/คำใบ้/ไม่รู้ + ระดับความเข้าใจบทเรียน + ปุ่ม `"ฝึก"` และ `"ข้อใหม่"` ยืนยันความเข้าใจที่ใช้งานได้จริง
   - **Wrong Answer Book / Spaced Repetition:** แยกแท็บ `"ตอบผิด"` vs `"กดไม่รู้"` (`entryReason`), แยก `"ฉันเข้าใจแล้ว (รอยืนยัน)"` (มี `ConfirmDialog` ป้องกันการกดพลาดตาม `P1-CONFIRM`) ออกจาก `"ผ่านยืนยันแล้ว"` (`verifiedPassCount` ที่นับเฉพาะการทำเองถูกโดยไม่ใช้คำใบ้), และให้เด็กเลือกสาเหตุความผิดพลาด (`studentErrorCause`) แยกจากข้อสังเกตระบบ (`inferredErrorCause`)
3. **รายงานผู้ปกครองและ PDF ภาษาไทยให้ตรงกันทุกมิติ (`P3-LEARNING`: `src/views/ParentDashboardView.tsx`, `src/lib/parentReportPdf.ts`)**
   - เพิ่มสรุปหลักฐานทำเอง/คำใบ้/ไม่รู้/ข้าม, ภาพรวมระดับบทเรียน (ยืนยันแล้ว/กำลังปูพื้นฐาน/ยังไม่ทดสอบ), ถ้อยคำเป็นกลาง `"ตอบเร็ว ≤4 วิ (ต้องยืนยันความเข้าใจ)"`, และ **"คำแนะนำสำหรับผู้ปกครองช่วยเสริมที่บ้าน"** ที่เชิงสนับสนุนไม่กล่าวหา ตรงกันทั้งหน้าจอและไฟล์ PDF
4. **Smart Study Planner เชื่อม P3 Mastery Report (`P3-LEARNING` / `WP-06`: `src/lib/studyPlanner.ts`, `src/views/V30ModulesView.tsx`, `src/types/exam.ts`)**
   - เชื่อม `computeP3MasteryReport` และนโยบาย `MasteryPolicyConfig` เวอร์ชัน Active จาก WP-05 เข้ากับ `buildStudyPlanOverview` โดยไม่สร้างสูตร Mastery ซ้ำ พร้อมจัดลำดับหัวข้อจาก P3 Topic Mastery, Readiness, Confidence (`unsure`/`guess`), First Attempt Evidence และ Wrong Book
   - แยกชัดเจนระหว่าง **จุดอ่อนที่ควรแก้ก่อน (`weak_topic`)**, **หลักฐานยังไม่พอ — รอประเมิน (`insufficient_evidence`, ไม่จัดเป็นจุดอ่อน)** และ **ทบทวน/ยืนยันความเข้าใจ (`verify_consolidate`)**
   - คัดกรองข้อสอบที่ถูกถอน/ไม่ผ่านเกณฑ์จาก WP-04 ออกจากจุดอ่อน สมุดข้อผิด และชุดฝึกโดยสมบูรณ์, รองรับกรณีข้อสอบใหม่ไม่พอจาก WP-03 โดยไม่แอบผสมข้อซ้ำ (แสดงคำเตือน + ปุ่มเลือกทบทวนข้อเดิมชัดเจน), คำนวณจำนวนข้อ/เวลาโดยประมาณ/เหตุผล/Policy Version และเพิ่มโฟลว์ Read-Only Preview → ยืนยัน/ยกเลิก ที่คง `completedMilestones` และประวัติการเรียนเดิมครบถ้วนโดยไม่เปลี่ยน DB Schema

---

## 2. ทดสอบผ่านจริง (Verified & Passed — แยกขอบเขตชัดเจน)

> **สำคัญ:** ผลด้านล่าง **ไม่ใช่** หลักฐานว่า Live Firebase Auth หรือ Live Firestore Security Rules ผ่าน

| ชุดทดสอบ | คำสั่งที่รันจริง | ขอบเขตที่ทดสอบจริง | ผล |
|---|---|---|---|
| Pure Logic (Suite 1 & 2) | `npx tsx scripts/verify-p1.ts` | วันเวลา `Asia/Bangkok`, 90 วัน, พ.ศ.→ค.ศ., ความเท่ากัน Student = Readiness = Parent = PDF, metadata ยังไม่โหลด, ชุดว่าง 0 ข้อ, กรณีว่างเป็น `null` | **PASS** |
| Mocked Adapter Unit Test (Suite 3 — **NOT Live Firestore**) | `npx tsx scripts/verify-p1.ts` | จำลอง 2 แท็บอ่าน `exists() === false` พร้อมกัน + ชน `permission-denied` แล้ว re-check กู้คืนไม่ล้ม/ไม่ซ้ำ + sibling ยังสร้างได้, กรณี denied จริงต้อง throw, serialization queue, pagination 125 ชุด (2 หน้า) และ 1,005 ชุด (probe `hasMore=true`) | **PASS** |
| SQLite-Only Express Server (Suite 4 — **NOT Firebase Auth/Firestore**) | `npx tsx scripts/verify-p1.ts` | `createSecureExamRouter` บน `:memory:` SQLite (ไม่แตะ `data/auth.db`): 401 unauth, ไม่มี answer-key รั่ว, save+`updatedAt`, cross-user 403, จำลองรีสตาร์ต + restore `choiceOrders`, multi-tab stale-blank guard, duplicate submit `409` + `GET /result` recovery | **PASS** |
| SQLite-Only Express Auth & Version (Suite 5 — **NOT Firebase Auth/Firestore**) | `npx tsx scripts/verify-p1.ts` | `createApiRouter` บน `:memory:` SQLite: `/api/system/version` (636 ข้อจริง), กัน self-promote, กัน CSRF ไม่มี header (`403`), รหัสเชิญหมดอายุ (`400`), concurrent double-redeem 2 ผู้ปกครอง (`201`+`400` ผ่านได้แค่ 1), replay (`400`), unlinked IDOR (`403`), `dailyGoalEffectiveFrom` + `goalHistory` + แปลง พ.ศ.→ค.ศ., ถอนสิทธิ์ตัดการเข้าถึงทันที (`403`) | **PASS** |
| Static Rules Syntax/Lint (**NOT Live Emulator**) | `npx eslint firestore.rules` | ตรวจไวยากรณ์และ static lint ของ `firestore.rules` ด้วย `@firebase/eslint-plugin-security-rules` | **PASS** (0 errors) |
| TypeScript & Production Bundle | `npm run lint` (`tsc --noEmit`), `npm run build` (`vite build`) | ตรวจชนิดข้อมูลและ build ทั้งแอป | **PASS** |
| Local DB Read-Only Inspection | อ่าน `data/auth.db` (ไม่แก้ไข) | ตรวจจำนวนคลังข้อสอบ active = 636 ข้อ (วิชาละ 106 ข้อ) และยืนยันว่าไม่ได้ถูกแก้ไข | **VERIFIED** |
| P2 Pure Logic (Suites 1–3) | `npx tsx scripts/verify-p2.ts` | `P2-LEVEL` 6 ระดับ, `P2-ANSWER` ตัวตรวจตามกฎ 9 รูปแบบไม่ใช้ `eval()` + เลขไทย/เศษส่วน/หน่วย/allowlist, `P2-EVIDENCE` ข้อมูลเก่า=`unknown`, แยก independent/assisted/unknown/unanswered, `<=4s`=`needsVerification`, คำใบ้ 3 ขั้น | **PASS** |
| P2 SQLite-Only Express Server (Suite 4 — **NOT Live Firebase/Firestore**) | `npx tsx scripts/verify-p2.ts` | `:memory:` SQLite: โหมดฝึกแยก `firstAttempt` ถาวร + retry หลังเฉลย + คง `independent_correct` เมื่อทำเองไม่ใช้คำใบ้, โหมดสอบจริงตัดคำใบ้ + บังคับ `deadlineAt` (`409 EXAM_DEADLINE_EXCEEDED`) + ล็อกหลังส่ง (`409`) + ข้อความยืนยันแบบเป็นกลาง | **PASS** |
| P3 Pure Logic (Suites 1–3 — **NOT Live Firebase/Firestore**) | `npx tsx scripts/verify-p3.ts` | `P3-METRICS` แยก 3 มิติ (ทั้งชุด 60% vs ตอบแล้ว 75% vs ทำเอง 50%, MCQ 20s vs เติมคำ 45s, legacy ไม่ inflate), Topic Mastery + Hysteresis (ไม่เลื่อนจาก 1 รอบ, ไม่หล่นจากพลาดครั้งเดียว, ตกต่ำกว่าเกณฑ์ลดขั้นสะอาด), Readiness (`null` เมื่อไม่พอ + `missingTopics`/`limitations`), `P3-LEARNING` แยกผิด/ไม่รู้, สาเหตุนักเรียน/ระบบ, เข้าใจแล้ว≠ผ่านยืนยัน, Next Action + Parent Guidance ไร้ถ้อยคำกล่าวหา | **PASS** |
| WP-01 Version Consistency (Suites 1–3 — **Isolated / `:memory:` SQLite**) | `npx tsx scripts/verify-wp01-version.ts` | `package.json` (`3.1.0`) เป็น Single Source of Truth → `vite.config.ts` → `appVersion.ts` → UI/PDF/TXT/HTML + `/api/health` + `/api/system/version` (`appVersion=3.1.0`, `schemaVersion=3.0.5`, `bankVersion=v3.1.0-live-636q`), ตรวจ `dist/index.html` & `dist/assets/*.js` ไร้ V3.0.4/V3.0.5 ที่ไม่ตั้งใจ, รักษา Backward Compatibility (`SCHEMA_VERSION='3.0.5'`, Firebase IDs, Drive Folder Name) | **PASS** |
| WP-02 Structured Exam UI Widgets (Suites 1–2 — **Isolated / `:memory:` SQLite**) | `npx tsx scripts/verify-wp02-widgets.ts` | ตรวจ `step_fill`, `matching`, `ordering`, `answer_reason`: `buildSanitizedStructuredPrompt` ปลอดเฉลย (สลับลำดับ `matching`/`ordering`), SSR render ครบ 4 widget, Secure Exam save/refresh-recovery/clear/submit + server grading, Practice immutable `firstAttempt.structuredAnswer` + retry + hints, และ P3 `summarizeSessionAttempts` + `computeEvidenceBreakdown` (ไม่แตะ `data/auth.db` และข้อสอบจริง 636 ข้อ) | **PASS** |
| WP-03 Unseen Shortfall Integration (Suites 1–2 — **Isolated / `:memory:` SQLite**) | `npx tsx scripts/verify-wp03-shortfall.ts` | ตรวจกติกากระจาย 6 วิชาเมื่อหารไม่ลงตัว (`count=10` → `2,2,2,2,1,1`), กันข้อ `REJECTED` ไม่ให้ถูกดึงมาเติม shortfall, SSR render `UnseenShortfallDialog` (ไม่พอ/หมด), และ API ครบทั้ง 3 เคส: เพียงพอ (`201`), ไม่เพียงพอ (`409` → ยืนยัน `use_unseen_only` ปรับเวลาตามสัดส่วน + persistence ข้าม refresh/submit), ไม่มีข้อใหม่เลย (`409` → ปฏิเสธ `use_unseen_only`, ยืนยัน `include_review_repeats` พร้อมระบุชัด), และไม่กระทบ targeted `questionIds` / `verify-p1.ts` | **PASS** |
| WP-04 Question Withdrawal & Audited Regrading (Suites 1–11 — **Isolated / `:memory:` SQLite**) | `npx tsx scripts/verify-wp04-withdrawal.ts` | ตรวจสิทธิ์ 401/403 (STUDENT/PARENT ถูกบล็อก), Read-Only Preview (ไม่แก้ DB และไม่รั่วเฉลย), บังคับเหตุผล+ยืนยัน (400), ถอนข้อสอบ+ปรับคะแนนย้อนหลังแบบ student-protective (`award_credit` และ `exclude_from_total` พร้อมคุ้มครองไม่ให้คะแนนลด), คงคำตอบ/คะแนนเดิม (`originalGradeSnapshot` + `regradeHistory`), ซิงก์ `student_states.history_json` + ลบจาก `wrong_book_json`, ปรับคะแนนชุด `in_progress` ตอนส่ง, Audit Trail ครบทุกฟิลด์, Idempotency replay, Concurrent `Promise.all`, Transaction Rollback & Recovery เมื่อล้มเหลวกลางทาง, และความตรงกันของ `reportMetrics` + P3 Mastery (ไม่แตะ `data/auth.db` และข้อสอบจริง 636 ข้อ) | **PASS** |
| WP-05 Versioned Admin MasteryPolicyConfig (Suites 1–7 — **Isolated / `:memory:` SQLite**) | `npx tsx scripts/verify-wp05-mastery-policy.ts` | ตรวจ Default Policy compatibility, Valid/Invalid Policy (ช่วงค่า/จำนวนเต็ม/เหตุผล/ยืนยัน), Invalid Threshold Order & Hysteresis gap `<5%`, Unauthorized Access (401 unauth, 403 STUDENT/PARENT), Read-Only Preview/Cancel ไม่แก้ DB, Policy Versioning (`p3.1` → `p3.2` → `p3.3` reset) + Audit Trail เก็บค่าก่อน/หลังโดยไม่แก้คะแนนสอบย้อนหลัง, และ P3 Mastery Engine runtime integration (`verify-p3.ts` ผ่านครบ ไม่แตะ `data/auth.db`) | **PASS** |
| WP-06 Smart Study Planner Integration (Suites 1–8 — **In-Memory / SSR Smoke**) | `npx tsx scripts/verify-wp06-planner.ts` | ตรวจเชื่อม `computeP3MasteryReport` + Active Policy Version จาก WP-05 (`p3.9` เปลี่ยนการจัดกลุ่มทันที), แยก `weak_topic` ออกจาก `insufficient_evidence` เข้มงวด, คัดกรองข้อที่ถูกถอนจาก WP-04 (`excludedWithdrawnCount`, ไม่นับเป็นจุดอ่อน/ไม่ดึงลงสมุดข้อผิด/ชุดฝึก), แจ้ง WP-03 `unseenShortfall` ทั้งกรณีไม่พอและหมดโดยไม่ผสมข้อซ้ำเงียบ, Read-Only Preview/Confirm/Cancel คง `completedMilestones` และประวัติเดิมครบ, ความเข้ากันได้กับ `StudyPlanState` เดิม/ชุด 0 คำตอบ, และ SSR render `StudyPlanner90View` (ไม่แตะ `data/auth.db`) | **PASS** |

---

## 3. ยังไม่ได้ทดสอบ (Not Yet Tested — ห้ามถือว่าผ่าน)

เนื่องจากสภาพแวดล้อมนี้ไม่มีสิทธิ์/บัญชีทดสอบ Live Firebase และไม่มีเบราว์เซอร์/อุปกรณ์มือถือจริง รายการต่อไปนี้ **ยังไม่ได้ทดสอบจริง**:
1. **Live Firebase Auth + Live Firestore Rules** (การเข้าสู่ระบบจริง, การอ่าน/เขียน `student_states` + `exam_history` บนฐานข้อมูลจริง, และการปฏิเสธข้ามบัญชีบน Firestore จริง)
2. **การเชื่อมลิงก์และถอนสิทธิ์ผู้ปกครองบน Live Firestore** (สร้าง invite code → เชื่อมบัญชี → ตรวจสิทธิ์ → ถอนสิทธิ์ → ยืนยันว่าผู้ปกครองถูกบล็อกทันที)
3. **Browser E2E Flow บน Preview** (ทำข้อสอบ → รีเฟรชกลางคัน → ส่งตรวจ → ตรวจประวัติ → Dashboard นักเรียน → Parent Dashboard → PDF ตรงกัน)
4. **เคสเครือข่ายและหลายแท็บจริงบนเบราว์เซอร์** (ตัดเน็ตระหว่างตอบ/ส่ง, กดปุ่มซิงก์ซ้ำ, กดส่งซ้ำ, เปิด 2 แท็บทำพร้อมกัน)
5. **PDF ภาษาไทยบนหน้าจอมือถือจริง** (ความคมชัดฟอนต์ไทย, ไม่ล้นขอบ, ตัวเลขตรงหน้าจอ)
6. **ConfirmDialog ยกเลิกทุกปุ่ม (`P1-CONFIRM`)** บน UI จริง (กดยกเลิกแล้วข้อมูลต้องไม่เปลี่ยน)
7. **P2 & P3 Browser Preview UX จริง** (เลือก `log_only` vs `supervised_strict` และอ่านเกณฑ์คะแนนก่อนสอบ, ปุ่มความมั่นใจ, คำใบ้ 3 ขั้นในโหมดฝึก, การนับเหตุการณ์ Alt+Tab ไม่ซ้ำ, การแจ้งเตือนหมดเวลา `EXAM_DEADLINE_EXCEEDED`, ก้าวถัดไปบน Dashboard, ตัวกรองผิด/ไม่รู้ + เลือกสาเหตุ + `ConfirmDialog` "ฉันเข้าใจแล้ว" ในสมุดข้อผิด, และความตรงกันของบล็อกหลักฐาน P3 ระหว่าง Parent Dashboard กับ PDF บนมือถือ)

---

## 4. ข้อจำกัด / งานค้าง และสถานะแยกตามสภาพแวดล้อม

### การตัดสินใจนโยบาย `P2-TIME` (`SPEC.md:108-110`)
- **ดำเนินการแล้ว:** ตั้งโหมดสอบมาตรฐานเป็น `log_only` (บันทึกเหตุการณ์อย่างเป็นกลางโดยไม่ล็อกอัตโนมัติ) และแยก `supervised_strict` (ล็อก 3 ครั้ง / 5 นาที) เป็นตัวเลือกชัดเจนบนหน้าเข้าสอบก่อนเริ่ม

### สถานะแยกตามสภาพแวดล้อม (Release Candidate v3.1.0 — NOT ACCEPTED)
- **AI Studio Workspace:** ปิดงาน **WP-01 ถึง WP-06** ครบตามขอบเขต (`Version Consistency`, `Exam UI Widgets`, `Unseen Shortfall`, `Question Withdrawal & Audited Regrading`, `Versioned Admin MasteryPolicyConfig`, `Smart Study Planner Integration`), ผ่าน `tsc --noEmit`, `vite build`, `verify-wp06-planner.ts`, `verify-wp05-mastery-policy.ts`, `verify-p3.ts` (คง `data/auth.db` และข้อสอบจริง 636 ข้อเดิม ไม่เปลี่ยนแปลง Schema และยังไม่ commit/push/deploy)
- **GitHub (`imm2tech/m1test`, branch `main`):** Baseline Production Commit ที่เจ้าของยืนยันคือ `45023a8e8060b0bcd9bbde8e7e4283f576cf4bac` (ยังไม่ได้ push โค้ด WP-01..WP-06 จาก Workspace ขึ้น GitHub)
- **Render (Production, Auto-Deploy: OFF):** ผลตรวจภายนอกจากเจ้าของยืนยันว่า Production API รายงาน `appVersion: 3.1.0`, `commitSha: 45023a8...`, `Question Bank: 636 (APPROVED: 36, AUTO_VALIDATED: 40, REVIEW_REQUIRED: 560, PUBLISHED: 0)` แต่ UI บน Production ยังแสดง `V3.0.5` เนื่องจากยังไม่ได้รับชุดแก้ WP-01 — **สถานะ Release: RELEASE CANDIDATE / NOT ACCEPTED**

### ข้อจำกัดและความเสี่ยงด้าน Persistence สำหรับพิจารณาใน WP-08 / WP-10
- **การจัดเก็บ Mastery Policy Versions (WP-05) บน SQLite `audit_logs` และความเสี่ยงบน Render:** ปัจจุบันเวอร์ชันนโยบาย `MasteryPolicyConfig` และประวัติการแก้ไขถูกเก็บไว้ในตาราง SQLite `audit_logs` ภายในไฟล์ฐานข้อมูลเครื่อง (`data/auth.db`) เพื่อไม่ให้เปลี่ยน DB Schema — **ความเสี่ยง:** บน Render หากไม่ได้ต่อ Persistent Disk หรือไม่ได้ซิงก์ขึ้น Firestore/ฐานข้อมูลถาวร ไฟล์ SQLite อาจถูกรีเซ็ตกลับค่าเริ่มต้นเมื่อ container redeploy/restart (และไม่ซิงก์ข้าม instance) จึงบันทึกไว้เป็นรายการที่ต้องทบทวนและตัดสินใจสถาปัตยกรรมถาวรใน **WP-08 (Live Firebase/Firestore Verification)** และ **WP-10 (Production Release Acceptance)**

### ตาราง Release Backlog (WP-01 ถึง WP-10 — สถานะตามหลักฐานจริง)

| Work Package | ขอบเขตงาน | สถานะจริง | หลักฐาน / ข้อจำกัด |
|---|---|---|---|
| **WP-01** | Version Consistency & Release Governance (`package.json` Single Source of Truth, UI/HTML/PDF/API/Build scan) | **PASS** | ผ่าน `verify-wp01-version.ts` (3/3 suites), `tsc --noEmit`, `vite build`, `eslint firestore.rules`, `verify-p1/p2/p3.ts` (ยังคง `metadata.json.name` เดิมตามข้อจำกัดแพลตฟอร์ม AI Studio และอัปเดต `description` ให้ตรง V3.1.0) |
| **WP-02** | Exam UI widgets — `step_fill`, `matching`, `ordering`, `answer_reason` | **PASS** | เพิ่ม `StructuredQuestionWidget.tsx` + wire ใน `ExamRunner.tsx`, `FiveColumnResultTable.tsx`, `reportMetrics.ts`, `ruleAnswerGrader.ts`, `secureQuestionStore.ts`, `secureExamRoutes.ts` ผ่าน `verify-wp02-widgets.ts`, `verify-p2.ts`, `tsc --noEmit`, `vite build` (ข้อจำกัด: การทดสอบสัมผัส/หน้าจอบนอุปกรณ์มือถือจริงยังรอรวมตรวจใน WP-09 และคลังข้อสอบจริง 636 ข้อปัจจุบันยังเป็น MCQ ไม่ได้ถูกแก้ไข) |
| **WP-03** | `unseenShortfall` integration (`SPEC.md:98,100`) | **PASS** | เชื่อม `selectQuestionsWithShortfallAnalysis`, `getStudentSeenQuestionIds`, `POST /api/exam/sessions` (`409` confirmation gate + persistence โดยไม่เปลี่ยน DB Schema), `UnseenShortfallDialog.tsx`, `App.tsx` และแบนเนอร์โปร่งใสใน `ExamRunner.tsx` ผ่าน `verify-wp03-shortfall.ts`, `verify-p1.ts`, `tsc --noEmit`, `vite build` (ข้อจำกัด: การทดสอบกดยืนยัน/ยกเลิกบนเบราว์เซอร์จริงและกรณีข้ามอุปกรณ์ผ่าน Live Firestore รอรวมตรวจใน WP-09) |
| **WP-04** | Question withdrawal and audited regrading (`SPEC.md:102`) | **PASS** | เพิ่ม `server/questionWithdrawalService.ts` + Admin routes (`/withdraw-preview`, `/withdraw`, `/withdrawal-audits`) ใน `secureExamRoutes.ts`, เชื่อม `reportMetrics.ts`, `masteryEngine.ts`, `AcademicQualityControlPanel.tsx`, `FiveColumnResultTable.tsx`, `ParentDashboardView.tsx` ผ่าน `verify-wp04-withdrawal.ts` (11/11 suites), `verify-p3.ts`, `tsc --noEmit`, `vite build` โดยไม่เปลี่ยน DB Schema (ข้อจำกัด: การซิงก์ผลคะแนนที่ปรับแล้วกลับขึ้น Live Firestore และ UX Modal บนเบราว์เซอร์จริงรอรวมตรวจใน WP-09) |
| **WP-05** | Versioned Admin `MasteryPolicyConfig` (`SPEC.md:121`) | **PASS** | เพิ่ม `server/masteryPolicyService.ts` + routes (`/api/system/mastery-policy`, `/api/admin/mastery-policy`, `/preview`, `/reset`) ใน `secureExamRoutes.ts`, ตัวตรวจร่วม+runtime policy ใน `masteryEngine.ts`, UI `MasteryPolicyConfigPanel.tsx` ในแท็บ `Mastery Policy (P3)` ของ `AdminCenterView.tsx` และ hydrate ใน `App.tsx` ผ่าน `verify-wp05-mastery-policy.ts` (7/7 suites), `verify-p3.ts`, `tsc --noEmit`, `vite build` โดยไม่เปลี่ยน DB Schema (ข้อจำกัด: เก็บเวอร์ชันใน SQLite `audit_logs` มีความเสี่ยงข้อมูลหายเมื่อ redeploy บน Render หากไม่มี Persistent Disk/Firestore sync — บันทึกรอทบทวนใน WP-08/WP-10; และ UX มือถือจริงรอตรวจใน WP-09) |
| **WP-06** | `computeP3MasteryReport` integration with Study Planner (`SPEC.md:130`) | **PASS** | เชื่อม `computeP3MasteryReport` + Active WP-05 Policy, การแยก `weak_topic` vs `insufficient_evidence`, การคัดกรองข้อที่ถูกถอน (WP-04), การแจ้ง `unseenShortfall` (WP-03) และ Read-Only Preview/Confirm/Cancel ใน `studyPlanner.ts`, `V30ModulesView.tsx`, `exam.ts` ผ่าน `verify-wp06-planner.ts` (8/8 suites), `verify-p3.ts`, `verify-wp05-mastery-policy.ts`, `tsc --noEmit`, `vite build` โดยไม่เปลี่ยน DB Schema (ข้อจำกัด: การกดใช้งานจริง/Responsive มือถือของ Modal Preview รอรวมตรวจใน WP-09) |
| **WP-07** | Question Bank QC and publication eligibility audit (636 ข้อ: APPROVED 36 / AUTO_VALIDATED 40 / REVIEW_REQUIRED 560 / PUBLISHED 0) | **NOT VERIFIED** | Production รายงาน `PUBLISHED: 0`, `REVIEW_REQUIRED: 560` — รอกำหนดเกณฑ์/ตรวจ QC และห้ามอนุมัติเหมารวม |
| **WP-08** | Live Firebase Auth and Security Rules verification | **NOT VERIFIED** | ผ่านเฉพาะ `eslint firestore.rules` (static) — ยังไม่ได้ทดสอบ Live Auth, Live Rules, Authorized Domains, cross-account/revoke และแผนจัดเก็บถาวรของ Mastery Policy บน Firebase จริง |
| **WP-09** | Automated Regression and Live QA-01 to QA-05 | **PARTIAL** | ชุดทดสอบอัตโนมัติ (P1/P2/P3/WP-01..WP-06) ผ่านครบ แต่ Live QA-01 ถึง QA-05 บนเบราว์เซอร์จริง/มือถือจริง/Live Firebase ยังเป็น **NOT VERIFIED** |
| **WP-10** | Production Release Acceptance | **NOT VERIFIED** | สถานะปัจจุบันคือ **RELEASE CANDIDATE / NOT ACCEPTED** — ห้ามประกาศผ่านการตรวจรับจนกว่า WP-07..WP-09 และความเสี่ยง SQLite persistence บน Render จะได้รับการพิจารณา/ยืนยันครบ |

### งานค้างนอกขอบเขต Release V3.1.0 (Backlog — ยังไม่เริ่ม)
- **Backlog โมดูลช่วยสอนคณิตศาสตร์:** `MATH_GUIDED_LEARNING.md` (ยังไม่ได้เริ่ม และยังไม่นำเข้าในรอบนี้)

---

## 5. ขั้นตอนทดสอบ Live QA สำหรับเจ้าของ (Preview — ใช้บัญชีทดสอบเท่านั้น)

> **ข้อบังคับ:** ใช้บัญชีทดสอบแยก (`test_student_a`, `test_student_b`, `test_parent_a`) เท่านั้น **ห้ามใช้บัญชีเด็กจริง** และเปิด DevTools (Network + Console) ไว้ระหว่างทดสอบ

### เคส QA-1: เส้นทางหลัก ทำข้อสอบ → รีเฟรช → ส่ง → นักเรียน = ผู้ปกครอง = PDF
1. เข้า AI Studio Preview ด้วย `test_student_a` → เริ่มจำลองสอบ 5 ข้อ
2. ตอบข้อ 1–2 → **สังเกตป้ายสถานะบันทึก:** ต้องขึ้น `"กำลังบันทึกคำตอบ..."` ก่อน แล้วเปลี่ยนเป็น `"บันทึกบนเซิร์ฟเวอร์แล้ว"` หลัง `POST /answer` ตอบ `200`
3. กด Refresh (`F5`) → กลับเข้าชุดข้อสอบที่ทำค้างไว้ → **ผลที่คาดหวัง:** คำตอบข้อ 1–2 ยังอยู่ครบ ลำดับตัวเลือกไม่เพี้ยน
4. ทำข้อ 3–5 แล้วกดส่งข้อสอบ → **ผลที่คาดหวัง:** ได้คะแนนทันที ไม่มี error ใน Console, `POST /submit` = `200`, แบนเนอร์ซิงก์คลาวด์ไม่แดง
5. เปิดหน้า **ประวัติการสอบ** และ **Dashboard นักเรียน** จดตัวเลข (จำนวนชุด, จำนวนข้อ, ความแม่นยำ %, เวลาเฉลี่ย) แล้วกด Refresh ซ้ำ → **ผลที่คาดหวัง:** ประวัติและตัวเลขยังอยู่ครบตรงเดิม
6. ล็อกอิน `test_parent_a` (ที่เชื่อมกับ `test_student_a` ด้วย invite code) → เปิด **Parent Dashboard** → **ผลที่คาดหวัง:** จำนวนชุด, จำนวนข้อ, ความแม่นยำ และตารางประวัติล่าสุด **ตรงกับ Dashboard นักเรียนทุกตัวเลข**
7. กดดาวน์โหลด **PDF** และเปิดดูบนมือถือ → **ผลที่คาดหวัง:** ฟอนต์ไทยคมชัดไม่เป็นสี่เหลี่ยม/ไม่ตัดคำจนอ่านไม่ได้, หัวข้อ/ตัวเลข/วันที่ (`Asia/Bangkok`) ตรงกับหน้าจอ Parent Dashboard
- **หลักฐานที่ต้องเก็บ:** ภาพหน้าจอ Student Dashboard, Parent Dashboard, ไฟล์ PDF ที่ดาวน์โหลด (และภาพเปิดบนมือถือ), Network log ของ `POST /answer` และ `POST /submit`

### เคส QA-2: เน็ตหลุด → ซิงก์ซ้ำ → ส่งซ้ำ → 2 แท็บพร้อมกัน
1. **เน็ตหลุดระหว่างตอบ:** เปิด DevTools → Network → Offline → คลิกเลือกคำตอบ → **ผลที่คาดหวัง:** ป้ายต้องขึ้นสีแดง `"บันทึกคำตอบไม่สำเร็จ..."` (ห้ามขึ้นสีเขียวว่าบันทึกแล้ว)
2. **เน็ตหลุดตอนส่ง / ซิงก์คลาวด์ไม่ผ่าน:** เปิด Online → กดส่งข้อสอบ (หรือจำลองตัดเน็ตจังหวะซิงก์คลาวด์) → หากขึ้นแบนเนอร์สีแดง `cloudSyncError` ให้กดปุ่ม **ซิงก์ซ้ำ** → **ผลที่คาดหวัง:** แบนเนอร์หายไปและข้อมูลขึ้น Parent Dashboard ครบไม่ซ้ำชุด
3. **กดส่งซ้ำ:** ยิงส่งชุดเดิมซ้ำ (หรือเปิด 2 แท็บของชุดเดียวกันแล้วกดส่งจากแท็บ 1 จากนั้นกดส่งจากแท็บ 2) → **ผลที่คาดหวัง:** แท็บ 2 ได้รับ `409 ALREADY_SUBMITTED` แล้วกู้ผลตรวจเดิมมาแสดงโดยไม่ค้างและไม่สร้างประวัติซ้ำ 2 ชุดใน Firestore
4. **2 แท็บทำพร้อมกัน:** แท็บ 1 ตอบข้อ 1–3, แท็บ 2 ที่ยังว่างกดส่ง → **ผลที่คาดหวัง:** คำตอบข้อ 1–3 ที่เซิร์ฟเวอร์บันทึกไว้ไม่ถูกแท็บ 2 ส่งค่าว่างมาลบทับ
- **หลักฐานที่ต้องเก็บ:** ภาพหน้าจอป้ายสถานะสีแดงตอน Offline, Network log `409` + ผลหลังกู้คืน, ภาพหน้าประวัติยืนยันว่าไม่เกิดรายการซ้ำ

### เคส QA-3: ความปลอดภัยข้ามบัญชี & ถอนสิทธิ์ผู้ปกครอง (Live Firestore Rules)
1. **ข้ามบัญชีนักเรียน:** ล็อกอิน `test_student_b` → ลองเรียกผลสอบหรือเส้นทาง API ของ `test_student_a` → **ผลที่คาดหวัง:** ถูกปฏิเสธ (`403` / `permission-denied`) และไม่เห็นข้อมูลของ `test_student_a`
2. **ถอนสิทธิ์ผู้ปกครอง:** จากบัญชี `test_student_a` (หรือ `test_parent_a`) กด **ยกเลิกการเชื่อมโยง** → ล็อกอิน/รีเฟรช `test_parent_a` → **ผลที่คาดหวัง:** รายชื่อและข้อมูล/ประวัติของ `test_student_a` หายจาก Parent Dashboard ทันที และการลองอ่าน `student_states` หรือ `exam_history` ถูก Firestore Rules ปฏิเสธ (`permission-denied`)
- **หลักฐานที่ต้องเก็บ:** ภาพหน้าจอ Parent Dashboard หลังถอนสิทธิ์ และ Console/Network log ยืนยันการปฏิเสธสิทธิ์

### เคส QA-4: ยกเลิกหน้าต่างยืนยัน (`P1-CONFIRM`)
1. ทดสอบกดปุ่มที่มีหน้าต่างยืนยัน (ส่งข้อสอบ, ปรับเป้าหมาย/วันสอบ, ลบ/ยกเลิกลิงก์ผู้ปกครอง, ส่งเท่าที่ทำ, รีเซ็ต/ลบรายการ) แล้วกด **ยกเลิก (Cancel)** ทุกครั้ง
2. **ผลที่คาดหวัง:** หน้าต่างปิดลง และข้อมูลเดิม/เป้าหมายเดิม/สถานะลิงก์เดิม **ต้องไม่เปลี่ยนแปลง** (ตรวจหลัง Refresh ด้วย)
- **หลักฐานที่ต้องเก็บ:** รายการปุ่มที่ทดสอบและยืนยันว่าค่าก่อน-หลังกดยกเลิกตรงกัน

### เคส QA-5: ตรวจ P2-TIME Policy & วงจรเรียนรู้ P3 บน Preview
1. **ก่อนเริ่มสอบจับเวลา:** เปิดโหมดจำลองสอบ → ตรวจว่าเห็นเกณฑ์คะแนน (ทั้งชุด/เฉพาะข้อที่ตอบ/ทำเอง) และตัวเลือก `"โหมดมาตรฐาน — บันทึกเหตุการณ์ (แนะนำ)"` vs `"โหมดคุมสอบเข้มงวด"` → ลองสลับแท็บในโหมดมาตรฐานต้องบันทึกเหตุการณ์อย่างเดียวโดยไม่ล็อกข้อสอบ
2. **โหมดฝึก + สมุดข้อผิด (`P3-LEARNING`):** ลองกด `"ไม่ทราบคำตอบ"` 1 ข้อ และตอบผิด 1 ข้อ → เปิดสมุดข้อผิด → ตรวจว่าแยกแท็บ `"ตอบผิด"` vs `"กดไม่รู้"` ชัดเจน, ลองเลือกสาเหตุความผิดพลาดของนักเรียนแล้วรีเฟรชต้องยังอยู่, ลองกด `"ฉันเข้าใจแล้ว"` แล้วกด **ยกเลิก** ใน `ConfirmDialog` ต้องไม่เปลี่ยนสถานะ และเมื่อกดยืนยันต้องขึ้นสถานะ `"รอยืนยัน"` (ไม่ใช่ `"ผ่านยืนยันแล้ว"`)
3. **Dashboard นักเรียน → ผู้ปกครอง → PDF (`P3-METRICS`):** ตรวจว่าปุ่ม **"ก้าวถัดไปที่แนะนำ"** พาไปฝึก/ทบทวนได้จริง, และตัวเลขทำเอง/คำใบ้/ไม่รู้/ข้าม รวมถึงคำแนะนำสำหรับผู้ปกครองใน Parent Dashboard ตรงกับไฟล์ PDF บนมือถือ
- **หลักฐานที่ต้องเก็บ:** ภาพหน้าจอก่อนเริ่มสอบ, สมุดข้อผิด (แยกผิด/ไม่รู้ + สาเหตุ), Dashboard นักเรียน, และ PDF เปรียบเทียบกับ Parent Dashboard

---

## แผนที่ไฟล์สำหรับเริ่มค้น

| งาน | จุดเริ่มอ่าน |
|---|---|
| คำสั่ง/run/deploy | `package.json`, `server.ts`, `vite.config.ts` |
| การสอบ/ตรวจคะแนน | `server/secureExamRoutes.ts`, `server/secureQuestionStore.ts`, `src/lib/secureExamClient.ts`, `src/components/ExamRunner.tsx` |
| persistence/สิทธิ์/sync/pagination | `src/lib/examHistorySync.ts`, `src/lib/firestoreAuthStore.ts`, `src/lib/storageEngine.ts`, `server/db.ts`, `firestore.rules`, `security_spec.md` |
| รายงานเด็ก/ผู้ปกครอง & P3 Mastery | `src/lib/dateUtils.ts`, `src/lib/reportMetrics.ts`, `src/lib/masteryEngine.ts`, `src/views/DashboardView.tsx`, `src/views/ParentDashboardView.tsx`, `src/lib/parentReportPdf.ts` |
| ระดับ/แผน/สมุดข้อผิด | `src/lib/adaptiveEngine.ts`, `src/lib/studyPlanner.ts`, `src/views/LearningModulesView.tsx`, `src/types/exam.ts` |
| คลัง/QC/นำเข้า | `server/questionBank/`, `server/academicQcValidator.ts`, `server/questionImportExtractor.ts`, `src/components/QuestionImportModal.tsx` |
| ยืนยัน/แจ้งเตือน | `src/components/ConfirmDialog.tsx`, `src/lib/reminderEngine.ts` |
| ชุดทดสอบแยกขอบเขต P1 / P2 / P3 | `scripts/verify-p1.ts`, `scripts/verify-p2.ts`, `scripts/verify-p3.ts` |
| ตัวตรวจคำตอบตามกฎ P2 | `src/lib/ruleAnswerGrader.ts` |
| Backlog โมดูลช่วยสอนคณิต | `MATH_GUIDED_LEARNING.md` (ยังไม่เริ่ม) |

## รูปแบบบันทึกรอบถัดไป

- Requirement IDs:
- Branch / commit (ที่ตรวจจริง):
- ไฟล์และ symbols ที่แก้:
- สาเหตุพร้อมหลักฐาน:
- Test command หรือ scenario / ผล / evidence path:
- Migration/rollback:
- Blocker หรือสิ่งที่ยังไม่ได้ทดสอบ:
- สถานะ AI Studio / GitHub / Render แยกกัน:
- Next action:

ห้ามใส่ secret/token/ข้อมูลเด็กในบันทึก เก็บสถานะล่าสุดให้สั้นและย้ายประวัติเก่าไป archive เมื่อต้องการ
