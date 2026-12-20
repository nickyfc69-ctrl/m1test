/**
 * Tests for automatic Apps Script deployment. Run with:
 *   npx tsx server/appsScriptDeploy.test.mjs
 * Uses a mock fetch — no real Google calls.
 */
import {
  buildAppsScriptFiles,
  classifyAppsScriptError,
  deployAppsScriptProject,
  extractWebAppUrl,
} from '../src/lib/appsScriptDeploy.ts';

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) {
    passed++;
    console.log(`  ok - ${name}`);
  } else {
    failed++;
    console.error(`  FAIL - ${name} ${extra}`);
  }
}

function jsonRes(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}

// Payload shape
{
  const files = buildAppsScriptFiles();
  check('5 files', files.length === 5);
  check(
    'file names/types',
    files.map((f) => `${f.name}:${f.type}`).join(',') ===
      'Code:SERVER_JS,Setup:SERVER_JS,Tests:SERVER_JS,Index:HTML,appsscript:JSON'
  );
  const manifest = JSON.parse(files[4].source);
  check('manifest USER_DEPLOYING', manifest.webapp.executeAs === 'USER_DEPLOYING');
  check('manifest ANYONE_ANONYMOUS', manifest.webapp.access === 'ANYONE_ANONYMOUS');
  check('manifest oauthScopes present', Array.isArray(manifest.oauthScopes) && manifest.oauthScopes.length >= 2);
  check('extractWebAppUrl', extractWebAppUrl({ entryPoints: [{ entryPointType: 'WEB_APP', webApp: { url: 'https://script.google.com/macros/s/X/exec' } }] }) === 'https://script.google.com/macros/s/X/exec');
  check('extractWebAppUrl null', extractWebAppUrl({ entryPoints: [] }) === null);
  const withSheet = buildAppsScriptFiles('SHEET_123-abc');
  check(
    'embedded spreadsheetId in Code.gs',
    withSheet[0].source.includes("EMBEDDED_SPREADSHEET_ID = 'SHEET_123-abc'")
  );
  check(
    'no spreadsheetId -> placeholder search',
    files[0].source.includes("EMBEDDED_SPREADSHEET_ID = ''")
  );
}

// Create-new flow
{
  const calls = [];
  const mockFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null });
    if (url.endsWith('/projects') && init.method === 'POST') return jsonRes(200, { scriptId: 'SID1', title: 't' });
    if (url.endsWith('/content')) return jsonRes(200, { scriptId: 'SID1' });
    if (url.endsWith('/versions')) return jsonRes(200, { versionNumber: 1 });
    if (url.endsWith('/deployments') && init.method === 'POST')
      return jsonRes(200, {
        deploymentId: 'DEP1',
        entryPoints: [{ entryPointType: 'WEB_APP', webApp: { url: 'https://script.google.com/macros/s/DEP1/exec' } }],
      });
    return jsonRes(404, { error: { message: 'not found' } });
  };
  const r = await deployAppsScriptProject('tok', null, mockFetch, 'SHEET_123-abc');
  check('create: scriptId', r.scriptId === 'SID1');
  check('create: createdProject', r.createdProject === true);
  check('create: projectUrl', r.projectUrl === 'https://script.google.com/d/SID1/edit');
  check('create: webAppUrl', r.webAppUrl === 'https://script.google.com/macros/s/DEP1/exec');
  check('create: version 1', r.versionNumber === 1);
  const contentCall = calls.find((c) => c.url.endsWith('/content'));
  check('create: content PUT 5 files', contentCall?.method === 'PUT' && contentCall.body.files.length === 5);
  check(
    'create: deployed Code.gs embeds spreadsheetId',
    contentCall.body.files[0].source.includes("EMBEDDED_SPREADSHEET_ID = 'SHEET_123-abc'")
  );
  const depCall = calls.find((c) => c.url.endsWith('/deployments') && c.method === 'POST');
  check('create: deployment config', depCall?.body.versionNumber === 1 && depCall.body.manifestFileName === 'appsscript');
}

// Reuse existing project + deployment (idempotent, stable URL)
{
  const calls = [];
  const mockFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET' });
    if (url.endsWith('/projects/SID1')) return jsonRes(200, { scriptId: 'SID1' });
    if (url.endsWith('/content')) return jsonRes(200, { scriptId: 'SID1' });
    if (url.endsWith('/versions')) return jsonRes(200, { versionNumber: 7 });
    if (url.endsWith('/deployments') && !init.method)
      return jsonRes(200, {
        deployments: [
          { deploymentId: 'SID1@HEAD', entryPoints: [{ entryPointType: 'WEB_APP', webApp: { url: 'https://x/dev' } }] },
          {
            deploymentId: 'DEP1',
            deploymentConfig: { versionNumber: 6 },
            entryPoints: [{ entryPointType: 'WEB_APP', webApp: { url: 'https://script.google.com/macros/s/DEP1/exec' } }],
          },
        ],
      });
    if (url.endsWith('/deployments/DEP1') && init.method === 'PUT')
      return jsonRes(200, {
        deploymentId: 'DEP1',
        entryPoints: [{ entryPointType: 'WEB_APP', webApp: { url: 'https://script.google.com/macros/s/DEP1/exec' } }],
      });
    return jsonRes(404, {});
  };
  const r = await deployAppsScriptProject('tok', 'SID1', mockFetch);
  check('reuse: not created', r.createdProject === false);
  check('reuse: reusedDeployment', r.reusedDeployment === true);
  check('reuse: stable webAppUrl', r.webAppUrl === 'https://script.google.com/macros/s/DEP1/exec');
  check('reuse: version 7', r.versionNumber === 7);
  check('reuse: no project create', !calls.some((c) => c.url.endsWith('/projects') && c.method === 'POST'));
  check('reuse: deployment PUT', calls.some((c) => c.url.endsWith('/deployments/DEP1') && c.method === 'PUT'));
}

// Stored project deleted (404) -> create new
{
  const mockFetch = async (url, init = {}) => {
    if (url.endsWith('/projects/GONE')) return jsonRes(404, { error: { message: 'not found' } });
    if (url.endsWith('/projects') && init.method === 'POST') return jsonRes(200, { scriptId: 'NEW1' });
    if (url.endsWith('/content')) return jsonRes(200, {});
    if (url.endsWith('/versions')) return jsonRes(200, { versionNumber: 1 });
    if (url.endsWith('/deployments'))
      return jsonRes(200, { deploymentId: 'D2', entryPoints: [{ entryPointType: 'WEB_APP', webApp: { url: 'https://y/exec' } }] });
    return jsonRes(404, {});
  };
  const r = await deployAppsScriptProject('tok', 'GONE', mockFetch);
  check('deleted stored: creates new', r.createdProject === true && r.scriptId === 'NEW1');
}

// Error classification
{
  const disabled = classifyAppsScriptError(403, '{"error":{"status":"PERMISSION_DENIED","details":[{"reason":"SERVICE_DISABLED"}]}}');
  check('api disabled code', disabled.code === 'API_DISABLED');
  check('api disabled Thai + fallback', /Apps Script API/.test(disabled.message) && /install\.sh/.test(disabled.message));
  const scope = classifyAppsScriptError(403, 'ACCESS_TOKEN_SCOPE_INSUFFICIENT');
  check('scope code', scope.code === 'INSUFFICIENT_SCOPE');
  check('scope Thai mentions ticking', /ติ๊ก/.test(scope.message));
  const generic = classifyAppsScriptError(500, 'boom ya29.secret-token-value');
  check('generic redacts token', !generic.message.includes('ya29.secret'));
}

// Scope error during deploy surfaces, does not create duplicate
{
  let created = false;
  const mockFetch = async (url, init = {}) => {
    if (url.endsWith('/projects/SID1')) return jsonRes(403, 'ACCESS_TOKEN_SCOPE_INSUFFICIENT');
    if (init.method === 'POST') created = true;
    return jsonRes(200, {});
  };
  let threw = null;
  try {
    await deployAppsScriptProject('tok', 'SID1', mockFetch);
  } catch (e) {
    threw = e;
  }
  check('scope error throws', threw?.code === 'INSUFFICIENT_SCOPE');
  check('scope error no duplicate create', created === false);
}

console.log(`\nappsScriptDeploy: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
