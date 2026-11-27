import { mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5174';
const CHROME_PATH = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TMP = process.env.SCREENSHOT_DIR ?? '/var/folders/68/f5ymbqps6xz0r2vd8qdjq27r0000gn/T/opencode';
const viewport = { width: 1600, height: 900 };
const geolocation = { latitude: 18.5613, longitude: 73.6944 };

await mkdir(TMP, { recursive: true });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function api(requestPath, init = {}) {
  const response = await fetch(`${API_URL}${requestPath}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!response.ok) throw new Error(`${requestPath}: ${response.status}`);
  return response.json();
}

async function setBug(name, enabled) {
  await api('/api/incidents/debug/bug', {
    method: 'POST',
    body: JSON.stringify({ name, enabled }),
  });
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

async function caption(page, text, ms = 2200) {
  await page.evaluate((value) => {
    document.getElementById('demo-caption')?.remove();
    const el = document.createElement('div');
    el.id = 'demo-caption';
    el.textContent = value;
    Object.assign(el.style, {
      position: 'fixed',
      left: '50%',
      bottom: '28px',
      transform: 'translateX(-50%)',
      background: 'rgba(8, 14, 27, 0.92)',
      color: '#f8fafc',
      padding: '12px 22px',
      borderRadius: '999px',
      font: '600 18px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      letterSpacing: '0.01em',
      zIndex: '999999',
      boxShadow: '0 12px 32px rgba(0,0,0,0.35)',
      whiteSpace: 'nowrap',
    });
    document.body.appendChild(el);
  }, text);
  await sleep(ms);
}

const browser = await chromium.launch({
  executablePath: CHROME_PATH,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader', '--enable-webgl'],
});

const context = await browser.newContext({
  viewport,
  geolocation,
  permissions: ['geolocation'],
  recordVideo: { dir: TMP, size: viewport },
});
const page = await context.newPage();

try {
  await api('/api/incidents/debug/bug', { method: 'DELETE' });
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('home-page').waitFor({ timeout: 15000 });
  await caption(page, 'Live Incident Response — one shared picture', 3000);

  await page.getByLabel('What is happening?').fill('Chemical fire — Warehouse 4');
  await page.getByLabel('Your name').fill('Kartik');
  await caption(page, 'Start an incident in seconds — no accounts', 1800);
  await page.getByRole('button', { name: 'Start live incident' }).click();
  await page.getByTestId('incident-shell').waitFor({ timeout: 20000 });
  await page.waitForFunction(() => document.querySelectorAll('.fleet-row').length >= 2, null, { timeout: 15000 });
  await caption(page, 'Drones, people and marks are on one live map', 3000);

  const incidentId = page.url().split('/').filter(Boolean).pop();
  const owner = await page.evaluate((id) => JSON.parse(localStorage.getItem(`flytbase.incident.${id}`) ?? 'null'), incidentId);

  await page.getByRole('button', { name: 'Share access' }).click();
  await page.getByTestId('share-modal').waitFor();
  await caption(page, 'Share one code — responders join only this incident', 3000);
  await page.locator('.modal-close').click();

  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('North wall is clear. Keep the south lane open.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.locator('[data-message-id]').filter({ hasText: 'North wall is clear' }).first().waitFor();
  await caption(page, 'Updates land in the incident channel and history', 2500);

  await page.getByLabel('Drone request').fill('Check the roof vent behind building C');
  await page.getByRole('button', { name: 'Ask drone team' }).click();
  await page.locator('[data-request-id]').filter({ hasText: 'Check the roof vent' }).first().waitFor();
  await caption(page, 'Anyone can ask the pilot for a specific view', 2500);

  await page.getByTestId('tab-people').click();
  await page.getByRole('button', { name: 'Simulate location' }).click();
  await page.getByRole('button', { name: 'Add mock team' }).click();
  await caption(page, 'Presence and location are explicit, with freshness chips', 3000);
  await page.getByTestId('tab-situation').click();

  await setBug('freshnessMask', true);
  await page.waitForFunction(
    () => document.querySelector('[data-testid="video-player"]')?.textContent?.includes('freshness masking on'),
    null,
    { timeout: 12000 },
  );
  await caption(page, 'Injected bug: stale data is masked from responders', 2800);
  await setBug('freshnessMask', false);

  const firstSource = await page.getByTestId('video-player').getAttribute('data-video-source');
  await setBug('videoStale', true);
  await page.waitForFunction(
    () => document.querySelector('[data-testid="incident-shell"]')?.getAttribute('data-bugs')?.includes('videoStale'),
    null,
    { timeout: 12000 },
  );
  await page.locator('.fleet-row').nth(1).click();
  await page.waitForFunction(
    (source) => document.querySelector('[data-testid="video-player"]')?.getAttribute('data-video-source') === source,
    firstSource,
    { timeout: 12000 },
  );
  await caption(page, 'Injected bug: video keeps the previous drone feed', 3000);
  await setBug('videoStale', false);

  await actionFor(owner, 'location', { location: { latitude: 18.5615, longitude: 73.6946 } });
  await caption(page, 'Browser test detects all seven injected bugs automatically', 3000);

  const reviewKey = (await api(`/api/incidents/${owner.incidentId}?participantId=${owner.participantId}&accessKey=${owner.accessKey}`)).incident.reviewKey;
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'End incident' }).click();
  await page.getByTestId('read-only-banner').waitFor({ timeout: 12000 });
  await caption(page, 'Ending closes live access and creates a review record', 3000);

  await page.goto(`${APP_URL}/review/${incidentId}?key=${reviewKey}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('incident-shell').waitFor({ timeout: 20000 });
  await caption(page, 'Late joiners and reviewers get the same ordered record', 3500);
} finally {
  await api('/api/incidents/debug/bug', { method: 'DELETE' }).catch(() => undefined);
  const video = page.video();
  await page.close();
  await context.close();
  if (video) {
    const source = await video.path();
    await copyFile(source, path.join(TMP, 'demo-raw.webm'));
    console.log(`video: ${path.join(TMP, 'demo-raw.webm')}`);
  }
  await browser.close();
}
