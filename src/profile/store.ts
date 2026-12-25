import type { Online } from '../../online/sdk.js';
import { PUZZLE_LEVELS } from '../levels/PuzzleLevels';
import { hostApi } from '../net/hostApi';
import { cleanProgress, MatchRecord, mergeProgress, Progress, recordMatch } from './progress';

const GUEST = 'guest';
const KEY = 'arcane_progress';
const ACTIVE = 'arcane_profile';

interface Saved {
  /** This device's counting key inside `data` */
  me: string;
  data: Progress;
}

export type SyncState = 'local' | 'syncing' | 'synced' | 'offline' | 'signed_out';

/**
 * Progress lives on the device first: browser storage everywhere, plus a file on disk in the Linux
 * game. The account copy is merged in when the online service can be reached, so an outage costs
 * nothing but the delay.
 */
export class ProgressStore {
  profile = GUEST;
  sync: SyncState = 'local';
  onChange: (() => void) | null = null;
  online: Online | null = null;
  private saved: Saved = this.fresh();
  private disk: Record<string, unknown> | null = null;
  private running = false;
  private again = false;

  constructor() {
    this.profile = this.readKey(ACTIVE) || GUEST;
    this.load();
  }

  get data(): Progress {
    return this.saved.data;
  }

  /** Picks up the copy on disk, if this is the Linux game. */
  async init(): Promise<void> {
    this.disk = await hostApi.readProgress();
    if (!this.disk) return;
    if (!this.readKey(ACTIVE) && typeof this.disk.active === 'string') this.profile = this.disk.active;
    this.load();
    this.save();
  }

  record(match: MatchRecord) {
    this.load(); // another tab may have added something
    const result = recordMatch(this.saved.data, this.saved.me, match);
    this.saved.data = result.progress;
    this.save();
    void this.syncNow();
    return result.earned;
  }

  unlockPuzzles(count: number): void {
    this.saved.data = cleanProgress({ ...this.saved.data, puzzle: count });
    this.save();
    void this.syncNow();
  }

  /** After signing in: what was played as a guest here moves into the account. */
  async signIn(userId: string): Promise<void> {
    if (this.profile !== userId) {
      const guest = this.profile === GUEST ? this.saved.data : null;
      this.profile = userId;
      this.load();
      if (guest) {
        this.saved.data = mergeProgress(this.saved.data, guest);
        this.save();
        this.forget(GUEST);
      }
      this.activate();
      this.save();
    }
    await this.syncNow();
  }

  /** The account's copy leaves with the player, so the next person starts clean. */
  async signOut(keepOnline = true): Promise<boolean> {
    if (keepOnline) {
      await this.syncNow();
      if (this.sync !== 'synced') return false;
    }
    const old = this.profile;
    this.profile = GUEST;
    this.sync = 'local';
    this.activate();
    if (old !== GUEST) this.forget(old);
    this.load();
    this.save();
    return true;
  }

  async syncNow(): Promise<void> {
    if (!this.online || this.profile === GUEST) return;
    if (this.online.user?.id !== this.profile) {
      this.setSync('signed_out');
      return;
    }
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    this.setSync('syncing');
    const profile = this.profile;
    try {
      const merged = await this.online.syncSave(this.saved.data, (a, b) => mergeProgress(a, b));
      if (this.profile === profile) {
        // A match may have ended while the request was on its way
        this.saved.data = mergeProgress(this.saved.data, merged);
        this.save();
        this.setSync('synced');
      }
    } catch (e) {
      this.setSync((e as { code?: string }).code === 'signed_out' ? 'signed_out' : 'offline');
    } finally {
      this.running = false;
      if (this.again) {
        this.again = false;
        void this.syncNow();
      }
    }
  }

  private setSync(s: SyncState): void {
    this.sync = s;
    this.onChange?.();
  }

  private fresh(): Saved {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
    return { me: id, data: cleanProgress(null) };
  }

  private load(): void {
    const copies = [this.disk?.[this.profile], this.parse(this.readKey(`${KEY}:${this.profile}`))]
      .filter((c): c is Saved => Boolean(c && typeof c === 'object' && typeof (c as Saved).me === 'string'));
    this.saved = this.fresh();
    for (const c of copies) {
      this.saved = { me: c.me, data: mergeProgress(this.saved.data, cleanProgress(c.data)) };
    }
    if (copies.length === 0 && this.profile === GUEST) this.saved.data = this.legacy() ?? this.saved.data;
  }

  /** Progress saved by versions before profiles existed. */
  private legacy(): Progress | null {
    const puzzle = Number(this.readKey('arcane_towers_puzzle_unlocked')) || 1;
    const endless = Number(this.readKey('arcane_towers_endless_best')) || 0;
    if (puzzle <= 1 && endless <= 0) return null;
    // Exactly "all open" is also what the old unlock button wrote, so it proves nothing was solved
    const solved = puzzle === PUZZLE_LEVELS.length ? 0 : puzzle - 1;
    return cleanProgress({ puzzle, solved: Array.from({ length: solved }, (_, i) => i), best: { endless } });
  }

  private save(): void {
    this.writeKey(`${KEY}:${this.profile}`, JSON.stringify(this.saved));
    if (this.disk) {
      this.disk[this.profile] = this.saved;
      void hostApi.writeProgress(this.profile, this.saved);
    }
    this.onChange?.();
  }

  private activate(): void {
    this.writeKey(ACTIVE, this.profile);
    if (this.disk) {
      this.disk.active = this.profile;
      void hostApi.writeProgress('active', this.profile);
    }
  }

  private forget(profile: string): void {
    this.writeKey(`${KEY}:${profile}`, null);
    if (profile === GUEST) {
      this.writeKey('arcane_towers_puzzle_unlocked', null);
      this.writeKey('arcane_towers_endless_best', null);
    }
    if (this.disk) {
      delete this.disk[profile];
      void hostApi.writeProgress(profile, null);
    }
  }

  private parse(text: string | null): unknown {
    try {
      return text ? JSON.parse(text) : null;
    } catch {
      return null;
    }
  }
  private readKey(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  private writeKey(key: string, value: string | null): void {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // storage blocked or full: progress lasts for this session
    }
  }
}
