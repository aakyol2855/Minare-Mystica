/** Updates and on-disk progress, through the real launcher, against throwaway repositories. */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assert = (cond, msg) => {
  if (!cond) throw new Error(`UPDATE TEST FAILED: ${msg}`);
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arcane-update-'));
const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, stdio: 'pipe' }).toString();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let launcher;
try {
  const origin = path.join(tmp, 'origin');
  const game = path.join(tmp, 'game');
  fs.mkdirSync(origin);
  for (const f of ['server', 'online', 'play-linux.sh', 'package.json']) fs.cpSync(path.join(ROOT, f), path.join(origin, f), { recursive: true });
  fs.mkdirSync(path.join(origin, 'dist'));
  fs.writeFileSync(path.join(origin, 'dist', 'index.html'), 'v1');
  git(origin, 'init', '-q', '-b', 'main');
  git(origin, 'add', '-A');
  git(origin, 'commit', '-qm', 'first');
  git(tmp, 'clone', '-q', origin, game);
  fs.writeFileSync(path.join(origin, 'dist', 'index.html'), 'v2');
  fs.appendFileSync(path.join(origin, 'play-linux.sh'), '\n# newer launcher\n');
  git(origin, 'commit', '-qam', 'Yeni ada eklendi');

  // A stand-in browser that keeps the window "open"
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'chromium'), `#!/bin/sh\nfor a in "$@"; do case $a in --app=*) echo "\${a#--app=}" > ${tmp}/url;; esac; done\nexec sleep 25\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, PORT: '18787', XDG_DATA_HOME: path.join(tmp, 'data'), XDG_CACHE_HOME: path.join(tmp, 'cache') };
  launcher = spawn('bash', [path.join(game, 'play-linux.sh')], { env, stdio: 'ignore' });
  for (let i = 0; i < 100 && !fs.existsSync(path.join(tmp, 'url')); i++) await wait(50);
  const base = fs.readFileSync(path.join(tmp, 'url'), 'utf8').trim();
  // Port 8787 may belong to a game the developer has open; never touch that one
  assert(base === 'http://127.0.0.1:18787/', `Test must run on its own port, got ${base}`);
  const headers = { 'X-Arcane': '1' };
  const api = async (p, init) => (await fetch(`${base}api/${p}`, { headers, ...init })).json();
  const send = (body) => ({ method: 'POST', body: JSON.stringify(body) });

  assert((await fetch(`${base}api/progress`)).status === 405, 'Other sites must not read progress');
  await api('progress', send({ profile: 'guest', data: { puzzle: 7 } }));
  await api('progress', send({ profile: '../x', data: {} }));
  assert(JSON.stringify(await api('progress')) === '{"guest":{"puzzle":7}}', 'Progress file');

  const found = await api('update');
  assert(found.available && found.installable && found.changes[0] === 'Yeni ada eklendi', JSON.stringify(found));
  const before = (await api('info')).instance;
  assert((await api('update', { method: 'POST' })).restarting === true, 'Launcher must restart the server');
  let after;
  for (let i = 0; i < 100; i++) {
    await wait(50);
    after = (await api('info').catch(() => null))?.instance;
    if (after && after !== before) break;
  }
  assert(after && after !== before, 'The new server must come up');
  assert((await (await fetch(base)).text()) === 'v2', 'The new version must be served');
  assert((await api('update')).available === false, 'Nothing left to update');
  assert((await api('progress')).guest.puzzle === 7, 'Progress must survive the update');

  // Closing the window stops everything the launcher started
  execFileSync('pkill', ['-P', String(launcher.pid), 'sleep']);
  await new Promise((r) => launcher.on('exit', r));
  await wait(300);
  assert(await fetch(base).then(() => false, () => true), 'No server may stay behind');

  // An edited copy is left alone and says why
  fs.writeFileSync(path.join(origin, 'dist', 'index.html'), 'v3');
  git(origin, 'commit', '-qam', 'third');
  fs.writeFileSync(path.join(game, 'dist', 'index.html'), 'kendi değişikliğim');
  const { Updater } = await import('../server/update.mjs');
  const u = new Updater(game);
  assert((await u.check()).available, 'Update must be seen');
  process.env.ARCANE_NO_UPDATE = '1';
  assert(!(await new Updater(game).check()).available, 'Store installs are updated by the store');
  delete process.env.ARCANE_NO_UPDATE;
  fs.chmodSync(game, 0o555);
  assert(!(await new Updater(game).check()).available, 'A read-only system install must not ask');
  fs.chmodSync(game, 0o755);
  assert(await u.apply().then(() => false, (e) => /overwritten/.test(e.message)), 'Edited files must not be overwritten');
  assert(fs.readFileSync(path.join(game, 'dist', 'index.html'), 'utf8') === 'kendi değişikliğim', 'Edit must survive');
  git(game, 'commit', '-qam', 'own work');
  assert(!(await new Updater(game).check()).available, 'A copy with its own commits is not offered updates');
  console.log('✅ UPDATE & PROGRESS FILE TEST PASSED!');
} finally {
  launcher?.kill();
  await wait(200);
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
