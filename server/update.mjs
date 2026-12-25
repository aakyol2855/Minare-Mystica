/** Looks for a newer version of the game in its repository and installs it when the player agrees. */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'aakyol2855/Minare-Mystica';
const CACHE_MS = 10 * 60000;
const NONE = { available: false };

export class Updater {
  constructor(dir) {
    this.dir = dir;
    this.last = null;
  }

  git(...args) {
    return new Promise((resolve, reject) => {
      execFile(
        'git',
        ['-C', this.dir, ...args],
        {
          timeout: 20000,
          // Never stop to ask for a password or a host key
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -oBatchMode=yes', LC_ALL: 'C' },
        },
        (err, stdout, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout.trim()))
      );
    });
  }

  /** Installed from a software store or system package: that updates the game, so we never ask. */
  managedByStore() {
    if (process.env.ARCANE_NO_UPDATE === '1' || process.env.SNAP || fs.existsSync('/.flatpak-info')) return true;
    try {
      fs.accessSync(this.dir, fs.constants.W_OK);
      return false;
    } catch {
      return true;
    }
  }

  /** { available, installable, changes[], page } — offline or unknown states count as "nothing new". */
  async check() {
    if (this.managedByStore()) return NONE;
    if (this.last && Date.now() - this.last.at < CACHE_MS) return this.last.value;
    let value = NONE;
    try {
      value = fs.existsSync(path.join(this.dir, '.git')) ? await this.checkGit() : await this.checkVersion();
    } catch {
      // no internet, no git, or a branch that follows nothing
    }
    this.last = { at: Date.now(), value };
    return value;
  }

  async checkGit() {
    const upstream = await this.git('rev-parse', '--abbrev-ref', '@{u}');
    await this.git('fetch', '--quiet', upstream.split('/')[0]);
    const [ahead, behind] = (await this.git('rev-list', '--left-right', '--count', 'HEAD...@{u}')).split(/\s+/).map(Number);
    // Local commits mean a developer's copy; merging is their decision
    if (!behind || ahead) return NONE;
    const log = await this.git('log', '--format=%s', '-n', '6', 'HEAD..@{u}');
    return { available: true, installable: true, changes: log.split('\n').map((s) => s.slice(0, 120)), page: '' };
  }

  /** Copies downloaded as a ZIP have no history, so only the version number can be compared. */
  async checkVersion() {
    const res = await fetch(`https://raw.githubusercontent.com/${REPO}/main/package.json`, {
      signal: AbortSignal.timeout(8000),
    });
    const latest = (await res.json()).version;
    const current = JSON.parse(fs.readFileSync(path.join(this.dir, 'package.json'), 'utf8')).version;
    const n = (v) => v.split('.').map(Number);
    const [a, b] = [n(latest), n(current)];
    const at = a.findIndex((x, i) => x !== b[i]);
    if (at < 0 || !(a[at] > b[at])) return NONE;
    return { available: true, installable: false, changes: [], page: `https://github.com/${REPO}` };
  }

  /** Moves forward only when that cannot lose anything; git refuses if edited files are in the way. */
  async apply() {
    await this.git('merge', '--ff-only', '@{u}');
    this.last = null;
  }
}
