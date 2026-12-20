import {
  generateAppsScriptManifest,
  generateGasCodeGs,
  generateGasIndexHtml,
  generateGasSetupGs,
  generateGasTestsGs,
} from './gasPackageBuilder';

/**
 * Automatic Google Apps Script deployment via the Apps Script API.
 * Requires OAuth scopes script.projects + script.deployments (admin install
 * flow only) and the Apps Script API enabled in the Google Cloud project.
 * The ZIP + install.sh package remains as fallback when this fails.
 */

export const APPS_SCRIPT_PROJECT_TITLE = 'SMART M.1 EXAM MASTER V2.0';
const SCRIPT_API_BASE = 'https://script.googleapis.com/v1';

export interface AppsScriptFilePayload {
  name: string;
  type: 'SERVER_JS' | 'HTML' | 'JSON';
  source: string;
}

export interface AppsScriptDeployResult {
  scriptId: string;
  projectUrl: string;
  webAppUrl: string | null;
  deploymentId: string | null;
  versionNumber: number | null;
  createdProject: boolean;
  reusedDeployment: boolean;
  deployedAt: string;
}

export class AppsScriptDeployError extends Error {
  readonly status: number;
  readonly code: 'API_DISABLED' | 'INSUFFICIENT_SCOPE' | 'NOT_FOUND' | 'API_ERROR';
  constructor(message: string, status: number, code: AppsScriptDeployError['code']) {
    super(message);
    this.name = 'AppsScriptDeployError';
    this.status = status;
    this.code = code;
  }
}

type FetchFn = typeof fetch;

function redact(text: string): string {
  return text
    .replace(/ya29\.[A-Za-z0-9\-_]+/g, '[REDACTED_TOKEN]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]');
}

/** Files uploaded to the Apps Script project (names without extension, per API). */
export function buildAppsScriptFiles(spreadsheetId?: string | null): AppsScriptFilePayload[] {
  return [
    { name: 'Code', type: 'SERVER_JS', source: generateGasCodeGs(spreadsheetId) },
    { name: 'Setup', type: 'SERVER_JS', source: generateGasSetupGs() },
    { name: 'Tests', type: 'SERVER_JS', source: generateGasTestsGs() },
    { name: 'Index', type: 'HTML', source: generateGasIndexHtml() },
    { name: 'appsscript', type: 'JSON', source: generateAppsScriptManifest() },
  ];
}

export function appsScriptProjectUrl(scriptId: string): string {
  return `https://script.google.com/d/${scriptId}/edit`;
}

/** Extracts the deployed Web App URL from a deployment resource, if present. */
export function extractWebAppUrl(deployment: unknown): string | null {
  const entryPoints = (deployment as { entryPoints?: unknown[] } | null)?.entryPoints;
  if (!Array.isArray(entryPoints)) return null;
  for (const ep of entryPoints) {
    const e = ep as { entryPointType?: string; webApp?: { url?: string } };
    if (e.entryPointType === 'WEB_APP' && typeof e.webApp?.url === 'string' && e.webApp.url) {
      return e.webApp.url;
    }
  }
  return null;
}

/** Classifies an Apps Script API error body into an honest Thai message. */
export function classifyAppsScriptError(
  status: number,
  bodyText: string
): AppsScriptDeployError {
  const safe = redact(bodyText).slice(0, 300);
  if (
    /SERVICE_DISABLED|has not been used in project|is disabled|Apps Script API.*not.*enabled/i.test(bodyText)
  ) {
    return new AppsScriptDeployError(
      'ยังไม่ได้เปิด Apps Script API ในโปรเจกต์ Google Cloud หรือยังไม่ได้เปิดสวิตช์ Apps Script API ที่ script.google.com/home/usersettings — เปิดทั้งสองจุดแล้วกดติดตั้งอีกครั้ง (ระหว่างนี้ใช้แพ็กเกจ ZIP + install.sh แทนได้)',
      status,
      'API_DISABLED'
    );
  }
  if (
    status === 401 ||
    /ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions|insufficient authentication scopes/i.test(bodyText)
  ) {
    return new AppsScriptDeployError(
      'สิทธิ์ Apps Script ไม่ครบ — กดขออนุญาตสิทธิ์ใหม่และติ๊กช่อง Google Apps Script (script.projects และ script.deployments) ในหน้าต่าง Google ให้ครบทุกช่อง',
      status,
      'INSUFFICIENT_SCOPE'
    );
  }
  if (status === 404) {
    return new AppsScriptDeployError(
      `ไม่พบโปรเจกต์ Apps Script เดิม (HTTP 404): ${safe}`,
      status,
      'NOT_FOUND'
    );
  }
  return new AppsScriptDeployError(
    `Apps Script API ตอบกลับผิดพลาด (HTTP ${status}): ${safe} — ใช้แพ็กเกจ ZIP + install.sh แทนได้`,
    status,
    'API_ERROR'
  );
}

async function scriptApiFetch(
  fetchFn: FetchFn,
  token: string,
  path: string,
  init?: RequestInit
): Promise<Record<string, unknown>> {
  const res = await fetchFn(`${SCRIPT_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text().catch(() => '');
  if (!res.ok) {
    throw classifyAppsScriptError(res.status, text);
  }
  try {
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Idempotent deploy: reuses the stored scriptId when the project still
 * exists (updates content + existing web-app deployment so the URL stays
 * stable), otherwise creates a new project. Creates a new version and a
 * web-app deployment (manifest: executeAs USER_DEPLOYING, access
 * ANYONE_ANONYMOUS) on every run.
 */
export async function deployAppsScriptProject(
  token: string,
  knownScriptId?: string | null,
  fetchFn: FetchFn = fetch,
  spreadsheetId?: string | null
): Promise<AppsScriptDeployResult> {
  let scriptId: string | null = null;
  let createdProject = false;

  if (knownScriptId) {
    try {
      const existing = await scriptApiFetch(
        fetchFn,
        token,
        `/projects/${encodeURIComponent(knownScriptId)}`
      );
      if (typeof existing.scriptId === 'string' && existing.scriptId) {
        scriptId = existing.scriptId;
      }
    } catch (err) {
      // Deleted/inaccessible stored project -> create a fresh one.
      // Scope/API-disabled errors must surface honestly instead.
      if (!(err instanceof AppsScriptDeployError && err.code === 'NOT_FOUND')) throw err;
    }
  }

  if (!scriptId) {
    const created = await scriptApiFetch(fetchFn, token, '/projects', {
      method: 'POST',
      body: JSON.stringify({ title: APPS_SCRIPT_PROJECT_TITLE }),
    });
    if (typeof created.scriptId !== 'string' || !created.scriptId) {
      throw new AppsScriptDeployError(
        'Apps Script API ไม่ได้คืน scriptId ของโปรเจกต์ที่สร้าง — ใช้แพ็กเกจ ZIP + install.sh แทนได้',
        200,
        'API_ERROR'
      );
    }
    scriptId = created.scriptId;
    createdProject = true;
  }

  await scriptApiFetch(fetchFn, token, `/projects/${encodeURIComponent(scriptId)}/content`, {
    method: 'PUT',
    body: JSON.stringify({ files: buildAppsScriptFiles(spreadsheetId) }),
  });

  const version = await scriptApiFetch(
    fetchFn,
    token,
    `/projects/${encodeURIComponent(scriptId)}/versions`,
    {
      method: 'POST',
      body: JSON.stringify({
        description: `SMART M.1 EXAM MASTER auto-deploy ${new Date().toISOString()}`,
      }),
    }
  );
  const versionNumber =
    typeof version.versionNumber === 'number' ? version.versionNumber : null;
  if (versionNumber === null) {
    throw new AppsScriptDeployError(
      'Apps Script API ไม่ได้คืนหมายเลขเวอร์ชัน — ใช้แพ็กเกจ ZIP + install.sh แทนได้',
      200,
      'API_ERROR'
    );
  }

  const deploymentConfig = {
    versionNumber,
    manifestFileName: 'appsscript',
    description: 'SMART M.1 EXAM MASTER Web App (auto-deploy)',
  };

  // Reuse the existing web-app deployment (stable /exec URL) when present.
  let deployment: Record<string, unknown> | null = null;
  let reusedDeployment = false;
  if (!createdProject) {
    try {
      const list = await scriptApiFetch(
        fetchFn,
        token,
        `/projects/${encodeURIComponent(scriptId)}/deployments`
      );
      const deployments = Array.isArray(list.deployments) ? list.deployments : [];
      const webAppDeployment = deployments.find((d) => {
        const dep = d as { deploymentId?: string; deploymentConfig?: { versionNumber?: number } };
        return (
          typeof dep.deploymentId === 'string' &&
          !dep.deploymentId.endsWith('@HEAD') &&
          typeof dep.deploymentConfig?.versionNumber === 'number' &&
          extractWebAppUrl(d) !== null
        );
      }) as { deploymentId: string } | undefined;
      if (webAppDeployment) {
        deployment = await scriptApiFetch(
          fetchFn,
          token,
          `/projects/${encodeURIComponent(scriptId)}/deployments/${encodeURIComponent(webAppDeployment.deploymentId)}`,
          { method: 'PUT', body: JSON.stringify({ deploymentConfig }) }
        );
        reusedDeployment = true;
      }
    } catch (err) {
      if (err instanceof AppsScriptDeployError && err.code !== 'NOT_FOUND') throw err;
      deployment = null;
    }
  }

  if (!deployment) {
    deployment = await scriptApiFetch(
      fetchFn,
      token,
      `/projects/${encodeURIComponent(scriptId)}/deployments`,
      { method: 'POST', body: JSON.stringify(deploymentConfig) }
    );
  }

  return {
    scriptId,
    projectUrl: appsScriptProjectUrl(scriptId),
    webAppUrl: extractWebAppUrl(deployment),
    deploymentId:
      typeof deployment.deploymentId === 'string' ? deployment.deploymentId : null,
    versionNumber,
    createdProject,
    reusedDeployment,
    deployedAt: new Date().toISOString(),
  };
}
