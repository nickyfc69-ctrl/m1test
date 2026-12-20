/**
 * WP-01 Automated Regression Test — Version Consistency & Release Governance
 *
 * Scope:
 * - Verifies package.json is the Single Source of Truth for Application Version (3.1.0)
 * - Verifies Vite config, client appVersion constants, HTML meta, UI views, PDF, and Server Version API match
 * - Verifies strict separation of Application Version (3.1.0) vs Schema Version (3.0.5) vs Bank Version vs Commit SHA
 * - Verifies zero unintended user-facing V3.0.4 / V3.0.5 strings remain in source & built dist/index.html
 * - Verifies backward compatibility invariants (SCHEMA_VERSION, Firebase config IDs, Google Drive folder name)
 *
 * IMPORTANT:
 * - Isolated pure/in-memory SQLite checks ONLY — NEVER touches ./data/auth.db or Live Firebase/Firestore.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { getAuthDatabase } from '../server/db.ts';
import { createApiRouter } from '../server/routes.ts';
import { SCHEMA_VERSION } from '../src/lib/storageEngine';
import {
  APP_BRAND_NAME,
  APP_VERSION,
  APP_VERSION_TAG,
  CLIENT_BUILD_INFO,
} from '../src/lib/appVersion';

const ROOT = process.cwd();

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(ROOT, relPath), 'utf8');
}

function stripLineAndBlockComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

async function runSuite1SingleSourceOfTruth() {
  console.log('\n[WP-01 Suite 1] Single Source of Truth (package.json -> Vite -> Client -> HTML)');

  const pkg = JSON.parse(readText('package.json')) as { version: string };
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/, 'package.json version must be valid semver');
  assert.notEqual(pkg.version, '0.0.0', 'package.json version must not remain 0.0.0');
  assert.equal(pkg.version, '3.1.0', 'package.json version must be 3.1.0');

  const viteCfg = readText('vite.config.ts');
  assert.ok(
    viteCfg.includes('package.json') && viteCfg.includes('__APP_VERSION__'),
    'vite.config.ts must read package.json and define __APP_VERSION__'
  );

  // Client constants & separation from SCHEMA_VERSION
  assert.equal(APP_VERSION, pkg.version, 'APP_VERSION must match package.json version');
  assert.equal(APP_VERSION_TAG, `V${pkg.version}`, 'APP_VERSION_TAG must equal V<version>');
  assert.equal(
    APP_BRAND_NAME,
    `SMART M.1 EXAM MASTER V${pkg.version}`,
    'APP_BRAND_NAME must derive from APP_VERSION_TAG'
  );
  assert.equal(SCHEMA_VERSION, '3.0.5', 'SCHEMA_VERSION must remain 3.0.5 for backward compatibility');
  assert.equal(
    CLIENT_BUILD_INFO.schemaVersion,
    '3.0.5',
    'CLIENT_BUILD_INFO.schemaVersion must stay strictly separated from appVersion'
  );
  assert.notEqual(
    CLIENT_BUILD_INFO.appVersion,
    CLIENT_BUILD_INFO.schemaVersion,
    'Application Version and Schema Version must be distinct'
  );

  // HTML Meta & Title
  const indexHtml = readText('index.html');
  assert.ok(
    indexHtml.includes(`<title>SMART M.1 EXAM MASTER V${pkg.version}`),
    'index.html <title> must match V<package.json version>'
  );
  assert.ok(
    indexHtml.includes(`property="og:title" content="SMART M.1 EXAM MASTER V${pkg.version}"`),
    'index.html og:title must match V<package.json version>'
  );
  assert.ok(
    !indexHtml.includes('V3.0.4') && !indexHtml.includes('V3.0.5'),
    'index.html must not contain legacy V3.0.4 or V3.0.5'
  );
  assert.ok(
    !indexHtml.includes('600 ข้อ'),
    'index.html must not contain stale hardcoded 600-question count'
  );

  // metadata.json description alignment (name preserved per platform constraint)
  const metaJson = JSON.parse(readText('metadata.json')) as { name: string; description: string };
  assert.ok(
    metaJson.description.includes(`V${pkg.version}`),
    'metadata.json description must reflect V3.1.0'
  );
  assert.ok(
    !metaJson.description.includes('100 ข้อ'),
    'metadata.json description must not contain stale 100-question count'
  );

  console.log(`  ✓ package.json=${pkg.version}, APP_BRAND_NAME="${APP_BRAND_NAME}", SCHEMA_VERSION=${SCHEMA_VERSION}`);
}

async function runSuite2UiVersionConsistency() {
  console.log('\n[WP-01 Suite 2] User-Facing UI, PDF, TXT Export & Build Output Consistency');

  const userFacingFiles = [
    'src/App.tsx',
    'src/views/AuthView.tsx',
    'src/views/ExamCenterView.tsx',
    'src/views/ParentDashboardView.tsx',
    'src/lib/parentReportPdf.ts',
    'src/views/AdminCenterView.tsx',
    'src/components/AcademicQualityControlPanel.tsx',
    'src/views/AccountSecurityView.tsx',
    'src/views/LearningModulesView.tsx',
  ];

  for (const file of userFacingFiles) {
    const raw = readText(file);
    const codeOnly = stripLineAndBlockComments(raw);
    assert.ok(
      !/V3\.0\.[45]/.test(codeOnly),
      `Unintended user-facing V3.0.4/V3.0.5 found in ${file}`
    );
  }

  // Ensure each target display module imports from appVersion
  const mustImportAppVersion = [
    'src/App.tsx',
    'src/views/AuthView.tsx',
    'src/views/ExamCenterView.tsx',
    'src/views/ParentDashboardView.tsx',
    'src/lib/parentReportPdf.ts',
    'src/views/AdminCenterView.tsx',
    'src/components/AcademicQualityControlPanel.tsx',
    'src/views/AccountSecurityView.tsx',
  ];
  for (const file of mustImportAppVersion) {
    const raw = readText(file);
    assert.ok(
      raw.includes("appVersion'"),
      `${file} must import version constants from appVersion module`
    );
  }

  // Check dist/index.html and dist/assets/*.js if built
  const distHtmlPath = path.resolve(ROOT, 'dist/index.html');
  if (fs.existsSync(distHtmlPath)) {
    const distHtml = fs.readFileSync(distHtmlPath, 'utf8');
    assert.ok(
      distHtml.includes(`SMART M.1 EXAM MASTER V${APP_VERSION}`),
      'dist/index.html must contain built V3.1.0 title/meta'
    );
    assert.ok(
      !distHtml.includes('V3.0.4') && !distHtml.includes('V3.0.5'),
      'dist/index.html must contain zero V3.0.4/V3.0.5 references'
    );
    const distAssetsDir = path.resolve(ROOT, 'dist/assets');
    if (fs.existsSync(distAssetsDir)) {
      for (const fname of fs.readdirSync(distAssetsDir)) {
        if (!fname.endsWith('.js')) continue;
        const jsBundle = fs.readFileSync(path.join(distAssetsDir, fname), 'utf8');
        assert.ok(
          !/(SMART M\.1 EXAM MASTER V3\.0\.[45]|Parent Dashboard V3\.0\.5|Admin Center V3\.0\.5|Secure Exam Center V3\.0\.5)/.test(
            jsBundle
          ),
          `Built bundle dist/assets/${fname} must contain zero legacy V3.0.4/V3.0.5 user-facing strings`
        );
      }
    }
    console.log('  ✓ dist/index.html & dist/assets/*.js verified clean (V3.1.0, zero unintended V3.0.4/V3.0.5)');
  }

  console.log(`  ✓ All ${userFacingFiles.length} user-facing modules wired to appVersion with zero legacy V3.0.4/V3.0.5`);
}

async function runSuite3ServerVersionApiAndCompat() {
  console.log('\n[WP-01 Suite 3][SQLITE-ONLY :memory:] Server /api/system/version & Backward Compatibility Invariants');

  const pkg = JSON.parse(readText('package.json')) as { version: string };
  const db = getAuthDatabase(':memory:');
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(db));

  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean; version: string };
    assert.equal(health.ok, true);
    assert.equal(health.version, pkg.version, '/api/health version must match package.json');

    const verRes = await fetch(`${baseUrl}/api/system/version`);
    assert.equal(verRes.status, 200);
    const ver = (await verRes.json()) as {
      appVersion: string;
      schemaVersion: string;
      commitSha: string;
      questionBank: { total: number; bankVersion: string };
    };
    assert.equal(ver.appVersion, pkg.version, '/api/system/version appVersion must match package.json');
    assert.equal(ver.schemaVersion, '3.0.5', '/api/system/version schemaVersion must stay 3.0.5');
    assert.ok(
      ver.questionBank.bankVersion.startsWith(`v${pkg.version}-live-`),
      'bankVersion must derive from package.json version + live count'
    );
    assert.equal(typeof ver.commitSha, 'string', 'commitSha field must be explicitly separated');
    console.log(
      `  ✓ /api/health & /api/system/version verified (appVersion=${ver.appVersion}, schemaVersion=${ver.schemaVersion}, bankVersion=${ver.questionBank.bankVersion})`
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }

  // Backward compatibility invariants
  const fbCfg = JSON.parse(readText('firebase-applet-config.json')) as {
    projectId: string;
    firestoreDatabaseId: string;
  };
  assert.equal(fbCfg.projectId, 'gen-lang-client-0866328386', 'Firebase Project ID must remain unchanged');
  assert.equal(
    fbCfg.firestoreDatabaseId,
    'ai-studio-smartm1exammaste-d6b1ae6e-abcb-4ffe-aeae-b74f7de561b8',
    'Firestore Database ID must remain unchanged'
  );

  const gwCode = readText('src/lib/googleWorkspace.ts');
  assert.ok(
    gwCode.includes("const DRIVE_FOLDER_NAME = 'SMART_M1_EXAM_MASTER_V2.0'"),
    'Google Drive folder name must remain unchanged for backward compatibility'
  );
  console.log('  ✓ Backward compatibility invariants verified (SCHEMA_VERSION, Firebase IDs, Drive folder name)');
}

async function main() {
  console.log('===================================================================');
  console.log('SMART M.1 — WP-01 Version Consistency & Release Governance Tests');
  console.log('Scope: Isolated Local/In-Memory Checks ONLY (NOT Live Firebase/Render)');
  console.log('===================================================================');

  await runSuite1SingleSourceOfTruth();
  await runSuite2UiVersionConsistency();
  await runSuite3ServerVersionApiAndCompat();

  console.log('\nALL 3 WP-01 VERSION CONSISTENCY SUITES PASSED ✓');
}

main().catch((err) => {
  console.error('WP-01 VERIFICATION FAILED:', err);
  process.exit(1);
});
