import { WIZARD_THEMES } from '../constants';
import { PUZZLE_LEVELS } from '../levels/PuzzleLevels';
import { Difficulty, GameMode, WizardCharacterId } from '../types';

export const MODES: GameMode[] = ['race', 'survival', 'puzzle', 'endless', 'scales'];
export const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
const WIZARDS = Object.keys(WIZARD_THEMES) as WizardCharacterId[];

interface Counts {
  played: Record<GameMode, number>;
  won: Record<GameMode, number>;
  wizards: Record<WizardCharacterId, number>;
  onlinePlayed: number;
  onlineWon: number;
  bricks: number;
  seconds: number;
}

/**
 * Everything worth keeping about a player. Any two copies can be merged in any order without losing
 * or double counting: bests keep the better value, and every device counts under its own key.
 */
export interface Progress {
  v: 1;
  /** Number of puzzle islands open to play */
  puzzle: number;
  solved: number[];
  best: {
    endless: number;
    scales: number;
    survival: number;
    /** Fastest win in seconds, 0 = none yet */
    race: Record<Difficulty, number>;
  };
  counts: Record<string, Counts>;
  /** Achievement id -> when it was earned (ms) */
  achievements: Record<string, number>;
}

export interface MatchRecord {
  mode: GameMode;
  difficulty: Difficulty;
  wizard: WizardCharacterId;
  won: boolean;
  online: boolean;
  seconds: number;
  bricks: number;
  height: number;
  crystals: number;
  heartsLost: number;
  puzzleIndex: number;
}

const zeros = <K extends string>(keys: K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
const num = (v: unknown, max = 1e9) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0);
const obj = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
const pick = <K extends string>(keys: K[], v: unknown) =>
  Object.fromEntries(keys.map((k) => [k, num(obj(v)[k])])) as Record<K, number>;

const emptyCounts = (): Counts => ({
  played: zeros(MODES),
  won: zeros(MODES),
  wizards: zeros(WIZARDS),
  onlinePlayed: 0,
  onlineWon: 0,
  bricks: 0,
  seconds: 0,
});

/** Reads saved data defensively: files can be edited or come from another version. */
export function cleanProgress(raw: unknown): Progress {
  const r = obj(raw);
  const best = obj(r.best);
  const counts: Progress['counts'] = {};
  for (const [device, c] of Object.entries(obj(r.counts)).slice(0, 200)) {
    const o = obj(c);
    counts[device.slice(0, 40)] = {
      played: pick(MODES, o.played),
      won: pick(MODES, o.won),
      wizards: pick(WIZARDS, o.wizards),
      onlinePlayed: num(o.onlinePlayed),
      onlineWon: num(o.onlineWon),
      bricks: num(o.bricks),
      seconds: num(o.seconds),
    };
  }
  const achievements: Progress['achievements'] = {};
  for (const a of ACHIEVEMENTS) {
    const at = num(obj(r.achievements)[a.id], 1e15);
    if (at) achievements[a.id] = at;
  }
  const solved = Array.isArray(r.solved) ? r.solved : [];
  return {
    v: 1,
    puzzle: Math.max(1, Math.floor(num(r.puzzle, PUZZLE_LEVELS.length))),
    solved: PUZZLE_LEVELS.map((_, i) => i).filter((i) => solved.includes(i)),
    best: {
      endless: num(best.endless),
      scales: num(best.scales),
      survival: num(best.survival),
      race: pick(DIFFICULTIES, best.race),
    },
    counts,
    achievements,
  };
}

const maxOf = <K extends string>(a: Record<K, number>, b: Record<K, number>) =>
  Object.fromEntries((Object.keys(a) as K[]).map((k) => [k, Math.max(a[k], b[k])])) as Record<K, number>;
const faster = (a: number, b: number) => (a && b ? Math.min(a, b) : a || b);

export function mergeProgress(left: Progress, right: Progress): Progress {
  const a = cleanProgress(left);
  const b = cleanProgress(right);
  const counts: Progress['counts'] = {};
  // Sorted, so the same content always produces the same text and needless uploads are avoided
  for (const device of [...new Set([...Object.keys(a.counts), ...Object.keys(b.counts)])].sort()) {
    const x = a.counts[device] ?? emptyCounts();
    const y = b.counts[device] ?? emptyCounts();
    counts[device] = {
      played: maxOf(x.played, y.played),
      won: maxOf(x.won, y.won),
      wizards: maxOf(x.wizards, y.wizards),
      onlinePlayed: Math.max(x.onlinePlayed, y.onlinePlayed),
      onlineWon: Math.max(x.onlineWon, y.onlineWon),
      bricks: Math.max(x.bricks, y.bricks),
      seconds: Math.max(x.seconds, y.seconds),
    };
  }
  const achievements: Progress['achievements'] = {};
  for (const { id } of ACHIEVEMENTS) {
    const at = faster(a.achievements[id] ?? 0, b.achievements[id] ?? 0);
    if (at) achievements[id] = at;
  }
  return {
    v: 1,
    puzzle: Math.max(a.puzzle, b.puzzle),
    solved: [...new Set([...a.solved, ...b.solved])].sort((x, y) => x - y),
    best: {
      endless: Math.max(a.best.endless, b.best.endless),
      scales: Math.max(a.best.scales, b.best.scales),
      survival: Math.max(a.best.survival, b.best.survival),
      race: Object.fromEntries(DIFFICULTIES.map((d) => [d, faster(a.best.race[d], b.best.race[d])])) as Record<Difficulty, number>,
    },
    counts,
    achievements,
  };
}

export interface Totals extends Counts {
  matches: number;
  wins: number;
  favouriteMode: GameMode | null;
  favouriteWizard: WizardCharacterId | null;
}

export function totals(p: Progress): Totals {
  const t = emptyCounts();
  for (const c of Object.values(p.counts)) {
    for (const m of MODES) {
      t.played[m] += c.played[m];
      t.won[m] += c.won[m];
    }
    for (const w of WIZARDS) t.wizards[w] += c.wizards[w];
    t.onlinePlayed += c.onlinePlayed;
    t.onlineWon += c.onlineWon;
    t.bricks += c.bricks;
    t.seconds += c.seconds;
  }
  const top = <K extends string>(keys: K[], v: Record<K, number>) => {
    const best = keys.reduce((a, b) => (v[b] > v[a] ? b : a));
    return v[best] > 0 ? best : null;
  };
  return {
    ...t,
    matches: MODES.reduce((n, m) => n + t.played[m], 0),
    wins: MODES.reduce((n, m) => n + t.won[m], 0),
    favouriteMode: top(MODES, t.played),
    favouriteWizard: top(WIZARDS, t.wizards),
  };
}

export interface Achievement {
  id: string;
  name: string;
  desc: string;
  earned: (p: Progress, t: Totals, m: MatchRecord | null) => boolean;
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_win', name: 'İlk zafer', desc: 'Bir maç kazan.', earned: (_p, t) => t.wins >= 1 },
  { id: 'online_win', name: 'Düello ustası', desc: 'Çevrimiçi bir maç kazan.', earned: (_p, t) => t.onlineWon >= 1 },
  { id: 'online_10', name: 'Arena efsanesi', desc: 'Çevrimiçi 10 maç kazan.', earned: (_p, t) => t.onlineWon >= 10 },
  { id: 'race_hard', name: 'Göğe koşan', desc: 'Zor yarışı kazan.', earned: (p) => p.best.race.hard > 0 },
  { id: 'endless_20', name: 'Bulutların üstü', desc: 'Sonsuz kulede 20 metreye çık.', earned: (p) => p.best.endless >= 20 },
  { id: 'endless_40', name: 'Yıldızlara yakın', desc: 'Sonsuz kulede 40 metreye çık.', earned: (p) => p.best.endless >= 40 },
  {
    id: 'survival_clean',
    name: 'Tek çizik yok',
    desc: 'Hayatta kalmayı hiç can kaybetmeden kazan.',
    earned: (_p, _t, m) => m?.mode === 'survival' && m.won && m.heartsLost === 0,
  },
  { id: 'scales_win', name: 'Denge ustası', desc: 'Kristal terazisini kazan.', earned: (_p, t) => t.won.scales >= 1 },
  { id: 'puzzle_5', name: 'Çırak mimar', desc: '5 bulmaca adası çöz.', earned: (p) => p.solved.length >= 5 },
  {
    id: 'puzzle_all',
    name: 'Baş mimar',
    desc: 'Bütün bulmaca adalarını çöz.',
    earned: (p) => p.solved.length >= PUZZLE_LEVELS.length,
  },
  { id: 'all_wizards', name: 'Büyücüler meclisi', desc: 'Dört büyücüyle de oyna.', earned: (_p, t) => WIZARDS.every((w) => t.wizards[w] > 0) },
  { id: 'matches_50', name: 'Kule bağımlısı', desc: '50 maç tamamla.', earned: (_p, t) => t.matches >= 50 },
];

/** Adds one finished match and returns the new data with achievements earned by it. */
export function recordMatch(before: Progress, device: string, m: MatchRecord, now = Date.now()) {
  const p = cleanProgress(before);
  const c = (p.counts[device] ??= emptyCounts());
  c.played[m.mode]++;
  c.wizards[m.wizard]++;
  c.bricks += m.bricks;
  c.seconds += Math.round(m.seconds);
  if (m.online) c.onlinePlayed++;
  if (m.won) {
    c.won[m.mode]++;
    if (m.online) c.onlineWon++;
    if (m.mode === 'puzzle') {
      if (!p.solved.includes(m.puzzleIndex)) p.solved.push(m.puzzleIndex);
      p.puzzle = Math.min(PUZZLE_LEVELS.length, Math.max(p.puzzle, m.puzzleIndex + 2));
    }
    if (m.mode === 'race') {
      p.best.race[m.difficulty] = faster(p.best.race[m.difficulty], Math.round(m.seconds * 10) / 10);
    }
  }
  if (m.mode === 'endless') p.best.endless = Math.max(p.best.endless, Math.round(m.height * 100) / 100);
  if (m.mode === 'scales') p.best.scales = Math.max(p.best.scales, m.crystals);
  if (m.mode === 'survival') p.best.survival = Math.max(p.best.survival, m.bricks);
  const t = totals(p);
  const earned = ACHIEVEMENTS.filter((a) => !p.achievements[a.id] && a.earned(p, t, m));
  for (const a of earned) p.achievements[a.id] = now;
  return { progress: cleanProgress(p), earned };
}
