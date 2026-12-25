import './style.css';
import { DARK_SPELLS, LIGHT_SPELLS, SPELL_DEFINITIONS, WIZARD_THEMES } from './constants';
import { GameController, MatchResult } from './game/GameController';
import { PUZZLE_LEVELS } from './levels/PuzzleLevels';
import { PvpClient } from './net/PvpClient';
import { LaneWorld } from './physics/LaneWorld';
import {
  GameMode,
  MatchConfig,
  PlayerSlotConfig,
  SpellId,
  TerrainArchetype,
  WizardCharacterId,
} from './types';
import {
  CONTROLS,
  DIFFICULTY_CHOICES,
  MODE_CHOICES,
  MODE_INFO,
  ON_OFF,
  PLAYER_CHOICES,
  PlayersPreset,
  SPELL_TEXT,
  TERRAIN_CHOICES,
} from './ui/content';
import { FriendsUi } from './ui/friends';
import { ICONS, MODE_ICONS } from './ui/icons';
import { Settings } from './ui/settings';
import { $, el, renderOptions, stepper, toast, wizardPicker, wizardSprite } from './ui/widgets';

type Screen = 'title' | 'play' | 'friends' | 'room' | 'help' | 'settings' | 'pause' | 'end';

const settings = new Settings();
let screen: Screen | null = null;
let settingsFrom: Screen = 'title';

const game = new GameController($<HTMLCanvasElement>('game-canvas'), {
  onPauseChange: (paused) => show(paused ? 'pause' : null),
  onMatchMenu: () => show(screen === 'pause' ? null : 'pause'),
  onMatchEnd: (result) => showResult(result),
});
const sprites = (id: WizardCharacterId) => game.assets.getWizardSprite(id, 'idle');
const inMatch = () => game.state === 'playing' || game.state === 'paused';

const pvp = new PvpClient({
  onStatusChange: (connected) => {
    if (connected) return;
    toast('Oda bağlantısı koptu', 'error');
    game.attachPvpSession(null, '');
    if (game.state !== 'menu') game.returnToMenu();
    show('friends');
  },
  onError: (msg) => friends.handleError(msg),
  onPingUpdate: (ms) => friends.handlePing(ms),
  onRoomState: (room) => friends.handleRoom(room),
  onMatchStart: (config, peerId) => {
    game.attachPvpSession(pvp, peerId);
    show(null);
    game.startMatch(config);
  },
  onRemoteSnapshot: (peerId, snap) => game.applyRemoteSnapshot(peerId, snap),
  onRemoteDarkSpell: (from, to, spell, caster) => game.applyRemoteDarkSpell(from, to, spell, caster),
  onRemoteLaneEvent: (lane, kind, reason, score) => game.applyRemoteLaneEvent(lane, kind, reason, score),
  onPeerLeft: (peerId) => {
    const name = game.handlePeerLeft(peerId);
    if (name) toast(`${name} maçtan ayrıldı`);
  },
});

const friends = new FriendsUi(
  pvp,
  settings,
  sprites,
  (target) => {
    // The result screen stays up until the player chooses to go back to the room
    if (screen !== target && screen !== 'end') show(target);
  },
  inMatch
);

// ------------------------------------------------------------------ Navigation

function show(next: Screen | null): void {
  if (screen === 'friends' && next !== 'friends') friends.leaveLobby();
  screen = next;
  document.querySelectorAll<HTMLElement>('[data-screen]').forEach((node) => {
    node.hidden = node.dataset.screen !== next;
  });
  $('btn-pause').hidden = next !== null;
  if (next === null) {
    (document.activeElement as HTMLElement | null)?.blur();
    return;
  }

  if (next === 'title') $('title-wizard').replaceChildren(wizardSprite(sprites, settings.wizard, 330));
  else if (next === 'play') renderSetup();
  else if (next === 'friends') void friends.enterLobby();
  else if (next === 'room') friends.enterRoom();
  else if (next === 'help') renderHelp();
  else if (next === 'settings') renderSettings();
  else if (next === 'pause') {
    $('pause-title').textContent = game.isOnline ? 'Menü' : 'Duraklatıldı';
    $('pause-text').hidden = !game.isOnline;
    $('btn-restart').hidden = game.isOnline;
    $('btn-quit').textContent = game.isOnline ? 'Maçtan ayrıl' : 'Ana menü';
  }
  const first = document.querySelector<HTMLElement>(`[data-screen="${next}"] .btn.primary:not([hidden]):not(:disabled)`);
  first?.focus({ preventScroll: true });
}

function goBack(): void {
  if (screen === 'settings') show(settingsFrom);
  else if (screen === 'room') {
    void friends.leaveRoom();
    show('friends');
  } else if (screen === 'pause') resume();
  else if (screen === 'play' || screen === 'friends' || screen === 'help') {
    $('create-panel').hidden = false;
    show('title');
  }
}

document.querySelectorAll<HTMLElement>('[data-icon]').forEach((b) => {
  b.innerHTML = ICONS[b.dataset.icon as keyof typeof ICONS];
});
document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', goBack));
document.querySelectorAll<HTMLElement>('[data-go]').forEach((b) =>
  b.addEventListener('click', () => {
    if (b.dataset.go === 'settings') settingsFrom = 'title';
    show(b.dataset.go as Screen);
  })
);
window.addEventListener(
  'keydown',
  (e) => {
    // Esc while playing or paused belongs to the game's own input handler
    if (e.key !== 'Escape' || screen === null || screen === 'end' || screen === 'pause') return;
    e.stopPropagation();
    goBack();
  },
  { capture: true }
);
// Arrow keys walk through the buttons of the current menu
window.addEventListener('keydown', (e) => {
  if (screen === null || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
  const active = document.activeElement;
  if (active instanceof HTMLInputElement) return;
  const all = [
    ...document.querySelectorAll<HTMLElement>(`[data-screen="${screen}"] :is(button, input, summary)`),
  ].filter((n) => n.offsetParent !== null && !(n as HTMLButtonElement).disabled);
  if (all.length === 0) return;
  const at = all.indexOf(active as HTMLElement);
  const step = e.key === 'ArrowDown' ? 1 : -1;
  all[at < 0 ? 0 : (at + step + all.length) % all.length].focus();
  e.preventDefault();
});
// Browsers only allow sound after a first interaction
window.addEventListener('pointerdown', () => startMenuMusic(), { once: true });
window.addEventListener('keydown', () => startMenuMusic(), { once: true });
function startMenuMusic(): void {
  game.sound.unlock();
  if (game.state === 'menu') game.sound.setMusicDuck(0.5);
  game.sound.startMusic();
}

// ------------------------------------------------------------------ Match setup

function renderSetup(): void {
  const change = (patch: Partial<Settings>) => {
    Object.assign(settings, patch);
    settings.save();
    renderSetup();
  };

  renderOptions(
    $('mode-list'),
    MODE_CHOICES.map(({ value, label }) => {
      const b = el('button', 'mode');
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.setAttribute('aria-pressed', String(value === settings.mode));
      b.innerHTML = MODE_ICONS[value];
      b.append(el('span', '', label));
      b.addEventListener('click', () => change({ mode: value }));
      return b;
    })
  );
  $('mode-name').textContent = MODE_INFO[settings.mode].name;
  $('mode-desc').textContent = MODE_INFO[settings.mode].desc;

  const puzzle = settings.mode === 'puzzle';
  $('puzzle-box').hidden = !puzzle;
  if (puzzle) renderPuzzles(change);

  const items = [
    stepper('Rakipler', PLAYER_CHOICES, settings.players, (players) => change({ players })),
    stepper('Zorluk', DIFFICULTY_CHOICES, settings.difficulty, (difficulty) => change({ difficulty })),
  ];
  if (!puzzle && settings.mode !== 'scales') {
    items.push(stepper('Zemin', TERRAIN_CHOICES, settings.terrain, (terrain) => change({ terrain })));
  }
  if (!puzzle) items.push(stepper('Rüzgâr', ON_OFF, settings.wind, (wind) => change({ wind })));
  renderOptions($('play-options'), items);
  wizardPicker($('play-wizards'), sprites, settings.wizard, (wizard) => change({ wizard }));
}

function renderPuzzles(change: (patch: Partial<Settings>) => void): void {
  const unlocked = game.getUnlockedPuzzleLevel();
  if (settings.puzzle >= Math.min(unlocked, PUZZLE_LEVELS.length)) settings.puzzle = 0;
  $('btn-unlock-all').hidden = unlocked >= PUZZLE_LEVELS.length;
  $('puzzle-grid').replaceChildren(
    ...PUZZLE_LEVELS.map((lvl, idx) => {
      const b = el('button', 'puzzle', String(idx + 1));
      b.type = 'button';
      b.disabled = idx >= unlocked;
      b.title = lvl.name.replace(/^\d+\.\s*/, '');
      b.setAttribute('aria-label', lvl.name);
      b.setAttribute('aria-pressed', String(idx === settings.puzzle));
      b.addEventListener('click', () => change({ puzzle: idx }));
      return b;
    })
  );
  const lvl = PUZZLE_LEVELS[settings.puzzle];
  $('mode-desc').textContent = `${lvl.name.replace(/^\d+\.\s*/, '')}: ${lvl.targetBricks} blok diz, lazer ${lvl.laserY} blok yukarıda. ${MODE_INFO.puzzle.desc}`;
}

$('btn-unlock-all').addEventListener('click', () => {
  try {
    localStorage.setItem('arcane_towers_puzzle_unlocked', String(PUZZLE_LEVELS.length));
  } catch {
    // ignore
  }
  renderSetup();
});

const AI_NAMES = ['Zephyr', 'Ignis', 'Sylva'];

function buildPlayers(preset: PlayersPreset): PlayerSlotConfig[] {
  const others = (Object.keys(WIZARD_THEMES) as WizardCharacterId[]).filter((w) => w !== settings.wizard);
  const humans = preset.startsWith('2p') ? 2 : 1;
  const ais = { '1p_3ai': 3, '1p_1ai': 1, '1p_solo': 0, '2p_local': 0, '2p_2ai': 2 }[preset];
  const wizards = [settings.wizard, ...others];
  const players: PlayerSlotConfig[] = [];
  for (let i = 0; i < humans; i++) {
    players.push({
      id: i,
      name: humans === 1 ? settings.name || 'Sen' : `${i + 1}. oyuncu`,
      isHuman: true,
      controlScheme: humans === 1 ? 'p1_hybrid' : i === 0 ? 'p1_wasd' : 'p2_arrows',
      wizardId: wizards[i],
    });
  }
  for (let i = 0; i < ais; i++) {
    players.push({
      id: humans + i,
      name: AI_NAMES[i],
      isHuman: false,
      controlScheme: 'ai',
      wizardId: wizards[humans + i],
      aiDifficulty: settings.difficulty,
    });
  }
  return players;
}

function launchMatch(): void {
  game.attachPvpSession(null, '');
  const pick = (easy: number, normal: number, hard: number) =>
    settings.difficulty === 'easy' ? easy : settings.difficulty === 'hard' ? hard : normal;
  const config: MatchConfig = {
    mode: settings.mode,
    difficulty: settings.difficulty,
    terrain: settings.terrain,
    players: buildPlayers(settings.players),
    puzzleIndex: settings.puzzle,
    raceTargetHeight: pick(15, 19, 24),
    survivalBrickQuota: pick(40, 55, 75),
    scalesCrystalQuota: pick(18, 26, 36),
    windEnabled: settings.wind,
  };
  show(null);
  game.startMatch(config);
}
$('btn-start').addEventListener('click', launchMatch);

// ------------------------------------------------------------------ Pause & result

function resume(): void {
  if (game.isOnline) show(null);
  else game.setPaused(false);
}

function quitToMenu(): void {
  if (game.isOnline) {
    void friends.leaveRoom();
    game.attachPvpSession(null, '');
    game.returnToMenu();
    show('friends');
    return;
  }
  game.returnToMenu();
  show('title');
}

$('btn-pause').addEventListener('click', () => {
  if (game.isOnline) show('pause');
  else game.setPaused(true);
});
$('btn-resume').addEventListener('click', resume);
$('btn-restart').addEventListener('click', () => {
  show(null);
  game.restartMatch();
});
$('btn-pause-settings').addEventListener('click', () => {
  settingsFrom = 'pause';
  show('settings');
});
$('btn-quit').addEventListener('click', quitToMenu);

function laneScore(mode: GameMode, lane: LaneWorld): string {
  switch (mode) {
    case 'race':
      return `${lane.settledTopY.toFixed(1)} m`;
    case 'endless':
      return `${lane.endlessPeakHeight.toFixed(1)} m`;
    case 'survival':
      return `${lane.bricksPlaced} blok, ${lane.hearts} can`;
    case 'scales':
      return `${lane.crystalsCollected} kristal`;
    case 'puzzle':
      return `${lane.puzzleScore} blok`;
  }
}

function laneRank(mode: GameMode, lane: LaneWorld): number {
  if (mode === 'scales') return lane.crystalsCollected;
  if (mode === 'puzzle') return lane.puzzleScore;
  if (mode === 'survival') return lane.hearts * 1000 + lane.bricksPlaced;
  return mode === 'endless' ? lane.endlessPeakHeight : lane.settledTopY;
}

function showResult(result: MatchResult): void {
  const winner = result.winnerLane;
  const mine = Boolean(winner?.player.isHuman && !winner.player.isRemote);
  const title = $('end-title');
  if (result.mode === 'endless' && result.allLanes.length === 1) {
    title.textContent = result.isNewEndlessRecord ? 'Yeni rekor!' : 'Kule yıkıldı';
  } else if (!winner) {
    title.textContent = 'Kaybettin';
  } else if (mine && result.allLanes.filter((l) => l.player.isHuman && !l.player.isRemote).length === 1) {
    title.textContent = 'Kazandın!';
  } else {
    title.textContent = `${winner.player.name} kazandı`;
  }
  title.className = mine || result.isNewEndlessRecord ? 'win' : '';

  const total = Math.floor(result.elapsedSeconds);
  const time = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  const reason = !winner ? result.allLanes[0]?.eliminationReason : '';
  $('end-subtitle').textContent = [MODE_INFO[result.mode].name, time, reason].filter(Boolean).join(', ');

  const winnerPeer = winner?.player.remotePeerId;
  if (result.online && winnerPeer) {
    friends.wins.set(winnerPeer, (friends.wins.get(winnerPeer) ?? 0) + 1);
  }

  const ranked = [...result.allLanes].sort(
    (a, b) =>
      Number(b === winner) - Number(a === winner) || laneRank(result.mode, b) - laneRank(result.mode, a)
  );
  $('end-board').replaceChildren(
    ...ranked.map((lane) => {
      const row = el('li', lane === winner ? 'first' : '');
      row.style.setProperty('--wiz', WIZARD_THEMES[lane.player.wizardId].primary);
      row.append(
        wizardSprite(sprites, lane.player.wizardId, 44),
        el('strong', '', lane.player.name),
        el('span', '', laneScore(result.mode, lane))
      );
      return row;
    })
  );

  const canAdvance =
    !result.online && result.mode === 'puzzle' && mine && (result.puzzleIndex ?? 0) + 1 < PUZZLE_LEVELS.length;
  $('btn-next').hidden = !canAdvance;
  $('btn-again').textContent = result.online ? 'Odaya dön' : 'Tekrar oyna';
  $('btn-again').classList.toggle('primary', !canAdvance);
  $('btn-end-menu').textContent = result.online ? 'Odadan ayrıl' : 'Ana menü';
  show('end');
}

$('btn-next').addEventListener('click', () => {
  settings.puzzle = Math.min(settings.puzzle + 1, PUZZLE_LEVELS.length - 1);
  settings.save();
  launchMatch();
});
$('btn-again').addEventListener('click', () => {
  if (game.isOnline) {
    game.attachPvpSession(null, '');
    game.returnToMenu();
    show('room');
    return;
  }
  show(null);
  game.restartMatch();
});
$('btn-end-menu').addEventListener('click', quitToMenu);

// ------------------------------------------------------------------ Help

const HELP_TABS = ['Kontroller', 'Büyüler', 'Lanetler', 'Modlar'];
let helpTab = 0;

function renderHelp(): void {
  $('help-tabs').replaceChildren(
    ...HELP_TABS.map((label, i) => {
      const b = el('button', '', label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(i === helpTab));
      b.addEventListener('click', () => {
        helpTab = i;
        renderHelp();
      });
      return b;
    })
  );
  const body = $('help-body');
  if (helpTab === 0) {
    const table = el('table');
    const head = table.createTHead().insertRow();
    for (const t of ['', 'Klavye', '2. oyuncu', 'Oyun kolu']) head.append(el('th', '', t));
    const rows = table.createTBody();
    for (const cells of CONTROLS) {
      const tr = rows.insertRow();
      cells.forEach((c, i) => tr.append(el(i === 0 ? 'th' : 'td', '', c)));
    }
    body.replaceChildren(table);
    return;
  }
  const list = el('div', 'cards');
  const card = (name: string, text: string) => {
    const c = el('div', 'card');
    const t = el('div');
    t.append(el('strong', '', name), el('p', '', text));
    c.append(t);
    list.append(c);
    return c;
  };
  if (helpTab === 3) {
    for (const { value } of MODE_CHOICES) {
      card(MODE_INFO[value].name, MODE_INFO[value].desc).insertAdjacentHTML('afterbegin', MODE_ICONS[value]);
    }
  } else {
    const spells: SpellId[] = helpTab === 1 ? LIGHT_SPELLS : DARK_SPELLS;
    for (const id of spells) {
      const icon = el('canvas');
      icon.width = icon.height = 96;
      icon.getContext('2d')!.drawImage(game.assets.getSpellIcon(id), 0, 0, 96, 96);
      card(SPELL_DEFINITIONS[id].name, SPELL_TEXT[id]).prepend(icon);
    }
  }
  body.replaceChildren(list);
}

// ------------------------------------------------------------------ Settings

function renderSettings(): void {
  $<HTMLInputElement>('vol-music').value = String(Math.round(game.sound.musicVolume * 100));
  $<HTMLInputElement>('vol-sfx').value = String(Math.round(game.sound.sfxVolume * 100));
  $<HTMLInputElement>('chk-full').checked = document.fullscreenElement !== null;
  $<HTMLInputElement>('chk-perf').checked = game.renderer.showPerfHud;
}
$<HTMLInputElement>('vol-music').addEventListener('input', (e) =>
  game.sound.setMusicVolume(Number((e.target as HTMLInputElement).value) / 100)
);
$<HTMLInputElement>('vol-sfx').addEventListener('input', (e) =>
  game.sound.setSfxVolume(Number((e.target as HTMLInputElement).value) / 100)
);
$<HTMLInputElement>('vol-sfx').addEventListener('change', () => game.sound.playRotate());
$<HTMLInputElement>('chk-full').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked;
  void (on ? document.documentElement.requestFullscreen() : document.exitFullscreen()).catch(() => {});
});
document.addEventListener('fullscreenchange', () => {
  $<HTMLInputElement>('chk-full').checked = document.fullscreenElement !== null;
});
$<HTMLInputElement>('chk-perf').addEventListener('change', (e) => {
  game.renderer.showPerfHud = (e.target as HTMLInputElement).checked;
});

// ------------------------------------------------------------------ Boot

async function boot(): Promise<void> {
  // The canvas does not trigger font loading by itself. On a slow connection the menu opens after
  // a moment anyway; fonts and the painted sky appear once they arrive.
  const slow = new Promise<void>((done) => setTimeout(done, 1500));
  const fonts = Promise.all(
    ['700 16px Bonum', '400 16px Lato', '700 16px Lato', '900 16px Lato'].map((f) =>
      document.fonts.load(f, 'Şğİı')
    )
  ).catch(() => {});
  await Promise.race([Promise.all([fonts, game.init()]), slow]);

  const params = new URLSearchParams(location.search);
  const invite = params.get('oda');
  if (invite) {
    history.replaceState(null, '', location.pathname);
    show('friends');
    $('create-panel').hidden = true;
    $<HTMLInputElement>('inp-join').value = invite.toUpperCase().slice(0, 4);
    (settings.name ? $('join-form').querySelector('button')! : $('inp-name')).focus();
    return;
  }

  const auto = params.get('autostart') as GameMode | null;
  if (auto && auto in MODE_INFO) {
    settings.mode = auto;
    settings.terrain = (params.get('terrain') as TerrainArchetype | null) ?? settings.terrain;
    settings.players = (params.get('players') as PlayersPreset | null) ?? settings.players;
    settings.puzzle = Math.max(0, Math.min(PUZZLE_LEVELS.length - 1, Number(params.get('puzzle')) || 0));
    launchMatch();
    return;
  }
  show('title');
}
void boot();
