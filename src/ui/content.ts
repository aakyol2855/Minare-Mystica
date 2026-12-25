import { Difficulty, GameMode, SpellId, TerrainArchetype } from '../types';
import { Choice } from './widgets';

export const MODE_INFO: Record<GameMode, { name: string; desc: string }> = {
  race: {
    name: 'Yarış',
    desc: 'Bitiş çizgisine ilk sen ulaş ve kuleni 3 saniye ayakta tut.',
  },
  survival: {
    name: 'Hayatta kalma',
    desc: '3 canın var. Bütün blokları denize düşürmeden yerleştir.',
  },
  puzzle: {
    name: 'Bulmaca',
    desc: 'Lazerin altında kalarak hedef kadar blok diz. Denize düşen her blok lazeri alçaltır.',
  },
  endless: {
    name: 'Sonsuz kule',
    desc: 'Ne kadar yükselebilirsin? Tırmandıkça hızlanır, her 5 metrede bir büyü kazanırsın.',
  },
  scales: {
    name: 'Kristal terazisi',
    desc: 'Sallanan terazide dengeyi koru ve dört aşama boyunca kristalleri topla.',
  },
};

export const MODE_CHOICES: Choice<GameMode>[] = (Object.keys(MODE_INFO) as GameMode[]).map((value) => ({
  value,
  label: MODE_INFO[value].name,
}));

export type PlayersPreset = '1p_3ai' | '1p_1ai' | '2p_local' | '2p_2ai' | '1p_solo';

export const PLAYER_CHOICES: Choice<PlayersPreset>[] = [
  { value: '1p_3ai', label: '3 yapay zekâ' },
  { value: '1p_1ai', label: '1 yapay zekâ' },
  { value: '1p_solo', label: 'Tek başına' },
  { value: '2p_local', label: '2 kişi, aynı klavye' },
  { value: '2p_2ai', label: '2 kişi + 2 yapay zekâ' },
];

export const DIFFICULTY_CHOICES: Choice<Difficulty>[] = [
  { value: 'easy', label: 'Kolay' },
  { value: 'normal', label: 'Orta' },
  { value: 'hard', label: 'Zor' },
];

export const TERRAIN_CHOICES: Choice<TerrainArchetype>[] = [
  { value: 'varied', label: 'Karışık' },
  { value: 'classic', label: 'Düz' },
  { value: 'race_anchors', label: 'Az çıkıntılı' },
  { value: 'battlements', label: 'Kale suru' },
  { value: 'steps', label: 'Basamaklı' },
  { value: 'cradle', label: 'Çukur' },
];

export const ON_OFF: Choice<boolean>[] = [
  { value: true, label: 'Açık' },
  { value: false, label: 'Kapalı' },
];

/** [action, player 1 (or solo), player 2 on the same keyboard, gamepad] */
export const CONTROLS: Array<[string, string, string, string]> = [
  ['Kaydır', 'A D  veya  ← →', '← →', 'Yön tuşları'],
  ['Döndür', 'W  veya  Boşluk', '↑', 'A'],
  ['Ters döndür', 'Q', '.', 'B'],
  ['Hızlı indir', 'S  veya  ↓', '↓', 'Aşağı'],
  ['Atıl (yöne çift dokun)', 'V', ',', 'L3 / R3'],
  ['Hassas kaydır', 'Shift + yön', 'Sağ Ctrl + yön', '–'],
  ['Cebe koy', 'C', 'L', 'Y'],
  ['Büyü yap', 'E', 'Enter', 'LB'],
  ['Lanet gönder', 'R  veya  F', 'Sağ Shift', 'RB'],
  ['Duraklat', 'Esc', 'Esc', '–'],
  ['Yeniden başlat', 'T', 'T', '–'],
];

export const SPELL_TEXT: Record<SpellId, string> = {
  ivy: 'Blokları birbirine bağlar.',
  spatula: 'Eğik duran son bloğu düzeltir.',
  petrify: 'Bloğu ağır ve kaymaz yapar.',
  platform: 'Adanın iki yanına geçici köprü açar.',
  vaporize: 'Lanetli ya da hatalı bloğu yok eder.',
  magnet: '10 saniye blokları merkeze çeker.',
  chrono: '9 saniye zamanı yavaşlatır.',
  mini: 'Sıradaki bloğu küçültür.',
  giant: 'Rakibin sıradaki bloğu devleşir.',
  ice: 'Rakibin 2 bloğu buz gibi kayar.',
  fog: 'Rakibin kulesini sis kaplar.',
  padlock: 'Rakip 2 bloğu döndüremez.',
  meteor: 'Rakibe hızlı, seken bir blok yollar.',
  vortex: 'Rakibin sağ ve sol tuşları yer değiştirir.',
  quake: 'Rakibin adasını sarsar.',
};
