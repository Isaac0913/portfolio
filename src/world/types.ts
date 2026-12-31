import type { Camera, Color, IUniform, Object3D, Texture, Vector2, Vector4, WebGLRenderer } from 'three';

/** World units per depth step: world y = -DEPTH_STEP * depth. */
export const DEPTH_STEP = 12;
export const BRAID_TOP = 16;
export const BRAID_BOTTOM = -72;
export const PROJECT_DEPTH_START = 3;
export const PROJECT_DEPTH_END = 4;

export type WorldName = 'surface' | 'close' | 'dusk' | 'deep' | 'ember' | 'daylight';

export interface WorldPalette {
  name: WorldName;
  /** Depth at which this palette is fully in force. */
  depth: number;
  ground: string;
  haze: string;
  light: string;
  accent: string;
}

export const PALETTES: readonly WorldPalette[] = [
  { name: 'surface', depth: 0, ground: '#021416', haze: '#0c5552', light: '#c9f7ea', accent: '#ff6b4a' },
  { name: 'close', depth: 1, ground: '#03201d', haze: '#16806f', light: '#d7fff2', accent: '#ff8a5c' },
  { name: 'dusk', depth: 2, ground: '#2a0a10', haze: '#961f2b', light: '#ffb27a', accent: '#ff6b4a' },
  { name: 'deep', depth: 3, ground: '#030c1c', haze: '#0b3a68', light: '#a8dcff', accent: '#4fd6c4' },
  { name: 'deep', depth: 4, ground: '#030c1c', haze: '#0b3a68', light: '#a8dcff', accent: '#4fd6c4' },
  { name: 'ember', depth: 5, ground: '#2a0f01', haze: '#c97c08', light: '#ffe8ae', accent: '#ffb52e' },
  { name: 'daylight', depth: 6, ground: '#dcefe8', haze: '#ffffff', light: '#ffffff', accent: '#e8472a' },
];

/** One signature colour per project slab, in order (wraps). */
export const SLAB_COLORS: readonly string[] = ['#ff6b4a', '#2fc9b4', '#ffb52e', '#3a8fe0', '#9fdc5c', '#ff9466'];

/** Shared uniforms: assign these objects by reference into materials. Engine writes them every frame. */
export interface WorldUniforms {
  uTime: IUniform<number>;
  uDepth: IUniform<number>;
  /** Smoothed scroll velocity, about -1..1. */
  uVelocity: IUniform<number>;
  /** Pointer in NDC, smoothed. */
  uPointer: IUniform<Vector2>;
  /** 0 before the intro, eases to 1 after `hero:ignite`. */
  uIntro: IUniform<number>;
  /** Current blended palette, linear. */
  uGround: IUniform<Color>;
  uHaze: IUniform<Color>;
  uLight: IUniform<Color>;
  uAccent: IUniform<Color>;
  /** 0 in dark worlds, 1 in daylight. Additive layers must switch to darkening/alpha as this rises. */
  uDay: IUniform<number>;
  /** Drawing buffer size in pixels of the scene target. */
  uResolution: IUniform<Vector2>;
  /** Screen region holding text: x,y centre and z,w half size in 0..1 screen uv. Layers thin out here. */
  uCalm: IUniform<Vector4>;
  uCalmStrength: IUniform<number>;
  /** Scene without glass, sharp and blurred. Only valid for layers with pass 'glass'. */
  uScene: IUniform<Texture | null>;
  uSceneBlur: IUniform<Texture | null>;
}

export type Tier = 'low' | 'mid' | 'high';

export interface WorldContext {
  renderer: WebGLRenderer;
  camera: Camera;
  uniforms: WorldUniforms;
  /** low: phones; mid: integrated GPUs; high: discrete. */
  tier: Tier;
  reducedMotion: boolean;
}

export interface Frame {
  dt: number;
  time: number;
  depth: number;
  velocity: number;
  /** width / height */
  aspect: number;
}

export interface Layer {
  object: Object3D;
  /** 'scene' renders into the HDR scene target; 'glass' renders after it and may sample uScene. */
  pass: 'scene' | 'glass';
  update(frame: Frame): void;
  resize?(width: number, height: number, dpr: number): void;
  /** Compile programs the layer draws on its own, without blocking. */
  warm?(depth: number): Promise<unknown>;
  dispose(): void;
}

export interface WorldHandle {
  /** Resolves once the first frame can be drawn without a stall. */
  readonly ready: Promise<void>;
  dispose(): void;
}
