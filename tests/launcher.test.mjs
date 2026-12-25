/**
 * The Windows launcher with a stand-in browser, in a throwaway copy of the game. Runs on any
 * system; what only Windows can show (Edge itself, play-windows.bat) is not covered.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assert = (cond, msg) => {
  if (!cond) throw new Error(`LAUNCHER TEST FAILED: ${msg}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 6000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(50)) {
    const v = await fn();
    if (v) return v;
  }
  return null;
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arcane-launcher-'));
const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, stdio: 'pipe' });
const base = 'http://127.0.0.1:18797/';
const info = () => fetch(`${base}api/info`).then((r) => r.json(), () => null);
const opened = path.join(tmp, 'opened');
const running = [];

try {
  const origin = path.join(tmp, 'origin');
  const game = path.join(tmp, 'game');
  fs.mkdirSync(path.join(origin, 'dist'), { recursive: true });
  for (const f of ['server', 'online', 'package.json']) fs.cpSync(path.join(ROOT, f), path.join(origin, f), { recursive: true });
  fs.writeFileSync(path.join(origin, 'dist', 'index.html'), 'v1');
  git(origin, 'init', '-q', '-b', 'main');
  git(origin, 'add', '-A');
  git(origin, 'commit', '-qm', 'first');
  git(tmp, 'clone', '-q', origin, game);
  fs.writeFileSync(path.join(origin, 'dist', 'index.html'), 'v2');
  git(origin, 'commit', '-qam', 'second');

  const browser = path.join(tmp, 'browser');
  fs.writeFileSync(browser, `#!/bin/sh\necho "$1" >> ${opened}\nexec sleep "$WINDOW_SECONDS"\n`, { mode: 0o755 });
  const launch = (seconds) => {
    const child = spawn(process.execPath, [path.join(game, 'server', 'launch-windows.mjs')], {
      stdio: ['ignore', 'pipe', 'inherit'],
      env: {
        ...process.env,
        PORT: '18797',
        ARCANE_BROWSER: browser,
        WINDOW_SECONDS: String(seconds),
        XDG_DATA_HOME: path.join(tmp, 'data'),
        LOCALAPPDATA: tmp,
      },
    });
    child.text = '';
    child.stdout.on('data', (c) => (child.text += c));
    child.done = new Promise((r) => child.on('exit', r));
    running.push(child);
    return child;
  };
  const windows = () => (fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8').trim().split('\n') : []);

  const first = launch(6);
  assert(await until(() => windows().length === 1), 'Window must open');
  assert(windows()[0] === `--app=${base}`, `Window address: ${windows()[0]}`);
  const before = (await info()).instance;

  const headers = { 'X-Arcane': '1' };
  assert((await (await fetch(`${base}api/update`, { headers })).json()).available, 'Update must be seen');
  const update = await fetch(`${base}api/update`, { method: 'POST', headers });
  assert((await update.json()).restarting === true, 'Update must restart the server');
  assert(await until(async () => ((await info())?.instance ?? before) !== before), 'Server must come back');
  assert((await (await fetch(base)).text()) === 'v2', 'New version must be served');

  // A second double click shows the running game and leaves its server alone
  const second = launch(0);
  assert((await second.done) === 0 && windows().length === 2, 'Second start must only open a window');
  assert(await info(), 'The first game must keep running');

  assert((await first.done) === 0, 'Launcher must end with its window');
  assert(await until(async () => !(await info())), 'Closing the window must stop the server');

  // The browser passed the page on: keep serving until the console is closed, even abruptly
  const third = launch(0);
  assert(await until(() => third.text.includes('bu pencereyi kapat.')), 'Must say how to quit');
  assert(await info(), 'Server must stay up');
  third.kill('SIGKILL');
  assert(await until(async () => !(await info())), 'No server may stay behind');
  console.log('✅ WINDOWS LAUNCHER TEST PASSED!');
} finally {
  for (const child of running) child.kill('SIGKILL');
  await wait(200);
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
