import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CHROME_PATH = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = process.env.OBS_OUT ?? '/var/folders/68/f5ymbqps6xz0r2vd8qdjq27r0000gn/T/opencode/observation';
const PHASE = process.env.OBS_PHASE ?? 'case';
const INCIDENT_ID = process.env.OBS_ID;
const CODE = process.env.OBS_CODE;
const OWNER_ID = process.env.OBS_OWNER_ID;
const OWNER_KEY = process.env.OBS_OWNER_KEY;
const OWNER_NAME = process.env.OBS_OWNER_NAME ?? 'Suite Owner';
const TIMEOUT = Number(process.env.OBS_TIMEOUT ?? 6000);
const viewport = { width: 1600, height: 950 };
const geolocation = { latitude: 18.5613, longitude: 73.6944 };
const slug = PHASE.replace(/[^a-z0-9-]/gi, '');
const browserArgs = [
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--use-gl=swiftshader',
  '--enable-webgl',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
];

await mkdir(OUT, { recursive: true });

const report = {
  phase: PHASE,
  incidentId: INCIDENT_ID ?? null,
  startedAt: new Date().toISOString(),
  checks: [],
  pageErrors: [],
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function check(name, fn) {
  try {
    const detail = await fn();
    report.checks.push({ name, status: 'pass', detail: detail ?? null });
    console.log(`PASS ${name}`);
  } catch (error) {
    report.checks.push({ name, status: 'fail', detail: error.message });
    console.log(`FAIL ${name}: ${error.message}`);
  }
}

async function apiRaw(requestPath, init = {}) {
  const response = await fetch(`${API_URL}${requestPath}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, ok: response.ok, body };
}

async function api(requestPath, init = {}) {
  const result = await apiRaw(requestPath, init);
  if (!result.ok) throw new Error(`${requestPath}: ${result.status} ${JSON.stringify(result.body)}`);
  return result.body;
}

function authQuery(auth) {
  const params = new URLSearchParams({ participantId: auth.participantId, accessKey: auth.accessKey });
  return `?${params}`;
}

async function waitForFn(page, fn, arg, timeout, description) {
  try {
    await page.waitForFunction(fn, arg, { timeout, polling: 120 });
  } catch {
    throw new Error(`timed out waiting for ${description}`);
  }
}

async function waitForDomText(page, selector, text, timeout, description) {
  await waitForFn(
    page,
    ([target, expected]) => {
      const el = document.querySelector(target);
      return !!el && (el.textContent ?? '').includes(expected);
    },
    [selector, text],
    timeout,
    description,
  );
}

async function clickDom(page, selector, text) {
  const clicked = await page.evaluate(
    ([target, expected]) => {
      const elements = Array.from(document.querySelectorAll(target));
      const element = expected ? elements.find((el) => (el.textContent ?? '').includes(expected)) : elements[0];
      if (!element) return false;
      element.click();
      return true;
    },
    [selector, text ?? null],
  );
  if (!clicked) throw new Error(`no clickable element ${selector}${text ? ` with text ${text}` : ''}`);
}

async function clickFleetRow(page, index) {
  const clicked = await page.evaluate((rowIndex) => {
    const row = document.querySelectorAll('.fleet-row')[rowIndex];
    if (!row) return false;
    row.click();
    return true;
  }, index);
  if (!clicked) throw new Error(`fleet row ${index} missing`);
}

async function setInput(locator, value) {
  await locator.evaluate((el, next) => {
    const prototype = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value').set;
    setter.call(el, next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function readVideo(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="video-player"]');
    return {
      selected: el?.getAttribute('data-selected-drone') ?? null,
      source: el?.getAttribute('data-video-source') ?? null,
      state: el?.getAttribute('data-state') ?? null,
    };
  });
}

async function safeScreenshot(page, file) {
  try {
    await page.screenshot({ path: path.join(OUT, file), timeout: 12000, animations: 'disabled' });
  } catch {
    return false;
  }
  return true;
}

function near(actual, expected, tolerance = 0.00001) {
  return Math.abs(actual - expected) <= tolerance;
}

let browser;

try {
  if (!INCIDENT_ID || !CODE || !OWNER_ID || !OWNER_KEY) {
    throw new Error('observer requires incident credentials');
  }

  browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true, args: browserArgs });

  const owner = {
    incidentId: INCIDENT_ID,
    participantId: OWNER_ID,
    accessKey: OWNER_KEY,
  };
  const ownerContext = await browser.newContext({ viewport, geolocation, permissions: ['geolocation'] });
  await ownerContext.addInitScript(
    ({ id, identity }) => localStorage.setItem(`flytbase.incident.${id}`, JSON.stringify(identity)),
    { id: INCIDENT_ID, identity: { ...owner, name: OWNER_NAME, role: 'owner' } },
  );
  const ownerPage = await ownerContext.newPage();
  ownerPage.setDefaultTimeout(TIMEOUT);
  ownerPage.on('pageerror', (error) => report.pageErrors.push(`owner: ${error.message}`));
  await ownerPage.goto(`${APP_URL}/incident/${INCIDENT_ID}?code=${CODE}`, { waitUntil: 'domcontentloaded' });
  await waitForFn(ownerPage, () => !!document.querySelector('[data-testid="incident-shell"]'), null, 18000, 'owner shell');
  await waitForFn(
    ownerPage,
    () => (document.querySelector('[data-testid="incident-socket"]')?.textContent ?? '').includes('connected'),
    null,
    12000,
    'owner socket',
  );
  await waitForFn(ownerPage, () => document.querySelectorAll('.fleet-row').length >= 2, null, 12000, 'fleet rows');

  const JOINER_APP_URL = APP_URL.includes('127.0.0.1')
    ? APP_URL.replace('127.0.0.1', 'localhost')
    : APP_URL.replace('localhost', '127.0.0.1');
  const joinerContext = await browser.newContext({ viewport, geolocation, permissions: ['geolocation'] });
  const joinerPage = await joinerContext.newPage();
  joinerPage.setDefaultTimeout(TIMEOUT);
  joinerPage.on('pageerror', (error) => report.pageErrors.push(`joiner: ${error.message}`));
  await joinerPage.goto(`${JOINER_APP_URL}/incident/${INCIDENT_ID}?code=${CODE}`, { waitUntil: 'domcontentloaded' });
  await waitForFn(joinerPage, () => !!document.querySelector('[data-testid="join-gate"]'), null, 12000, 'join gate');
  await setInput(joinerPage.getByLabel('Your name'), `${slug} Responder`);
  await joinerPage.getByLabel('Role').selectOption('field');
  await clickDom(joinerPage, 'button', 'Join incident');
  await waitForFn(joinerPage, () => !!document.querySelector('[data-testid="incident-shell"]'), null, 18000, 'joiner shell');
  await waitForFn(
    joinerPage,
    () => (document.querySelector('[data-testid="incident-socket"]')?.textContent ?? '').includes('connected'),
    null,
    12000,
    'joiner socket',
  );
  const joiner = await joinerPage.evaluate(
    (id) => JSON.parse(localStorage.getItem(`flytbase.incident.${id}`) ?? 'null'),
    INCIDENT_ID,
  );

  const live = () => api(`/api/incidents/${INCIDENT_ID}${authQuery(owner)}`);
  const act = (endpoint, body = {}) =>
    api(`/api/incidents/${INCIDENT_ID}/${endpoint}`, {
      method: 'POST',
      body: JSON.stringify({ ...owner, ...body }),
    });
  const actAs = (auth, endpoint, body = {}) =>
    api(`/api/incidents/${INCIDENT_ID}/${endpoint}`, {
      method: 'POST',
      body: JSON.stringify({ ...auth, ...body }),
    });

  await check('shell_live_socket_and_fleet', async () => {
    const snapshot = await live();
    if (snapshot.incident.status !== 'active') throw new Error('incident is not live');
    if (!joiner?.participantId) throw new Error('joiner identity missing');
    return { drones: await ownerPage.locator('.fleet-row').count(), participants: snapshot.participants.length };
  });

  await check('chat_delivery_and_history', async () => {
    const token = `${slug}-chat`;
    await act('messages', { text: token, scope: 'all', priority: 'routine' });
    await waitForDomText(joinerPage, '[data-testid="message-list"]', token, 4500, 'chat message on responder view');
    const snapshot = await live();
    if (!snapshot.messages.some((m) => m.text === token)) throw new Error('message missing from history');
    return token;
  });

  await check('drone_request_workflow', async () => {
    const token = `${slug} drone request`;
    await setInput(ownerPage.getByLabel('Drone request'), token);
    await clickDom(ownerPage, 'button', 'Ask drone team');
    await waitForDomText(ownerPage, '[data-testid="requests-panel"]', token, 4500, 'drone request on owner view');
    const snapshot = await live();
    const request = snapshot.requests.find((r) => r.text === token);
    if (!request || request.status !== 'open') throw new Error('request not recorded as open');
    await act(`requests/${request.id}`, { status: 'acknowledged' });
    const updated = await live();
    if (updated.requests.find((r) => r.id === request.id)?.status !== 'acknowledged') {
      throw new Error('request acknowledgement missing');
    }
    return request.id;
  });

  await check('marker_socket_fanout', async () => {
    const base = await live();
    const label = `${slug} checkpoint`;
    const response = await act('markers', {
      kind: 'point',
      label,
      note: 'Shared reference check',
      coordinates: [{ latitude: base.incident.location.latitude, longitude: base.incident.location.longitude }],
    });
    await waitForDomText(joinerPage, 'body', label, 1800, 'marker on responder view');
    return response.markers.find((m) => m.label === label)?.id ?? null;
  });

  await check('message_socket_fanout', async () => {
    const token = `${slug} socket fanout`;
    await actAs(joiner, 'messages', { text: token, scope: 'all', priority: 'routine' });
    await waitForDomText(ownerPage, '[data-testid="message-list"]', token, 4000, 'message on owner view');
    return token;
  });

  await check('participant_roster_integrity', async () => {
    const duplicate = await api('/api/incidents/join', {
      method: 'POST',
      body: JSON.stringify({ code: CODE, name: OWNER_NAME }),
    });
    if (duplicate.participantId !== OWNER_ID) throw new Error('same-name join created a second identity');
    const snapshot = await live();
    const expected = new Set([OWNER_ID, joiner.participantId]);
    const extras = snapshot.participants.filter((p) => p.status !== 'left' && !expected.has(p.id));
    if (extras.length) throw new Error(`unexpected participants: ${extras.map((p) => p.name).join(', ')}`);
    return snapshot.participants.length;
  });

  await check('presence_heartbeat_updates_last_seen', async () => {
    const before = (await live()).participants.find((p) => p.id === joiner.participantId)?.lastSeen ?? 0;
    await actAs(joiner, 'presence', { status: 'connected' });
    await sleep(250);
    const after = (await live()).participants.find((p) => p.id === joiner.participantId)?.lastSeen ?? 0;
    if (after <= before) throw new Error(`lastSeen did not advance: ${before} -> ${after}`);
    return after - before;
  });

  await check('event_attribution', async () => {
    const token = `${slug} attribution`;
    await actAs(joiner, 'messages', { text: token, scope: 'all', priority: 'routine' });
    const snapshot = await live();
    const event = snapshot.events.find((e) => e.summary.includes(token));
    if (!event) throw new Error('event missing');
    if (event.actorId !== joiner.participantId) throw new Error(`actor ${event.actorId}, expected ${joiner.participantId}`);
    if (event.data?.actualActorId) throw new Error('record contains a hidden actual actor');
    return event.seq;
  });

  await check('map_coordinate_integrity', async () => {
    const base = await live();
    const center = base.incident.location;
    await act('location', { location: { latitude: center.latitude, longitude: center.longitude } });
    const snapshot = await live();
    const person = snapshot.participants.find((p) => p.id === OWNER_ID);
    if (!person?.location) throw new Error('location missing');
    if (!near(person.location.latitude, center.latitude) || !near(person.location.longitude, center.longitude)) {
      throw new Error(`reported ${person.location.latitude},${person.location.longitude} expected ${center.latitude},${center.longitude}`);
    }
    const label = `${slug} checkpoint`;
    const marker = snapshot.markers.find((m) => m.label === label);
    if (!marker) throw new Error('marker missing');
    if (!near(marker.coordinates[0].latitude, center.latitude) || !near(marker.coordinates[0].longitude, center.longitude)) {
      throw new Error('marker coordinate drift');
    }
    return center;
  });

  await check('video_feed_matches_selection', async () => {
    const first = await readVideo(ownerPage);
    await clickFleetRow(ownerPage, 1);
    await waitForFn(
      ownerPage,
      (previous) => {
        const el = document.querySelector('[data-testid="video-player"]');
        const selected = el?.getAttribute('data-selected-drone') ?? null;
        const source = el?.getAttribute('data-video-source') ?? null;
        return !!source && !!selected && selected !== previous && source === selected;
      },
      first.selected,
      6000,
      'video source to follow selection',
    );
    if (first.source !== first.selected) throw new Error(`initial feed mismatch ${first.source} vs ${first.selected}`);
    return first.selected;
  });

  await check('selection_response_under_budget', async () => {
    await ownerPage.reload({ waitUntil: 'domcontentloaded' });
    await waitForFn(ownerPage, () => document.querySelectorAll('.fleet-row').length >= 2, null, 10000, 'fleet rows after reload');
    const started = Date.now();
    await clickFleetRow(ownerPage, 0);
    await waitForFn(
      ownerPage,
      () => {
        const el = document.querySelector('[data-testid="video-player"]');
        return el?.getAttribute('data-selected-drone') === 'drone-1' && el?.getAttribute('data-video-source') === 'drone-1';
      },
      null,
      4000,
      'selection response within budget',
    );
    const elapsed = Date.now() - started;
    if (elapsed > 4000) throw new Error(`selection took ${elapsed}ms`);
    return elapsed;
  });

  await check('telemetry_fields_are_discoverable', async () => {
    await clickFleetRow(joinerPage, 0);
    await waitForFn(joinerPage, () => !!document.querySelector('[data-field="diagnostic_pulse"]'), null, 6000, 'diagnostic telemetry field');
    return 'diagnostic_pulse rendered';
  });

  await check('freshness_survives_telemetry_pause', async () => {
    await api('/api/control/sim', { method: 'POST', body: JSON.stringify({ action: 'stop' }) });
    try {
      await waitForFn(
        ownerPage,
        () => document.querySelector('[data-testid="video-player"]')?.getAttribute('data-state') === 'stale',
        null,
        15000,
        'stale telemetry state',
      );
    } finally {
      await api('/api/control/sim', { method: 'POST', body: JSON.stringify({ action: 'start' }) });
    }
    await waitForFn(
      ownerPage,
      () => document.querySelector('[data-testid="video-player"]')?.getAttribute('data-state') === 'live',
      null,
      6000,
      'live telemetry recovery',
    );
    return 'stale then live';
  });

  await check('urgent_acknowledgement_is_recorded', async () => {
    const token = `${slug} urgent receipt`;
    await actAs(joiner, 'messages', { text: token, scope: 'all', priority: 'urgent' });
    await waitForFn(ownerPage, () => !!document.querySelector('[data-testid="urgent-banner"]'), null, 4500, 'urgent banner');
    await clickDom(ownerPage, '[data-testid="urgent-banner"] button');
    await sleep(450);
    const snapshot = await live();
    const message = snapshot.messages.find((m) => m.text === token);
    if (!message?.acknowledgedBy.includes(OWNER_ID)) throw new Error('acknowledgement missing from record');
    return message.id;
  });

  await check('mobile_layout_has_no_overflow', async () => {
    await joinerPage.setViewportSize({ width: 390, height: 844 });
    await sleep(350);
    const metrics = await joinerPage.evaluate(() => {
      const shell = document.querySelector('[data-testid="incident-shell"]')?.getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        shellLeft: shell?.left ?? 0,
        shellRight: shell?.right ?? 0,
      };
    });
    await safeScreenshot(joinerPage, `${slug}-mobile.png`);
    await joinerPage.setViewportSize(viewport);
    if (metrics.scrollWidth > metrics.innerWidth + 4) throw new Error(`horizontal overflow ${metrics.scrollWidth} > ${metrics.innerWidth}`);
    if (metrics.shellRight > metrics.innerWidth + 4 || metrics.shellLeft < -4) throw new Error('shell outside viewport');
    return metrics;
  });

  await check('recovery_after_socket_kick', async () => {
    await api('/api/control/fault', {
      method: 'POST',
      body: JSON.stringify({ kind: 'socket-kick', seconds: 1 }),
    });
    await sleep(1600);
    await waitForFn(
      ownerPage,
      () => (document.querySelector('[data-testid="incident-socket"]')?.textContent ?? '').includes('connected'),
      null,
      7000,
      'owner reconnect',
    );
    await waitForFn(
      joinerPage,
      () => (document.querySelector('[data-testid="incident-socket"]')?.textContent ?? '').includes('connected'),
      null,
      7000,
      'joiner reconnect',
    );
    const token = `${slug} after kick`;
    await actAs(joiner, 'messages', { text: token, scope: 'all', priority: 'routine' });
    await waitForDomText(ownerPage, '[data-testid="message-list"]', token, 4500, 'message after socket kick');
    return token;
  });

  await check('weak_network_fault_degrades_and_recovers', async () => {
    await api('/api/control/fault', {
      method: 'POST',
      body: JSON.stringify({ kind: 'socket-delay', value: 4000 }),
    });
    try {
      await waitForFn(
        ownerPage,
        () => document.querySelector('[data-testid="video-player"]')?.getAttribute('data-state') === 'delayed',
        null,
        7000,
        'delayed telemetry under network fault',
      );
    } finally {
      await api('/api/control/fault', { method: 'DELETE' });
    }
    await waitForFn(
      ownerPage,
      () => document.querySelector('[data-testid="video-player"]')?.getAttribute('data-state') === 'live',
      null,
      6000,
      'live telemetry after network fault clears',
    );
    return 'delayed then live';
  });

  await check('accessibility_controls_have_names', async () => {
    const audit = await ownerPage.evaluate(() => {
      const controls = Array.from(document.querySelectorAll('button, input, select, textarea, [role="button"]')).filter(
        (el) => el.getClientRects().length > 0,
      );
      const unnamed = controls
        .filter((el) => {
          const fromLabels = el.labels?.length ? Array.from(el.labels).map((label) => label.textContent).join(' ') : '';
          const name = el.getAttribute('aria-label') || el.getAttribute('title') || fromLabels || el.textContent || '';
          return !name.trim();
        })
        .map((el) => `${el.tagName.toLowerCase()}[${el.getAttribute('data-testid') ?? el.className}]`);
      return { total: controls.length, unnamed };
    });
    if (audit.unnamed.length) throw new Error(`unnamed controls: ${audit.unnamed.join(', ')}`);
    return audit;
  });

  await check('security_access_boundaries', async () => {
    const snapshot = await live();
    const wrongKey = await apiRaw(
      `/api/incidents/${INCIDENT_ID}?participantId=${encodeURIComponent(OWNER_ID)}&accessKey=wrong`,
    );
    const wrongParticipant = await apiRaw(
      `/api/incidents/${INCIDENT_ID}?participantId=not-a-participant&accessKey=${encodeURIComponent(OWNER_KEY)}`,
    );
    const missingReviewKey = await apiRaw(`/api/incidents/${INCIDENT_ID}/review`);
    const validReview = await apiRaw(
      `/api/incidents/${INCIDENT_ID}/review?key=${encodeURIComponent(snapshot.incident.reviewKey)}`,
    );
    if (wrongKey.ok || wrongParticipant.ok || missingReviewKey.ok) throw new Error('invalid access was accepted');
    if (!validReview.ok || validReview.body.incident.id !== INCIDENT_ID) throw new Error('valid review key rejected');
    return { wrongKey: wrongKey.status, wrongParticipant: wrongParticipant.status, review: validReview.status };
  });

  await check('long_running_snapshot_consistency', async () => {
    const before = await live();
    await sleep(6000);
    const after = await live();
    const socket = await ownerPage.evaluate(
      () => document.querySelector('[data-testid="incident-socket"]')?.textContent ?? '',
    );
    if (!socket.includes('connected')) throw new Error(`socket changed to ${socket}`);
    if (after.events.length < before.events.length) throw new Error('event history shrank');
    if (after.events.at(-1)?.seq < before.events.at(-1)?.seq) throw new Error('event sequence moved backwards');
    if (report.pageErrors.length) throw new Error(report.pageErrors.join(' | '));
    return { events: after.events.length, seq: after.events.at(-1)?.seq ?? 0 };
  });

  await check('closed_record_is_read_only_and_ordered', async () => {
    const before = await live();
    await act('end');
    await waitForFn(joinerPage, () => !!document.querySelector('[data-testid="read-only-banner"]'), null, 7000, 'read-only banner');
    const review = await api(`/api/incidents/${INCIDENT_ID}/review?key=${encodeURIComponent(before.incident.reviewKey)}`);
    const seq = review.events.map((e) => e.seq);
    if (!seq.every((value, index) => index === 0 || value > seq[index - 1])) {
      throw new Error(`events out of order: ${seq.join(',')}`);
    }
    await safeScreenshot(ownerPage, `${slug}-review.png`);
    return { events: seq.length, last: seq[seq.length - 1] };
  });

  await check('no_browser_errors', async () => {
    if (report.pageErrors.length) throw new Error(report.pageErrors.join(' | '));
    return 'none';
  });

  await safeScreenshot(ownerPage, `${slug}-owner.png`);
} catch (error) {
  report.checks.push({ name: 'observer_setup', status: 'fail', detail: error.message });
  console.log(`FAIL observer_setup: ${error.message}`);
} finally {
  report.finishedAt = new Date().toISOString();
  report.passed = report.checks.every((entry) => entry.status === 'pass');
  await writeFile(path.join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  if (browser) await browser.close();
}
