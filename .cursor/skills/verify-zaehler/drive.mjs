#!/usr/bin/env node
// Drives the Zähler PWA the way a person does: a private Chrome, a private
// static server, mouse clicks, then files under /tmp/zaehler-verify-evidence.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RUN = '/tmp/zaehler-verify-run.json';
const EVIDENCE = '/tmp/zaehler-verify-evidence';
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(scriptDir, '../../..');

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i === -1 ? fallback : process.argv[i + 1];
}
const root = path.resolve(arg('--root', defaultRoot));

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function readRun() {
  if (!fs.existsSync(RUN)) return null;
  return JSON.parse(fs.readFileSync(RUN, 'utf8'));
}

async function httpOk(url) {
  const res = await fetch(url);
  const text = await res.text();
  return { status: res.status, text };
}

function chromeBin() {
  const fromEnv = process.env.CHROME;
  const candidates = [fromEnv, 'google-chrome', 'google-chrome-stable', '/usr/local/bin/google-chrome'].filter(Boolean);
  for (const c of candidates) {
    if (c.includes('/') && fs.existsSync(c)) return c;
    if (!c.includes('/')) return c;
  }
  return 'google-chrome';
}

async function launch() {
  if (fs.existsSync(RUN)) {
    const old = readRun();
    throw new Error(`A verify run is already recorded (${RUN}, pids ${old && old.pids}). Run down before launch. Do not attach to a Chrome you did not start.`);
  }
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error(`No index.html in ${root}`);
  const httpPort = await freePort();
  const debugPort = await freePort();
  const profile = fs.mkdtempSync('/tmp/zaehler-verify-profile-');
  const server = spawn('python3', ['-m', 'http.server', String(httpPort), '--bind', '127.0.0.1'], {
    cwd: root, stdio: 'ignore', detached: false,
  });
  const url = `http://127.0.0.1:${httpPort}/`;
  let ready = false;
  for (let i = 0; i < 50; i++) {
    try {
      const res = await httpOk(url);
      if (res.status === 200 && res.text.includes('id="newBtn"')) { ready = true; break; }
    } catch { /* not up yet */ }
    await sleep(100);
  }
  if (!ready) {
    server.kill('SIGKILL');
    throw new Error('Static server did not serve index.html');
  }
  const chrome = spawn(chromeBin(), [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    '--no-first-run', '--disable-extensions', `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`, url,
  ], { stdio: 'ignore' });
  let wsUrl = null;
  for (let i = 0; i < 50; i++) {
    try {
      const ver = await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json();
      wsUrl = ver.webSocketDebuggerUrl;
      if (wsUrl) break;
    } catch { /* chrome still starting */ }
    await sleep(100);
  }
  if (!wsUrl) {
    server.kill('SIGKILL'); chrome.kill('SIGKILL');
    throw new Error('Chrome did not open a DevTools port');
  }
  const run = {
    root, url, httpPort, debugPort, profile, wsUrl,
    pids: { server: server.pid, chrome: chrome.pid },
  };
  fs.writeFileSync(RUN, JSON.stringify(run, null, 2));
  server.unref(); chrome.unref();
  console.log(`launched ${url}`);
  console.log(`run ${RUN}`);
}

async function pageSocket(run) {
  const list = await (await fetch(`http://127.0.0.1:${run.debugPort}/json/list`)).json();
  const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!page) throw new Error('No Chrome page target. launch starts one; do not reuse another Chrome.');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('DevTools socket failed')), { once: true });
  });
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', ev => {
    const msg = JSON.parse(ev.data);
    if (!msg.id || !pending.has(msg.id)) return;
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  });
  function send(method, params = {}) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  return {
    ws, send,
    async eval(expression) {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'eval failed');
      return result.result.value;
    },
    close() { ws.close(); },
  };
}

async function doctor() {
  const run = readRun();
  if (!run) throw new Error(`No run file at ${RUN}. launch first.`);
  if (!alive(run.pids.server) || !alive(run.pids.chrome)) {
    throw new Error(`Recorded pids are dead (server ${run.pids.server}, chrome ${run.pids.chrome}). Run down, then launch. Do not drive a different Chrome.`);
  }
  const res = await httpOk(run.url);
  if (res.status !== 200 || !res.text.includes('id="newBtn"')) throw new Error(`Server is not serving the Zähler page at ${run.url}`);
  const ver = await (await fetch(`http://127.0.0.1:${run.debugPort}/json/version`)).json();
  if (!ver.webSocketDebuggerUrl) throw new Error('DevTools port is not ours');
  const cdp = await pageSocket(run);
  const seen = await cdp.eval(`({
    title: document.title,
    button: !!document.querySelector('#newBtn'),
    manifest: !!document.querySelector('link[rel="manifest"]')
  })`);
  cdp.close();
  const titles = ['Zähler', 'Counter', 'Contatore', 'Contador', 'Compteur'];
  if (!seen.button || !seen.manifest || !titles.includes(seen.title)) {
    throw new Error(`Page is not Zähler (title "${seen.title}", #newBtn ${seen.button}).`);
  }
  console.log(`doctor ok ${run.url} title=${seen.title} server=${run.pids.server} chrome=${run.pids.chrome}`);
}

async function clickNamed(cdp, name) {
  const found = await cdp.eval(`(() => {
    const want = ${JSON.stringify(name)};
    const all = [...document.querySelectorAll('button, [role="button"]')];
    const el = all.find(b => {
      const label = b.getAttribute('aria-label') || '';
      const text = (b.innerText || '').replace(/\\s+/g, ' ').trim();
      return label === want || text === want || text.includes(want);
    });
    if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
  })()`);
  if (!found || found.w < 1 || found.h < 1) throw new Error(`No visible control named "${name}"`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: found.x, y: found.y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: found.x, y: found.y, button: 'left', clickCount: 1 });
}

async function prepareGerman(cdp) {
  await cdp.eval(`localStorage.setItem('zaehler-lang', 'de')`);
  await cdp.send('Page.reload', { ignoreCache: true });
  await sleep(400);
  for (let i = 0; i < 30; i++) {
    const ok = await cdp.eval(`!!document.querySelector('#obNo') || !!document.querySelector('#newBtn')`);
    if (ok) return;
    await sleep(100);
  }
  throw new Error('Page did not show onboarding or the home screen');
}

async function dismissOnboarding(cdp) {
  const has = await cdp.eval(`!!document.querySelector('#obNo')`);
  if (!has) return;
  await clickNamed(cdp, 'Leer starten');
  await sleep(200);
}

async function axSnapshot(cdp) {
  await cdp.send('Accessibility.enable');
  const tree = await cdp.send('Accessibility.getFullAXTree');
  const lines = [];
  for (const n of tree.nodes || []) {
    const role = n.role && n.role.value;
    const name = n.name && n.name.value;
    if (!role || role === 'none' || role === 'generic' || role === 'InlineTextBox') continue;
    if (!name && !['button', 'heading', 'dialog', 'main'].includes(role)) continue;
    lines.push(`${role}${name ? ' ' + name.replace(/\\s+/g, ' ').trim() : ''}`);
  }
  return lines.join('\n') + '\n';
}

async function count() {
  const run = readRun();
  if (!run) throw new Error('launch first');
  const cdp = await pageSocket(run);
  try {
    await cdp.send('Page.enable');
    await prepareGerman(cdp);
    await dismissOnboarding(cdp);
    await clickNamed(cdp, 'Neuer Zähler');
    await sleep(200);
    const focused = await cdp.eval(`(() => { const el = document.querySelector('#fName'); if (!el) return false; el.focus(); el.click(); return true; })()`);
    if (!focused) throw new Error('Name field #fName did not open');
    await cdp.send('Input.insertText', { text: 'Testlauf' });
    await clickNamed(cdp, 'Speichern');
    await sleep(300);
    const before = await cdp.eval(`(() => {
      const name = document.querySelector('#list .tile-name');
      const count = document.querySelector('#list .tile-count');
      return { name: name && name.textContent, count: count && count.textContent.trim() };
    })()`);
    if (!before || before.name !== 'Testlauf' || before.count !== '0') {
      throw new Error(`After save, expected tile Testlauf with 0, got ${JSON.stringify(before)}`);
    }
    await clickNamed(cdp, 'Testlauf +1');
    await sleep(250);
    const after = await cdp.eval(`(() => {
      const count = document.querySelector('#list .tile-count');
      const raw = localStorage.getItem('zaehler-v1');
      const db = raw ? JSON.parse(raw) : null;
      const counter = db && db.counters && db.counters.find(c => c.name === 'Testlauf');
      const entries = db && counter ? db.entries.filter(e => e.counterId === counter.id) : [];
      return { count: count && count.textContent.trim(), entries: entries.length, amount: entries[0] && (entries[0].amount == null ? 1 : entries[0].amount) };
    })()`);
    if (!after || after.count !== '1' || after.entries !== 1 || after.amount !== 1) {
      throw new Error(`After +1, expected count 1 and one stored entry, got ${JSON.stringify(after)}`);
    }
    const dir = path.join(EVIDENCE, 'count');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'storage.json'), JSON.stringify(after, null, 2));
    fs.writeFileSync(path.join(dir, 'list.aria.txt'), await axSnapshot(cdp));
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(dir, 'list.png'), Buffer.from(shot.data, 'base64'));
    console.log(`count ok evidence ${dir}`);
  } finally {
    cdp.close();
  }
}

function down() {
  const run = readRun();
  if (!run) { console.log('nothing to stop'); return; }
  for (const pid of [run.pids.chrome, run.pids.server]) {
    if (!pid || !alive(pid)) continue;
    try { process.kill(pid, 'SIGTERM'); } catch { /* already gone */ }
  }
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    if (![run.pids.chrome, run.pids.server].some(alive)) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
  for (const pid of [run.pids.chrome, run.pids.server]) {
    if (pid && alive(pid)) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
  }
  fs.rmSync(run.profile, { recursive: true, force: true });
  fs.rmSync(RUN, { force: true });
  console.log(`stopped. evidence left at ${EVIDENCE}`);
}

const cmd = process.argv[2];
const commands = { launch, doctor, count, down };
if (!commands[cmd]) {
  console.error('Use: launch | doctor | count | down');
  process.exit(2);
}
Promise.resolve(commands[cmd]()).catch(err => {
  console.error(err && err.message ? err.message : err);
  process.exit(1);
});
