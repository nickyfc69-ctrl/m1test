// SMART M.1 EXAM MASTER — Pages failover proxy
// Primary: Render (backend + Turso). Backup: Workers+D1 (older bank, separate data).
const PRIMARY = "https://m1tv2.onrender.com";
const BACKUP = "https://m1tv2.nickyfc69.workers.dev";
// Generous timeout: Render Free cold start can take ~50s; UptimeRobot keeps it
// warm, and a truly-down Render usually answers 502/503 fast or refuses the
// connection, both of which fail over immediately without waiting for timeout.
const PRIMARY_TIMEOUT_MS = 30000;
const BACKUP_TIMEOUT_MS = 20000;
const MAX_REPLAY_BYTES = 10 * 1024 * 1024;
let statusCache = { at: 0, body: null };

function withBackend(resp, name) {
  const h = new Headers(resp.headers);
  h.set("x-m1-backend", name);
  return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers: h });
}
async function timedFetch(url, init, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(new Error("timeout")), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); }
  finally { clearTimeout(t); }
}
async function health(base) {
  const started = Date.now();
  try {
    const r = await timedFetch(base + "/api/health", { method: "GET" }, 8000);
    let data = null; try { data = await r.json(); } catch {}
    return { ok: r.ok, status: r.status, ms: Date.now() - started, version: data?.versionTag || data?.version || null, questionTotal: data?.questionTotal ?? null };
  } catch (e) { return { ok: false, status: 0, ms: Date.now() - started, error: String(e?.name || e) }; }
}
export async function handleApi(request, fetchImpl) {
  const url = new URL(request.url);
  if (url.pathname === "/api/failover-status") {
    if (Date.now() - statusCache.at < 15000 && statusCache.body)
      return new Response(statusCache.body, { headers: { "content-type": "application/json", "x-m1-backend": "pages" } });
    const [primary, backup] = await Promise.all([health(PRIMARY), health(BACKUP)]);
    const body = JSON.stringify({ primary: { url: PRIMARY, ...primary }, backup: { url: BACKUP, ...backup }, active: primary.ok ? "render" : backup.ok ? "workers-backup" : "none", checkedAt: new Date().toISOString() });
    statusCache = { at: Date.now(), body };
    return new Response(body, { headers: { "content-type": "application/json", "x-m1-backend": "pages" } });
  }
  const forceBackup = request.headers.get("x-m1-force-backup") === "1" || url.searchParams.get("__force_backup") === "1";
  url.searchParams.delete("__force_backup");
  const path = url.pathname + url.search;
  const method = request.method.toUpperCase();
  const headers = new Headers(request.headers);
  headers.delete("x-m1-force-backup"); headers.delete("host");
  headers.set("x-forwarded-host", url.host);
  let bodyBuf = null;
  if (method !== "GET" && method !== "HEAD") {
    bodyBuf = await request.arrayBuffer();
    if (bodyBuf.byteLength > MAX_REPLAY_BYTES) bodyBuf = bodyBuf; // still replayable; cap is advisory for memory
  }
  const init = () => ({ method, headers, body: bodyBuf && bodyBuf.byteLength ? bodyBuf : undefined, redirect: "manual" });
  const doFetch = fetchImpl || timedFetch;
  if (forceBackup) {
    try { return withBackend(await doFetch(BACKUP + path, init(), BACKUP_TIMEOUT_MS), "workers-backup"); }
    catch { return new Response(JSON.stringify({ ok: false, error: "BACKUP_UNREACHABLE" }), { status: 502, headers: { "content-type": "application/json", "x-m1-backend": "workers-backup" } }); }
  }
  let primaryResp = null, primaryErr = null;
  try { primaryResp = await doFetch(PRIMARY + path, init(), PRIMARY_TIMEOUT_MS); }
  catch (e) { primaryErr = e; }
  const idempotent = method === "GET" || method === "HEAD" || method === "OPTIONS";
  // GET/HEAD: fail over on network error/timeout or gateway 5xx.
  // POST etc: fail over ONLY when primary clearly unreachable (no response
  // received) — a 5xx/4xx response may mean it already processed the write,
  // replaying could double-submit. Economy endpoints also carry idempotency
  // keys server-side, but we do not rely on that alone.
  const shouldFailover = primaryErr ? true : (idempotent && [502, 503, 504].includes(primaryResp.status));
  if (!shouldFailover) return withBackend(primaryResp, "render");
  try { return withBackend(await doFetch(BACKUP + path, init(), BACKUP_TIMEOUT_MS), "workers-backup"); }
  catch {
    if (primaryResp) return withBackend(primaryResp, "render");
    return new Response(JSON.stringify({ ok: false, error: "BOTH_BACKENDS_UNREACHABLE" }), { status: 502, headers: { "content-type": "application/json", "x-m1-backend": "none" } });
  }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return handleApi(request);
    const resp = await env.ASSETS.fetch(request);
    if (resp.status === 404 && (request.headers.get("accept") || "").includes("text/html")) {
      return env.ASSETS.fetch(new Request(new URL("/index.html", url), request));
    }
    return resp;
  },
};
