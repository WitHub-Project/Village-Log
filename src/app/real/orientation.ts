import { signal, type ReadonlySignal } from '@preact/signals';

/**
 * 方位での座席マップの回転（UX-03。設計 10.2-4、仕様 4.1）。
 * 端末が水平（前後・左右の傾きが15°以内）のときだけ、方位（alpha）の変化ぶん地図を回す。
 * 回し始めの向きを基準にし、端末を反時計回りに回したら地図を時計回りに回して部屋の向きに合わせる。
 */
export const FLAT_DEG = 15;

export interface OrientationSample {
  readonly alpha: number | null;
  readonly beta: number | null;
  readonly gamma: number | null;
}

const norm = (d: number) => ((d % 360) + 360) % 360;

/** 水平なら回転の角度（度。時計回りが正）、傾いているか方位がなければ null。 */
export function mapRotation(s: OrientationSample, baseAlpha: number): number | null {
  if (s.alpha === null || s.beta === null || s.gamma === null) return null;
  if (Math.abs(s.beta) > FLAT_DEG || Math.abs(s.gamma) > FLAT_DEG) return null;
  const r = norm(s.alpha - baseAlpha);
  return r > 180 ? r - 360 : r;
}

/** 画面の上での指の動き（dx, dy）を、回す前の地図の向きに戻す。 */
export function unrotate(dx: number, dy: number, rotationDeg: number): { dx: number; dy: number } {
  const t = (-rotationDeg * Math.PI) / 180;
  return { dx: dx * Math.cos(t) - dy * Math.sin(t), dy: dx * Math.sin(t) + dy * Math.cos(t) };
}

export type RotationState = 'off' | 'on' | 'denied' | 'unsupported';

export interface OrientationDeps {
  readonly win: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  /** iPhone・iPad の DeviceOrientationEvent.requestPermission（ほかは undefined）。 */
  readonly requestPermission?: () => Promise<'granted' | 'denied'>;
  readonly supported: boolean;
}

const defaultDeps = (): OrientationDeps => {
  const E = (typeof window !== 'undefined' ? window.DeviceOrientationEvent : undefined) as
    (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> }) | undefined;
  return {
    win: window,
    supported: E !== undefined,
    ...(E?.requestPermission ? { requestPermission: () => E.requestPermission!() } : {}),
  };
};

/** 方位を聞いて、地図の回転（度）を出す。指で操作している間（hold）は回転を止める。 */
export function orientationRotation(deps: OrientationDeps = defaultDeps()) {
  const rotation = signal(0);
  const state = signal<RotationState>(deps.supported ? 'off' : 'unsupported');
  let base: number | undefined;
  let held = false;
  const onEvent = (e: Event) => {
    const s = e as unknown as OrientationSample;
    if (held || state.peek() !== 'on' || s.alpha === null || s.alpha === undefined) return;
    base ??= s.alpha;
    const r = mapRotation(s, base);
    if (r !== null) rotation.value = r;
  };
  const stopListening = () => deps.win.removeEventListener('deviceorientation', onEvent);
  return {
    rotation: rotation as ReadonlySignal<number>,
    state: state as ReadonlySignal<RotationState>,
    /** 回し始める（iPhone は初めに許可を求める。ボタンの操作の中で呼ぶ）。 */
    async enable(): Promise<RotationState> {
      if (!deps.supported) return state.value;
      if (deps.requestPermission) {
        const p = await deps.requestPermission().catch(() => 'denied' as const);
        if (p !== 'granted') {
          state.value = 'denied';
          return state.value;
        }
      }
      base = undefined;
      state.value = 'on';
      deps.win.addEventListener('deviceorientation', onEvent);
      return state.value;
    },
    disable() {
      if (state.value === 'on') state.value = 'off';
      stopListening();
      rotation.value = 0;
    },
    hold(on: boolean) {
      held = on;
    },
    dispose: stopListening,
  };
}
