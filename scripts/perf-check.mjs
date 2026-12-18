#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const BUNDLE_ONLY = process.argv.includes('--bundle-only');
const BASE_URL = (process.env.PERF_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const MAX_ENTRY_BYTES = 450 * 1024;

function checkBundles() {
  const assetsDir = path.resolve(process.cwd(), 'dist', 'assets');
  if (!fs.existsSync(assetsDir)) {
    throw new Error(`Missing build directory at ${assetsDir}. Run "npm run build" first.`);
  }
  const files = fs.readdirSync(assetsDir);
  const jsFiles = files.filter((f) => f.endsWith('.js') && !f.includes('worker'));

  let entryFile = jsFiles.find((f) => f.startsWith('index-'));
  if (!entryFile) {
    entryFile = jsFiles[0];
  }
  if (!entryFile) {
    throw new Error('No JS bundles found in dist/assets.');
  }

  const entryStats = fs.statSync(path.join(assetsDir, entryFile));
  const entryKb = (entryStats.size / 1024).toFixed(1);
  console.log(`[perf-check] Entry bundle ${entryFile}: ${entryKb} KB raw`);
  if (entryStats.size > MAX_ENTRY_BYTES) {
    throw new Error(
      `Entry bundle exceeded 450 KB budget (${entryKb} KB > ${(MAX_ENTRY_BYTES / 1024).toFixed(0)} KB).`
    );
  }

  const expectedLazyPrefixes = ['AnalyticsPanel', 'SearchConsolePanel', 'ScraperPanel', 'BridgePanel'];
  for (const prefix of expectedLazyPrefixes) {
    const found = jsFiles.some((f) => f.includes(prefix));
    if (!found) {
      throw new Error(`Expected lazy-loaded chunk matching "${prefix}" in dist/assets.`);
    }
  }
  console.log(`[perf-check] Verified ${jsFiles.length} JS chunks including all 4 lazy secondary panels.`);
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      Origin: BASE_URL,
      'X-PhoneFarm-Role': 'admin',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, ok: res.ok, json };
}

async function runLiveChecks() {
  // 1. Health & Metrics endpoints
  const health = await fetchJson(`${BASE_URL}/healthz`);
  if (!health.ok || !health.json?.ok) {
    throw new Error(`/healthz failed with status ${health.status}`);
  }
  console.log(`[perf-check] /healthz OK (uptime=${health.json.uptimeSeconds}s, sessions=${health.json.sessions})`);

  const metricsRes = await fetch(`${BASE_URL}/metrics`);
  if (!metricsRes.ok) {
    throw new Error(`/metrics failed with status ${metricsRes.status}`);
  }
  const metricsText = await metricsRes.text();
  if (!metricsText.includes('phonefarm_active_sessions')) {
    throw new Error('/metrics output missing expected phonefarm_active_sessions gauge');
  }
  console.log('[perf-check] /metrics OK');

  // 2. SSRF Protection verification
  for (const forbiddenUrl of [
    'http://127.0.0.1:80/',
    'http://169.254.169.254/latest/meta-data/',
  ]) {
    const ssrfRes = await fetchJson(`${BASE_URL}/api/scrape/preview`, {
      method: 'POST',
      body: JSON.stringify({ url: forbiddenUrl, spec: { kind: 'title' } }),
    });
    if (ssrfRes.status !== 400 && ssrfRes.status !== 403) {
      throw new Error(`SSRF guard failed for ${forbiddenUrl}: expected 400/403, got ${ssrfRes.status}`);
    }
  }
  console.log('[perf-check] SSRF guard blocked loopback and cloud metadata URLs.');

  // 3. 100-device fleet launch, snapshot check, and clean teardown
  const t0 = performance.now();
  const launch = await fetchJson(`${BASE_URL}/api/devices/batch`, {
    method: 'POST',
    body: JSON.stringify({
      count: 100,
      platform: 'android',
      mixModels: true,
      url: 'https://example.com',
      loadMode: 'direct',
    }),
  });
  const launchMs = performance.now() - t0;
  if (!launch.ok || !Array.isArray(launch.json?.devices) || launch.json.devices.length !== 100) {
    throw new Error(`100-device batch launch failed: status=${launch.status}`);
  }
  const createdIds = launch.json.devices.map((d) => d.id);
  console.log(`[perf-check] Launched 100 devices in ${launchMs.toFixed(1)} ms`);

  try {
    const snapStart = performance.now();
    const snap = await fetchJson(`${BASE_URL}/api/realtime/snapshot`);
    const snapMs = performance.now() - snapStart;
    if (!snap.ok) {
      throw new Error(`Realtime snapshot failed during 100-device load: status=${snap.status}`);
    }
    console.log(
      `[perf-check] Snapshot under 100-device fleet (${snap.json?.activeDevices ?? 0} total active) responded in ${snapMs.toFixed(1)} ms`
    );
  } finally {
    const rm = await fetchJson(`${BASE_URL}/api/sessions/bulk`, {
      method: 'POST',
      body: JSON.stringify({ action: 'remove', ids: createdIds }),
    });
    if (!rm.ok) {
      console.warn('[perf-check] Warning: cleanup of test device batch returned', rm.status);
    } else {
      console.log(`[perf-check] Cleaned up ${createdIds.length} test devices cleanly.`);
    }
  }
}

async function main() {
  checkBundles();
  if (!BUNDLE_ONLY) {
    await runLiveChecks();
  }
  console.log('[perf-check] All performance and security checks passed.');
}

main().catch((err) => {
  console.error('[perf-check] FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
