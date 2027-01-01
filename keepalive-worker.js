// m1tv2-keepalive: ping primary + backup every 5 minutes (Cron Trigger).
// Keeps Render Free awake; monthly free instance-hours limit still applies.
const TARGETS = [
  "https://m1tv2.onrender.com/api/health",
  "https://m1tv2.pages.dev/api/health?__force_backup=1", // via Pages: same-account workers.dev subrequests are blocked
];
async function pingAll() {
  const results = [];
  for (const url of TARGETS) {
    const started = Date.now();
    try {
      const r = await fetch(url, { headers: { "user-agent": "m1tv2-keepalive" } });
      results.push({ url, status: r.status, ok: r.ok, ms: Date.now() - started });
    } catch (e) {
      results.push({ url, status: 0, ok: false, ms: Date.now() - started, error: String(e?.name || e) });
    }
  }
  console.log(JSON.stringify({ at: new Date().toISOString(), results }));
  return results;
}
export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(pingAll()); },
  async fetch() {
    const results = await pingAll();
    return new Response(JSON.stringify({ ok: results.every(r => r.ok), results }), { headers: { "content-type": "application/json" } });
  },
};
