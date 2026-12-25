/**
 * Started by play-windows.bat: runs the game server, opens the game in its own window and stops
 * the server when that window closes. The Windows counterpart of play-linux.sh.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pvp-server.mjs');
const PORT = Number(process.env.PORT || 8787);
/** The server exits with this code after installing an update */
const RESTART_CODE = 75;
const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');

let server = null;
let closing = false;

/** The game is already open: show it again instead of starting a second server. */
async function runningGame() {
  const url = `http://127.0.0.1:${PORT}/`;
  try {
    const res = await fetch(`${url}api/info`, { signal: AbortSignal.timeout(2000) });
    return (await res.json()).app === 'arcane-towers' ? url : '';
  } catch {
    return '';
  }
}

/** Resolves to the game's address once the server is ready. */
function startServer() {
  return new Promise((resolve, reject) => {
    let output = '';
    const run = () => {
      server = spawn(process.execPath, [SERVER], {
        // The server stops itself when the ipc channel closes, however this process ends
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        env: { ...process.env, ARCANE_DESKTOP: '1', ARCANE_SUPERVISED: '1' },
      });
      const read = (chunk) => {
        output = (output + chunk).slice(-4000);
        const url = output.match(/^ARCANE_URL=(\S+)/m)?.[1];
        if (url) resolve(url);
      };
      server.stdout.on('data', read);
      server.stderr.on('data', read);
      server.on('error', reject);
      server.on('exit', (code) => {
        if (closing) return;
        if (code === RESTART_CODE) return run();
        reject(new Error(output.trim()));
        console.error('Oyunun sunucusu kapandı. Oyunu yeniden aç.');
        process.exitCode = 1;
      });
    };
    run();
  });
}

function stopServer() {
  closing = true;
  if (server?.connected) server.disconnect();
}

/** Edge comes with Windows; Chrome and Brave are used when it was removed. */
function findBrowser() {
  if (process.env.ARCANE_BROWSER) return process.env.ARCANE_BROWSER;
  const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, LOCAL].filter(Boolean);
  const programs = [
    ['Microsoft', 'Edge', 'Application', 'msedge.exe'],
    ['Google', 'Chrome', 'Application', 'chrome.exe'],
    ['BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'],
  ];
  return programs.flatMap((p) => roots.map((r) => path.join(r, ...p))).find((f) => fs.existsSync(f));
}

/** Resolves when the window closes, to how long it was open; 0 when no window could be followed. */
function openWindow(url) {
  const browser = findBrowser();
  if (!browser) {
    spawn('explorer.exe', [url], { stdio: 'ignore' }).on('error', () => {});
    return Promise.resolve(0);
  }
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(
      browser,
      [
        `--app=${url}`,
        `--user-data-dir=${path.join(LOCAL, 'arcane-towers', 'window')}`,
        '--window-size=1366,820',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        // Otherwise the browser may stay in the background and the game would never count as closed
        '--disable-background-mode',
      ],
      { stdio: 'ignore' }
    );
    child.on('error', () => resolve(0));
    child.on('exit', () => resolve(Date.now() - started));
  });
}

try {
  const already = await runningGame();
  const url = already || (await startServer());
  console.log(`Arcane Towers açıldı: ${url}`);
  if (!already) console.log('Oynarken bu pencereyi kapatma, küçültebilirsin.');
  const openFor = await openWindow(url);
  if (!already && openFor < 5000) {
    // The browser handed the page to another process, so its closing cannot be noticed
    console.log(`Oyun açılmadıysa tarayıcında şu adrese git: ${url}`);
    console.log('Oyunu bitirince bu pencereyi kapat.');
  } else {
    stopServer();
  }
} catch (err) {
  closing = true;
  console.error(`Oyun başlatılamadı.\n${err.message}`);
  process.exitCode = 1;
}
