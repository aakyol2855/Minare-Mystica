import type { OnlineUser } from '../../online/sdk.js';
import { WIZARD_THEMES } from '../constants';
import { PUZZLE_LEVELS } from '../levels/PuzzleLevels';
import { errorText, Service } from '../net/service';
import { ACHIEVEMENTS, DIFFICULTIES, totals } from '../profile/progress';
import { ProgressStore } from '../profile/store';
import { DIFFICULTY_CHOICES, MODE_INFO } from './content';
import { ICONS } from './icons';
import { $, el, SpriteSource, toast, wizardSprite } from './widgets';

type Form = 'login' | 'register' | 'forgot' | 'reset';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const duration = (s: number) => {
  const minutes = Math.round(s / 60);
  return minutes < 60 ? `${minutes} dk` : `${Math.floor(minutes / 60)} sa ${minutes % 60} dk`;
};

/** Statistics, achievements and the account they are stored in. */
export class ProfileUi {
  private service: Service | null = null;
  private config: { google: boolean; mail: boolean } | null = null;
  private form: Form = 'login';
  private email = '';
  private visible = false;

  constructor(
    private store: ProgressStore,
    private sprites: SpriteSource
  ) {
    store.onChange = () => {
      if (!this.visible) return;
      this.renderStats();
      this.renderSync();
    };
  }

  setService(service: Service | null): void {
    this.service = service;
    if (this.visible) this.enter();
  }

  enter(): void {
    this.visible = true;
    this.renderStats();
    this.renderAccount();
    if (!this.service) return;
    void this.store.syncNow();
    if (this.config) return;
    this.service.online
      .config()
      .then((c) => {
        this.config = c;
        if (this.visible && !this.typing) this.renderAccount();
      })
      .catch(() => {});
  }

  leave(): void {
    this.visible = false;
  }

  private get typing(): boolean {
    return [...$('account').querySelectorAll('input')].some((i) => i.value !== '' && i !== document.activeElement)
      || Boolean((document.activeElement as HTMLInputElement | null)?.value);
  }

  /** The signed-in account, also while the service is unreachable. */
  private get user(): OnlineUser | null {
    return this.service?.online.user ?? null;
  }

  // ---------------------------------------------------------------- Statistics

  private renderStats(): void {
    const p = this.store.data;
    const t = totals(p);
    const stat = (label: string, value: string) => {
      const s = el('div', 'stat');
      s.append(el('span', '', label), el('strong', '', value));
      return s;
    };

    const favourite = el('div', 'favourite');
    if (t.favouriteWizard && t.favouriteMode) {
      const theme = WIZARD_THEMES[t.favouriteWizard];
      favourite.style.setProperty('--wiz', theme.primary);
      const text = el('div');
      text.append(
        el('span', '', 'En çok oynadığın büyücü'),
        el('strong', '', `${theme.name}, ${t.wizards[t.favouriteWizard]} maç`),
        el('span', '', 'En çok oynadığın mod'),
        el('strong', '', `${MODE_INFO[t.favouriteMode].name}, ${t.played[t.favouriteMode]} maç`)
      );
      favourite.append(wizardSprite(this.sprites, t.favouriteWizard, 120), text);
    } else {
      favourite.append(el('p', 'muted', 'İlk maçını bitirince istatistiklerin burada görünür.'));
    }

    const numbers = el('div', 'stats');
    numbers.append(
      stat('Maç', String(t.matches)),
      stat('Galibiyet', String(t.wins)),
      stat('Çevrimiçi galibiyet', String(t.onlineWon)),
      stat('Oyun süresi', duration(t.seconds)),
      stat('Dizilen blok', String(t.bricks)),
      stat('Çözülen ada', `${p.solved.length} / ${PUZZLE_LEVELS.length}`)
    );

    const bests = el('div', 'stats');
    const none = '–';
    bests.append(
      stat('Sonsuz kule', p.best.endless ? `${p.best.endless.toFixed(1)} m` : none),
      stat('Kristal terazisi', p.best.scales ? `${p.best.scales} kristal` : none),
      stat('Hayatta kalma', p.best.survival ? `${p.best.survival} blok` : none),
      ...DIFFICULTIES.map((d) =>
        stat(
          `Yarış, ${DIFFICULTY_CHOICES.find((c) => c.value === d)!.label.toLocaleLowerCase('tr')}`,
          p.best.race[d] ? clock(p.best.race[d]) : none
        )
      )
    );

    const list = el('div', 'achievements');
    for (const a of ACHIEVEMENTS) {
      const at = p.achievements[a.id];
      const item = el('div', `achievement ${at ? 'earned' : ''}`);
      item.innerHTML = at ? ICONS.star : ICONS.lock;
      const text = el('div');
      text.append(el('strong', '', a.name), el('p', '', a.desc));
      if (at) item.title = `${new Date(at).toLocaleDateString('tr-TR')} tarihinde kazandın`;
      item.append(text);
      list.append(item);
    }
    const earned = Object.keys(p.achievements).length;
    $('profile-stats').replaceChildren(
      favourite,
      numbers,
      el('h3', '', 'En iyiler'),
      bests,
      el('h3', '', `Başarımlar, ${earned} / ${ACHIEVEMENTS.length}`),
      list
    );
  }

  // ---------------------------------------------------------------- Account

  private renderSync(): void {
    const node = document.getElementById('sync-state');
    if (!node) return;
    const text: Record<ProgressStore['sync'], string> = {
      local: 'İlerlemen bu cihazda saklanıyor.',
      syncing: 'Hesabınla eşitleniyor…',
      synced: 'İlerlemen hesabına kaydedildi.',
      offline: 'Sunucuya ulaşılamıyor. İlerlemen bu cihazda güvende, bağlantı gelince hesabına kaydedilir.',
      signed_out: 'Oturumun kapandı. İlerlemen bu cihazda güvende, giriş yapınca hesabına kaydedilir.',
    };
    node.textContent = text[this.store.sync];
  }

  private renderAccount(): void {
    const box = $('account');
    const sync = el('p', 'muted');
    sync.id = 'sync-state';
    if (!this.service) {
      box.replaceChildren(el('h3', '', 'Kayıtlı ilerleme'), sync);
    } else if (this.user) {
      box.replaceChildren(...this.signedIn(this.user), sync);
    } else {
      box.replaceChildren(...this.signedOut(), sync);
    }
    this.renderSync();
  }

  private button(label: string, className: string, action: () => Promise<unknown>): HTMLButtonElement {
    const b = el('button', className, label);
    b.type = 'button';
    b.addEventListener('click', () => void this.attempt(action, b));
    return b;
  }

  private async attempt(action: () => Promise<unknown>, button: HTMLButtonElement): Promise<void> {
    const status = document.getElementById('account-status');
    button.disabled = true;
    if (status) status.textContent = '';
    try {
      await action();
    } catch (e) {
      const text = errorText((e as { code?: string }).code);
      if (status?.isConnected) status.textContent = text;
      else toast(text, 'error');
    } finally {
      button.disabled = false;
    }
  }

  private statusLine(): HTMLElement {
    const s = el('p', 'status error');
    s.id = 'account-status';
    s.setAttribute('role', 'alert');
    return s;
  }

  private field(label: string, type: string, name: string, autocomplete: AutoFill, value = ''): HTMLLabelElement {
    const l = el('label', 'field');
    const i = el('input');
    i.type = type;
    i.name = name;
    i.autocomplete = autocomplete;
    i.required = true;
    i.value = value;
    l.append(el('span', '', label), i);
    return l;
  }

  private async entered(user: OnlineUser): Promise<void> {
    await this.store.signIn(user.id);
    this.form = 'login';
    this.renderAccount();
    this.renderStats();
    toast(`Hoş geldin ${user.name}`);
  }

  private signedOut(): HTMLElement[] {
    const online = this.service!.online;
    const go = (form: Form) => {
      this.form = form;
      this.renderAccount();
    };
    const link = (label: string, form: Form) => {
      const b = el('button', 'link', label);
      b.type = 'button';
      b.addEventListener('click', () => go(form));
      return b;
    };
    const f = this.form;
    const title = { login: 'Giriş yap', register: 'Hesap aç', forgot: 'Şifremi unuttum', reset: 'Yeni şifre' }[f];
    const node = el('form', 'account-form');
    node.append(this.field('E-posta', 'email', 'email', 'email', this.email));
    if (f === 'register') node.append(this.field('Adın', 'text', 'name', 'name'));
    if (f === 'reset') node.append(this.field('E-postana gelen kod', 'text', 'code', 'one-time-code'));
    if (f !== 'forgot') {
      node.append(
        this.field(f === 'login' ? 'Şifre' : 'Şifre (en az 8 karakter)', 'password', 'password', f === 'login' ? 'current-password' : 'new-password')
      );
    }
    const submit = el('button', 'btn primary', { login: 'Giriş yap', register: 'Hesap aç', forgot: 'Kod gönder', reset: 'Şifreyi değiştir' }[f]);
    submit.type = 'submit';
    node.append(this.statusLine(), submit);
    node.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(node)) as Record<string, string>;
      this.email = v.email;
      void this.attempt(async () => {
        if (f === 'login') await this.entered(await online.login(v.email, v.password));
        else if (f === 'register') await this.entered(await online.register(v.email, v.password, v.name));
        else if (f === 'reset') await this.entered(await online.resetPassword(v.email, v.code, v.password));
        else {
          await online.forgotPassword(v.email);
          go('reset');
          toast('Bu adrese bağlı bir hesap varsa kod gönderildi');
        }
      }, submit);
    });

    const out: HTMLElement[] = [
      el('h3', '', title),
      el('p', 'muted', 'İlerlemen, rekorların ve başarımların her cihazda seninle gelsin. Hesapsız da oynayabilirsin.'),
    ];
    // Google accepts sign-ins only from https pages and from this computer itself
    if (this.config?.google && window.isSecureContext && (f === 'login' || f === 'register')) {
      out.push(this.button('Google ile devam et', 'btn', async () => this.entered(await online.google())));
    }
    out.push(node);
    const links = el('div', 'links');
    if (f === 'login') {
      links.append(link('Hesap aç', 'register'));
      if (this.config?.mail) links.append(link('Şifremi unuttum', 'forgot'));
    } else {
      links.append(link('Girişe dön', 'login'));
    }
    out.push(links);
    return out;
  }

  private signedIn(user: OnlineUser): HTMLElement[] {
    const online = this.service!.online;
    const name = el('form', 'join');
    const input = el('input');
    input.value = user.name;
    input.maxLength = 18;
    input.setAttribute('aria-label', 'Hesap adın');
    const save = el('button', 'btn small', 'Kaydet');
    save.type = 'submit';
    name.append(input, save);
    name.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.attempt(async () => {
        await online.rename(input.value);
        toast('Adın değişti');
      }, save);
    });
    const out: HTMLElement[] = [el('h3', '', 'Hesabın'), el('p', 'muted', user.email), name];

    if (!user.verified && this.config?.mail) {
      const verify = el('form', 'join');
      const code = el('input');
      code.placeholder = 'E-postana gelen kod';
      code.inputMode = 'numeric';
      code.setAttribute('aria-label', 'Doğrulama kodu');
      const ok = el('button', 'btn small primary', 'Doğrula');
      ok.type = 'submit';
      verify.append(code, ok);
      verify.addEventListener('submit', (e) => {
        e.preventDefault();
        void this.attempt(async () => {
          await online.verify(code.value);
          this.renderAccount();
          toast('E-postan doğrulandı');
        }, ok);
      });
      out.push(
        verify,
        this.button('Kodu yeniden gönder', 'link', async () => {
          await online.sendVerification();
          toast('Kod gönderildi');
        })
      );
    }
    out.push(this.statusLine());

    let force = false;
    const row = el('div', 'links');
    row.append(
      this.button('Çıkış yap', 'btn small', async () => {
        if (!(await this.store.signOut(!force))) {
          force = true;
          const status = document.getElementById('account-status');
          if (status) status.textContent = 'Son ilerlemen henüz hesabına kaydedilemedi. Yine de çıkarsan bu cihazdaki kopyası silinir. Çıkmak için tekrar bas.';
          return;
        }
        await online.logout();
        this.renderAccount();
        this.renderStats();
      })
    );
    const remove = el('details', 'trouble');
    remove.append(el('summary', '', 'Hesabı sil'), el('p', 'muted', 'Hesabın ve sunucudaki ilerlemen kalıcı olarak silinir. Bu geri alınamaz.'));
    const password = el('input');
    password.type = 'password';
    password.autocomplete = 'current-password';
    password.placeholder = 'Şifren';
    password.setAttribute('aria-label', 'Şifren');
    const confirm = el('div', 'join');
    if (user.hasPassword) confirm.append(password);
    confirm.append(
      this.button('Kalıcı olarak sil', 'btn small', async () => {
        await online.deleteAccount(password.value);
        await this.store.signOut(false);
        this.renderAccount();
        this.renderStats();
        toast('Hesabın silindi');
      })
    );
    remove.append(confirm);
    out.push(row, remove);
    return out;
  }
}
