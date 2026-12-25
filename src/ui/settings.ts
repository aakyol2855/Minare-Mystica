import { Difficulty, GameMode, TerrainArchetype, WizardCharacterId } from '../types';
import { WIZARD_THEMES } from '../constants';
import { DIFFICULTY_CHOICES, MODE_INFO, PLAYER_CHOICES, PlayersPreset, TERRAIN_CHOICES } from './content';

const KEY = 'arcane_towers_setup';

/** The player's last choices, remembered between sessions. */
export class Settings {
  name = '';
  wizard: WizardCharacterId = 'azure';
  mode: GameMode = 'race';
  players: PlayersPreset = '1p_3ai';
  terrain: TerrainArchetype = 'varied';
  difficulty: Difficulty = 'normal';
  wind = true;
  fillAi = false;
  /** Chosen island, or -1 to continue with the newest one */
  puzzle = -1;
  roomTitle = '';

  constructor() {
    let saved: Partial<Settings> = {};
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    } catch {
      return;
    }
    const has = <T>(list: Array<{ value: T }>, v: unknown) => list.some((c) => c.value === v);
    if (typeof saved.name === 'string') this.name = saved.name.slice(0, 18);
    if (saved.wizard && saved.wizard in WIZARD_THEMES) this.wizard = saved.wizard;
    if (saved.mode && saved.mode in MODE_INFO) this.mode = saved.mode;
    if (has(PLAYER_CHOICES, saved.players)) this.players = saved.players!;
    if (has(TERRAIN_CHOICES, saved.terrain)) this.terrain = saved.terrain!;
    if (has(DIFFICULTY_CHOICES, saved.difficulty)) this.difficulty = saved.difficulty!;
    if (typeof saved.wind === 'boolean') this.wind = saved.wind;
    if (typeof saved.fillAi === 'boolean') this.fillAi = saved.fillAi;
    if (typeof saved.roomTitle === 'string') this.roomTitle = saved.roomTitle.slice(0, 32);
  }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this));
    } catch {
      // Private browsing: choices just last for this session
    }
  }
}
