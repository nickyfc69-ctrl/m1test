# Security Specification — SMART M.1 EXAM MASTER V3.0.2 (Firestore Rules TDD)

## 1. Data Invariants
1. **Permanent First-Admin Lock**: `/system_config/bootstrap` can only be created once by the verified deployment owner (`email == 'immb251@gmail.com'` AND `email_verified == true`), and can never be updated or deleted afterwards.
2. **Server-Enforced RBAC**: Trusted admin roles live exclusively in `/admins/{uid}`. Users can never self-assign `ADMIN` or `SUPER_ADMIN` in `/users/{uid}` or `/admins/{uid}`. Only a `SUPER_ADMIN` can promote/demote or suspend other admins.
3. **PII Isolation**: `/users/{uid}` is readable and writable only by `request.auth.uid == uid` or a verified active `ADMIN`/`SUPER_ADMIN`. No blanket authenticated reads or lists exist.
4. **Student Data Isolation**: `/student_states/{studentUid}` and `/student_states/{studentUid}/exam_history/{sessionId}` are strictly scoped to the student owner, an actively linked parent (`/parent_links/{parentUid}_{studentUid}.status == 'ACTIVE'`), or an active admin.
5. **Linked Parent Least-Privilege**: A linked parent may read child progress and update ONLY `['profile', 'studyPlan', 'updatedAt']` on `/student_states/{studentUid}` — never exam history or wrong answers. Revoking `/parent_links/{parentUid}_{studentUid}` synchronously cuts off access.
6. **Single-Use Atomic Parent Linking**: Redeeming `/parent_invites/{codeHash}` requires an `OPEN` unexpired invite and atomically enforces creating `/parent_links/{parentUid}_{studentUid}` (`existsAfter`) while locking the invite into terminal state `status == 'USED'`.
7. **Immutable Audit Trail**: `/audit_logs/{logId}` is append-only (`actorUid == request.auth.uid`) and readable only by admins; updates and deletes are permanently forbidden.

## 2. The "Dirty Dozen" Attack Payloads (All MUST Return PERMISSION_DENIED)
1. **Self-Admin Registration**: Non-owner creates `/users/{uid}` with `{ role: "ADMIN" }` or `{ role: "SUPER_ADMIN" }`.
2. **Direct Admin Privilege Escalation**: Student creates `/admins/{uid}` with `{ role: "SUPER_ADMIN" }`.
3. **Second Bootstrap Hijack**: Any user attempts to recreate or overwrite `/system_config/bootstrap` after lock.
4. **Unverified Admin Email Spoof**: Caller with matching email string but `email_verified: false` attempts bootstrap or admin read.
5. **Cross-Student IDOR Read/Write**: Student A reads or writes `/student_states/{studentBUid}` or `/student_states/{studentBUid}/exam_history/{sessionId}`.
6. **Unlinked Parent Read/Update**: Parent reads `/student_states/{studentBUid}` without an `ACTIVE` `/parent_links/{parentUid}_{studentBUid}` doc.
7. **Revoked Parent Post-Revocation Access**: Parent attempts read/goal-update after `/parent_links/{parentUid}_{studentUid}.status == 'REVOKED'`.
8. **Parent Over-Scoped Update**: Linked parent attempts to mutate `wrongBook` or `activeSessions` on `/student_states/{studentUid}`.
9. **Shadow Field / Ghost Key Injection**: Student updates `/users/{uid}` injecting `{ role: "ADMIN", ghostFlag: true }`.
10. **Invite Replay Attack**: Parent attempts to update a `USED` `/parent_invites/{codeHash}` back to `OPEN` or reuse it.
11. **Unscoped List Scraping**: Non-admin runs `list` on `/users`, `/audit_logs`, or unscoped `/parent_links`.
12. **Client Timestamp / ID Poisoning**: Caller submits a 200-char junk document ID or backdated `createdAt` instead of `request.time`.
