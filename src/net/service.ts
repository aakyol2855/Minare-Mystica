import { Online } from '../../online/sdk.js';
import { GAME_ID } from './PvpClient';

/** Address of the shared online service, read from online.json so it can change without a rebuild. */
export interface Service {
  online: Online;
  /** Public web address of the game, used in invite links; may be empty */
  web: string;
}

const address = (v: unknown): string =>
  typeof v === 'string' && /^https?:\/\/[^/]/.test(v) ? v.trim().replace(/\/+$/, '') : '';

/** Null while no service is set up; the game then works with local rooms and local progress. */
export async function loadService(): Promise<Service | null> {
  try {
    const res = await fetch('./online.json', { cache: 'no-store' });
    const config = (await res.json()) as { url?: unknown; web?: unknown };
    const url = address(config.url);
    return url ? { online: new Online(url, GAME_ID), web: address(config.web) } : null;
  } catch {
    return null;
  }
}

/** Player-facing text for the service's error codes. */
export const ERROR_TEXT: Record<string, string> = {
  offline: 'Sunucuya şu an ulaşılamıyor. Biraz sonra tekrar dene.',
  busy: 'Sunucu şu an çok yoğun. Biraz sonra tekrar dene.',
  server: 'Sunucuda bir sorun oluştu. Biraz sonra tekrar dene.',
  too_many: 'Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar dene.',
  not_found: 'Bu oda artık yok. Listeyi yenile veya kodu kontrol et.',
  full: 'Oda dolu.',
  password: 'Bu oda şifreli.',
  wrong_password: 'Şifre yanlış.',
  not_host: 'Bunu yalnızca oda sahibi yapabilir.',
  bad_email: 'Geçerli bir e-posta adresi yaz.',
  weak_password: 'Şifre en az 8 karakter olmalı.',
  email_taken: 'Bu e-posta ile bir hesap zaten var. Giriş yapmayı dene.',
  bad_login: 'E-posta veya şifre yanlış.',
  bad_code: 'Kod yanlış veya süresi dolmuş.',
  bad_name: 'Bir ad yaz.',
  signed_out: 'Oturumun kapandı. Yeniden giriş yap.',
  popup_blocked: 'Tarayıcı giriş penceresini engelledi. Açılır pencerelere izin verip tekrar dene.',
  cancelled: 'Google girişi tamamlanmadı.',
  google_failed: 'Google girişi tamamlanamadı. Tekrar dene.',
};
export const errorText = (code: unknown): string =>
  (typeof code === 'string' && ERROR_TEXT[code]) || 'Beklenmeyen bir sorun oluştu. Tekrar dene.';
