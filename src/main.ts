import './style.css';
import { WIZARD_THEMES } from './constants';
import { GameController, MatchResult } from './game/GameController';
import { PUZZLE_LEVELS } from './levels/PuzzleLevels';
import { RoomStatePayload } from './net/protocol';
import { PvpClient } from './net/PvpClient';
import {
  Difficulty,
  GameMode,
  MatchConfig,
  PlayerSlotConfig,
  TerrainArchetype,
  WizardCharacterId,
} from './types';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

const menuOverlay = document.getElementById('menu-overlay')!;
const pauseOverlay = document.getElementById('pause-overlay')!;
const endOverlay = document.getElementById('end-overlay')!;
const helpOverlay = document.getElementById('help-overlay')!;
const pvpOverlay = document.getElementById('pvp-overlay')!;

const standardSettings = document.getElementById('standard-settings')!;
const puzzleSettings = document.getElementById('puzzle-settings')!;
const puzzleGrid = document.getElementById('puzzle-grid')!;

const selPlayers = document.getElementById('sel-players') as HTMLSelectElement;
const selTerrain = document.getElementById('sel-terrain') as HTMLSelectElement;
const selDifficulty = document.getElementById('sel-difficulty') as HTMLSelectElement;
const selWizard = document.getElementById('sel-wizard') as HTMLSelectElement;
const chkWind = document.getElementById('chk-wind') as HTMLInputElement;

const btnStart = document.getElementById('btn-start')!;
const btnHelp = document.getElementById('btn-help')!;
const btnCloseHelp = document.getElementById('btn-close-help')!;
const btnUnlockAll = document.getElementById('btn-unlock-all')!;

// PvP UI Elements
const btnPvp = document.getElementById('btn-pvp')!;
const btnClosePvp = document.getElementById('btn-close-pvp')!;
const inpPvpUrl = document.getElementById('inp-pvp-url') as HTMLInputElement;
const inpPvpName = document.getElementById('inp-pvp-name') as HTMLInputElement;
const inpRoomCode = document.getElementById('inp-room-code') as HTMLInputElement;
const btnPvpCreate = document.getElementById('btn-pvp-create')!;
const btnPvpQuick = document.getElementById('btn-pvp-quick')!;
const btnPvpJoin = document.getElementById('btn-pvp-join')!;
const btnPvpStart = document.getElementById('btn-pvp-start') as HTMLButtonElement;
const btnPvpLeave = document.getElementById('btn-pvp-leave')!;
const chkPvpAi = document.getElementById('chk-pvp-ai') as HTMLInputElement;
const pvpStatusMsg = document.getElementById('pvp-status-msg')!;
const pvpRoomBox = document.getElementById('pvp-room-box')!;
const lblRoomCode = document.getElementById('lbl-room-code')!;
const lblPvpPing = document.getElementById('lbl-pvp-ping')!;
const pvpMemberList = document.getElementById('pvp-member-list')!;

const btnQuickRestart = document.getElementById('btn-quick-restart')!;
const btnMusic = document.getElementById('btn-music')!;
const btnSound = document.getElementById('btn-sound')!;
const btnFullscreen = document.getElementById('btn-fullscreen')!;
const btnPause = document.getElementById('btn-pause')!;

const btnResume = document.getElementById('btn-resume')!;
const btnPauseRestart = document.getElementById('btn-pause-restart')!;
const btnPauseMenu = document.getElementById('btn-pause-menu')!;

const btnNextPuzzle = document.getElementById('btn-next-puzzle')!;
const btnRematch = document.getElementById('btn-rematch')!;
const btnEndMenu = document.getElementById('btn-end-menu')!;

let selectedMode: GameMode = 'race';
let selectedPuzzleIndex = 0;

// Default smart WebSocket URL inference (works automatically on LAN & Production!)
const defaultWsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const defaultWsHost = window.location.hostname || '127.0.0.1';
const defaultWsPort = window.location.port === '8787' ? '8787' : '8787';
inpPvpUrl.value = `${defaultWsProto}//${defaultWsHost}:${defaultWsPort}`;

const game = new GameController(canvas, {
  onPauseChange: (paused) => {
    pauseOverlay.classList.toggle('hidden', !paused);
  },
  onMatchEnd: (result) => {
    showEndScreen(result);
  },
});

const pvpClient = new PvpClient({
  onStatusChange: (connected, info) => {
    pvpStatusMsg.textContent = connected
      ? `✅ PvP Sunucusuna Bağlandı (${info})`
      : '🔌 PvP bağlantısı kesildi.';
  },
  onError: (msg) => {
    pvpStatusMsg.textContent = `⚠ ${msg}`;
  },
  onPingUpdate: (rtt) => {
    lblPvpPing.textContent = `Ping: ${rtt} ms`;
  },
  onRoomState: (room) => {
    renderPvpRoom(room);
  },
  onMatchStart: (config, yourPeerId) => {
    game.attachPvpSession(pvpClient, yourPeerId);
    pvpOverlay.classList.add('hidden');
    menuOverlay.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    endOverlay.classList.add('hidden');
    btnPause.classList.add('hidden');
    btnQuickRestart.classList.add('hidden');
    game.startMatch(config);
  },
  onRemoteSnapshot: (peerId, snap) => {
    game.applyRemoteSnapshot(peerId, snap);
  },
  onRemoteDarkSpell: (fromId, toId, spell, casterName) => {
    game.applyRemoteDarkSpell(fromId, toId, spell, casterName);
  },
  onRemoteLaneEvent: (laneId, kind, reason, score) => {
    game.applyRemoteLaneEvent(laneId, kind, reason, score);
  },
});

function renderPvpRoom(room: RoomStatePayload | null): void {
  if (!room) {
    pvpRoomBox.classList.add('hidden');
    return;
  }
  pvpRoomBox.classList.remove('hidden');
  lblRoomCode.textContent = room.roomCode;

  const amHost = room.hostId === pvpClient.peerId;
  btnPvpStart.disabled = !amHost;
  btnPvpStart.textContent = amHost
    ? `⚡ PVP MAÇINI BAŞLAT (${room.mode.toUpperCase()})`
    : '⏳ Oda Kurucusunun Başlatması Bekleniyor...';
  chkPvpAi.disabled = !amHost;
  chkPvpAi.checked = room.fillAi;

  pvpMemberList.innerHTML = '';
  for (const m of room.members) {
    const theme = WIZARD_THEMES[m.wizardId];
    const row = document.createElement('div');
    row.className = `score-row ${m.peerId === pvpClient.peerId ? 'winner' : ''}`;
    row.innerHTML = `
      <strong>${m.isHost ? '👑 ' : '🧙 '}${m.name} ${m.peerId === pvpClient.peerId ? '(Sen)' : ''}</strong>
      <span style="color:${theme.primary}">${theme.name}</span>
    `;
    pvpMemberList.appendChild(row);
  }
}

async function ensurePvpConnected(): Promise<boolean> {
  if (pvpClient.isConnected) return true;
  const url = inpPvpUrl.value.trim() || 'ws://127.0.0.1:8787';
  const name = inpPvpName.value.trim() || 'Büyücü';
  const wiz = (selWizard.value as WizardCharacterId) || 'azure';
  pvpStatusMsg.textContent = `⏳ Bağlanılıyor: ${url}...`;
  try {
    await pvpClient.connect(url, name, wiz);
    return true;
  } catch {
    pvpStatusMsg.textContent =
      '❌ Sunucuya ulaşılamadı! Terminalde ./start-pvp-server.sh çalıştığından emin olun.';
    return false;
  }
}

function syncHostSettingsToRoom(): void {
  if (!pvpClient.currentRoom || pvpClient.currentRoom.hostId !== pvpClient.peerId) return;
  pvpClient.updateRoomSettings({
    mode: selectedMode,
    terrain: (selTerrain.value as TerrainArchetype) || 'varied',
    difficulty: (selDifficulty.value as Difficulty) || 'normal',
    puzzleIndex: selectedPuzzleIndex,
    windEnabled: chkWind.checked,
    fillAi: chkPvpAi.checked,
  });
}

btnPvp.addEventListener('click', () => pvpOverlay.classList.remove('hidden'));
btnClosePvp.addEventListener('click', () => pvpOverlay.classList.add('hidden'));

btnPvpCreate.addEventListener('click', async () => {
  if (!(await ensurePvpConnected())) return;
  pvpClient.createRoom(
    inpPvpName.value.trim() || 'Büyücü',
    (selWizard.value as WizardCharacterId) || 'azure'
  );
  setTimeout(syncHostSettingsToRoom, 80);
});

btnPvpQuick.addEventListener('click', async () => {
  if (!(await ensurePvpConnected())) return;
  pvpClient.quickMatch(
    inpPvpName.value.trim() || 'Büyücü',
    (selWizard.value as WizardCharacterId) || 'azure'
  );
  setTimeout(syncHostSettingsToRoom, 80);
});

btnPvpJoin.addEventListener('click', async () => {
  const code = inpRoomCode.value.trim().toUpperCase();
  if (!code) {
    pvpStatusMsg.textContent = '⚠ Lütfen 4 haneli Oda Kodunu girin.';
    return;
  }
  if (!(await ensurePvpConnected())) return;
  pvpClient.joinRoom(
    code,
    inpPvpName.value.trim() || 'Büyücü',
    (selWizard.value as WizardCharacterId) || 'azure'
  );
});

chkPvpAi.addEventListener('change', syncHostSettingsToRoom);

btnPvpStart.addEventListener('click', () => {
  syncHostSettingsToRoom();
  pvpClient.requestStartMatch();
});

btnPvpLeave.addEventListener('click', () => {
  pvpClient.leaveRoom();
});

function renderPuzzleGrid(): void {
  const unlocked = game.getUnlockedPuzzleLevel();
  puzzleGrid.innerHTML = '';

  PUZZLE_LEVELS.forEach((lvl, idx) => {
    const isUnlocked = idx + 1 <= unlocked;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `puzzle-item ${idx === selectedPuzzleIndex ? 'selected' : ''}`;
    btn.disabled = !isUnlocked;

    const windTag = lvl.wind ? ' • 🌬' : '';
    btn.innerHTML = `
      <div class="p-title">${isUnlocked ? '' : '🔒 '}${lvl.name}</div>
      <div class="p-meta">Lazer: ${lvl.laserY} Blok • Hedef: ${lvl.targetBricks}${windTag}</div>
    `;
    btn.addEventListener('click', () => {
      selectedPuzzleIndex = idx;
      renderPuzzleGrid();
      syncHostSettingsToRoom();
    });
    puzzleGrid.appendChild(btn);
  });
}

function setMode(mode: GameMode): void {
  selectedMode = mode;
  document.querySelectorAll<HTMLButtonElement>('.mode-card').forEach((card) => {
    card.classList.toggle('active', card.dataset.mode === mode);
  });

  standardSettings.classList.remove('hidden');

  if (mode === 'puzzle') {
    puzzleSettings.classList.remove('hidden');
    selTerrain.disabled = true;
    selTerrain.title = 'Bulmaca modunda aşağıdan seçilen özel çentikli ada kullanılır.';
    renderPuzzleGrid();
  } else {
    puzzleSettings.classList.add('hidden');
    selTerrain.disabled = mode === 'scales';
    selTerrain.title =
      mode === 'scales'
        ? 'Kristal Terazisi modunda 8m tam ızgara terazi adası kullanılır.'
        : 'Ada zemin mimarisini seçin';
  }
  syncHostSettingsToRoom();
}

document.querySelectorAll<HTMLButtonElement>('.mode-card').forEach((card) => {
  card.addEventListener('click', () => {
    const m = card.dataset.mode as GameMode;
    if (m) setMode(m);
  });
});

btnUnlockAll.addEventListener('click', () => {
  try {
    localStorage.setItem('arcane_towers_puzzle_unlocked', String(PUZZLE_LEVELS.length));
  } catch {
    // ignore
  }
  renderPuzzleGrid();
});

function buildPlayersList(p1Wizard: WizardCharacterId, difficulty: Difficulty): PlayerSlotConfig[] {
  const allWizards: WizardCharacterId[] = ['azure', 'ember', 'emerald', 'amethyst'];
  const otherWizards = allWizards.filter((w) => w !== p1Wizard);

  const preset = selPlayers.value;
  const aiNames = ['Büyücü Zephyr', 'Kahin Ignis', 'Druid Sylva'];

  if (preset === '1p_solo') {
    return [
      {
        id: 0,
        name: 'Sen',
        isHuman: true,
        controlScheme: 'p1_hybrid',
        wizardId: p1Wizard,
      },
    ];
  }

  if (preset === '1p_1ai') {
    return [
      {
        id: 0,
        name: 'Sen',
        isHuman: true,
        controlScheme: 'p1_hybrid',
        wizardId: p1Wizard,
      },
      {
        id: 1,
        name: aiNames[0],
        isHuman: false,
        controlScheme: 'ai',
        wizardId: otherWizards[0],
        aiDifficulty: difficulty,
      },
    ];
  }

  if (preset === '2p_local') {
    return [
      {
        id: 0,
        name: '1. Oyuncu (WASD)',
        isHuman: true,
        controlScheme: 'p1_wasd',
        wizardId: p1Wizard,
      },
      {
        id: 1,
        name: '2. Oyuncu (Oklar)',
        isHuman: true,
        controlScheme: 'p2_arrows',
        wizardId: otherWizards[0],
      },
    ];
  }

  if (preset === '2p_2ai') {
    return [
      {
        id: 0,
        name: '1. Oyuncu',
        isHuman: true,
        controlScheme: 'p1_wasd',
        wizardId: p1Wizard,
      },
      {
        id: 1,
        name: '2. Oyuncu',
        isHuman: true,
        controlScheme: 'p2_arrows',
        wizardId: otherWizards[0],
      },
      {
        id: 2,
        name: aiNames[0],
        isHuman: false,
        controlScheme: 'ai',
        wizardId: otherWizards[1],
        aiDifficulty: difficulty,
      },
      {
        id: 3,
        name: aiNames[1],
        isHuman: false,
        controlScheme: 'ai',
        wizardId: otherWizards[2],
        aiDifficulty: difficulty,
      },
    ];
  }

  return [
    {
      id: 0,
      name: 'Sen',
      isHuman: true,
      controlScheme: 'p1_hybrid',
      wizardId: p1Wizard,
    },
    ...otherWizards.map((wiz, idx) => ({
      id: idx + 1,
      name: aiNames[idx] ?? `AI ${idx + 1}`,
      isHuman: false,
      controlScheme: 'ai' as const,
      wizardId: wiz,
      aiDifficulty: difficulty,
    })),
  ];
}

function launchMatch(): void {
  // Local/Offline match detaches any active online session cleanly
  game.attachPvpSession(null, '');

  const difficulty = (selDifficulty.value as Difficulty) || 'normal';
  const p1Wizard = (selWizard.value as WizardCharacterId) || 'azure';
  const terrain = (selTerrain.value as TerrainArchetype) || 'varied';

  const raceTargetHeight = difficulty === 'easy' ? 15 : difficulty === 'hard' ? 24 : 19;
  const survivalBrickQuota = difficulty === 'easy' ? 40 : difficulty === 'hard' ? 75 : 55;
  const scalesCrystalQuota = difficulty === 'easy' ? 18 : difficulty === 'hard' ? 36 : 26;

  const config: MatchConfig = {
    mode: selectedMode,
    difficulty,
    terrain,
    players: buildPlayersList(p1Wizard, difficulty),
    puzzleIndex: selectedPuzzleIndex,
    raceTargetHeight,
    survivalBrickQuota,
    scalesCrystalQuota,
    windEnabled: chkWind.checked,
  };

  menuOverlay.classList.add('hidden');
  pauseOverlay.classList.add('hidden');
  endOverlay.classList.add('hidden');
  btnPause.classList.remove('hidden');
  btnQuickRestart.classList.remove('hidden');

  game.startMatch(config);
}

function showEndScreen(result: MatchResult): void {
  btnPause.classList.add('hidden');
  btnQuickRestart.classList.add('hidden');
  endOverlay.classList.remove('hidden');

  const titleEl = document.getElementById('end-title')!;
  const subEl = document.getElementById('end-subtitle')!;
  const boardEl = document.getElementById('end-scoreboard')!;

  const mins = Math.floor(result.elapsedSeconds / 60);
  const secs = Math.floor(result.elapsedSeconds % 60);
  const timeStr = `${mins}:${secs.toString().padStart(2, '0')}`;

  if (result.winnerLane) {
    const theme = WIZARD_THEMES[result.winnerLane.player.wizardId];
    const isLocalWin =
      result.winnerLane.player.isHuman && !result.winnerLane.player.isRemote;
    if (result.mode === 'endless' && result.allLanes.length === 1) {
      titleEl.textContent = result.isNewEndlessRecord
        ? '👑 YENİ REKOR!'
        : `♾️ ZİRVE: ${result.winnerLane.endlessPeakHeight.toFixed(1)}m`;
      titleEl.style.color = '#fde047';
    } else {
      titleEl.textContent = isLocalWin
        ? '🏆 BÜYÜK ZAFER!'
        : `⚡ ${result.winnerLane.player.name} Kazandı!`;
      titleEl.style.color = isLocalWin ? '#4ade80' : theme.primary;
    }

    subEl.textContent =
      result.mode === 'puzzle'
        ? `${PUZZLE_LEVELS[result.puzzleIndex ?? 0]?.name} tamamlandı! (Süre: ${timeStr})`
        : `Maç süresi: ${timeStr}`;
  } else {
    titleEl.textContent = result.mode === 'puzzle' ? '🔥 LAZER BLOĞU YAKTI!' : '💥 KULE YIKILDI!';
    titleEl.style.color = '#fb7185';
    const reason = result.allLanes[0]?.eliminationReason || 'Denge bozuldu.';
    subEl.textContent = `${reason} (Süre: ${timeStr})`;
  }

  boardEl.innerHTML = '';
  for (const lane of result.allLanes) {
    const isWinner = result.winnerLane?.id === lane.id;
    const row = document.createElement('div');
    row.className = `score-row ${isWinner ? 'winner' : ''}`;

    let metric = '';
    if (result.mode === 'race') {
      metric = `${lane.settledTopY.toFixed(1)}m yükseklik • ${lane.bricksPlaced} blok`;
    } else if (result.mode === 'endless') {
      metric = `Zirve: ${lane.endlessPeakHeight.toFixed(1)}m • ${lane.bricksPlaced} blok`;
    } else if (result.mode === 'survival') {
      metric = `${lane.hearts} ♥ can • ${lane.bricksPlaced} blok yerleşti`;
    } else if (result.mode === 'scales') {
      metric = `💎 ${lane.crystalsCollected}/${lane.scalesCrystalQuota} (Aşama ${lane.scalesStage}) • ${lane.hearts} ♥`;
    } else {
      metric = `${lane.puzzleScore} kurtulan blok • ${lane.bricksLost} suya düşen`;
    }

    row.innerHTML = `
      <strong>${isWinner ? '👑 ' : ''}${lane.player.name}</strong>
      <span>${metric}</span>
    `;
    boardEl.appendChild(row);
  }

  const isPvpActive = Boolean(pvpClient.currentRoom);
  const canAdvancePuzzle =
    !isPvpActive &&
    result.mode === 'puzzle' &&
    Boolean(result.winnerLane?.player.isHuman && !result.winnerLane?.player.isRemote) &&
    (result.puzzleIndex ?? 0) + 1 < PUZZLE_LEVELS.length;
  btnNextPuzzle.classList.toggle('hidden', !canAdvancePuzzle);
  btnRematch.textContent = isPvpActive ? '🌐 PvP Lobisine Dön' : '↻ Tekrar Oyna';
}

btnStart.addEventListener('click', launchMatch);

btnHelp.addEventListener('click', () => helpOverlay.classList.remove('hidden'));
btnCloseHelp.addEventListener('click', () => helpOverlay.classList.add('hidden'));
helpOverlay.addEventListener('click', (e) => {
  if (e.target === helpOverlay) helpOverlay.classList.add('hidden');
});

btnQuickRestart.addEventListener('click', () => {
  pauseOverlay.classList.add('hidden');
  endOverlay.classList.add('hidden');
  btnPause.classList.remove('hidden');
  game.restartMatch();
});

btnPause.addEventListener('click', () => {
  if (game.state === 'playing') game.setPaused(true);
  else if (game.state === 'paused') game.setPaused(false);
});

btnResume.addEventListener('click', () => game.setPaused(false));
btnPauseRestart.addEventListener('click', () => {
  pauseOverlay.classList.add('hidden');
  btnPause.classList.remove('hidden');
  btnQuickRestart.classList.remove('hidden');
  game.restartMatch();
});
btnPauseMenu.addEventListener('click', () => {
  pauseOverlay.classList.add('hidden');
  btnPause.classList.add('hidden');
  btnQuickRestart.classList.add('hidden');
  menuOverlay.classList.remove('hidden');
  renderPuzzleGrid();
  game.returnToMenu();
});

btnRematch.addEventListener('click', () => {
  endOverlay.classList.add('hidden');
  if (pvpClient.currentRoom) {
    menuOverlay.classList.remove('hidden');
    pvpOverlay.classList.remove('hidden');
    game.returnToMenu();
    return;
  }
  btnPause.classList.remove('hidden');
  btnQuickRestart.classList.remove('hidden');
  game.restartMatch();
});

btnNextPuzzle.addEventListener('click', () => {
  if (selectedPuzzleIndex + 1 < PUZZLE_LEVELS.length) {
    selectedPuzzleIndex++;
    endOverlay.classList.add('hidden');
    launchMatch();
  }
});

btnEndMenu.addEventListener('click', () => {
  endOverlay.classList.add('hidden');
  btnPause.classList.add('hidden');
  btnQuickRestart.classList.add('hidden');
  menuOverlay.classList.remove('hidden');
  renderPuzzleGrid();
  game.returnToMenu();
});

btnSound.addEventListener('click', () => {
  const muted = game.sound.toggleMute();
  btnSound.textContent = muted ? '🔇' : '🔊';
});

btnMusic.style.opacity = game.sound.isMusicEnabled() ? '1' : '0.45';
btnMusic.addEventListener('click', () => {
  const enabled = game.sound.toggleMusic();
  btnMusic.style.opacity = enabled ? '1' : '0.45';
});

btnFullscreen.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
});

game.init().then(() => {
  const params = new URLSearchParams(window.location.search);
  const auto = params.get('autostart') as GameMode | null;
  const terrainParam = params.get('terrain') as TerrainArchetype | null;
  if (terrainParam) {
    selTerrain.value = terrainParam;
  }
  const playersParam = params.get('players');
  if (playersParam) {
    selPlayers.value = playersParam;
  }
  if (
    auto === 'race' ||
    auto === 'survival' ||
    auto === 'puzzle' ||
    auto === 'endless' ||
    auto === 'scales'
  ) {
    setMode(auto);
    const pIdx = Number(params.get('puzzle'));
    if (auto === 'puzzle' && Number.isFinite(pIdx) && pIdx >= 0 && pIdx < PUZZLE_LEVELS.length) {
      selectedPuzzleIndex = pIdx;
    }
    launchMatch();
  }
});
