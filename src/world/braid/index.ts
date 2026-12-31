import {
  BufferAttribute,
  DoubleSide,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  ShaderMaterial,
  Sphere,
  Vector2,
  Vector3,
  type IUniform,
} from 'three';
import { bus } from '../../core/bus';
import type { Frame, Layer, Tier, WorldContext } from '../types';
import { createFibres } from './fibres';
import { CORE_ROW, MERGE_Y, PROFILE_BOTTOM, PROFILE_TOP, STRANDS, TRUNK, bakeProfile, reachAt } from './profile';
import { createTints } from './tints';
import { filamentFragment, filamentVertex, tubeFragment, tubeVertex } from './shaders';

const SEGMENT = 2;
const SEGMENTS = Math.ceil((PROFILE_TOP - PROFILE_BOTTOM) / SEGMENT);
/** Beyond this distance a segment uses the coarse mesh. */
const NEAR = 13;

interface Detail {
  tube: readonly [around: number, along: number];
  tubeFar: readonly [around: number, along: number];
  filament: number;
  filamentFar: number;
  filaments: number;
  fibres: number;
  fibreSteps: number;
}

const DETAIL: Record<Tier, Detail> = {
  low: { tube: [22, 10], tubeFar: [12, 6], filament: 16, filamentFar: 8, filaments: 5, fibres: 1100, fibreSteps: 12 },
  mid: { tube: [28, 12], tubeFar: [14, 6], filament: 22, filamentFar: 10, filaments: 6, fibres: 1700, fibreSteps: 14 },
  high: { tube: [36, 16], tubeFar: [18, 8], filament: 30, filamentFar: 14, filaments: 8, fibres: 6000, fibreSteps: 24 },
};

/** Unit grid: x runs around the tube, y along it. The vertex shader places it. */
function grid(around: number, along: number): { position: BufferAttribute; index: BufferAttribute } {
  const position = new Float32Array((around + 1) * (along + 1) * 3);
  const index = new Uint16Array(around * along * 6);
  let p = 0;
  for (let j = 0; j <= along; j++) {
    for (let i = 0; i <= around; i++) {
      position[p++] = i / around;
      position[p++] = j / along;
      position[p++] = 0;
    }
  }
  let q = 0;
  for (let j = 0; j < along; j++) {
    for (let i = 0; i < around; i++) {
      const a = j * (around + 1) + i;
      const c = a + around + 1;
      index[q++] = a;
      index[q++] = c;
      index[q++] = a + 1;
      index[q++] = a + 1;
      index[q++] = c;
      index[q++] = c + 1;
    }
  }
  return { position: new BufferAttribute(position, 3), index: new BufferAttribute(index, 1) };
}

/** Instanced run of tube segments whose instance list is rewritten as the camera travels. */
class Segments {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly attribute: InstancedBufferAttribute;
  private readonly size: number;
  private count = 0;

  constructor(shape: readonly [number, number], material: ShaderMaterial, capacity: number, size: number) {
    const g = new InstancedBufferGeometry();
    const { position, index } = grid(shape[0], shape[1]);
    this.size = size;
    this.attribute = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
    this.attribute.setUsage(DynamicDrawUsage);
    g.setIndex(index);
    g.setAttribute('position', position);
    g.setAttribute('aInstance', this.attribute);
    g.instanceCount = 0;
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }

  begin(): void {
    this.count = 0;
  }

  push(strand: number, y: number, filament: number): void {
    const o = this.count++ * this.size;
    const a = this.attribute.array;
    a[o] = strand;
    a[o + 1] = y;
    a[o + 2] = SEGMENT;
    if (this.size === 4) a[o + 3] = filament;
  }

  commit(): void {
    this.attribute.clearUpdateRanges();
    this.attribute.addUpdateRange(0, this.count * this.size);
    this.attribute.needsUpdate = this.count > 0;
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
  }
}

function present(strand: number, top: number): boolean {
  const bottom = top - SEGMENT;
  if (strand === CORE_ROW) return top > -20.1 || (bottom < -28.5 && top > -53);
  if (strand === TRUNK) return top > -69;
  return top > MERGE_Y[strand] - 1.2;
}

const approach = (from: number, to: number, rate: number, dt: number): number => from + (to - from) * (1 - Math.exp(-rate * dt));

export function createBraid(ctx: WorldContext): Layer {
  const detail = DETAIL[ctx.tier];
  const group = new Group();
  group.name = 'braid';

  const profile = bakeProfile();
  const focus = new Float32Array(STRANDS);
  const tints = createTints();
  const side = new Vector2(1, 0);
  const merge = new Vector3(MERGE_Y[0], 0, 0);
  const ripple = new Vector2(0, 0);

  const local = {
    uProfile: { value: profile } as IUniform,
    uSide: { value: side } as IUniform<Vector2>,
    uFanGap: { value: 1.32 } as IUniform<number>,
    uFocus: { value: focus } as IUniform<Float32Array>,
    uTint: { value: tints.value } as IUniform,
    uFocusAny: { value: 0 } as IUniform<number>,
    uFocusRun: { value: 0 } as IUniform<number>,
    uMerge: { value: merge } as IUniform<Vector3>,
    uRipple: { value: ripple } as IUniform<Vector2>,
  };
  const uniforms: Record<string, IUniform> = { ...ctx.uniforms, ...local };

  const tubeMaterial = new ShaderMaterial({ uniforms, vertexShader: tubeVertex, fragmentShader: tubeFragment, transparent: true });
  const filamentMaterial = new ShaderMaterial({ uniforms, vertexShader: filamentVertex, fragmentShader: filamentFragment, transparent: true, depthWrite: false, side: DoubleSide });

  const tubeCap = SEGMENTS * (STRANDS + 1);
  const filamentCap = SEGMENTS * STRANDS * detail.filaments;
  const tubes = new Segments(detail.tube, tubeMaterial, tubeCap, 3);
  const tubesFar = new Segments(detail.tubeFar, tubeMaterial, tubeCap, 3);
  const filaments = new Segments([1, detail.filament], filamentMaterial, filamentCap, 4);
  const filamentsFar = new Segments([1, detail.filamentFar], filamentMaterial, filamentCap, 4);
  const runs = [tubes, tubesFar, filaments, filamentsFar];
  const fibres = createFibres(uniforms, detail.fibres, detail.fibreSteps);
  // Glass blends over the backdrop but still writes depth; tubes go first so they hide what is behind them.
  runs.forEach((r, i) => {
    r.mesh.renderOrder = i;
    group.add(r.mesh);
  });
  group.add(fibres.mesh);

  const frustum = new Frustum();
  const viewProjection = new Matrix4();
  const ball = new Sphere();
  const eye = new Vector3();
  const right = new Vector3();
  let listed = -1;
  let focused: number | null = null;

  const stops = [
    bus.on('strand:focus', ({ index }) => {
      focused = index !== null && index >= 0 && index < STRANDS ? index : null;
      if (focused !== null) local.uFocusRun.value = 0;
    }),
    bus.on('experience:focus', ({ index }) => {
      if (index === null || ctx.reducedMotion) return;
      const order = [0, 3, 1, 4];
      merge.set(MERGE_Y[order[index % order.length]], 0, 1);
    }),
    bus.on('contact:pulse', () => {
      if (!ctx.reducedMotion) ripple.set(0, 1);
    }),
  ];

  /** Lists the segments in view, nearest first so the depth buffer rejects what lies behind. */
  function list(): void {
    ctx.camera.updateMatrixWorld();
    viewProjection.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection);
    eye.setFromMatrixPosition(ctx.camera.matrixWorld);
    const here = Math.min(SEGMENTS - 1, Math.max(0, Math.floor((PROFILE_TOP - eye.y) / SEGMENT)));
    let up = -1;
    let down = -1;
    for (let k = 0; k < SEGMENTS; k++) {
      const mid = PROFILE_TOP - (k + 0.5) * SEGMENT;
      ball.center.set(0, mid, 0);
      ball.radius = Math.hypot(reachAt(mid), SEGMENT);
      if (!frustum.intersectsSphere(ball)) continue;
      if (up < 0) up = k;
      down = k;
    }
    const flat = Math.hypot(eye.x, eye.z);
    const key = ((here * 64 + up + 1) * 64 + down + 1) * 64 + Math.min(63, Math.round(flat));
    if (key === listed) return;
    listed = key;
    for (const r of runs) r.begin();
    if (up >= 0) {
      for (let step = 0; step < SEGMENTS; step++) {
        for (let sign = step === 0 ? 1 : -1; sign <= 1; sign += 2) {
          const k = here + step * sign;
          if (k < up || k > down) continue;
          const top = PROFILE_TOP - k * SEGMENT;
          const near = Math.hypot(flat, eye.y - top) < NEAR;
          for (let n = 0; n <= STRANDS; n++) {
            // The trunk goes first, so what dissolves into it blends over it.
            const s = n === 0 ? TRUNK : n <= TRUNK ? n - 1 : n;
            if (!present(s, top)) continue;
            (near ? tubes : tubesFar).push(s, top, 0);
            if (s === CORE_ROW || top < -64.5) continue;
            for (let k = 0; k < detail.filaments; k++) (near ? filaments : filamentsFar).push(s, top, k);
          }
        }
      }
    }
    for (const r of runs) r.commit();
  }

  return {
    object: group,
    pass: 'scene',
    update(frame: Frame): void {
      const dt = Math.min(frame.dt, 0.1);
      const still = ctx.reducedMotion;
      let any = 0;
      for (let i = 0; i < STRANDS; i++) {
        const goal = focused === i ? 1 : 0;
        focus[i] = still ? goal : approach(focus[i], goal, 7, dt);
        any = Math.max(any, focus[i]);
      }
      local.uFocusAny.value = any;
      local.uFocusRun.value += dt * 0.7;
      if (merge.z > 0) {
        merge.y += dt;
        if (merge.y > 5) merge.z = 0;
      }
      if (ripple.y > 0) {
        ripple.x += dt;
        if (ripple.x > 3) ripple.y = 0;
      }
      tints.update(frame.depth);
      list();
      right.setFromMatrixColumn(ctx.camera.matrixWorld, 0);
      const len = Math.hypot(right.x, right.z);
      if (len > 0.001) side.set(right.x / len, right.z / len);
      // Portrait screens hold the five open strands closer together.
      local.uFanGap.value = 0.98 + 0.34 * Math.min(1, Math.max(0, (frame.aspect - 0.6) / 0.8));
      fibres.mesh.visible = eye.y < -52;
      if (fibres.mesh.visible) fibres.sort(eye.x, eye.z);
    },
    dispose(): void {
      stops.forEach((stop) => stop());
      runs.forEach((r) => r.mesh.geometry.dispose());
      fibres.mesh.geometry.dispose();
      fibres.mesh.material.dispose();
      tubeMaterial.dispose();
      filamentMaterial.dispose();
      profile.dispose();
      group.clear();
    },
  };
}
