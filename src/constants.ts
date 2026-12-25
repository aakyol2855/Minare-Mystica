import {
  DarkSpellId,
  LightSpellId,
  SpellDefinition,
  SpellId,
  TetrominoType,
  WizardCharacterId,
  WizardTheme,
} from './types';

export const PHYSICS = {
  GRAVITY_Y: -15.8,
  FIXED_DT: 1 / 120,
  VELOCITY_ITERS: 12,
  POSITION_ITERS: 10,
  /** Standard relaxed falling speed (m/s) when controlled */
  NORMAL_FALL_SPEED: 2.65,
  /** Soft-drop / fast-drop speed (m/s) when holding Down */
  FAST_FALL_SPEED: 13.8,
  /** Meteor cursed block minimum fall speed */
  METEOR_FALL_SPEED: 7.2,
  /** Max downward speed (m/s) while the controlled piece is already touching the tower */
  CONTACT_PRESS_SPEED: 1.2,
  /** Max downward speed (m/s) on the last few centimetres before the piece touches something */
  TOUCHDOWN_SPEED: 3.0,
  /** Settled bricks slower than this (m/s, rad/s) count as resting */
  REST_SPEED: 0.05,
  /** Online rivals are shown this many ms in the past to hide network jitter */
  REMOTE_DELAY_MS: 110,
  /** Horizontal snap step in meters (authentic Tricky Towers 0.5-block grid!) */
  SNAP_STEP: 0.5,
  /** Fine micro-nudge step when holding Shift */
  MICRO_STEP: 0.25,
  /** Max horizontal range from lane center (meters) */
  MAX_TARGET_X: 7.5,
  /** Abyss / water splash threshold Y (meters) */
  WATER_SURFACE_Y: -3.6,
  /** Standard starter base width (6.0 meters = 6 blocks wide) */
  DEFAULT_BASE_WIDTH: 6.0,
  DEFAULT_BASE_HEIGHT: 1.4,
  /** Race finish hold countdown in seconds */
  RACE_FINISH_HOLD_SECONDS: 3.0,
  /** Crystal Scales seesaw max tilt angle in radians (~23 degrees) */
  SCALES_MAX_ANGLE: 0.4,
  /** Puzzle mode: laser lowers by an EXACT 1.0m whole block whenever a brick falls into the sea */
  PUZZLE_LASER_DROP_STEP: 1.0,
  /** Puzzle mode: overlap meters above laser required to incinerate brick (flush 0.0m is 100% safe!) */
  PUZZLE_BURN_THRESHOLD: 0.34,
  /** Arcane Dash: max instant slide distance (meters) — stops early flush against any wall/tooth/brick */
  DASH_MAX_DISTANCE: 4.0,
  /** Arcane Dash cooldown (seconds) */
  DASH_COOLDOWN: 0.32,
};

export const TETROMINO_TYPES: TetrominoType[] = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

export const TETROMINO_CELLS: Record<TetrominoType, ReadonlyArray<readonly [number, number]>> = {
  I: [
    [-1.5, 0],
    [-0.5, 0],
    [0.5, 0],
    [1.5, 0],
  ],
  O: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [-0.5, 0.5],
    [0.5, 0.5],
  ],
  T: [
    [-1, 0],
    [0, 0],
    [1, 0],
    [0, 1],
  ],
  L: [
    [-1, 0],
    [0, 0],
    [1, 0],
    [1, 1],
  ],
  J: [
    [-1, 1],
    [-1, 0],
    [0, 0],
    [1, 0],
  ],
  S: [
    [-1, 0],
    [0, 0],
    [0, 1],
    [1, 1],
  ],
  Z: [
    [-1, 1],
    [0, 1],
    [0, 0],
    [1, 0],
  ],
};

export interface BlockPalette {
  base: string;
  light: string;
  dark: string;
  border: string;
  rune: string;
}

export const TETROMINO_PALETTES: Record<TetrominoType, BlockPalette> = {
  I: {
    base: '#22b8cf',
    light: '#74e8fa',
    dark: '#0f7285',
    border: '#083344',
    rune: '#c5f6fa',
  },
  O: {
    base: '#f59f00',
    light: '#ffe066',
    dark: '#b46900',
    border: '#4d2c00',
    rune: '#fff3bf',
  },
  T: {
    base: '#9c36b5',
    light: '#da77f2',
    dark: '#671b7d',
    border: '#320842',
    rune: '#f3d9fa',
  },
  S: {
    base: '#37b24d',
    light: '#8ce99a',
    dark: '#1e732d',
    border: '#0c3814',
    rune: '#d3f9d8',
  },
  Z: {
    base: '#e03131',
    light: '#ff8787',
    dark: '#9c1717',
    border: '#4a0606',
    rune: '#ffc9c9',
  },
  J: {
    base: '#3b5bdb',
    light: '#748ffc',
    dark: '#223894',
    border: '#0e194d',
    rune: '#dbe4ff',
  },
  L: {
    base: '#f76707',
    light: '#ffa94d',
    dark: '#b54500',
    border: '#4f1d00',
    rune: '#ffe8cc',
  },
};

export const LIGHT_SPELLS: LightSpellId[] = [
  'ivy',
  'spatula',
  'petrify',
  'platform',
  'vaporize',
  'magnet',
  'chrono',
  'mini',
];

export const DARK_SPELLS: DarkSpellId[] = [
  'giant',
  'ice',
  'fog',
  'padlock',
  'meteor',
  'vortex',
  'quake',
];

export const SPELL_DEFINITIONS: Record<SpellId, SpellDefinition> = {
  ivy: {
    id: 'ivy',
    category: 'light',
    name: 'Büyülü Sarmaşık',
    shortDesc: 'Blokları canlı sarmaşık dalları ve çiçeklerle birbirine kenetler!',
    color: '#4ade80',
    iconKey: 'spell_ivy',
  },
  spatula: {
    id: 'spatula',
    category: 'light',
    name: 'Altın Spatula',
    shortDesc: 'Dev büyülü spatula eğik duran son bloğu alttan kavrayıp dümdüz hizalar!',
    color: '#fbbf24',
    iconKey: 'spell_spatula',
  },
  petrify: {
    id: 'petrify',
    category: 'light',
    name: 'Taşlaştırma',
    shortDesc: 'Bloğu ağır, kaymaz antik granit kütlesine dönüştürür.',
    color: '#cbd5e1',
    iconKey: 'spell_petrify',
  },
  platform: {
    id: 'platform',
    category: 'light',
    name: 'Kristal Destek',
    shortDesc: 'Temel adanın iki yanına 2m genişliğinde kristal köprüler açar.',
    color: '#38bdf8',
    iconKey: 'spell_platform',
  },
  vaporize: {
    id: 'vaporize',
    category: 'light',
    name: 'Yıldırım Buharı',
    shortDesc: 'Asadan çakan yıldırımla lanetli veya hatalı bloğu parçalayıp yok eder!',
    color: '#fde047',
    iconKey: 'spell_vaporize',
  },
  magnet: {
    id: 'magnet',
    category: 'light',
    name: 'Manyetik Çekirdek',
    shortDesc: '10sn boyunca kayan/sallanan üst blokları kule omurgasına doğru çeker!',
    color: '#60a5fa',
    iconKey: 'spell_magnet',
  },
  chrono: {
    id: 'chrono',
    category: 'light',
    name: 'Zaman Bükümü',
    shortDesc: '9sn boyunca zamanı yavaşlatır, rüzgarı keser ve kule sallantısını dindirir!',
    color: '#2dd4bf',
    iconKey: 'spell_chrono',
  },
  mini: {
    id: 'mini',
    category: 'light',
    name: 'Mini Blok',
    shortDesc: 'Sonraki bloğu küçülterek dar çentiklere sığmasını sağlar.',
    color: '#a3e635',
    iconKey: 'spell_mini',
  },
  giant: {
    id: 'giant',
    category: 'dark',
    name: 'Dev Blok Laneti',
    shortDesc: 'Rakibin sıradaki bloğunu devasa ve ağır hale getirir!',
    color: '#c084fc',
    iconKey: 'spell_giant',
  },
  ice: {
    id: 'ice',
    category: 'dark',
    name: 'Buzul Laneti',
    shortDesc: 'Rakibin sıradaki 2 bloğunu aşırı kaygan buza çevirir!',
    color: '#7dd3fc',
    iconKey: 'spell_ice',
  },
  fog: {
    id: 'fog',
    category: 'dark',
    name: 'Karanlık Sis',
    shortDesc: 'Rakibin kulesini yoğun mor sis bulutuyla gizler!',
    color: '#a855f7',
    iconKey: 'spell_fog',
  },
  padlock: {
    id: 'padlock',
    category: 'dark',
    name: 'Döndürme Kilidi',
    shortDesc: 'Rakibin sıradaki 2 bloğunu zincirleyerek döndürmeyi kilitler!',
    color: '#f43f5e',
    iconKey: 'spell_padlock',
  },
  meteor: {
    id: 'meteor',
    category: 'dark',
    name: 'Kaos Meteoru',
    shortDesc: 'Rakibe hızlı düşen ve sekerek dengeyi bozan alevli blok yollar!',
    color: '#fb7185',
    iconKey: 'spell_meteor',
  },
  vortex: {
    id: 'vortex',
    category: 'dark',
    name: 'Ayna Girdabı',
    shortDesc: '7.5sn boyunca rakibin sağ/sol yön tuşlarını tersine çevirir!',
    color: '#e879f9',
    iconKey: 'spell_vortex',
  },
  quake: {
    id: 'quake',
    category: 'dark',
    name: 'Sismik Sarsıntı',
    shortDesc: 'Rakibin adasını sismik şok dalgasıyla sarsarak kötü dengelenmiş blokları kaydırır!',
    color: '#f97316',
    iconKey: 'spell_quake',
  },
};

export const WIZARD_THEMES: Record<WizardCharacterId, WizardTheme> = {
  azure: {
    id: 'azure',
    name: 'Alaz Mavi',
    title: 'Fırtına Büyücüsü',
    primary: '#38bdf8',
    secondary: '#0284c7',
    glow: 'rgba(56, 189, 248, 0.55)',
    hatColor: '#1d4ed8',
    robeColor: '#1e3a8a',
  },
  ember: {
    id: 'ember',
    name: 'Kızıl Kor',
    title: 'Ateş Alimi',
    primary: '#fb7185',
    secondary: '#e11d48',
    glow: 'rgba(251, 113, 133, 0.55)',
    hatColor: '#be123c',
    robeColor: '#881337',
  },
  emerald: {
    id: 'emerald',
    name: 'Zümrüt Dal',
    title: 'Doğa Druidi',
    primary: '#4ade80',
    secondary: '#16a34a',
    glow: 'rgba(74, 222, 128, 0.55)',
    hatColor: '#15803d',
    robeColor: '#14532d',
  },
  amethyst: {
    id: 'amethyst',
    name: 'Gölge Mor',
    title: 'Gece Kahini',
    primary: '#c084fc',
    secondary: '#9333ea',
    glow: 'rgba(192, 132, 252, 0.55)',
    hatColor: '#6b21a8',
    robeColor: '#4c1d95',
  },
};
