import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { hash } from 'argon2';
import { chromium } from 'playwright';

const port = '4379';
const url = 'http://127.0.0.1:' + port;
const temp = await mkdtemp(join(tmpdir(), 'panel-qa-'));
const password = randomBytes(30).toString('base64url');
const hashValue = await hash(password);
const env = {
  ...process.env,
  OPENROUTER_API_KEY: '',
  CHAT_MODE: 'mock',
  CHAT_REVIEW_MODE: 'interest',
  PORTFOLIO_STORE: 'sqlite',
  CHAT_DATA_DIR: temp,
  ADMIN_LOCAL: '1',
  ADMIN_LOCAL_PORT: port,
  ADMIN_PASSWORD_HASH: hashValue,
};
const server = spawn(
  process.execPath,
  ['node_modules/.bin/astro', 'dev', '--ignore-lock', '--host', '127.0.0.1', '--port', port],
  { env, stdio: ['ignore', 'inherit', 'inherit'] },
);
let browser;
try {
  let started = false;
  for (let n = 0; n < 80; n++) {
    if (server.exitCode !== null) throw new Error('Astro did not start');
    try {
      const data = await (await fetch(url + '/api/health')).json();
      if (data.chatMode === 'mock') {
        started = true;
        break;
      }
    } catch {}
    await delay(250);
  }
  assert(started, 'Isolated local server not ready');
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) =>
    route.request().url().startsWith(url) ? route.continue() : route.abort(),
  );
  await page.goto(url + '/admin/');
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();
  const projects = page.locator('.adm-sidebar button').filter({ hasText: 'Proyectos' });
  await projects.click();
  const request = page.request;
  async function state() {
    const response = await request.get(url + '/api/admin');
    assert.equal(response.status(), 200);
    return response.json();
  }
  async function post(data, status = 200, endpoint = '/api/admin') {
    const response = await request.post(url + endpoint, { data, headers: { Origin: url } });
    assert.equal(
      response.status(),
      status,
      endpoint + ' ' + (data.action ?? 'ask') + ' http ' + response.status(),
    );
    return response.json();
  }
  const ask = (content, extra = {}, status = 200) =>
    post(
      { locale: 'es', messages: [{ role: 'user', content }], requestId: randomUUID(), ...extra },
      status,
      '/api/chat',
    );
  const initial = (await state()).settings;
  assert.equal(initial.version, 0);
  assert.deepEqual(initial.order, ['locksonar', 'kadvora-portfolio']);
  assert.equal(initial.workflow, true);
  assert(!initial.hidden.includes('kadvora-portfolio'));
  const project = page.getByRole('article', { name: 'LockSonar' });
  await project.waitFor();
  assert.deepEqual(await project.locator('.adm-project-counts dd').allTextContents(), ['0', '0', '—']);
  await project.getByRole('button', { name: 'Desglose' }).click();
  await project.getByText('Sin desglose de clics en este periodo.').waitFor();
  await project.getByRole('button', { name: 'Vista previa' }).click();
  await project.getByRole('link', { name: /Abrir ficha en español/ }).waitFor();
  assert.equal(await project.getByRole('link').count(), 2);
  assert.equal(await project.getByRole('button', { name: 'Desglose' }).getAttribute('aria-expanded'), 'false');
  await page.getByLabel('Mostrar LockSonar en el sitio público').click();
  await page.locator('.adm-sidebar button').filter({ hasText: 'Portfolio y contactos' }).click();
  const workflow = page.getByRole('switch', { name: 'Flujo de ingeniería E2E' });
  assert.equal(await workflow.getAttribute('aria-checked'), 'true');
  await workflow.click();
  assert.equal(await workflow.getAttribute('aria-checked'), 'false');
  const done = page.waitForResponse(
    (r) => r.url().endsWith('/api/admin') && r.request().method() === 'POST',
  );
  await page.getByText('Guardar cambios', { exact: true }).click();
  assert.equal((await done).status(), 200);
  const visible = (await state()).settings;
  assert.deepEqual(visible.hidden, ['locksonar']);
  assert.equal(visible.workflow, false);
  for (const path of [
    '/es/',
    '/en/',
    '/es/projects/',
    '/en/projects/kadvora-portfolio/',
    '/sitemap.xml',
  ]) {
    const r = await request.get(url + path);
    assert.equal(r.status(), 200, path);
    if (/locksonar|Kadvora Forge|#workflow|id="workflow"|\/(?:es|en)\/workflow\//i.test(await r.text()))
      throw new Error('Hidden content present at ' + path);
  }
  for (const path of [
    '/es/workflow/',
    '/en/workflow/',
    '/es/projects/locksonar/',
    '/en/projects/locksonar/',
    '/images/projects/locksonar/dashboard.png',
    '/images/projects/locksonar/dashboard-preview-720.avif',
  ]) {
    assert.equal((await request.get(url + path)).status(), 404, path);
  }
  console.log('Login, UI save, bilingual pages, gallery and sitemap OK');
  assert.doesNotMatch((await ask('Quién es Alberto?')).reply, /locksonar/i);
  assert((await ask('Cuéntame sobre LockSonar')).unknown);
  assert.equal((await state()).conversations.length, 0);
  const proof = {
    conversationId: randomUUID(),
    deleteToken: randomUUID(),
    archiveStartedAt: Date.now(),
    consentVersion: (await (await request.get(url + '/api/chat')).json()).consentVersion,
  };
  const turn = await ask('Quién es Alberto?', { ...proof, archive: true });
  assert.equal(turn.archived, true);
  const snapshot = await state();
  assert.equal(snapshot.conversations.length, 1);
  assert(!JSON.stringify(snapshot).includes('Quién es Alberto?'));
  const read = await post({ action: 'read', id: proof.conversationId });
  assert.equal(read.messages[0].answer, turn.reply);
  await post({ action: 'review', id: proof.conversationId });
  for (let n = 1; n <= 3; n++)
    assert.equal((await ask('Escribe una receta de paella')).state.strikes, n);
  assert.equal((await ask('Hola', {}, 403)).code, 'BLOCKED');
  await post({ action: 'appeal' }, 200, '/api/chat');
  const block = (await state()).blocks[0];
  assert(block.ref);
  await post({ action: 'block', hours: 48, id: block.id, reason: 'Revision manual' });
  await post({ action: 'unblock', id: block.id });
  assert((await ask('Hola')).ok);
  console.log('Local answers, archive, review, block, appeal and release OK');
  await post({ action: 'save', settings: initial }, 409);
  await post({
    action: 'save',
    settings: {
      ...visible,
      hidden: visible.order,
      chat: false,
      jobs: false,
      freelance: false,
      email: 'sample@example.org',
    },
  });
  assert.equal((await ask('Hola', {}, 403)).code, 'DISABLED');
  await post(
    { action: 'delete', conversationId: proof.conversationId, deleteToken: proof.deleteToken },
    200,
    '/api/chat',
  );
  assert.equal((await state()).conversations.length, 0);
  for (const lang of ['es', 'en']) {
    const html = await (await request.get(url + '/' + lang + '/')).text();
    assert(html.includes('sample@example.org'));
    assert(!/locksonar|id="projects"/i.test(html));
    // Astro dev styles include the checkout directory, which shares this project's slug.
    const path = '/' + lang + '/projects/kadvora-portfolio/';
    assert(!html.includes(path));
    assert(!html.includes('github.com/kadvora/kadvora-portfolio'));
    assert(!html.includes('/images/projects/kadvora-portfolio/'));
    assert.equal((await request.get(url + path)).status(), 404);
  }
  assert.equal((await request.get(url + '/images/projects/kadvora-portfolio/home.png')).status(), 404);
  await post({ action: 'restore', version: 0, current: 2 });
  assert.equal((await request.get(url + '/es/projects/locksonar/')).status(), 200);
  assert.equal((await state()).settings.workflow, true);
  const sitemap = await (await request.get(url + '/sitemap.xml')).text();
  for (const lang of ['es', 'en']) {
    const home = await (await request.get(url + '/' + lang + '/')).text();
    assert(home.includes('data-layout="pair"'));
    const workflowPath = '/' + lang + '/workflow/';
    assert(sitemap.includes(workflowPath));
    assert(home.includes(workflowPath), 'Missing public link to ' + workflowPath);
    const release = await request.get(url + workflowPath + '?scenario=release', {
      headers: { 'Sec-Fetch-Dest': 'document', 'User-Agent': 'Portfolio QA' },
    });
    assert.equal(release.status(), 200, workflowPath);
    assert.equal((await state()).metrics.routes[lang + '/workflow'], 1);
    const path = '/' + lang + '/projects/kadvora-portfolio/';
    assert(home.includes(path));
    const pageResponse = await request.get(url + path);
    assert.equal(pageResponse.status(), 200);
    const article = await pageResponse.text();
    assert(article.includes('href="https://github.com/kadvora/kadvora-portfolio"'));
    assert(article.includes('/images/projects/kadvora-portfolio/home.png'));
  }
  console.log('Bilingual workflow links, restore and aggregate page views OK');
  assert.equal((await state()).settings.chat, true);
  await post({ action: 'save', settings: { ...(await state()).settings, perMinute: 25 } });
  const visitorContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const visitor=await visitorContext.newPage();
  visitor.setDefaultTimeout(10000);
  visitor.on('pageerror', (e) => {errors.push(e.message);console.error('Visitor',e.message)});
  await visitorContext.route('**/*', (route) =>
    route.request().url().startsWith(url) ? route.continue() : route.abort(),
  );
  await visitor.goto(url + '/es/');
  const actions = [];
  visitor.on('request', (r) => {
    if (r.url() === url + '/api/click') actions.push(r.postData());
  });
  const clipboard = (ok) => visitor.evaluate((success) => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { if (!success) throw new Error('test'); } },
    });
  }, ok);
  const copy = visitor.locator('[data-copy-email]');
  await clipboard(false);
  await copy.click();
  await visitor.locator('[data-copy-status]:not(:empty)').waitFor();
  await clipboard(true);
  const copied = visitor.waitForResponse((r) => r.url() === url + '/api/click');
  await copy.click();
  assert.equal((await copied).status(), 204);
  assert.deepEqual(actions, ['es:contact:copy']);
  assert.equal((await state()).metrics.days.at(-1).detail.actions['profile:copy'], 1);
  await clipboard(false);
  await copy.click();
  await visitor.locator('[data-copy-status]:not(:empty)').waitFor();
  assert.equal(await copy.locator('[data-copy-text]').textContent(), await copy.getAttribute('data-label-default'));
  const talk = visitor.waitForResponse((r) => r.url() === url + '/api/click');
  await visitor.locator('.hero a[href="#contact"]').click();
  assert.equal((await talk).status(), 204);
  assert.deepEqual(actions, ['es:contact:copy', 'es:hero:talk']);
  const job = visitor.locator('.career [data-experience-toggle]').first();
  const summary = visitor.locator('.career .description').first();
  await job.waitFor();
  assert.equal(await summary.isVisible(), false);
  await job.click();
  await summary.waitFor();
  assert.equal(await job.getAttribute('aria-expanded'), 'true');
  await job.click();
  assert.equal(await summary.isVisible(), false);
  const launch = () =>
    visitor.getByRole('button', { name: 'Abrir asistente', exact: true }).click();
  await launch();
  const askViaUI = async (text) => {
    const composer = visitor.getByPlaceholder('Escribe tu pregunta');
    await composer.fill(text);
    const answered = visitor.waitForResponse(
      (r) => r.url().endsWith('/api/chat') && r.request().method() === 'POST',
    );
    await composer.press('Enter');
    const response = await answered;
    assert.equal(response.status(), 200);
    return response.json();
  };
  const button = (name) => visitor.getByRole('button', { name, exact: true });
  await button('Usar el chat sin guardar para revisión').waitFor();
  assert.equal((await askViaUI('¿Qué idiomas habla?')).archived, true);
  await button('Usar el chat sin guardar para revisión').click();
  const saved = (await state()).conversations[0];
  assert.equal(saved.reviewMode, 'interest');
  assert.equal(saved.ref, undefined);
  const peer = await visitor.context().newPage();
  peer.setDefaultTimeout(9000);
  await peer.goto(url + '/es/');
  await peer.getByRole('button', { name: 'Abrir asistente', exact: true }).click();
  await peer.getByText('Tus nuevas preguntas quedan fuera', { exact: false }).first().waitFor();
  assert.equal(await peer.locator('[role=log]').textContent(), '');
  assert.equal(await peer.evaluate(() => JSON.stringify(localStorage).includes('idiomas')), false);
  await peer.close();
  await visitor.reload();
  await launch();
  await visitor.getByText('Tus nuevas preguntas quedan fuera', { exact: false }).first().waitFor();
  assert.equal((await askViaUI('¿Qué idiomas habla?')).archived, false);
  const updated = await state();
  assert.equal(updated.conversations[0].count, 1);
  assert.equal(updated.metrics.topics.languages, 2);
  await visitor
    .locator('.assistant-panel')
    .getByRole('button', { name: 'Privacidad y conversación' })
    .click();
  await visitor.getByRole('button', { name: 'Borrar el archivo del servidor' }).first().click();
  await button('Confirmar borrado').click();
  await visitor
    .getByText(/Archivo eliminado|borrado del servidor|Archivo borrado/i)
    .first()
    .waitFor();
  assert.equal((await state()).conversations.length, 0);
  await visitor.close();
  const click = await request.post(url + '/api/click', {
    headers: { Origin: url }, data: 'es:detail:demo:locksonar',
  });
  assert.equal(click.status(), 204);
  await page.reload();
  const topics = page.locator('section.adm-panel').filter({ hasText: 'Temas identificados' });
  await topics.waitFor();
  assert(updated.metrics.topics.unknown > 0);
  assert.doesNotMatch(await topics.innerText(), /Sin resolver/);
  await projects.click();
  await project.getByRole('button', { name: 'Desglose' }).click();
  const demo = project.locator('dt').filter({ hasText: /^Demo$/ });
  await demo.waitFor();
  assert.equal(await demo.locator('+ dd').innerText(), '1');
  await page.getByRole('button', { name: '30 días', exact: true }).click();
  assert.equal(await demo.isVisible(), true);
  assert.equal(await project.locator('.adm-project-counts dd').last().innerText(), '1');
  await page.locator('.adm-sidebar button').filter({ hasText: 'Asistente IA' }).click();
  await page.getByText('Presupuesto y límites de uso', { exact: true }).waitFor();
  await page.locator('#adm-budget').fill('0');
  await page.locator('#adm-per-min').fill('1');
  await page.locator('#adm-per-day').fill('1');
  const savedLimits = page.waitForResponse(
    (r) => r.url().endsWith('/api/admin') && r.request().method() === 'POST',
  );
  await page.getByText('Guardar cambios', { exact: true }).click();
  assert.equal((await savedLimits).status(), 200);
  const limited = await state();
  assert.equal(limited.settings.budget, 0);
  assert.equal(limited.metrics.canReserve, false);
  assert.equal((await ask('Hola', {}, 429)).code, 'RATE_LIMITED');
  assert.equal((await state()).metrics.days.at(-1).detail.rejected, 1);
  console.log('Project preview, topic separation and saved budget and request limits OK');
  await page.locator('.adm-sidebar button').filter({ hasText: 'Conversaciones' }).click();
  assert.equal(await page.locator('.adm-table-actions').count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.locator('.adm-mobile-tab:visible').count(), 6);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log(
    'Mobile opt-out persists, storage is unlinked, both questions counted and deletion verified',
  );
  await post({ action: 'logout' });
  assert.equal((await state()).authenticated, false);
  await post({ action: 'read', id: proof.conversationId }, 401);
  // The viewer must fit high-resolution originals on first open and after navigation.
  await page.goto(url + '/es/projects/locksonar/');
  const preview = page.locator('.gallery-preview:visible');
  await preview.scrollIntoViewIfNeeded();
  await page.locator('astro-island:not([ssr]) .gallery-preview:visible').click();
  const viewer = page.locator('.viewer-image');
  async function checkFit(filename) {
    const image = viewer.locator('img:visible');
    // A lazy image can be visible before Chromium starts fetching its source.
    await page.waitForFunction((name) =>
      [...document.querySelectorAll('.viewer-image img')].some((img) =>
        img.getClientRects().length && img.currentSrc.endsWith('/' + name) &&
        img.complete && img.naturalWidth > 0,
      ), filename,
    );
    await image.evaluate((img) => img.decode());
    assert((await image.getAttribute('src')).endsWith('/' + filename));
    assert.equal(await viewer.getAttribute('data-pan'), 'false');
    assert(await viewer.evaluate((el) =>
      el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
    ));
  }
  await checkFit('dashboard.png');
  await page.keyboard.press('1');
  await page.locator('.viewer-image[data-pan=true]').waitFor();
  await page.keyboard.press('ArrowRight');
  await viewer.locator('img[src$="/executive-report.png"]').waitFor();
  await checkFit('executive-report.png');
  await page.keyboard.press('Escape');
  await viewer.waitFor({ state: 'hidden' });
  // Reopen a cached screenshot. It can paint before the first resize callback.
  await page.locator('.gallery [role=tab]').first().click();
  const firstFrameFits = await preview.evaluate((button) => new Promise((resolve) => {
    button.click();
    requestAnimationFrame(() => {
      const frame = document.querySelector('.viewer-image');
      resolve(Boolean(frame && frame.scrollWidth <= frame.clientWidth && frame.scrollHeight <= frame.clientHeight));
    });
  }));
  assert.equal(firstFrameFits, true);
  await checkFit('dashboard.png');
  await page.keyboard.press('Escape');
  await page.goto(url + '/es/projects/kadvora-portfolio/');
  await preview.scrollIntoViewIfNeeded();
  const isLight = async () => (await page.locator('html').getAttribute('data-theme')) === 'light';
  const initialLight = await isLight();
  await page.locator('[data-theme-toggle]').click();
  assert.notEqual(await isLight(), initialLight);
  const filename = initialLight ? 'home.png' : 'home-light.png';
  assert((await preview.locator('img:visible').getAttribute('src')).endsWith('/' + filename));
  await page.locator('astro-island:not([ssr]) .gallery-preview:visible').click();
  await checkFit(filename);
  console.log('Gallery theme, fit, actual size and navigation OK');
  assert.deepEqual(errors, []);
  console.log('Conflict handling, disabled chat, erasure, empty portfolio, restore and logout OK');
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    server.kill('SIGTERM');
    await once(server, 'exit');
  }
  await rm(temp, { recursive: true, force: true });
}
