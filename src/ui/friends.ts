import { WIZARD_THEMES } from '../constants';
import { PUZZLE_LEVELS } from '../levels/PuzzleLevels';
import { hostApi, HostInfo, inviteLink, parseInvite, socketUrl } from '../net/hostApi';
import { RoomStatePayload } from '../net/protocol';
import { PvpClient } from '../net/PvpClient';
import { GameMode, WizardCharacterId } from '../types';
import { DIFFICULTY_CHOICES, MODE_CHOICES, MODE_INFO, ON_OFF, TERRAIN_CHOICES } from './content';
import { ICONS } from './icons';
import { Settings } from './settings';
import { $, copyText, el, renderOptions, SpriteSource, stepper, toast, wizardPicker, wizardSprite } from './widgets';

/** Everything between "Arkadaşınla oyna" and the start of an online match. */
export class FriendsUi {
  private info: HostInfo | null = null;
  private roomOrigin = '';
  private creating = false;
  private nearbyTimer = 0;
  private infoTimer = 0;
  private busy = false;
  private pingMs = 0;
  readonly wins = new Map<string, number>();

  constructor(
    private client: PvpClient,
    private settings: Settings,
    private sprites: SpriteSource,
    private go: (screen: 'friends' | 'room') => void,
    private isInMatch: () => boolean
  ) {
    const name = $<HTMLInputElement>('inp-name');
    name.value = settings.name;
    name.addEventListener('input', () => {
      settings.name = name.value.trim();
      settings.save();
    });
    $('btn-create').addEventListener('click', () => void this.create());
    $('join-form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.join($<HTMLInputElement>('inp-join').value);
    });
    $('btn-ready').addEventListener('click', () => this.pressReady());
  }

  // ---------------------------------------------------------------- Lobby

  async enterLobby(prefill = ''): Promise<void> {
    if (prefill) $<HTMLInputElement>('inp-join').value = prefill;
    this.setStatus('');
    this.renderWizards();
    this.info = await hostApi.info();

    const create = $<HTMLButtonElement>('btn-create');
    create.disabled = !this.info;
    if (!this.info) {
      $('create-text').textContent =
        'Oda kurmak için Node.js gerekli (sürüm 18 veya üstü). Kurup oyunu yeniden açabilirsin. Bu haliyle de davet bağlantısıyla arkadaşının odasına katılabilirsin.';
    }
    $('nearby-box').hidden = !this.info?.canHost;
    this.stopTimers();
    if (this.info?.canHost) {
      const poll = () => void this.refreshNearby();
      poll();
      this.nearbyTimer = window.setInterval(poll, 2000);
    }
  }

  leaveLobby(): void {
    this.stopTimers();
  }

  private stopTimers(): void {
    clearInterval(this.nearbyTimer);
    clearInterval(this.infoTimer);
  }

  private renderWizards(): void {
    wizardPicker($('friend-wizards'), this.sprites, this.settings.wizard, (id) => {
      this.settings.wizard = id;
      this.settings.save();
      this.renderWizards();
    });
  }

  private async refreshNearby(): Promise<void> {
    const rooms = await hostApi.nearby();
    const box = $('nearby');
    if (rooms.length === 0) {
      box.replaceChildren(el('p', 'muted', 'Arkadaşın aynı ağda oda kurunca burada görünür.'));
      return;
    }
    box.replaceChildren(
      ...rooms.map((r) => {
        const b = el('button', 'nearby-room');
        b.type = 'button';
        const mode = MODE_INFO[r.mode as GameMode]?.name ?? '';
        b.append(
          el('strong', '', `${r.host} kurdu`),
          el('span', '', `${mode}, ${r.players}/4 oyuncu`),
          el('em', '', 'Katıl')
        );
        b.addEventListener('click', () => void this.connectAndJoin(`http://${r.address}`, r.code));
        return b;
      })
    );
  }

  private setStatus(text: string, error = false): void {
    const s = $('friends-status');
    s.textContent = text;
    s.classList.toggle('error', error);
  }

  private get playerName(): string {
    return this.settings.name || WIZARD_THEMES[this.settings.wizard].title;
  }

  private async connect(origin: string): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.setStatus('Bağlanılıyor…');
    try {
      await this.client.connect(socketUrl(origin), this.playerName, this.settings.wizard);
      this.roomOrigin = origin;
      this.wins.clear();
      this.setStatus('');
      return true;
    } catch {
      this.setStatus(
        'Odaya ulaşılamadı. Oda hâlâ açık mı? Farklı ağdaysanız arkadaşından internet daveti iste.',
        true
      );
      return false;
    } finally {
      this.busy = false;
    }
  }

  private async create(): Promise<void> {
    // The click can beat the lobby's own request; without this the room would not reach the network
    this.info ??= await hostApi.info();
    if (this.info?.canHost) this.info = (await hostApi.open()) ?? this.info;
    if (!(await this.connect(location.origin))) return;
    this.creating = true;
    this.client.createRoom(this.playerName, this.settings.wizard);
  }

  private async join(input: string): Promise<void> {
    const target = parseInvite(input);
    if (!target) {
      this.setStatus('4 haneli oda kodunu veya davet bağlantısının tamamını yaz.', true);
      return;
    }
    this.info ??= await hostApi.info();
    if ('origin' in target) return this.connectAndJoin(target.origin, target.code);

    // Bare code: look on the local network first, then on the server that served this page
    const near = this.info?.canHost
      ? (await hostApi.nearby()).find((r) => r.code === target.code)
      : undefined;
    if (near) return this.connectAndJoin(`http://${near.address}`, target.code);
    if (this.info) return this.connectAndJoin(location.origin, target.code);
    this.setStatus(
      'Yalnızca kodla bağlanılamadı. Arkadaşının gönderdiği davet bağlantısının tamamını yapıştır.',
      true
    );
  }

  private async connectAndJoin(origin: string, code: string): Promise<void> {
    if (location.protocol === 'https:' && origin.startsWith('http:')) {
      // Browsers block ws:// from an https page, so open the friend's copy of the game instead
      location.href = inviteLink(origin, code);
      return;
    }
    if (!(await this.connect(origin))) return;
    this.client.joinRoom(code, this.playerName, this.settings.wizard);
  }

  /** Server refused something (room full, not found, players not ready). */
  handleError(message: string): void {
    this.creating = false;
    if (this.client.currentRoom) {
      toast(message, 'error');
      return;
    }
    this.client.disconnect();
    this.setStatus(message, true);
  }

  // ---------------------------------------------------------------- Room

  handleRoom(room: RoomStatePayload | null): void {
    if (!room) return;
    if (this.creating) {
      this.creating = false;
      this.pushSettings();
    }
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
    if (this.info?.canHost && this.roomOrigin === location.origin) {
      this.infoTimer = window.setInterval(() => void this.refreshInvite(), 1000);
    }
  }

  async leaveRoom(): Promise<void> {
    this.stopTimers();
    this.client.leaveRoom();
    this.client.disconnect();
    if (this.info?.canHost && this.roomOrigin === location.origin) await hostApi.close();
    this.roomOrigin = '';
  }

  private pushSettings(): void {
    const s = this.settings;
    this.client.updateRoomSettings({
      mode: s.mode,
      terrain: s.terrain,
      difficulty: s.difficulty,
      puzzleIndex: s.puzzle,
      windEnabled: s.wind,
      fillAi: s.fillAi,
    });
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
      this.pushSettings();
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

    const hosting = this.info?.canHost && this.roomOrigin === location.origin;
    if (!hosting) {
      const w = way(ICONS.globe, 'Davet bağlantısı', 'Bu bağlantıyı açan herkes odaya girebilir.');
      w.append(linkRow(inviteLink(this.roomOrigin, room.roomCode)));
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
