import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CHROME_PATH = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ROOT = process.cwd();
const OUT = process.env.EVIDENCE_DIR ?? path.join(ROOT, 'tests', 'evidence', 'latest');
const OBSERVER = path.join(ROOT, 'tests', 'observe.mjs');
const PRODUCT_BUGS = [
  'duplicateJoin',
  'markerDelay',
  'messageDrop',
  'wrongAttribution',
  'silentParticipant',
  'videoStale',
  'freshnessMask',
  'mapWrongPosition',
  'telemetrySchemaCollapse',
  'historyOutOfOrder',
  'accessLeak',
  'ackLost',
  'mobileLayoutBreak',
];
const PRIMARY_CHECKS = {
  duplicateJoin: 'participant_roster_integrity',
  markerDelay: 'marker_socket_fanout',
  messageDrop: 'message_socket_fanout',
  wrongAttribution: 'event_attribution',
  silentParticipant: 'presence_heartbeat_updates_last_seen',
  videoStale: 'video_feed_matches_selection',
  freshnessMask: 'freshness_survives_telemetry_pause',
  mapWrongPosition: 'map_coordinate_integrity',
  telemetrySchemaCollapse: 'telemetry_fields_are_discoverable',
  historyOutOfOrder: 'closed_record_is_read_only_and_ordered',
  accessLeak: 'participant_roster_integrity',
  ackLost: 'urgent_acknowledgement_is_recorded',
  mobileLayoutBreak: 'mobile_layout_has_no_overflow',
};
const BROWSER_ARGS = [
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function api(requestPath, init = {}) {
  const response = await fetch(`${API_URL}${requestPath}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${requestPath}: ${response.status} ${JSON.stringify(body)}`);
  return body;
}

async function setBug(name, enabled) {
  await api('/api/incidents/debug/bug', {
    method: 'POST',
    body: JSON.stringify({ name, enabled }),
  });
}

async function clearBugs() {
  await api('/api/incidents/debug/bug', { method: 'DELETE' });
}

async function resetEnvironment() {
  await api('/api/control/fault', { method: 'DELETE' });
  await api('/api/control/sim', { method: 'POST', body: JSON.stringify({ action: 'reset' }) });
  await api('/api/control/sim', { method: 'POST', body: JSON.stringify({ action: 'start' }) });
  const started = Date.now();
  while (Date.now() - started < 12000) {
    const health = await api('/api/health');
    if (health.simulator === 'connected' && health.video === 'up') return;
    await sleep(400);
  }
  throw new Error('environment did not become healthy');
}

async function runObserver(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [OBSERVER], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    child.on('error', () => resolve(1));
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

async function checkControlPanel() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: BROWSER_ARGS,
  });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(`${API_URL}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="dash-bugs"] summary').click();
    const buttons = await page.locator('#bug-buttons button[data-bug]').count();
    if (buttons !== PRODUCT_BUGS.length) throw new Error(`expected ${PRODUCT_BUGS.length} bug controls, found ${buttons}`);
    await page.getByTestId('dash-bug-freshnessMask').click();
    await page.getByTestId('dash-bug-active-freshnessMask').waitFor({ timeout: 5000 });
    await page.getByTestId('dash-bug-clear').click();
    await page.getByTestId('dash-bug-active-freshnessMask').waitFor({ state: 'detached', timeout: 5000 });
    return { buttons, toggle: 'ok' };
  } finally {
    await browser.close();
  }
}

function failedChecks(report) {
  return (report?.checks ?? []).filter((entry) => entry.status !== 'pass').map((entry) => entry.name);
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await clearBugs();
await resetEnvironment();

const summary = {
  startedAt: new Date().toISOString(),
  apiUrl: API_URL,
  appUrl: APP_URL,
  evidenceDir: OUT,
  blindObserver: 'tests/observe.mjs',
  coverage: {
    level1: ['shell_live_socket_and_fleet', 'chat_delivery_and_history', 'drone_request_workflow', 'mobile_layout_has_no_overflow', 'closed_record_is_read_only_and_ordered'],
    level2: ['shell_live_socket_and_fleet', 'event_attribution', 'map_coordinate_integrity', 'marker_socket_fanout', 'video_feed_matches_selection', 'telemetry_fields_are_discoverable'],
    level3: ['presence_heartbeat_updates_last_seen', 'freshness_survives_telemetry_pause', 'recovery_after_socket_kick', 'weak_network_fault_degrades_and_recovers', 'long_running_snapshot_consistency'],
    mobile: ['mobile_layout_has_no_overflow'],
    weakNetwork: ['recovery_after_socket_kick', 'weak_network_fault_degrades_and_recovers'],
    security: ['security_access_boundaries', 'participant_roster_integrity'],
    accessibility: ['accessibility_controls_have_names'],
    performance: ['selection_response_under_budget'],
    longRunning: ['long_running_snapshot_consistency'],
  },
  controlPanel: null,
  cases: [],
  passed: false,
};

try {
  summary.controlPanel = await checkControlPanel();
  await clearBugs();
} catch (error) {
  summary.controlPanel = { error: error.message };
}

let cases = [{ label: 'baseline', bug: null }];
PRODUCT_BUGS.forEach((bug, index) => cases.push({ label: `case-${String(index + 1).padStart(2, '0')}`, bug }));
if (process.env.ONLY) {
  cases = cases.filter((entry) => entry.label === process.env.ONLY || entry.bug === process.env.ONLY);
}

for (const testCase of cases) {
  console.log(`\n=== ${testCase.label}${testCase.bug ? ` (injection ${testCase.bug})` : ''} ===`);
  await clearBugs();
  if (testCase.bug) await setBug(testCase.bug, true);
  await resetEnvironment();

  const ownerName = 'Suite Owner';
  const created = await api('/api/incidents', {
    method: 'POST',
    body: JSON.stringify({
      title: `QA ${testCase.label}`,
      site: 'Incident Response Test Site',
      ownerName,
    }),
  });
  const caseDir = path.join(OUT, testCase.label);
  await mkdir(caseDir, { recursive: true });

  const code = await runObserver({
    API_URL,
    APP_URL,
    CHROME_PATH,
    OBS_ID: created.incidentId,
    OBS_CODE: created.accessKey,
    OBS_OWNER_ID: created.participantId,
    OBS_OWNER_KEY: created.accessKey,
    OBS_OWNER_NAME: ownerName,
    OBS_PHASE: `${testCase.label}-${created.incidentId.slice(0, 8)}`,
    OBS_OUT: caseDir,
  });

  const report = JSON.parse(await readFile(path.join(caseDir, 'report.json'), 'utf8'));
  const failures = failedChecks(report);
  const primaryCheck = testCase.bug ? PRIMARY_CHECKS[testCase.bug] : null;
  const expectedDetection = testCase.bug
    ? failures.includes(primaryCheck)
    : failures.length === 0 && code === 0;
  summary.cases.push({
    label: testCase.label,
    injection: testCase.bug,
    incidentId: created.incidentId,
    observerExit: code,
    primaryCheck,
    expectedDetection,
    failures,
    report: path.join(caseDir, 'report.json'),
  });
  console.log(
    testCase.bug
      ? `${failures.length ? 'DETECTED' : 'MISSED'}: ${failures.join(', ') || 'no failures'}`
      : `BASELINE: ${failures.length ? `FAILED ${failures.join(', ')}` : 'all checks passed'}`,
  );

  await clearBugs();
  await resetEnvironment();
}

summary.finishedAt = new Date().toISOString();
summary.passed =
  summary.cases.every((entry) => entry.expectedDetection) &&
  !summary.controlPanel?.error;

const lines = [
  '# Browser evidence summary',
  '',
  `- Stack: ${summary.appUrl} + ${summary.apiUrl}`,
  `- Blind observer: ${summary.blindObserver}`,
  `- Result: ${summary.passed ? 'PASS' : 'FAIL'}`,
  `- Coverage: ${Object.entries(summary.coverage).map(([key, checks]) => `${key}=${checks.length}`).join(', ')}`,
  '',
  '| Case | Injection | Primary check | Observed failures | Result |',
  '|---|---|---|---|---|',
  ...summary.cases.map(
    (entry) =>
      `| ${entry.label} | ${entry.injection ?? 'none'} | ${entry.primaryCheck ?? 'all checks'} | ${entry.failures.join(', ') || 'none'} | ${entry.expectedDetection ? 'expected' : 'UNEXPECTED'} |`,
  ),
  '',
  `Control panel: ${summary.controlPanel?.error ?? `${summary.controlPanel.buttons} switches verified`}`,
  '',
];

await writeFile(path.join(OUT, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
await writeFile(path.join(OUT, 'summary.md'), lines.join('\n'));

if (!summary.passed) {
  const unexpected = summary.cases.filter((entry) => !entry.expectedDetection);
  throw new Error(`suite failed: ${unexpected.map((entry) => `${entry.label}:${entry.failures.join('|') || 'no failures'}`).join('; ')}`);
}
