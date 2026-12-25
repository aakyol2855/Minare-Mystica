import { WIZARD_THEMES } from '../constants';
import { PUZZLE_LEVELS } from '../levels/PuzzleLevels';
import { hostApi, HostInfo, inviteLink, parseInvite, socketUrl } from '../net/hostApi';
import { RoomSettings, RoomStatePayload } from '../net/protocol';
import { cleanSettings, PvpClient } from '../net/PvpClient';
import { errorText, Service } from '../net/service';
import { GameMode, WizardCharacterId } from '../types';
import { DIFFICULTY_CHOICES, MODE_CHOICES, MODE_INFO, ON_OFF, TERRAIN_CHOICES } from './content';
import { ICONS } from './icons';
import { Settings } from './settings';
import { $, copyText, el, renderOptions, SpriteSource, stepper, toast, wizardPicker, wizardSprite } from './widgets';

type Place = { kind: 'online' } | { kind: 'local'; origin: string };

interface Row {
  place: Place;
  code: string;
  title: string;
  host: string;
  players: number;
  max: number;
  locked: boolean;
  playing: boolean;
  mode: string;
  difficulty: string;
}

const WHERE = [
  { value: true, label: 'İnternet' },
  { value: false, label: 'Sadece bu ağ' },
];

/** Everything between "Arkadaşınla oyna" and the start of an online match. */
/** Opened from a website rather than from the copy on this computer */
const ON_WEB = !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const DOWNLOAD_PAGE = 'https://github.com/aakyol2855/Minare-Mystica#readme';

export class FriendsUi {
  private info: HostInfo | null = null;
  private service: Service | null = null;
  private place: Place | null = null;
  /** The password we used, so the host can pass it on to friends */
  private password = '';
  private publicRoom = true;
  /** We created the current room, rather than joining one from another window on this computer */
  private created = false;
  private pending: { place: Place; code: string; title: string; password: string } | null = null;
  /** The choice in the join dialog; saved only when the player goes ahead */
  private wizard: WizardCharacterId = 'azure';
  private taken: WizardCharacterId[] = [];
  private peekTimer = 0;
  private listTimer = 0;
  private infoTimer = 0;
  private listing = false;
  private busy = false;
  private pingMs = 0;
  private passwordDialog = $<HTMLDialogElement>('password-dialog');
  private joinDialog = $<HTMLDialogElement>('join-dialog');
  readonly wins = new Map<string, number>();

  constructor(
    private client: PvpClient,
    private settings: Settings,
    private sprites: SpriteSource,
    private go: (screen: 'friends' | 'room') => void,
    private isInMatch: () => boolean
  ) {
    const remember = (id: string, key: 'name' | 'roomTitle') => {
      const input = $<HTMLInputElement>(id);
      input.value = settings[key];
      input.addEventListener('input', () => {
        settings[key] = input.value.trim();
        settings.save();
        this.updateTitleHint();
      });
    };
    remember('inp-name', 'name');
    remember('inp-title', 'roomTitle');
    $('create-form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.create();
    });
    $('join-form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.join($<HTMLInputElement>('inp-join').value);
    });
    $('btn-refresh').addEventListener('click', () => void this.refreshRooms(true));
    $('btn-ready').addEventListener('click', () => this.pressReady());
    $('btn-password-cancel').addEventListener('click', () => {
      this.pending = null;
      this.passwordDialog.close();
    });
    $('password-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const p = this.pending;
      if (p) void this.enter(p.place, p.code, p.title, $<HTMLInputElement>('inp-room-password').value);
    });
    $('btn-join-cancel').addEventListener('click', () => this.joinDialog.close());
    this.joinDialog.addEventListener('close', () => clearInterval(this.peekTimer));
    $('identity-form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.confirmIdentity();
    });
  }

  setService(service: Service | null): void {
    this.service = service;
    if (this.listTimer) this.renderCreate();
  }

  // ---------------------------------------------------------------- Lobby

  async enterLobby(): Promise<void> {
    this.setStatus('');
    this.updateTitleHint();
    this.renderWizards();
    this.stopTimers();
    // Local rooms cost nothing to look up; the shared server caches its answer
    this.listTimer = window.setInterval(() => {
      if (!document.hidden) void this.refreshRooms();
    }, 5000);
    this.info = await hostApi.info();
    this.renderCreate();
    void this.refreshRooms();
  }

  leaveLobby(): void {
    this.stopTimers();
    this.closeDialogs();
  }

  private closeDialogs(): void {
    if (this.passwordDialog.open) this.passwordDialog.close();
    if (this.joinDialog.open) this.joinDialog.close();
  }

  private stopTimers(): void {
    clearInterval(this.listTimer);
    clearInterval(this.infoTimer);
    this.listTimer = 0;
  }

  private get defaultTitle(): string {
    return `${this.playerName} ve arkadaşları`.slice(0, 32);
  }

  private updateTitleHint(): void {
    $<HTMLInputElement>('inp-title').placeholder = this.defaultTitle;
    $<HTMLInputElement>('inp-name').placeholder = this.service?.online.user?.name ?? '';
  }

  private renderCreate(): void {
    const canLocal = Boolean(this.info);
    const canOnline = Boolean(this.service);
    if (!canOnline) this.publicRoom = false;
    else if (!canLocal) this.publicRoom = true;
    const where = $('create-where');
    where.replaceChildren();
    if (canLocal && canOnline) {
      where.append(
        stepper('Nerede görünsün', WHERE, this.publicRoom, (v) => {
          this.publicRoom = v;
          this.renderCreate();
        })
      );
    }
    $<HTMLButtonElement>('btn-create').disabled = !canLocal && !canOnline;
    $('create-text').textContent = this.publicRoom
      ? 'Odan herkesin listesinde görünür. Şifre koyarsan yalnızca şifreyi bilenler girebilir.'
      : canLocal
        ? 'Odan aynı ağdaki arkadaşlarının listesinde görünür. Farklı yerdeki arkadaşın için odada davet bağlantısı oluşturabilirsin.'
        : ON_WEB
          ? 'Arkadaşının davet bağlantısıyla buradan odasına katılabilirsin. Oda kurmak için oyunu bilgisayarına indirmen gerekiyor. '
          : 'Oda kurmak için Node.js gerekli (sürüm 18 veya üstü). Kurup oyunu yeniden açabilirsin.';
    if (ON_WEB && !canLocal && !canOnline) {
      const link = el('a', '', 'Oyunu indir');
      link.href = DOWNLOAD_PAGE;
      link.target = '_blank';
      link.rel = 'noopener';
      $('create-text').append(link);
    }
  }

  private async refreshRooms(byHand = false): Promise<void> {
    if (this.listing) return;
    this.listing = true;
    const button = $('btn-refresh');
    if (byHand) button.classList.add('busy');
    const started = performance.now();
    const [near, online] = await Promise.all([
      this.info ? hostApi.nearby() : [],
      this.service ? this.service.online.rooms().catch(() => null) : [],
    ]);
    this.listing = false;
    if (byHand) setTimeout(() => button.classList.remove('busy'), Math.max(0, 500 - (performance.now() - started)));

    const rows: Row[] = [
      ...near.map((r) => ({ ...r, max: 4, playing: false, place: { kind: 'local', origin: `http://${r.address}` } as Place })),
      ...(online ?? []).map((r) => {
        const s = cleanSettings(r.settings);
        return { ...r, mode: s.mode, difficulty: s.difficulty, place: { kind: 'online' } as Place };
      }),
    ];
    // Rooms that can be joined right now come first
    const rank = (r: Row) => (r.players >= r.max ? 2 : r.playing ? 1 : 0);
    rows.sort((a, b) => rank(a) - rank(b));
    this.renderRooms(rows, online === null);
  }

  private renderRooms(rows: Row[], offline: boolean): void {
    const box = $('rooms');
    const focused = (document.activeElement as HTMLElement | null)?.dataset.room;
    const items: HTMLElement[] = rows.map((r) => {
      const b = el('button', 'room-row');
      b.type = 'button';
      b.dataset.room = r.code;
      const full = r.players >= r.max;
      b.disabled = full;
      const title = el('strong', '', r.title || r.host);
      if (r.locked) {
        title.insertAdjacentHTML('afterbegin', ICONS.lock);
        b.setAttribute('aria-description', 'Şifreli oda');
      }
      const text = el('div');
      const mode = MODE_INFO[r.mode as GameMode]?.name ?? '';
      const level = DIFFICULTY_CHOICES.find((d) => d.value === r.difficulty)?.label.toLocaleLowerCase('tr');
      const where = r.place.kind === 'local' ? 'aynı ağda' : '';
      text.append(title, el('span', '', [r.host, mode, level, where].filter(Boolean).join(', ')));
      b.append(text, el('span', 'count', `${r.players}/${r.max}`), el('em', '', full ? 'Dolu' : r.playing ? 'Maçta' : 'Katıl'));
      b.addEventListener('click', () => void this.enter(r.place, r.code, r.title, '', r.locked));
      return b;
    });
    if (offline) {
      items.unshift(el('p', 'muted', 'Oda sunucusuna şu an ulaşılamıyor. Aynı ağdaki odalar yine de burada görünür.'));
    } else if (rows.length === 0) {
      items.push(
        el('p', 'muted', 
          this.service
            ? 'Şu an açık oda yok. İlk odayı sen kurabilirsin.'
            : this.info || !ON_WEB
              ? 'Aynı ağda bir arkadaşın oda kurunca burada görünür.'
              : 'Web sayfası aynı ağdaki odaları göremez. Arkadaşının gönderdiği davet bağlantısını yapıştır.'
        )
      );
    }
    box.replaceChildren(...items);
    if (focused) box.querySelector<HTMLElement>(`[data-room="${CSS.escape(focused)}"]`)?.focus();
  }

  private renderWizards(): void {
    wizardPicker($('friend-wizards'), this.sprites, this.settings.wizard, (id) => {
      this.settings.wizard = id;
      this.settings.save();
      this.renderWizards();
    });
  }

  private setStatus(text: string, error = false): void {
    const s = $('friends-status');
    s.textContent = text;
    s.classList.toggle('error', error);
  }

  private get playerName(): string {
    return this.settings.name || this.service?.online.user?.name || WIZARD_THEMES[this.settings.wizard].title;
  }

  private get hosting(): boolean {
    return this.place?.kind === 'local' && this.place.origin === location.origin && this.info?.canHost === true;
  }

  private async connect(place: Place): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.setStatus('Bağlanılıyor…');
    try {
      await this.client.connect(
        this.target(place),
        this.playerName,
        this.settings.wizard
      );
      this.place = place;
      this.created = false;
      this.wins.clear();
      this.setStatus('');
      return true;
    } catch {
      this.unreachable(place);
      return false;
    } finally {
      this.busy = false;
    }
  }

  private target(place: Place) {
    return place.kind === 'online' ? this.service!.online : socketUrl(place.origin);
  }

  private unreachable(place: Place): void {
    this.setStatus(
      place.kind === 'local'
        ? 'Odaya ulaşılamadı. Oda hâlâ açık mı? Farklı ağdaysanız arkadaşından internet daveti iste.'
        : this.info
          ? 'Oda sunucusuna ulaşılamıyor. Beklemek istemezsen “Sadece bu ağ” seçeneğiyle oda kurup davet bağlantısı gönderebilirsin.'
          : 'Oda sunucusuna ulaşılamıyor. Biraz sonra tekrar dene.',
      true
    );
  }

  private async create(): Promise<void> {
    const password = $<HTMLInputElement>('inp-password').value.trim();
    // The click can beat the lobby's own request; without this the room would not reach the network
    this.info ??= await hostApi.info();
    let place: Place = { kind: 'online' };
    if (!this.publicRoom) {
      if (this.info?.canHost) this.info = (await hostApi.open()) ?? this.info;
      place = { kind: 'local', origin: location.origin };
    }
    if (!(await this.connect(place))) return;
    this.password = password;
    this.created = true;
    this.client.createRoom(this.settings.roomTitle || this.defaultTitle, password, this.roomSettings());
  }

  /** Joins with a room code or a full invite link. */
  async join(input: string): Promise<void> {
    const target = parseInvite(input);
    if (!target) {
      this.setStatus('4 haneli oda kodunu veya davet bağlantısının tamamını yaz.', true);
      return;
    }
    this.info ??= await hostApi.info();
    const web = this.service?.web ? new URL(this.service.web).origin : '';
    if ('origin' in target && target.origin !== web) {
      return this.enter({ kind: 'local', origin: target.origin }, target.code);
    }

    const code = target.code;
    // Opened from a friend's invite: the room is on the server that sent this page
    if (this.info && !this.info.canHost) return this.enter({ kind: 'local', origin: location.origin }, code);
    const near = this.info?.canHost ? (await hostApi.nearby()).find((r) => r.code === code) : undefined;
    if (near) return this.enter({ kind: 'local', origin: `http://${near.address}` }, code, near.title, '', near.locked);
    if (this.service) return this.enter({ kind: 'online' }, code);
    if (this.info) return this.enter({ kind: 'local', origin: location.origin }, code);
    this.setStatus(
      'Yalnızca kodla bağlanılamadı. Arkadaşının gönderdiği davet bağlantısının tamamını yapıştır.',
      true
    );
  }

  /** Checks the room, then lets the player choose who they are; confirmIdentity() does the joining. */
  private async enter(place: Place, code: string, title = '', password = '', locked = false): Promise<void> {
    if (place.kind === 'local' && location.protocol === 'https:' && place.origin.startsWith('http:')) {
      // Browsers block ws:// from an https page, so open the friend's copy of the game instead
      location.href = inviteLink(place.origin, code);
      return;
    }
    if (this.busy) return;
    const pending = { place, code, title, password };
    this.pending = pending;
    if (locked && !password) {
      this.askPassword();
      return;
    }
    this.busy = true;
    this.setStatus('Odaya bakılıyor…');
    const { taken, error } = await this.client.peek(this.target(place), code, password);
    this.busy = false;
    // The player went back to the menu, or cancelled, while we were asking
    if (!this.listTimer || this.pending !== pending) return;
    this.setStatus('');
    if (error === 'offline') {
      this.closeDialogs();
      this.unreachable(place);
    } else if (error) {
      this.handleError(error);
    } else {
      this.closeDialogs();
      this.askIdentity(taken);
    }
  }

  private askIdentity(taken: WizardCharacterId[]): void {
    const known = this.settings.name || this.service?.online.user?.name || '';
    const name = $<HTMLInputElement>('join-name');
    name.value = known;
    $('join-name-field').hidden = known !== '';
    const room = this.pending?.title || `Oda ${this.pending?.code ?? ''}`;
    $('join-text').textContent = known ? `${room}. ${known} olarak katılıyorsun.` : room;
    $('join-error').textContent = '';
    this.wizard = this.settings.wizard;
    this.showTaken(taken);
    this.joinDialog.showModal();
    (known ? $('btn-join-room') : name).focus();

    const pending = this.pending;
    clearInterval(this.peekTimer);
    this.peekTimer = window.setInterval(async () => {
      if (document.hidden || !pending) return;
      const now = await this.client.peek(this.target(pending.place), pending.code, pending.password);
      if (this.joinDialog.open && this.pending === pending && !now.error) this.showTaken(now.taken);
    }, 3000);
  }

  /** Redraws the wizards; a choice that somebody else has taken moves to a free one. */
  private showTaken(taken: WizardCharacterId[]): void {
    this.taken = taken;
    if (taken.includes(this.wizard)) {
      const all = Object.keys(WIZARD_THEMES) as WizardCharacterId[];
      this.wizard = all.find((w) => !taken.includes(w)) ?? this.wizard;
    }
    const box = $('join-wizards');
    const focused = box.contains(document.activeElement);
    wizardPicker(
      box,
      this.sprites,
      this.wizard,
      (id) => {
        this.wizard = id;
        this.showTaken(this.taken);
      },
      taken
    );
    if (focused) box.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
  }

  private async confirmIdentity(): Promise<void> {
    const p = this.pending;
    const name = $<HTMLInputElement>('join-name').value.trim();
    if (!p) return;
    if (!name) {
      $('join-error').textContent = 'Önce adını yaz.';
      $('join-name').focus();
      return;
    }
    this.settings.name = name;
    this.settings.wizard = this.wizard;
    this.settings.save();
    $<HTMLInputElement>('inp-name').value = name;
    this.renderWizards();
    this.updateTitleHint();
    this.joinDialog.close();
    if (!(await this.connect(p.place))) return;
    this.password = p.password;
    this.client.joinRoom(p.code, p.password);
  }

  private askPassword(error = ''): void {
    const input = $<HTMLInputElement>('inp-room-password');
    input.value = '';
    $('password-room').textContent = this.pending?.title || `Oda ${this.pending?.code ?? ''}`;
    $('password-error').textContent = error;
    if (!this.passwordDialog.open) this.passwordDialog.showModal();
    input.focus();
  }

  /** The server refused something (room full, not found, wrong password). */
  handleError(code: string): void {
    if (this.client.currentRoom) {
      toast(errorText(code), 'error');
      return;
    }
    this.client.disconnect();
    if (this.pending && (code === 'password' || code === 'wrong_password')) {
      this.askPassword(code === 'wrong_password' ? errorText(code) : '');
      return;
    }
    this.closeDialogs();
    this.setStatus(errorText(code), true);
    void this.refreshRooms();
  }

  // ---------------------------------------------------------------- Room

  handleRoom(room: RoomStatePayload): void {
    this.closeDialogs();
    this.pending = null;
    if (!this.isInMatch()) this.go('room');
    this.renderRoom(room);
  }

  handlePing(ms: number): void {
    this.pingMs = ms;
    $('room-ping').textContent = `${ms} ms`;
    $('room-ping').classList.toggle('slow', ms > 150);
  }

  enterRoom(): void {
    this.stopTimers();
    const room = this.client.currentRoom;
    if (!room) return;
    this.renderRoom(room);
    this.renderInvite();
    if (this.hosting) {
      this.infoTimer = window.setInterval(() => void this.refreshInvite(), 1000);
    }
  }

  async leaveRoom(): Promise<void> {
    this.stopTimers();
    this.client.disconnect();
    const hosted = this.hosting && this.created;
    this.place = null;
    this.password = '';
    if (hosted) await hostApi.close();
  }

  private roomSettings(): RoomSettings {
    const s = this.settings;
    return {
      mode: s.mode,
      terrain: s.terrain,
      difficulty: s.difficulty,
      puzzleIndex: Math.max(0, s.puzzle),
      windEnabled: s.wind,
      fillAi: s.fillAi,
    };
  }

  private pressReady(): void {
    const room = this.client.currentRoom;
    if (!room) return;
    if (room.hostId === this.client.peerId) {
      this.client.requestStartMatch();
      return;
    }
    const me = room.members.find((m) => m.peerId === this.client.peerId);
    this.client.setReady(!me?.ready);
  }

  private renderRoom(room: RoomStatePayload): void {
    const meId = this.client.peerId;
    const amHost = room.hostId === meId;
    $('room-title').textContent = room.title;
    $('room-code').textContent = room.roomCode;
    if (this.pingMs) this.handlePing(this.pingMs);

    const taken = new Set(room.members.map((m) => m.wizardId));
    const seats = room.members.map((m) => {
      const theme = WIZARD_THEMES[m.wizardId];
      const seat = el('div', `seat ${m.peerId === meId ? 'mine' : ''}`);
      seat.style.setProperty('--wiz', theme.primary);
      const sprite = wizardSprite(this.sprites, m.wizardId, 104);
      if (m.peerId === meId && !room.inMatch) {
        const swap = el('button', 'seat-swap');
        swap.type = 'button';
        swap.title = 'Büyücünü değiştir';
        swap.setAttribute('aria-label', 'Büyücünü değiştir');
        swap.append(sprite);
        swap.addEventListener('click', () => {
          const all = Object.keys(WIZARD_THEMES) as WizardCharacterId[];
          const at = all.indexOf(m.wizardId);
          const next = [1, 2, 3].map((d) => all[(at + d) % 4]).find((w) => !taken.has(w));
          if (next) this.client.setWizard(next);
        });
        seat.append(swap);
      } else {
        seat.append(sprite);
      }
      if (amHost && m.peerId !== meId) {
        const kick = el('button', 'seat-kick');
        kick.type = 'button';
        kick.title = 'Odadan çıkar';
        kick.setAttribute('aria-label', `${m.name}: odadan çıkar`);
        kick.innerHTML = ICONS.close;
        kick.addEventListener('click', () => this.client.kick(m.peerId));
        seat.append(kick);
      }
      const name = el('strong', '', m.name);
      if (m.isHost) name.insertAdjacentHTML('afterbegin', ICONS.crown);
      seat.append(name);
      const wins = this.wins.get(m.peerId) ?? 0;
      const state = m.isHost ? 'Oda sahibi' : m.ready ? 'Hazır' : 'Bekleniyor';
      seat.append(el('span', m.ready ? 'ok' : '', wins ? `${state}, ${wins} galibiyet` : state));
      return seat;
    });
    for (let i = room.members.length; i < 4; i++) {
      const seat = el('div', 'seat empty');
      seat.append(el('strong', '', room.fillAi ? 'Yapay zekâ' : 'Boş yer'));
      seats.push(seat);
    }
    $('seats').replaceChildren(...seats);

    const change = (patch: Partial<Settings>) => {
      Object.assign(this.settings, patch);
      this.settings.save();
      this.client.updateRoomSettings(this.roomSettings());
    };
    if (amHost) {
      // Keep local copy in step so a single change never resets the other options
      Object.assign(this.settings, {
        mode: room.mode, terrain: room.terrain, difficulty: room.difficulty,
        puzzle: room.puzzleIndex, wind: room.windEnabled, fillAi: room.fillAi,
      });
    }
    const ro = !amHost;
    const items = [stepper('Mod', MODE_CHOICES, room.mode, (mode) => change({ mode }), ro)];
    if (room.mode === 'puzzle') {
      const levels = PUZZLE_LEVELS.map((l, value) => ({ value, label: l.name }));
      items.push(stepper('Ada', levels, room.puzzleIndex, (puzzle) => change({ puzzle }), ro));
    } else if (room.mode !== 'scales') {
      items.push(stepper('Zemin', TERRAIN_CHOICES, room.terrain, (terrain) => change({ terrain }), ro));
    }
    items.push(stepper('Zorluk', DIFFICULTY_CHOICES, room.difficulty, (difficulty) => change({ difficulty }), ro));
    if (room.mode !== 'puzzle') {
      items.push(stepper('Rüzgâr', ON_OFF, room.windEnabled, (wind) => change({ wind }), ro));
    }
    items.push(stepper('Boş yerlere yapay zekâ', ON_OFF, room.fillAi, (fillAi) => change({ fillAi }), ro));
    renderOptions($('room-options'), items);
    $('room-options-title').textContent = amHost ? 'Maç ayarları' : 'Maç ayarları (oda sahibi seçer)';

    const btn = $<HTMLButtonElement>('btn-ready');
    const waiting = room.members.filter((m) => !m.ready && m.peerId !== room.hostId);
    const alone = room.members.length < 2 && !room.fillAi;
    const me = room.members.find((m) => m.peerId === meId);
    let hint = '';
    btn.classList.add('primary');
    if (room.inMatch) {
      btn.textContent = 'Maç sürüyor';
      btn.disabled = true;
      hint = 'Maç bitince yeni tura katılabilirsin.';
    } else if (amHost) {
      btn.textContent = 'Maçı başlat';
      btn.disabled = alone || waiting.length > 0;
      if (alone) hint = 'Arkadaşın katılınca başlayabilirsin.';
      else if (waiting.length) hint = `${waiting.map((m) => m.name).join(', ')} hazır olunca başlayabilirsin.`;
    } else {
      btn.disabled = false;
      btn.textContent = me?.ready ? 'Hazır değilim' : 'Hazırım';
      btn.classList.toggle('primary', !me?.ready);
      hint = me?.ready ? 'Oda sahibinin başlatması bekleniyor.' : '';
    }
    $('room-hint').textContent = hint;
  }

  private async refreshInvite(): Promise<void> {
    const info = await hostApi.info();
    if (!info || JSON.stringify(info) === JSON.stringify(this.info)) return;
    this.info = info;
    this.renderInvite();
  }

  private renderInvite(): void {
    const room = this.client.currentRoom;
    if (!room) return;
    const box = $('invite');
    box.replaceChildren(el('h3', '', 'Arkadaşını çağır'));

    const way = (icon: string, title: string, text: string) => {
      const w = el('div', 'way');
      const head = el('div', 'way-head');
      head.innerHTML = icon;
      head.append(el('strong', '', title));
      w.append(head, el('p', 'muted', text));
      box.append(w);
      return w;
    };
    const linkRow = (link: string, label = 'Davet bağlantısı', copied = 'Davet kopyalandı') => {
      const row = el('div', 'link-row');
      const input = el('input');
      input.readOnly = true;
      input.value = link;
      input.setAttribute('aria-label', label);
      input.addEventListener('focus', () => input.select());
      const b = el('button', 'btn small primary', 'Kopyala');
      b.type = 'button';
      b.addEventListener('click', () => {
        void copyText(link).then((ok) => {
          toast(ok ? copied : 'Kopyalanamadı, metni elle seç', ok ? 'info' : 'error');
        });
      });
      row.append(input, b);
      return row;
    };

    if (this.password) {
      way(ICONS.lock, 'Şifreli oda', 'Arkadaşın girerken bu şifreyi yazmalı.').append(
        linkRow(this.password, 'Oda şifresi', 'Şifre kopyalandı')
      );
    }
    if (this.place?.kind === 'online') {
      const w = way(
        ICONS.globe,
        'Odan listede',
        `Arkadaşın “Arkadaşınla oyna” ekranındaki listeden “${room.title}” odasını seçsin ya da ${room.roomCode} kodunu yazsın.`
      );
      const web = this.service?.web;
      if (web) w.append(linkRow(inviteLink(web, room.roomCode)));
      return;
    }
    if (!this.hosting) {
      const w = way(ICONS.globe, 'Davet bağlantısı', 'Arkadaşın bu bağlantıyı tarayıcıda açıp odaya katılabilir.');
      w.append(linkRow(inviteLink(this.place?.kind === 'local' ? this.place.origin : location.origin, room.roomCode)));
      return;
    }

    const lan = this.info?.lanUrls ?? [];
    const near = way(
      ICONS.wifi,
      'Aynı Wi-Fi’dayız',
      lan.length
        ? 'Arkadaşın bu bağlantıyı tarayıcıda açsın. Oyun onda da kuruluysa odan listede kendiliğinden görünür.'
        : 'Bu bilgisayar şu an bir ağa bağlı değil.'
    );
    for (const url of lan) near.append(linkRow(inviteLink(url, room.roomCode)));

    const t = this.info?.tunnel;
    const far = way(
      ICONS.globe,
      'Farklı yerlerdeyiz',
      t?.state === 'on'
        ? 'Bağlantı hazır. Arkadaşın tarayıcıda açsın, bir şey kurması gerekmez.'
        : 'İnternetten geçici bir davet adresi açılır. Adresi bilen herkes odaya girebilir, odadan çıkınca kapanır.'
    );
    if (t?.state === 'on') {
      far.append(linkRow(inviteLink(t.url, room.roomCode)));
    } else {
      if (t?.install) {
        far.append(
          el('p', 'status', 'Önce cloudflared kurulmalı (ücretsiz, yaklaşık 40 MB, bir kez). Bu komutu terminale yapıştır, bitince tekrar dene. Arkadaşının kurması gerekmez.'),
          linkRow(t.install, 'Kurulum komutu', 'Komut kopyalandı')
        );
      }
      const b = el(
        'button',
        'btn',
        t?.state === 'starting' ? 'Hazırlanıyor, 10-15 saniye sürebilir…' : t?.state === 'error' ? 'Tekrar dene' : 'İnternet daveti oluştur'
      );
      b.type = 'button';
      b.disabled = t?.state === 'starting';
      b.addEventListener('click', () => {
        b.disabled = true;
        void hostApi.startTunnel().then((info) => {
          if (info) this.info = info;
          this.renderInvite();
        });
      });
      far.append(b);
      if (t?.state === 'error' && !t.install) far.append(el('p', 'status error', t.error));
    }

    const help = el('details', 'trouble');
    help.append(
      el('summary', '', 'Arkadaşım bağlanamıyor'),
      el(
        'p',
        'muted',
        `Aynı ağda olduğunuzdan emin olun. Güvenlik duvarın açıksa ${location.port || '80'} numaralı bağlantı noktasına izin ver. Olmazsa internet davetini kullan, aynı evde de çalışır.`
      )
    );
    box.append(help);
  }
}
