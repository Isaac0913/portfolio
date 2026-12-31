import {
  Color,
  Group,
  LinearMipmapLinearFilter,
  Matrix3,
  Matrix4,
  Mesh,
  NoBlending,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { bus } from '../../core/bus';
import { projects } from '../../data/projects';
import { cameraAt, cameraFovAt, portraitAmount } from '../engine/camera';
import {
  PROJECT_DEPTH_END,
  PROJECT_DEPTH_START,
  SLAB_COLORS,
  type Frame,
  type Layer,
  type WorldContext,
} from '../types';
import { coversReady, drawCover } from './cover';
import { fragmentShader, vertexShader } from './shader';
import { createSlabGeometry } from './geometry';
import { HALF_H, HALF_T, HALF_W, outlineDistance } from './shape';

const DRAW_FROM = 2.3;
const DRAW_TO = 4.8;
/** Neighbours further round the braid than this are out of frame. */
const REACH = 1.9;
/** Turn around the braid between one slab and the next. */
const HELIX_TURN = 0.95;
/** A passed slab hurries round to the far side and up, clear of the heading and the navigation. */
const HELIX_TURN_PAST = 1.5;
const LIFT_PAST = 1.6;
/** Distance of the front slab from the braid axis. */
const ORBIT_RADIUS = 2.6;
const COVER_SIZE = { low: 768, mid: 1024, high: 1280 } as const;
const INTERACTIVE = 'a, button, input, textarea, select, label, summary, [role="button"], [contenteditable]';

const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const damp = (from: number, to: number, rate: number, dt: number): number => from + (to - from) * (1 - Math.exp(-rate * dt));

/** Damped spring, stepped finely enough to stay stable on slow frames. */
class Spring {
  velocity = 0;
  constructor(
    public value: number,
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}
  step(target: number, dt: number): void {
    const steps = Math.max(1, Math.ceil(dt / 0.012));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.velocity += ((target - this.value) * this.stiffness - this.velocity * this.damping) * h;
      this.value += this.velocity * h;
    }
  }
  snap(target: number): void {
    this.value = target;
    this.velocity = 0;
  }
}

interface Slab {
  index: number;
  mesh: Mesh<ReturnType<typeof createSlabGeometry>, ShaderMaterial>;
  texture: Texture;
  painted: boolean;
  /** Steps away from the front: negative is still below, positive has passed above. */
  offset: Spring;
  arrive: Spring;
  tiltX: Spring;
  tiltY: Spring;
  hover: number;
  flash: number;
  rippleAge: number;
  ripple: number;
  inverse: Matrix4;
}

export function createSlabs(ctx: WorldContext): Layer {
  const { renderer, camera, uniforms, tier } = ctx;
  const group = new Group();
  group.name = 'slabs';
  const geometry = createSlabGeometry(tier === 'low' ? 8 : 12, tier === 'low' ? 4 : 6);
  const last = Math.max(1, projects.length - 1);

  const slabs = projects.map((_, index): Slab => {
    const texture = new Texture();
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.anisotropy = Math.min(tier === 'low' ? 2 : 4, renderer.capabilities.getMaxAnisotropy());
    const material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      blending: NoBlending,
      uniforms: {
        uScene: uniforms.uScene,
        uSceneBlur: uniforms.uSceneBlur,
        uResolution: uniforms.uResolution,
        uTime: uniforms.uTime,
        uPointer: uniforms.uPointer,
        uLight: uniforms.uLight,
        uHaze: uniforms.uHaze,
        uCover: { value: texture },
        uCoverOn: { value: 0 },
        uTint: { value: new Color(SLAB_COLORS[index % SLAB_COLORS.length]) },
        uCamera: { value: new Vector3() },
        uToView: { value: new Matrix3() },
        uSplit: { value: new Vector2() },
        uLiquid: { value: 0 },
        uFront: { value: 0 },
        uHover: { value: 0 },
        uReveal: { value: 0 },
        uRipple: { value: new Vector4() },
      },
    });
    const mesh = new Mesh(geometry, material);
    mesh.visible = false;
    mesh.rotation.order = 'YXZ';
    group.add(mesh);
    return {
      index,
      mesh,
      texture,
      painted: false,
      offset: new Spring(-index, 85, 12),
      arrive: new Spring(0, 34, 7),
      tiltX: new Spring(0, 90, 11),
      tiltY: new Spring(0, 90, 11),
      hover: 0,
      flash: 0,
      rippleAge: 0,
      ripple: 0,
      inverse: new Matrix4(),
    };
  });

  // Covers are painted ahead of time, one per idle moment, once the lettering is available.
  let disposed = false;
  function paint(slab: Slab): void {
    slab.texture.image = drawCover(projects[slab.index], slab.index, COVER_SIZE[tier]);
    slab.texture.needsUpdate = true;
    renderer.initTexture(slab.texture);
    slab.mesh.material.uniforms.uCoverOn.value = 1;
    slab.painted = true;
  }
  const idle = (fn: () => void): void => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(fn, { timeout: 1200 });
    else setTimeout(fn, 60);
  };
  const queue = [...slabs];
  function paintNext(): void {
    if (disposed) return;
    const slab = queue.shift();
    if (!slab) return;
    paint(slab);
    idle(paintNext);
  }
  void coversReady.then(() => idle(paintNext));

  // Pointer: hit tested analytically against each slab, only while the section is on screen.
  const pointer = new Vector2(9, 9);
  const eye = new Vector3();
  const ray = new Vector3();
  const localEye = new Vector3();
  const localRay = new Vector3();
  const hit = new Vector2();
  let pointerSpeed = 0;
  let overControl = false;
  let inSection = false;
  let hovered: Slab | null = null;

  const rootStyle = document.documentElement.style;
  let cursorSet = false;
  function setCursor(on: boolean): void {
    if (on === cursorSet) return;
    cursorSet = on;
    if (on) rootStyle.setProperty('cursor', 'pointer');
    else rootStyle.removeProperty('cursor');
  }

  function pick(ndc: Vector2): Slab | null {
    camera.getWorldPosition(eye);
    ray.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(eye);
    let best: Slab | null = null;
    let nearest = Infinity;
    for (const slab of slabs) {
      if (!slab.mesh.visible) continue;
      localEye.copy(eye).applyMatrix4(slab.inverse);
      localRay.copy(ray).transformDirection(slab.inverse);
      if (localRay.z >= -1e-3) continue;
      const t = (HALF_T - localEye.z) / localRay.z;
      const x = localEye.x + localRay.x * t;
      const y = localEye.y + localRay.y * t;
      if (t < 0 || outlineDistance(x, y) > 0) continue;
      const distance = slab.mesh.position.distanceToSquared(eye);
      if (distance < nearest) {
        nearest = distance;
        best = slab;
        hit.set(x, y);
      }
    }
    return best;
  }

  const toNdc = (e: MouseEvent): void => {
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
  };
  const onControl = (e: Event): boolean => e.target instanceof Element && e.target.closest(INTERACTIVE) !== null;

  const events = new AbortController();
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      const x = pointer.x;
      const y = pointer.y;
      toNdc(e);
      if (x < 2) pointerSpeed = Math.min(1, pointerSpeed + Math.hypot(pointer.x - x, pointer.y - y) * 2.5);
      overControl = onControl(e);
    },
    { signal: events.signal, passive: true },
  );
  document.documentElement.addEventListener('pointerleave', () => pointer.set(9, 9), { signal: events.signal });
  window.addEventListener(
    'click',
    (e) => {
      if (!inSection || e.defaultPrevented || onControl(e)) return;
      if (window.getSelection()?.isCollapsed === false) return;
      toNdc(e);
      const slab = pick(pointer);
      if (matchMedia('(hover: none)').matches) pointer.set(9, 9);
      if (!slab) return;
      slab.flash = 1;
      slab.ripple = 1;
      slab.rippleAge = 0;
      slab.mesh.material.uniforms.uRipple.value.set(hit.x, hit.y, 0, 1);
      bus.emit('project:select', { index: slab.index });
    },
    { signal: events.signal },
  );
  const offActive = bus.on('project:active', ({ index }) => {
    if (index !== null && slabs[index]) slabs[index].flash = 1;
  });

  // The resting place of the front slab, measured from the composed camera path.
  const cameraPos = new Vector3();
  const cameraTarget = new Vector3();
  const forward = new Vector3();
  const right = new Vector3();
  const up = new Vector3();
  const front = new Vector3();
  let frontScale = 1;

  function placeFront(depth: number, aspect: number): void {
    const d = Math.min(PROJECT_DEPTH_END, Math.max(PROJECT_DEPTH_START, depth));
    const p = portraitAmount(aspect);
    cameraAt(d, aspect, cameraPos, cameraTarget);
    const tanV = Math.tan((cameraFovAt(d, aspect) * Math.PI) / 360);
    forward.copy(cameraTarget).sub(cameraPos).normalize();
    right.set(-forward.z, 0, forward.x).normalize();
    up.crossVectors(right, forward);
    // Screen place and width: right half on wide screens, upper half on phones.
    const cx = 0.458 * (1 - p);
    const cy = 0.02 + 0.41 * p;
    const span = 0.46 + 0.42 * p;
    const distance = Math.hypot(cameraPos.x, cameraPos.z) - ORBIT_RADIUS;
    const halfView = tanV * distance;
    frontScale = Math.min((span * halfView * aspect) / HALF_W, (0.62 * halfView) / HALF_H);
    front
      .copy(cameraPos)
      .addScaledVector(forward, distance)
      .addScaledVector(right, cx * halfView * aspect)
      .addScaledVector(up, cy * halfView);
  }

  const modelView = new Matrix4();
  let wasDepth = Number.NaN;

  function update({ dt, time, depth, velocity, aspect }: Frame): void {
    // Reduced motion shows the projects as a plain list with its own covers.
    inSection = !ctx.reducedMotion && depth > DRAW_FROM && depth < DRAW_TO;
    group.visible = inSection;
    if (!inSection) {
      if (hovered) hovered = null;
      setCursor(false);
      wasDepth = depth;
      return;
    }
    const portrait = portraitAmount(aspect);
    const jumped = !(Math.abs(depth - wasDepth) < 0.35);
    wasDepth = depth;
    placeFront(depth, aspect);

    // Scrolling lingers on each slab and hurries between them.
    const steps = clamp01((depth - PROJECT_DEPTH_START) / (PROJECT_DEPTH_END - PROJECT_DEPTH_START)) * last;
    const whole = Math.floor(steps);
    const eased = steps + (whole + smooth(0, 1, steps - whole) - steps) * 0.75;

    const azimuth = Math.atan2(front.x, front.z);
    const radius = Math.hypot(front.x, front.z);
    const inView = smooth(2.42, 2.75, depth) * (1 - smooth(4.4, 4.7, depth));
    const reveal = smooth(DRAW_FROM, 2.5, depth) * (1 - smooth(4.6, DRAW_TO, depth));

    camera.updateMatrixWorld();
    camera.getWorldPosition(eye);
    pointerSpeed = damp(pointerSpeed, 0, 3.5, dt);
    const target = !overControl && pointer.x < 2 ? pick(pointer) : null;
    if (target !== hovered) {
      if (target) {
        target.rippleAge = 0;
        target.ripple = 0.7;
      }
      hovered = target;
    }
    setCursor(hovered !== null);

    for (const slab of slabs) {
      const { mesh, offset, arrive, tiltX, tiltY } = slab;
      const goal = eased - slab.index;
      if (jumped) {
        offset.snap(goal);
        arrive.snap(inView);
      } else {
        offset.step(goal, dt);
        arrive.step(inView, dt);
      }
      const o = offset.value;
      const away = Math.abs(o);
      mesh.visible = away < REACH;
      if (!mesh.visible) continue;
      if (!slab.painted) paint(slab);

      const isHovered = slab === hovered;
      tiltX.step(isHovered ? (-hit.y / HALF_H) * 0.15 : 0, dt);
      tiltY.step(isHovered ? (hit.x / HALF_W) * 0.19 : 0, dt);
      slab.flash = damp(slab.flash, 0, 2.2, dt);
      slab.hover = damp(slab.hover, isHovered ? 1 : 0, 6, dt);

      const aside = smooth(0, 1, away);
      const late = 1 - arrive.value;
      const lag = o - goal;
      const bob = Math.sin(time * 0.62 + slab.index * 1.9);
      const sway = Math.sin(time * 0.47 + slab.index * 2.7);

      const angle = azimuth - o * (o > 0 ? HELIX_TURN_PAST : HELIX_TURN);
      const r = radius + aside * 0.25 + late * 1.6 + slab.hover * 0.14;
      const lift = HALF_H * 2 * frontScale;
      mesh.position.set(
        Math.sin(angle) * r,
        front.y + o * lift * (o > 0 ? LIFT_PAST : 1) + bob * 0.045 - late * 1.4,
        Math.cos(angle) * r,
      );
      // The front slab looks at the camera; the rest face out from the braid.
      const dx = cameraPos.x - mesh.position.x;
      const dy = cameraPos.y - mesh.position.y;
      const dz = cameraPos.z - mesh.position.z;
      const toCamera = Math.atan2(dx, dz);
      const turn = Math.atan2(Math.sin(angle - toCamera), Math.cos(angle - toCamera));
      const px = uniforms.uPointer.value.x;
      const py = uniforms.uPointer.value.y;
      mesh.rotation.set(
        -Math.atan2(dy, Math.hypot(dx, dz)) * (1 - aside * 0.7) + tiltX.value - py * 0.035 + sway * 0.012 - o * 0.14 + offset.velocity * 0.035,
        toCamera + turn * aside * 0.85 + tiltY.value + px * 0.05 + bob * 0.016 + lag * 1.1 + late * 1.5,
        o * 0.09 - lag * 0.3 + sway * 0.008 + late * 0.22,
      );
      mesh.scale.setScalar(frontScale * (1 - aside * 0.1) * (1 - late * 0.18));
      mesh.updateMatrixWorld(true);
      slab.inverse.copy(mesh.matrixWorld).invert();

      const u = mesh.material.uniforms;
      (u.uCamera.value as Vector3).copy(eye).applyMatrix4(slab.inverse);
      modelView.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
      (u.uToView.value as Matrix3).getNormalMatrix(modelView);
      // Reading speed leaves the print sharp; a flick pulls it apart.
      const speed = offset.velocity * 0.3 + velocity * 0.7;
      const rush = Math.tanh(Math.max(0, Math.abs(speed) - 0.3));
      const sign = speed < 0 ? -1 : 1;
      (u.uSplit.value as Vector2).set(rush * 0.005 * sign, rush * 0.012 * sign);
      u.uLiquid.value = rush * rush * 0.5;
      u.uFront.value = 1 - smooth(0.2, 0.95, away);
      u.uHover.value = clamp01(slab.hover + slab.flash * 0.8);
      // On phones text sits above and below the front slab, so its neighbours surface only while travelling.
      const waiting = portrait * smooth(0.6, 0.95, away);
      const leaving = smooth(0.4, 0.85, o);
      const shown = reveal * (1 - smooth(1.5, REACH, away)) * (1 - waiting) * (1 - leaving);
      u.uReveal.value = shown;
      if (shown < 0.004) mesh.visible = false;

      slab.rippleAge += dt;
      const stir = isHovered ? pointerSpeed * 0.9 : 0;
      slab.ripple = Math.max(damp(slab.ripple, 0, 1.9, dt), stir);
      const ripple = u.uRipple.value as Vector4;
      if (isHovered) {
        ripple.x = damp(ripple.x, hit.x, 12, dt);
        ripple.y = damp(ripple.y, hit.y, 12, dt);
      }
      ripple.z = slab.rippleAge;
      ripple.w = slab.ripple < 0.012 ? 0 : slab.ripple;
    }
  }
  return {
    object: group,
    pass: 'glass',
    update,
    dispose() {
      disposed = true;
      events.abort();
      offActive();
      setCursor(false);
      geometry.dispose();
      for (const slab of slabs) {
        slab.texture.dispose();
        slab.mesh.material.dispose();
      }
      group.removeFromParent();
    },
  };
}
