import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CHROME_PATH = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOTS = process.env.SCREENSHOT_DIR ?? '/var/folders/68/f5ymbqps6xz0r2vd8qdjq27r0000gn/T/opencode';
const viewport = { width: 1600, height: 950 };
const geolocation = { latitude: 18.5613, longitude: 73.6944 };

await mkdir(SHOTS, { recursive: true });

function note(message) {
  console.log(`✓ ${message}`);
}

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

async function waitForBug(page, name, enabled) {
  await page.waitForFunction(
    ({ name: bugName, enabled: wanted }) => {
      const raw = document.querySelector('[data-testid="incident-shell"]')?.getAttribute('data-bugs') ?? '';
      const active = raw.split(',').filter(Boolean).includes(bugName);
      return active === wanted;
    },
    { name, enabled },
    { timeout: 12000 },
  );
}

async function waitForText(page, text, timeout = 12000) {
  await page.getByText(text).first().waitFor({ timeout });
}

async function snapshotFor(identity) {
  const query = new URLSearchParams({
    participantId: identity.participantId,
    accessKey: identity.accessKey,
  });
  return api(`/api/incidents/${identity.incidentId}?${query}`);
}

async function actionFor(identity, endpoint, body = {}) {
  return api(`/api/incidents/${identity.incidentId}/${endpoint}`, {
    method: 'POST',
    body: JSON.stringify({
      participantId: identity.participantId,
      accessKey: identity.accessKey,
      ...body,
    }),
  });
}

const browser = await chromium.launch({
  executablePath: CHROME_PATH,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader', '--enable-webgl'],
});

const pageErrors = [];
const summary = {};

try {
  const context = await browser.newContext({ viewport, geolocation, permissions: ['geolocation'] });
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const dashboard = await context.newPage();
  dashboard.on('pageerror', (error) => pageErrors.push(error.message));
  await dashboard.goto(`${API_URL}/dashboard`, { waitUntil: 'domcontentloaded' });
  await dashboard.locator('[data-testid="dash-bugs"] summary').click();
  await dashboard.getByTestId('dash-bug-freshnessMask').click();
  await dashboard.getByTestId('dash-bug-active-freshnessMask').waitFor();
  await dashboard.getByTestId('dash-bug-clear').click();
  await dashboard.getByTestId('dash-bug-active-freshnessMask').waitFor({ state: 'detached' });
  await dashboard.close();
  note('control panel bug toggles');

  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('home-page').waitFor({ timeout: 15000 });
  await page.getByLabel('What is happening?').fill('Browser smoke incident');
  await page.getByLabel('Your name').fill('Kartik Browser');
  await page.getByRole('button', { name: 'Start live incident' }).click();
  await page.getByTestId('incident-shell').waitFor({ timeout: 20000 });

  const incidentId = page.url().split('/').filter(Boolean).pop();
  assert(incidentId, 'incident id missing from URL');
  const owner = await page.evaluate((id) => JSON.parse(localStorage.getItem(`flytbase.incident.${id}`) ?? 'null'), incidentId);
  assert(owner?.participantId && owner?.accessKey, 'owner identity missing');
  summary.incidentId = incidentId;

  await page.waitForFunction(
    () => document.querySelector('[data-testid="incident-socket"]')?.textContent?.includes('connected'),
    null,
    { timeout: 15000 },
  );
  await page.waitForFunction(() => document.querySelectorAll('.fleet-row').length >= 2, null, { timeout: 15000 });
  assert.equal(await page.getByTestId('incident-status').getAttribute('data-status'), 'active');
  assert.equal(await page.getByTestId('video-player').count(), 1);
  note('owner incident shell, live socket, drones and video tile');

  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Smoke check message');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.locator('[data-message-id]').filter({ hasText: 'Smoke check message' }).first().waitFor();
  note('chat broadcast');

  await page.getByLabel('Drone request').fill('Smoke drone request');
  await page.getByRole('button', { name: 'Ask drone team' }).click();
  await page.locator('[data-request-id]').filter({ hasText: 'Smoke drone request' }).first().waitFor();
  note('drone request');

  await page.getByRole('button', { name: 'Share access' }).click();
  const code = (await page.getByTestId('join-code').textContent())?.trim();
  assert(code && code.length >= 6, 'share code missing');
  await page.locator('.modal-close').click();
  summary.code = code;
  note('share access code');

  const joinContext = await browser.newContext({ viewport, geolocation, permissions: ['geolocation'] });
  const joinPage = await joinContext.newPage();
  joinPage.on('pageerror', (error) => pageErrors.push(error.message));
  await joinPage.goto(`${APP_URL}/incident/${incidentId}?code=${code}`, { waitUntil: 'domcontentloaded' });
  await joinPage.getByTestId('join-gate').waitFor({ timeout: 15000 });
  await joinPage.getByLabel('Your name').fill('Ana Browser');
  await joinPage.getByLabel('Role').selectOption('commander');
  await joinPage.getByRole('button', { name: 'Join incident' }).click();
  await joinPage.getByTestId('incident-shell').waitFor({ timeout: 20000 });
  await joinPage.getByTestId('tab-people').click();
  await joinPage.locator('[data-testid="participant-list"]').getByText('Ana Browser').first().waitFor();
  await page.getByTestId('tab-people').click();
  await page.locator('[data-testid="participant-list"]').getByText('Ana Browser').first().waitFor();
  await page.getByTestId('tab-situation').click();
  await waitForText(joinPage, 'Smoke check message');
  const joiner = await joinPage.evaluate(
    (id) => JSON.parse(localStorage.getItem(`flytbase.incident.${id}`) ?? 'null'),
    incidentId,
  );
  assert(joiner?.participantId, 'joiner identity missing');
  note('late join, shared history and presence fan-out');

  await joinPage.getByRole('button', { name: 'PULL BACK' }).click();
  await page.getByTestId('urgent-banner').waitFor({ timeout: 12000 });
  await page.getByRole('button', { name: 'Acknowledge', exact: true }).click();
  await page.getByTestId('urgent-banner').waitFor({ state: 'detached', timeout: 12000 });
  note('urgent broadcast and acknowledgement');

  await page.screenshot({ path: path.join(SHOTS, 'incident-owner.png'), fullPage: true });
  await joinPage.screenshot({ path: path.join(SHOTS, 'incident-joiner.png'), fullPage: true });

  await setBug('freshnessMask', true);
  await waitForBug(page, 'freshnessMask', true);
  await page.waitForFunction(
    () => document.querySelector('[data-testid="video-player"]')?.textContent?.includes('freshness masking on'),
    null,
    { timeout: 12000 },
  );
  await setBug('freshnessMask', false);
  await waitForBug(page, 'freshnessMask', false);
  note('freshnessMask detected');

  const firstDrone = await page.getByTestId('video-player').getAttribute('data-selected-drone');
  const firstSource = await page.getByTestId('video-player').getAttribute('data-video-source');
  await setBug('videoStale', true);
  await waitForBug(page, 'videoStale', true);
  await page.locator('.fleet-row').nth(1).click();
  await page.waitForFunction(
    ({ firstDrone: droneId, firstSource: source }) => {
      const tile = document.querySelector('[data-testid="video-player"]');
      return tile?.getAttribute('data-selected-drone') !== droneId && tile?.getAttribute('data-video-source') === source;
    },
    { firstDrone, firstSource },
    { timeout: 12000 },
  );
  const staleState = await page.getByTestId('video-player').getAttribute('data-state');
  assert.equal(staleState, 'wrong feed');
  await setBug('videoStale', false);
  await waitForBug(page, 'videoStale', false);
  await page.waitForFunction(
    () => {
      const tile = document.querySelector('[data-testid="video-player"]');
      return tile?.getAttribute('data-selected-drone') === tile?.getAttribute('data-video-source');
    },
    null,
    { timeout: 12000 },
  );
  note('videoStale detected');

  const beforeDuplicate = await snapshotFor(owner);
  await setBug('duplicateJoin', true);
  const duplicate = await api('/api/incidents/join', {
    method: 'POST',
    body: JSON.stringify({ code, name: 'Kartik Browser', role: 'owner' }),
  });
  assert.equal(duplicate.snapshot.participants.length, beforeDuplicate.participants.length + 1);
  await setBug('duplicateJoin', false);
  note('duplicateJoin detected');

  await setBug('wrongAttribution', true);
  await api(`/api/incidents/${incidentId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      participantId: joiner.participantId,
      text: 'Attribution check',
      scope: 'all',
      priority: 'routine',
    }),
  });
  const attributed = await snapshotFor(owner);
  const attributionEvent = attributed.events.find((event) => event.summary.includes('Attribution check'));
  assert.equal(attributionEvent?.actorId, owner.participantId);
  assert.equal(attributionEvent?.data?.actualActorId, joiner.participantId);
  await setBug('wrongAttribution', false);
  note('wrongAttribution detected');

  await setBug('silentParticipant', true);
  const silentBefore = (await snapshotFor(owner)).participants.find((p) => p.id === joiner.participantId);
  await sleep(1100);
  await actionFor(joiner, 'presence', { status: 'connected' });
  const silentAfter = (await snapshotFor(owner)).participants.find((p) => p.id === joiner.participantId);
  assert.equal(silentAfter.lastSeen, silentBefore.lastSeen);
  await setBug('silentParticipant', false);
  await sleep(1100);
  await actionFor(joiner, 'presence', { status: 'connected' });
  const recovered = (await snapshotFor(owner)).participants.find((p) => p.id === joiner.participantId);
  assert(recovered.lastSeen > silentBefore.lastSeen);
  note('silentParticipant detected');

  await setBug('messageDrop', true);
  await actionFor(joiner, 'messages', {
    text: 'Dropped socket probe',
    scope: 'all',
    priority: 'routine',
  });
  await sleep(700);
  assert.equal(await page.getByText('Dropped socket probe').count(), 0);
  await setBug('messageDrop', false);
  await actionFor(owner, 'location', { location: { latitude: 18.5615, longitude: 73.6946 } });
  await waitForText(page, 'Dropped socket probe');
  note('messageDrop detected');

  await setBug('markerDelay', true);
  await actionFor(owner, 'markers', {
    kind: 'point',
    label: 'Delayed marker probe',
    coordinates: [{ latitude: 18.562, longitude: 73.695 }],
  });
  await sleep(700);
  assert.equal(await page.getByText('Delayed marker probe').count(), 0);
  await waitForText(page, 'Delayed marker probe', 7000);
  await setBug('markerDelay', false);
  note('markerDelay detected');

  const reviewKey = (await snapshotFor(owner)).incident.reviewKey;
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'End incident' }).click();
  await page.getByTestId('read-only-banner').waitFor({ timeout: 12000 });
  assert.equal(await page.getByTestId('incident-status').getAttribute('data-status'), 'ended');
  await joinPage.getByTestId('read-only-banner').waitFor({ timeout: 12000 });
  note('incident end propagates read-only state');

  const reviewPage = await context.newPage();
  reviewPage.on('pageerror', (error) => pageErrors.push(error.message));
  await reviewPage.goto(`${APP_URL}/review/${incidentId}?key=${reviewKey}`, {
    waitUntil: 'domcontentloaded',
  });
  await reviewPage.getByTestId('incident-shell').waitFor({ timeout: 20000 });
  await reviewPage.getByTestId('read-only-banner').waitFor();
  assert.equal(await reviewPage.getByRole('textbox', { name: 'Message', exact: true }).count(), 0);
  await reviewPage.screenshot({ path: path.join(SHOTS, 'incident-review.png'), fullPage: true });
  note('read-only review link');

  summary.bugsDetected = [
    'freshnessMask',
    'videoStale',
    'duplicateJoin',
    'wrongAttribution',
    'silentParticipant',
    'messageDrop',
    'markerDelay',
  ];
  summary.screenshots = ['incident-owner.png', 'incident-joiner.png', 'incident-review.png'];
  summary.pageErrors = pageErrors;
  assert.equal(pageErrors.length, 0, `browser page errors: ${pageErrors.join(' | ')}`);
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await api('/api/incidents/debug/bug', { method: 'DELETE' }).catch(() => undefined);
  await browser.close();
}
