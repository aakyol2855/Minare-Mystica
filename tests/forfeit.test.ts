import { GameController, MatchResult } from '../src/game/GameController';
import { buildMatch, cleanSettings, PvpClient } from '../src/net/PvpClient';
import { GameMode } from '../src/types';

function assert(cond: boolean, message: string): void {
  if (!cond) throw new Error(`FORFEIT TEST FAILED: ${message}`);
}

/** A real online match as seen on one player's screen, without canvas, sound or network. */
function online(mode: GameMode, me: string, peers: string[], fillAi = false) {
  const results: MatchResult[] = [];
  const game = Object.create(GameController.prototype) as GameController;
  Object.assign(game, {
    confirmedOut: new Set<number>(),
    forfeited: new Set<number>(),
    state: 'menu',
    sound: new Proxy({}, { get: () => () => undefined }),
    progress: { data: { best: { endless: 0 } } },
    onMatchEnd: (r: MatchResult) => results.push(r),
  });
  game.attachPvpSession({ isConnected: true, notifyMatchFinished() {} } as unknown as PvpClient, me);
  game.startMatch(
    buildMatch({
      ...cleanSettings({ mode, fillAi }),
      roomCode: 'ABCD', title: '', locked: false, hostId: peers[0], inMatch: false,
      members: peers.map((peerId) => ({ peerId, name: peerId, wizardId: 'azure', ready: true, isHost: peerId === peers[0] })),
    })
  );
  const winner = () => (results.length ? results[0].winnerLane?.player.name ?? 'nobody' : 'still playing');
  return { game, results, winner };
}
const expect = (got: string, want: string, what: string) => assert(got === want, `${what}: expected ${want}, got ${got}`);

for (const mode of ['race', 'survival', 'scales', 'endless', 'puzzle'] as GameMode[]) {
  const m = online(mode, 'b', ['a', 'b']);
  m.game.lanes[0].puzzleScore = 8;
  m.game.lanes[1].puzzleScore = 3;
  m.game.handlePeerLeft('a');
  expect(m.winner(), 'b', `${mode}: the last player left wins, even when behind`);
  assert(m.results.length === 1, `${mode}: the match ends once`);
}

{
  const m = online('puzzle', 'b', ['a', 'b'], true);
  m.game.handlePeerLeft('a');
  expect(m.winner(), 'b', 'puzzle: AI towers leave with the host that ran them');
}
{
  const m = online('puzzle', 'b', ['a', 'b'], true);
  m.game.applyRemoteLaneEvent(1, 'eliminated', 'laser', 5);
  expect(m.winner(), 'still playing', 'puzzle: the others play on');
  m.game.handlePeerLeft('a');
  expect(m.winner(), 'b', 'puzzle: a finished player beats everyone who left');
}
{
  const m = online('survival', 'b', ['a', 'b'], true);
  m.game.applyRemoteLaneEvent(1, 'eliminated', 'hearts');
  m.game.handlePeerLeft('a');
  expect(m.winner(), 'nobody', 'survival: an AI tower that left with its host cannot win');
}
{
  const m = online('puzzle', 'b', ['a', 'b']);
  m.game.applyRemoteLaneEvent(0, 'eliminated', 'laser', 12);
  expect(m.winner(), 'still playing', 'puzzle: a finished score still has to be beaten');
  m.game.handlePeerLeft('a');
  expect(m.winner(), 'b', 'puzzle: leaving after finishing gives up the score');
}
{
  const m = online('puzzle', 'c', ['a', 'b', 'c']);
  m.game.handlePeerLeft('a');
  expect(m.winner(), 'still playing', 'puzzle: two players remain');
  m.game.applyRemoteLaneEvent(1, 'eliminated', 'laser', 5);
  expect(m.winner(), 'still playing', 'puzzle: a present rival still has to be beaten');
  m.game.applyRemoteLaneEvent(2, 'eliminated', 'laser', 4);
  expect(m.winner(), 'b', 'puzzle: best score among those who stayed');
}
console.log('✅ FORFEIT TEST PASSED!');
