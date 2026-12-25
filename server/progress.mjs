/** Keeps the player's progress in a file, so it survives browser cleanups and reinstalls. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PROFILE = /^[A-Za-z0-9-]{1,64}$/;

export class ProgressFile {
  constructor(file) {
    const data =
      process.env.XDG_DATA_HOME ||
      (process.platform === 'win32' && process.env.APPDATA) ||
      path.join(os.homedir(), '.local', 'share');
    this.file = file ?? path.join(data, 'arcane-towers', 'progress.json');
  }

  read() {
    let raw;
    try {
      raw = fs.readFileSync(this.file, 'utf8');
    } catch {
      return {};
    }
    try {
      const all = JSON.parse(raw);
      if (all && typeof all === 'object' && !Array.isArray(all)) return all;
    } catch {
      // handled below
    }
    // Unreadable: set it aside instead of overwriting whatever can still be rescued from it
    fs.renameSync(this.file, `${this.file}.bozuk-${Date.now()}`);
    return {};
  }

  /** data === null forgets the profile. */
  write(profile, data) {
    if (!PROFILE.test(profile)) return false;
    const all = this.read();
    if (data === null) delete all[profile];
    else all[profile] = data;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    // Written next to the original and swapped in, so a power cut never leaves half a file
    const tmp = `${this.file}.tmp`;
    const fd = fs.openSync(tmp, 'w', 0o600);
    fs.writeSync(fd, JSON.stringify(all));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fs.renameSync(tmp, this.file);
    return true;
  }
}
