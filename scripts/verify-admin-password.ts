/**
 * Verification Suite: Admin Password Management (Create User + Password, Edit/Reset Password, RBAC & Session Revocation)
 * Runs strictly against an in-memory SQLite database (:memory:) — NEVER touches data/auth.db.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import express from 'express';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getAuthDatabase } from '../server/db.ts';
import { createApiRouter, SESSION_COOKIE_NAME } from '../server/routes.ts';
import { hashPassword, sha256Hex } from '../server/authCrypto.ts';
import { generateStrongPassword } from '../src/lib/firestoreAuthStore.ts';
import {
  AdminUserPasswordActionModal,
  CreateUserWithPasswordModal,
  ManageMyPasswordModal,
  SelfPasswordPanel,
} from '../src/components/AdminPasswordModals.tsx';

function seedUser(
  db: ReturnType<typeof getAuthDatabase>,
  opts: {
    id: string;
    username: string;
    email: string;
    displayName: string;
    role: 'STUDENT' | 'PARENT' | 'ADMIN' | 'SUPER_ADMIN';
    password: string;
    authProvider?: string;
  }
) {
  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(opts.password);
  db.prepare(
    `INSERT INTO users (
      id, username, email, display_name, role, status, auth_provider,
      password_hash, password_salt, recovery_key_hash, email_verified,
      parental_consent_accepted, parental_consent_at, created_at, updated_at, last_login_at
    ) VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)`
  ).run(
    opts.id,
    opts.username,
    opts.email,
    opts.displayName,
    opts.role,
    opts.authProvider ?? 'password',
    hash,
    salt,
    sha256Hex(`REC-${opts.id}`),
    now,
    now,
    now,
    now
  );
}

async function apiJson(
  baseUrl: string,
  method: string,
  path: string,
  opts: { body?: unknown; token?: string; cookie?: string; omitCsrfHeader?: boolean } = {}
): Promise<{ status: number; data: Record<string, any>; setCookie?: string }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (!opts.omitCsrfHeader && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
    headers['X-Requested-With'] = 'SmartM1Client';
  }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.cookie) headers.Cookie = opts.cookie;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return {
    status: res.status,
    data,
    setCookie: res.headers.get('set-cookie') ?? undefined,
  };
}

async function login(baseUrl: string, identifier: string, password: string) {
  const res = await apiJson(baseUrl, 'POST', '/api/auth/login', {
    body: { identifier, password, rememberMe: false },
  });
  return res;
}

async function run() {
  let passed = 0;
  const check = (label: string, fn: () => void | Promise<void>) =>
    Promise.resolve()
      .then(fn)
      .then(() => {
        passed += 1;
        console.log(`  [PASS] ${label}`);
      });

  console.log('=== Admin Password Management Verification ===');

  const db = getAuthDatabase(':memory:');
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', createApiRouter(db));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    seedUser(db, {
      id: 'usr_super_1',
      username: 'superadmin1',
      email: 'super1@example.com',
      displayName: 'Super Admin One',
      role: 'SUPER_ADMIN',
      password: 'SuperInit#2026',
    });
    seedUser(db, {
      id: 'usr_admin_1',
      username: 'admin1',
      email: 'admin1@example.com',
      displayName: 'Admin One',
      role: 'ADMIN',
      password: 'AdminInit#2026',
    });
    seedUser(db, {
      id: 'usr_admin_2',
      username: 'admin2',
      email: 'admin2@example.com',
      displayName: 'Admin Two',
      role: 'ADMIN',
      password: 'AdminTwo#2026',
    });
    seedUser(db, {
      id: 'usr_student_1',
      username: 'student1',
      email: 'student1@example.com',
      displayName: 'Student One',
      role: 'STUDENT',
      password: 'StudentOld#2026',
    });

    const superLogin = await login(baseUrl, 'superadmin1', 'SuperInit#2026');
    assert.equal(superLogin.status, 200);
    const superToken = String(superLogin.data.sessionToken);

    const adminLogin = await login(baseUrl, 'admin1', 'AdminInit#2026');
    assert.equal(adminLogin.status, 200);
    const adminToken = String(adminLogin.data.sessionToken);

    const studentLogin = await login(baseUrl, 'student1', 'StudentOld#2026');
    assert.equal(studentLogin.status, 200);
    const studentToken = String(studentLogin.data.sessionToken);

    // 1. Unauthenticated and non-admin requests blocked
    await check('Unauthenticated & STUDENT blocked on POST /api/admin/users and PATCH password', async () => {
      const r1 = await apiJson(baseUrl, 'POST', '/api/admin/users', {
        body: { username: 'x1', email: 'x1@example.com', displayName: 'X1', password: 'Password#123', role: 'STUDENT' },
      });
      assert.equal(r1.status, 401);

      const r2 = await apiJson(baseUrl, 'POST', '/api/admin/users', {
        token: studentToken,
        body: { username: 'x1', email: 'x1@example.com', displayName: 'X1', password: 'Password#123', role: 'STUDENT' },
      });
      assert.equal(r2.status, 403);

      const r3 = await apiJson(baseUrl, 'PATCH', '/api/admin/users/usr_student_1/password', {
        body: { newPassword: 'NewPass#2026' },
      });
      assert.equal(r3.status, 401);

      const r4 = await apiJson(baseUrl, 'PATCH', '/api/admin/users/usr_student_1/password', {
        token: studentToken,
        body: { newPassword: 'NewPass#2026' },
      });
      assert.equal(r4.status, 403);
    });

    // 2. ADMIN creates STUDENT with chosen password -> student can log in + student_states initialized
    await check('ADMIN creates STUDENT with password, student logs in & state row created', async () => {
      const secretPass = 'StuCreated#9911';
      const created = await apiJson(baseUrl, 'POST', '/api/admin/users', {
        token: adminToken,
        body: {
          username: 'newstudent_a',
          email: 'newstudent_a@example.com',
          displayName: 'น้องเอ ทดสอบ',
          password: secretPass,
          role: 'STUDENT',
        },
      });
      assert.equal(created.status, 201);
      assert.equal(created.data.user.role, 'STUDENT');
      assert.equal(created.data.user.status, 'ACTIVE');
      assert.equal(created.data.user.password_hash, undefined);
      assert.equal(JSON.stringify(created.data).includes(secretPass), false);

      const stRow = db
        .prepare('SELECT owner_user_id FROM student_states WHERE owner_user_id = ?')
        .get(created.data.user.id);
      assert(stRow, 'student_states row should be initialized for newly created STUDENT');

      const loginRes = await login(baseUrl, 'newstudent_a@example.com', secretPass);
      assert.equal(loginRes.status, 200);
      assert.equal(loginRes.data.user.username, 'newstudent_a');
    });

    // 3. RBAC: ADMIN cannot create ADMIN; SUPER_ADMIN can create ADMIN
    await check('RBAC: ADMIN blocked from creating ADMIN (403 + audit); SUPER_ADMIN succeeds (201)', async () => {
      const denied = await apiJson(baseUrl, 'POST', '/api/admin/users', {
        token: adminToken,
        body: {
          username: 'unauth_adm',
          email: 'unauth_adm@example.com',
          displayName: 'Unauth Admin',
          password: 'AdmPass#2026',
          role: 'ADMIN',
        },
      });
      assert.equal(denied.status, 403);

      const deniedAudit = db
        .prepare("SELECT * FROM audit_logs WHERE event_type = 'ADMIN_CREATE_USER_DENIED' AND status = 'BLOCKED'")
        .get();
      assert(deniedAudit, 'Expected ADMIN_CREATE_USER_DENIED audit log');

      const allowed = await apiJson(baseUrl, 'POST', '/api/admin/users', {
        token: superToken,
        body: {
          username: 'newadmin_b',
          email: 'newadmin_b@example.com',
          displayName: 'Admin B',
          password: 'AdmCreated#2026',
          role: 'ADMIN',
        },
      });
      assert.equal(allowed.status, 201);
      assert.equal(allowed.data.user.role, 'ADMIN');

      const admLogin = await login(baseUrl, 'newadmin_b', 'AdmCreated#2026');
      assert.equal(admLogin.status, 200);
    });

    // 4. Input validation: weak password (400), duplicate email/username (409), invalid role (400)
    await check('Input validation rejects weak passwords (400), duplicates (409), SUPER_ADMIN role (400)', async () => {
      const weak = await apiJson(baseUrl, 'POST', '/api/admin/users', {
        token: superToken,
        body: {
          username: 'weak_u',
          email: 'weak_u@example.com',
          displayName: 'Weak User',
          password: '123',
          role: 'STUDENT',
        },
      });
      assert.equal(weak.status, 400);

      const dup = await apiJson(baseUrl, 'POST', '/api/admin/users', {
        token: superToken,
        body: {
          username: 'student1',
          email: 'other@example.com',
          displayName: 'Dup User',
          password: 'ValidPass#2026',
          role: 'STUDENT',
        },
      });
      assert.equal(dup.status, 409);

      const badRole = await apiJson(baseUrl, 'POST', '/api/admin/users', {
        token: superToken,
        body: {
          username: 'super_clone',
          email: 'super_clone@example.com',
          displayName: 'Super Clone',
          password: 'ValidPass#2026',
          role: 'SUPER_ADMIN',
        },
      });
      assert.equal(badRole.status, 400);
    });

    // 5. ADMIN edits STUDENT password -> revokes prior session, old password fails, new password works, zero password in logs
    await check('ADMIN edits STUDENT password: revokes prior session, rotates credentials, clean audit logs', async () => {
      const beforeMe = await apiJson(baseUrl, 'GET', '/api/auth/me', { token: studentToken });
      assert.equal(beforeMe.status, 200);

      const nextSecret = 'StudentNew#7788';
      const patch = await apiJson(baseUrl, 'PATCH', '/api/admin/users/usr_student_1/password', {
        token: adminToken,
        body: { newPassword: nextSecret },
      });
      assert.equal(patch.status, 200);
      assert.equal(patch.data.ok, true);
      assert.equal(JSON.stringify(patch.data).includes(nextSecret), false);

      // Previous student session must be immediately revoked
      const afterMe = await apiJson(baseUrl, 'GET', '/api/auth/me', { token: studentToken });
      assert.equal(afterMe.status, 401);

      // Old password rejected
      const oldLogin = await login(baseUrl, 'student1', 'StudentOld#2026');
      assert.equal(oldLogin.status, 401);

      // New password accepted
      const newLogin = await login(baseUrl, 'student1', nextSecret);
      assert.equal(newLogin.status, 200);

      // Audit log exists and contains ZERO plaintext password or scrypt hash
      const logs = db
        .prepare("SELECT * FROM audit_logs WHERE event_type = 'ADMIN_SET_USER_PASSWORD' AND target_id = 'usr_student_1'")
        .all() as Array<Record<string, unknown>>;
      assert(logs.length >= 1, 'Expected ADMIN_SET_USER_PASSWORD audit log');
      const serializedLogs = JSON.stringify(logs);
      assert.equal(serializedLogs.includes(nextSecret), false, 'Plaintext password must NEVER appear in audit_logs');
      assert.equal(serializedLogs.includes('StudentOld#2026'), false);
    });

    // 6. RBAC on password edit: ADMIN cannot edit another ADMIN/SUPER_ADMIN, CAN edit self; SUPER_ADMIN can edit ADMIN
    await check('RBAC on password edit: ADMIN blocked on peer ADMIN/SUPER_ADMIN, allowed on self; SUPER_ADMIN allowed on ADMIN', async () => {
      const blockPeer = await apiJson(baseUrl, 'PATCH', '/api/admin/users/usr_admin_2/password', {
        token: adminToken,
        body: { newPassword: 'Hijack#2026' },
      });
      assert.equal(blockPeer.status, 403);

      const blockSuper = await apiJson(baseUrl, 'PATCH', '/api/admin/users/usr_super_1/password', {
        token: adminToken,
        body: { newPassword: 'Hijack#2026' },
      });
      assert.equal(blockSuper.status, 403);

      const deniedLog = db
        .prepare("SELECT * FROM audit_logs WHERE event_type = 'ADMIN_PASSWORD_CHANGE_DENIED' AND status = 'BLOCKED'")
        .all();
      assert(deniedLog.length >= 2);

      // ADMIN self-password update preserves own current session
      const selfPatch = await apiJson(baseUrl, 'PATCH', '/api/admin/users/usr_admin_1/password', {
        token: adminToken,
        body: { newPassword: 'AdminSelfNew#2026' },
      });
      assert.equal(selfPatch.status, 200);
      const adminStillAuthed = await apiJson(baseUrl, 'GET', '/api/auth/me', { token: adminToken });
      assert.equal(adminStillAuthed.status, 200, 'Self password update should keep current Admin session active');

      // SUPER_ADMIN updates ADMIN 2 password and revokes ADMIN 2 session
      const admin2Login = await login(baseUrl, 'admin2', 'AdminTwo#2026');
      assert.equal(admin2Login.status, 200);
      const admin2Token = String(admin2Login.data.sessionToken);

      const superPatch = await apiJson(baseUrl, 'PATCH', '/api/admin/users/usr_admin_2/password', {
        token: superToken,
        body: { newPassword: 'AdminTwoReset#2026' },
      });
      assert.equal(superPatch.status, 200);

      const admin2Revoked = await apiJson(baseUrl, 'GET', '/api/auth/me', { token: admin2Token });
      assert.equal(admin2Revoked.status, 401, 'Target ADMIN prior session must be revoked');

      const admin2NewLogin = await login(baseUrl, 'admin2', 'AdminTwoReset#2026');
      assert.equal(admin2NewLogin.status, 200);
    });

    // 7. CSPRNG Password Generator quality check
    await check('generateStrongPassword(12) produces strong unique CSPRNG passwords', () => {
      const seen = new Set<string>();
      for (let i = 0; i < 20; i += 1) {
        const pwd = generateStrongPassword(12);
        assert.equal(pwd.length, 12);
        assert.match(pwd, /[A-Z]/, 'Must contain uppercase');
        assert.match(pwd, /[a-z]/, 'Must contain lowercase');
        assert.match(pwd, /[0-9]/, 'Must contain digit');
        assert.match(pwd, /[!@#$%&*]/, 'Must contain symbol');
        seen.add(pwd);
      }
      assert.equal(seen.size, 20, '20 CSPRNG passwords should be distinct');
    });

    // 8. SSR UI smoke render for all 3 new components
    await check('SSR smoke render: CreateUserWithPasswordModal, SelfPasswordPanel, ManageMyPasswordModal', () => {
      const htmlCreate = renderToStaticMarkup(
        React.createElement(CreateUserWithPasswordModal, {
          open: true,
          isSuperAdmin: true,
          onClose: () => {},
          onCreated: () => {},
        })
      );
      assert(htmlCreate.includes('สร้างบัญชีผู้ใช้พร้อมกำหนดรหัสผ่าน'));
      assert(htmlCreate.includes('สุ่มรหัสผ่านปลอดภัย'));
      assert(htmlCreate.includes('ADMIN'));

      const htmlCreateNonSuper = renderToStaticMarkup(
        React.createElement(CreateUserWithPasswordModal, {
          open: true,
          isSuperAdmin: false,
          onClose: () => {},
          onCreated: () => {},
        })
      );
      assert(htmlCreateNonSuper.includes('สร้างบัญชีผู้ใช้พร้อมกำหนดรหัสผ่าน'));
      assert(!htmlCreateNonSuper.includes('ผู้ดูแลระบบ (ADMIN)'), 'Non-SUPER_ADMIN should not see ADMIN role option');

      const htmlSelf = renderToStaticMarkup(
        React.createElement(SelfPasswordPanel, {
          onSuccess: () => {},
        })
      );
      assert(htmlSelf.includes('สุ่มรหัสผ่านปลอดภัย'));

      const htmlModal = renderToStaticMarkup(
        React.createElement(ManageMyPasswordModal, {
          open: true,
          onClose: () => {},
          onSuccess: () => {},
        })
      );
      assert(htmlModal.includes('กำหนด / สร้าง / แก้ไขรหัสผ่านบัญชี Admin'));

      const sampleUser = {
        id: 'usr_target_1',
        username: 'student_x',
        email: 'student_x@example.com',
        displayName: 'นักเรียนทดสอบ',
        role: 'STUDENT' as const,
        status: 'ACTIVE' as const,
        authProvider: 'password',
        emailVerified: true,
        parentalConsentAccepted: true,
        parentalConsentAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        lastLoginAt: null,
      };
      const htmlActionOther = renderToStaticMarkup(
        React.createElement(AdminUserPasswordActionModal, {
          targetUser: sampleUser,
          currentUserId: 'usr_admin_1',
          onClose: () => {},
          onSuccess: () => {},
          onOpenCreateUser: () => {},
        })
      );
      assert(htmlActionOther.includes('ส่งอีเมลรีเซ็ตรหัสผ่าน'));
      assert(htmlActionOther.includes('ตั้งรหัสผ่านใหม่โดยตรง'));
      assert(htmlActionOther.includes('ส่งอีเมลรีเซ็ตรหัสผ่านทันที'));

      const htmlActionSelf = renderToStaticMarkup(
        React.createElement(AdminUserPasswordActionModal, {
          targetUser: { ...sampleUser, id: 'usr_admin_1', role: 'ADMIN' as const },
          currentUserId: 'usr_admin_1',
          onClose: () => {},
          onSuccess: () => {},
          onOpenCreateUser: () => {},
        })
      );
      assert(htmlActionSelf.includes('ส่งอีเมลรีเซ็ตรหัสผ่าน'));
      assert(htmlActionSelf.includes('ตั้งรหัสผ่านใหม่โดยตรง'));
      assert(htmlActionSelf.includes('สุ่มรหัสผ่านปลอดภัย'));
    });

    console.log(`\nALL ${passed} ADMIN PASSWORD VERIFICATION CHECKS PASSED.`);
    assert(SESSION_COOKIE_NAME.length > 0 && crypto.randomUUID().length > 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
}

run().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
