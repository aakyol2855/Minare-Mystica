import { buildMatch, cleanSettings } from '../src/net/PvpClient';
import { cleanProgress, MatchRecord, mergeProgress, recordMatch, totals } from '../src/profile/progress';

function assert(cond: boolean, message: string): void {
  if (!cond) throw new Error(`PROGRESS TEST FAILED: ${message}`);
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const match = (m: Partial<MatchRecord>): MatchRecord => ({
  mode: 'race', difficulty: 'normal', wizard: 'azure', won: false, online: false, seconds: 60, bricks: 20,
  height: 0, crystals: 0, heartsLost: 0, puzzleIndex: 0, ...m,
});

const start = cleanProgress(null);
let laptop = recordMatch(start, 'laptop', match({ mode: 'puzzle', won: true, puzzleIndex: 0 })).progress;
assert(laptop.puzzle === 2 && same(laptop.solved, [0]), 'Winning an island opens the next one');
laptop = recordMatch(laptop, 'laptop', match({ won: true, seconds: 80 })).progress;
let browser = recordMatch(start, 'browser', match({ won: true, seconds: 70, online: true, wizard: 'ember' })).progress;
browser = recordMatch(browser, 'browser', match({ mode: 'endless', height: 21.5 })).progress;

const merged = mergeProgress(laptop, browser);
assert(same(merged, mergeProgress(browser, laptop)), 'Merging must not depend on the order');
assert(same(merged, mergeProgress(merged, laptop)), 'Merging again must not count anything twice');
const t = totals(merged);
assert(t.matches === 4 && t.wins === 3 && t.onlineWon === 1, 'Totals add up over devices');
assert(merged.best.race.normal === 70 && merged.best.endless === 21.5 && merged.puzzle === 2, 'Bests survive');
assert(t.favouriteMode === 'race' && t.favouriteWizard === 'azure', 'Favourites');
assert(Boolean(merged.achievements.first_win && merged.achievements.endless_20 && merged.achievements.online_win), 'Achievements');
assert(!recordMatch(merged, 'x', match({ won: true })).earned.some((a) => a.id === 'first_win'), 'Earned only once');
const clean = recordMatch(start, 'x', match({ mode: 'survival', won: true, heartsLost: 0 })).earned.map((a) => a.id);
assert(clean.includes('survival_clean'), 'Match-specific achievement');
assert(recordMatch(start, 'x', match({ mode: 'puzzle', won: true, puzzleIndex: 14 })).progress.puzzle === 15, 'Last island');

const broken = cleanProgress({ puzzle: 'x', solved: 5, best: null, counts: { a: 1 }, achievements: { nope: 1, first_win: -3 } });
assert(broken.puzzle === 1 && broken.solved.length === 0 && Object.keys(broken.achievements).length === 0, 'Damaged data');

// Values from other players' computers
assert(cleanSettings({ mode: 'constructor', terrain: 7, puzzleIndex: 1e9 }).mode === 'race', 'Unknown room settings');
const config = buildMatch({
  ...cleanSettings({ mode: 'survival', difficulty: 'easy', fillAi: true }),
  roomCode: 'ABCD', title: '', locked: false, hostId: 'h', inMatch: false,
  members: [
    { peerId: 'h', name: 'A', wizardId: 'ember', ready: true, isHost: true },
    { peerId: 'g', name: 'B', wizardId: 'azure', ready: true, isHost: false },
  ],
});
assert(config.players.length === 4 && config.survivalBrickQuota === 40, 'Empty lanes become AI towers');
assert(new Set(config.players.map((p) => p.wizardId)).size === 4, 'Every lane has its own wizard');
assert(config.players.slice(2).every((p) => p.ownerPeerId === 'h'), 'AI towers belong to the host');
console.log('✅ PROGRESS TEST PASSED!');
