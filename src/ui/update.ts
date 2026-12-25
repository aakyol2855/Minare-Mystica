import { hostApi, UpdateInfo } from '../net/hostApi';
import { $, el } from './widgets';

/** Asks the player before installing a newer version found in the repository. */
export class UpdatePrompt {
  private info: UpdateInfo | null = null;
  private dialog = $<HTMLDialogElement>('update-dialog');

  constructor() {
    $('btn-update-later').addEventListener('click', () => this.dialog.close());
    $('btn-update').addEventListener('click', () => void this.install());
  }

  async check(): Promise<void> {
    const info = await hostApi.update();
    this.info = info?.available ? info : null;
  }

  /** Shown once per start, and only from the title screen, never over a match. */
  offer(): void {
    const info = this.info;
    if (!info || this.dialog.open) return;
    this.info = null;
    $('update-changes').replaceChildren(...info.changes.map((c) => el('li', '', c)));
    $('update-text').textContent = info.installable
      ? 'Oyunun yeni bir sürümü yayınlandı. Şimdi güncelleyeyim mi? İlerlemen korunur.'
      : 'Oyunun yeni bir sürümü yayınlandı. Bu kopya kendini güncelleyemiyor, yeni sürümü sayfasından indirebilirsin.';
    const button = $<HTMLButtonElement>('btn-update');
    button.textContent = info.installable ? 'Güncelle' : 'İndirme sayfasını aç';
    button.dataset.page = info.page;
    this.dialog.showModal();
    button.focus();
  }

  private async install(): Promise<void> {
    const button = $<HTMLButtonElement>('btn-update');
    const later = $<HTMLButtonElement>('btn-update-later');
    if (button.dataset.page) {
      window.open(button.dataset.page, '_blank', 'noopener');
      this.dialog.close();
      return;
    }
    const before = (await hostApi.info())?.instance;
    button.disabled = later.disabled = true;
    button.textContent = 'Güncelleniyor…';
    const result = await hostApi.installUpdate();
    if ('error' in result) {
      $('update-text').textContent = /overwritten|unstaged|local changes/i.test(result.error)
        ? 'Oyun dosyalarında elle yapılmış değişiklikler var. Onları silmemek için güncelleme yapılmadı.'
        : 'Güncelleme yapılamadı. İnternet bağlantını kontrol et, oyunu bir sonraki açışında yeniden sorulur.';
    } else if (result.restarting) {
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 250));
        const now = (await hostApi.info())?.instance;
        if (now && now !== before) return location.reload();
      }
      $('update-text').textContent = 'Güncelleme yüklendi. Oyunu kapatıp yeniden aç.';
    } else {
      $('update-text').textContent = 'Güncelleme yüklendi. Oyunu kapatıp yeniden aç.';
    }
    button.hidden = true;
    later.disabled = false;
    later.textContent = 'Tamam';
  }
}
