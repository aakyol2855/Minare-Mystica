import { LaneWorld } from '../physics/LaneWorld';

interface RepeatKeyState {
  held: boolean;
  dasTimer: number;
  arrTimer: number;
}

interface GamepadPrevState {
  left: boolean;
  right: boolean;
  rotCW: boolean;
  rotCCW: boolean;
  hold: boolean;
  light: boolean;
  dark: boolean;
  dashL: boolean;
  dashR: boolean;
  lastLeftAt: number;
  lastRightAt: number;
}

const DAS_SECONDS = 0.15;
const ARR_SECONDS = 0.044;
/** Max gap between two taps of the same direction to trigger an Arcane Dash (ms) */
const DOUBLE_TAP_MS = 185;

export class InputManager {
  private keysDown = new Set<string>();
  private repeatStates = new Map<string, RepeatKeyState>();
  private gamepadPrev = new Map<number, GamepadPrevState>();
  private isCapturing: () => boolean;
  private onPauseToggle?: () => void;
  private onQuickRestart?: () => void;
  private onPerfToggle?: () => void;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundBlur: () => void;

  constructor(callbacks?: {
    /** False while a menu is open, so Tab/Enter/arrows keep working on buttons */
    isCapturing?: () => boolean;
    onPauseToggle?: () => void;
    onQuickRestart?: () => void;
    onPerfToggle?: () => void;
  }) {
    this.isCapturing = callbacks?.isCapturing ?? (() => true);
    this.onPauseToggle = callbacks?.onPauseToggle;
    this.onQuickRestart = callbacks?.onQuickRestart;
    this.onPerfToggle = callbacks?.onPerfToggle;

    this.boundKeyDown = (e) => this.handleKeyDown(e);
    this.boundKeyUp = (e) => this.handleKeyUp(e);
    this.boundBlur = () => {
      this.keysDown.clear();
      this.repeatStates.clear();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.boundKeyDown);
      window.addEventListener('keyup', this.boundKeyUp);
      window.addEventListener('blur', this.boundBlur);
    }
  }

  destroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.boundKeyDown);
      window.removeEventListener('keyup', this.boundKeyUp);
      window.removeEventListener('blur', this.boundBlur);
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    const gameKeys = [
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'Space',
      'Enter',
      'Tab',
      'F3',
      'Numpad5',
    ];
    if (gameKeys.includes(e.code) && this.isCapturing()) {
      e.preventDefault();
    }

    if (e.repeat) return;

    if (e.code === 'Escape' || e.code === 'KeyP') {
      this.onPauseToggle?.();
      return;
    }
    if (e.code === 'KeyT' || e.code === 'Backspace') {
      this.onQuickRestart?.();
      return;
    }
    if (e.code === 'F3') {
      this.onPerfToggle?.();
      return;
    }

    if (!this.isCapturing()) return;
    this.keysDown.add(e.code);
    this.triggerOneShotAction(e.code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
    this.repeatStates.delete(e.code);
  }

  private pendingOneShots: Array<{ code: string; t: number }> = [];
  /** Last keydown timestamp per lane+direction, used for double-tap dash detection */
  private lastDirTap = new Map<string, number>();
  /** Last horizontal direction pressed per lane (for the dedicated dash key) */
  private lastDir = new Map<number, -1 | 1>();

  private triggerOneShotAction(code: string): void {
    this.pendingOneShots.push({ code, t: performance.now() });
    this.repeatStates.set(code, {
      held: true,
      dasTimer: DAS_SECONDS,
      arrTimer: ARR_SECONDS,
    });
  }

  update(
    dt: number,
    lanes: LaneWorld[],
    castDarkCallback: (casterLane: LaneWorld) => void
  ): void {
    const humanLanes = lanes.filter((l) => l.player.isHuman && !l.player.isRemote);
    if (humanLanes.length === 0) {
      this.pendingOneShots.length = 0;
      return;
    }

    while (this.pendingOneShots.length > 0) {
      const { code, t } = this.pendingOneShots.shift()!;
      for (const lane of humanLanes) {
        this.applyOneShotToLane(code, t, lane, castDarkCallback);
      }
    }

    for (const lane of humanLanes) {
      const scheme = lane.player.controlScheme;
      const micro = this.isMicroHeld(scheme);

      const leftCodes = this.getLeftCodes(scheme);
      const rightCodes = this.getRightCodes(scheme);
      const downCodes = this.getDownCodes(scheme);

      for (const code of leftCodes) {
        if (this.stepRepeat(code, dt)) {
          lane.moveHorizontal(-1, micro);
        }
      }
      for (const code of rightCodes) {
        if (this.stepRepeat(code, dt)) {
          lane.moveHorizontal(1, micro);
        }
      }

      const fastDropHeld = downCodes.some((c) => this.keysDown.has(c));
      lane.setFastDrop(fastDropHeld);
    }

    this.pollGamepads(dt, humanLanes, castDarkCallback);
  }

  /** Drop taps made while the lanes are frozen (match countdown). */
  discardPending(): void {
    this.pendingOneShots.length = 0;
  }

  private stepRepeat(code: string, dt: number): boolean {
    if (!this.keysDown.has(code)) return false;
    const st = this.repeatStates.get(code);
    if (!st) return false;
    if (st.dasTimer > 0) {
      st.dasTimer -= dt;
      return false;
    }
    st.arrTimer -= dt;
    if (st.arrTimer <= 0) {
      st.arrTimer += ARR_SECONDS;
      return true;
    }
    return false;
  }

  /** Returns true if this tap completes a double-tap in the same direction (=> dash). */
  private registerDirTap(laneId: number, dir: -1 | 1, t: number): boolean {
    const key = `${laneId}:${dir}`;
    const prev = this.lastDirTap.get(key) ?? -1e9;
    this.lastDir.set(laneId, dir);
    if (t - prev <= DOUBLE_TAP_MS) {
      this.lastDirTap.set(key, -1e9); // consume so a triple-tap doesn't double-dash
      return true;
    }
    this.lastDirTap.set(key, t);
    return false;
  }

  private applyOneShotToLane(
    code: string,
    t: number,
    lane: LaneWorld,
    castDarkCallback: (casterLane: LaneWorld) => void
  ): void {
    const scheme = lane.player.controlScheme;
    const micro = this.isMicroHeld(scheme);

    if (this.getLeftCodes(scheme).includes(code)) {
      if (this.registerDirTap(lane.id, -1, t) && lane.dash(-1)) return;
      lane.moveHorizontal(-1, micro);
    } else if (this.getRightCodes(scheme).includes(code)) {
      if (this.registerDirTap(lane.id, 1, t) && lane.dash(1)) return;
      lane.moveHorizontal(1, micro);
    } else if (this.getDashCodes(scheme).includes(code)) {
      // Dedicated dash key: dash toward the currently held / last pressed direction
      const heldL = this.getLeftCodes(scheme).some((c) => this.keysDown.has(c));
      const heldR = this.getRightCodes(scheme).some((c) => this.keysDown.has(c));
      const dir: -1 | 1 = heldL && !heldR ? -1 : heldR && !heldL ? 1 : this.lastDir.get(lane.id) ?? 1;
      lane.dash(dir);
    } else if (this.getRotateCWCodes(scheme).includes(code)) {
      lane.rotate(-1);
    } else if (this.getRotateCCWCodes(scheme).includes(code)) {
      lane.rotate(1);
    } else if (this.getHoldCodes(scheme).includes(code)) {
      lane.holdActivePiece();
    } else if (this.getLightSpellCodes(scheme).includes(code)) {
      lane.castLightSpell();
    } else if (this.getDarkSpellCodes(scheme).includes(code)) {
      castDarkCallback(lane);
    }
  }

  private isMicroHeld(scheme: string): boolean {
    if (scheme === 'p2_arrows') {
      return this.keysDown.has('ControlRight');
    }
    if (scheme === 'p1_wasd') {
      return this.keysDown.has('ShiftLeft');
    }
    return this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight');
  }

  private getLeftCodes(scheme: string): string[] {
    if (scheme === 'p1_wasd') return ['KeyA'];
    if (scheme === 'p2_arrows') return ['ArrowLeft'];
    return ['KeyA', 'ArrowLeft'];
  }

  private getRightCodes(scheme: string): string[] {
    if (scheme === 'p1_wasd') return ['KeyD'];
    if (scheme === 'p2_arrows') return ['ArrowRight'];
    return ['KeyD', 'ArrowRight'];
  }

  private getDownCodes(scheme: string): string[] {
    if (scheme === 'p1_wasd') return ['KeyS'];
    if (scheme === 'p2_arrows') return ['ArrowDown'];
    return ['KeyS', 'ArrowDown'];
  }

  private getRotateCWCodes(scheme: string): string[] {
    if (scheme === 'p1_wasd') return ['KeyW', 'Space'];
    if (scheme === 'p2_arrows') return ['ArrowUp', 'Numpad0'];
    return ['KeyW', 'ArrowUp', 'Space'];
  }

  private getRotateCCWCodes(scheme: string): string[] {
    if (scheme === 'p1_wasd') return ['KeyQ', 'KeyZ'];
    if (scheme === 'p2_arrows') return ['Period', 'Slash', 'NumpadDecimal'];
    return ['KeyQ', 'KeyZ'];
  }

  private getHoldCodes(scheme: string): string[] {
    if (scheme === 'p1_wasd') return ['KeyC', 'Tab'];
    if (scheme === 'p2_arrows') return ['KeyL', 'Numpad3'];
    return ['KeyC', 'Tab'];
  }

  private getLightSpellCodes(scheme: string): string[] {
    if (scheme === 'p1_wasd') return ['KeyE', 'Digit1'];
    if (scheme === 'p2_arrows') return ['Enter', 'Numpad1', 'KeyM'];
    return ['KeyE', 'Digit1'];
  }

  private getDashCodes(scheme: string): string[] {
    if (scheme === 'p1_wasd') return ['KeyV'];
    if (scheme === 'p2_arrows') return ['Numpad5', 'Comma'];
    return ['KeyV'];
  }

  private getDarkSpellCodes(scheme: string): string[] {
    if (scheme === 'p1_wasd') return ['KeyF', 'KeyR', 'Digit2'];
    if (scheme === 'p2_arrows') return ['ShiftRight', 'Numpad2', 'KeyK'];
    return ['KeyR', 'KeyF', 'Digit2'];
  }

  private pollGamepads(
    _dt: number,
    humanLanes: LaneWorld[],
    castDarkCallback: (casterLane: LaneWorld) => void
  ): void {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    if (!pads) return;

    let padSlot = 0;
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      const lane = humanLanes[padSlot];
      if (!lane) break;
      padSlot++;

      const prev = this.gamepadPrev.get(gp.index) ?? {
        left: false,
        right: false,
        rotCW: false,
        rotCCW: false,
        hold: false,
        light: false,
        dark: false,
        dashL: false,
        dashR: false,
        lastLeftAt: -1e9,
        lastRightAt: -1e9,
      };

      const axisX = gp.axes[0] ?? 0;
      const axisY = gp.axes[1] ?? 0;
      const left = Boolean(gp.buttons[14]?.pressed) || axisX < -0.55;
      const right = Boolean(gp.buttons[15]?.pressed) || axisX > 0.55;
      const down = Boolean(gp.buttons[13]?.pressed) || axisY > 0.55;
      const rotCW = Boolean(gp.buttons[0]?.pressed) || Boolean(gp.buttons[12]?.pressed);
      const rotCCW = Boolean(gp.buttons[1]?.pressed) || Boolean(gp.buttons[2]?.pressed);
      const hold = Boolean(gp.buttons[3]?.pressed);
      const light = Boolean(gp.buttons[4]?.pressed) || Boolean(gp.buttons[6]?.pressed);
      const dark = Boolean(gp.buttons[5]?.pressed) || Boolean(gp.buttons[7]?.pressed);

      // L3 / R3 stick-clicks = instant dash; double-tapping the D-pad also dashes
      const dashL = Boolean(gp.buttons[10]?.pressed);
      const dashR = Boolean(gp.buttons[11]?.pressed);
      const nowMs = performance.now();
      let lastLeftAt = prev.lastLeftAt;
      let lastRightAt = prev.lastRightAt;
      if (dashL && !prev.dashL) lane.dash(-1);
      if (dashR && !prev.dashR) lane.dash(1);
      if (left && !prev.left) {
        if (nowMs - lastLeftAt <= DOUBLE_TAP_MS && lane.dash(-1)) lastLeftAt = -1e9;
        else {
          lane.moveHorizontal(-1, false);
          lastLeftAt = nowMs;
        }
      }
      if (right && !prev.right) {
        if (nowMs - lastRightAt <= DOUBLE_TAP_MS && lane.dash(1)) lastRightAt = -1e9;
        else {
          lane.moveHorizontal(1, false);
          lastRightAt = nowMs;
        }
      }
      if (rotCW && !prev.rotCW) lane.rotate(-1);
      if (rotCCW && !prev.rotCCW) lane.rotate(1);
      if (hold && !prev.hold) lane.holdActivePiece();
      if (light && !prev.light) lane.castLightSpell();
      if (dark && !prev.dark) castDarkCallback(lane);
      if (down) lane.setFastDrop(true);

      this.gamepadPrev.set(gp.index, {
        left,
        right,
        rotCW,
        rotCCW,
        hold,
        light,
        dark,
        dashL,
        dashR,
        lastLeftAt,
        lastRightAt,
      });
    }
  }
}
