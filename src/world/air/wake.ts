import {
  GLSL3,
  HalfFloatType,
  LinearFilter,
  NoBlending,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type IUniform,
  type Texture,
} from 'three';
import type { Frame, WorldContext } from '../types';
import { FULLSCREEN_VERT } from './glsl';
import { ScreenPass } from './screenPass';

const WIDTH = 128;
const HEIGHT = 80;
/** Seconds after the last movement before the field is flat and stops being simulated. */
const SETTLE = 4;

const FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uPrev;
uniform vec2 uTexel, uFrom, uTo, uPush;
uniform float uAspect, uDt;

void main() {
  vec2 here = texture(uPrev, vUv).xy;
  vec4 s = texture(uPrev, vUv - here * vec2(1.0 / uAspect, 1.0) * uDt * 0.55);
  vec4 l = texture(uPrev, vUv - vec2(uTexel.x, 0.0)), r = texture(uPrev, vUv + vec2(uTexel.x, 0.0));
  vec4 b = texture(uPrev, vUv - vec2(0.0, uTexel.y)), t = texture(uPrev, vUv + vec2(0.0, uTexel.y));
  // Shear in the wake rolls up into small eddies.
  float vort = (r.y - l.y) - (t.x - b.x);
  vec2 grad = vec2(abs((r.y - r.x)) - abs(l.y - l.x), abs(t.x + t.y) - abs(b.x + b.y));
  s.xy += vec2(grad.y, -grad.x) * vort * uDt * 6.0;
  s = mix(s, (l + r + b + t) * 0.25, 1.0 - exp(-uDt * 5.0));

  vec2 k = vec2(uAspect, 1.0);
  vec2 p = (vUv - uFrom) * k, d = (uTo - uFrom) * k;
  float h = clamp(dot(p, d) / max(dot(d, d), 1e-6), 0.0, 1.0);
  vec2 away = p - d * h;
  float brush = exp(-dot(away, away) * 95.0);
  float speed = length(uPush);
  s.xy += (uPush * 5.0 + away * speed * 26.0) * brush * uDt;
  s.z += brush * speed * uDt * 3.5;

  s.xy *= exp(-uDt * 1.7);
  s.z *= exp(-uDt * 1.3);
  float len = length(s.xy);
  s.xy *= min(1.0, 1.4 / max(len, 1e-4));
  outColor = vec4(s.xy, min(s.z, 1.2), 0.0);
}`;

/**
 * A tiny fluid-like field stirred by the pointer: xy is drift, z is energy.
 * The silk and the dust share one instance per world.
 */
export class Wake {
  readonly texture: IUniform<Texture>;
  private readonly pass = new ScreenPass();
  private readonly material: ShaderMaterial;
  private read: WebGLRenderTarget;
  private write: WebGLRenderTarget;
  private readonly last = new Vector2(9, 9);
  private idle = SETTLE;
  private stamp = -1;
  private users = 0;

  private constructor(private readonly ctx: WorldContext) {
    const options = { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter };
    this.read = new WebGLRenderTarget(WIDTH, HEIGHT, options);
    this.write = new WebGLRenderTarget(WIDTH, HEIGHT, options);
    this.texture = { value: this.read.texture };
    this.material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: FRAG,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uPrev: { value: this.read.texture },
        uTexel: { value: new Vector2(1 / WIDTH, 1 / HEIGHT) },
        uFrom: { value: new Vector2() },
        uTo: { value: new Vector2() },
        uPush: { value: new Vector2() },
        uAspect: { value: 1 },
        uDt: { value: 0 },
      },
    });
  }

  private static readonly shared = new WeakMap<WorldContext, Wake>();

  static acquire(ctx: WorldContext): Wake {
    let wake = Wake.shared.get(ctx);
    if (!wake) {
      wake = new Wake(ctx);
      Wake.shared.set(ctx, wake);
    }
    wake.users++;
    return wake;
  }

  /** Safe to call from several layers: only the first call of a frame does work. */
  update(frame: Frame): void {
    if (this.ctx.reducedMotion || frame.time === this.stamp) return;
    this.stamp = frame.time;
    const u = this.material.uniforms;
    const pointer = this.ctx.uniforms.uPointer.value;
    const x = pointer.x * 0.5 + 0.5;
    const y = pointer.y * 0.5 + 0.5;
    if (this.last.x > 8) this.last.set(x, y);
    const dt = Math.min(0.05, Math.max(0.001, frame.dt));
    const push = u.uPush.value as Vector2;
    push.set(((x - this.last.x) * frame.aspect) / dt, (y - this.last.y) / dt);
    const speed = push.length();
    if (speed > 2.2) push.multiplyScalar(2.2 / speed);
    this.idle = speed > 0.01 ? 0 : this.idle + dt;
    if (this.idle < SETTLE) {
      (u.uFrom.value as Vector2).copy(this.last);
      (u.uTo.value as Vector2).set(x, y);
      u.uAspect.value = frame.aspect;
      u.uDt.value = dt;
      u.uPrev.value = this.read.texture;
      this.pass.render(this.ctx.renderer, this.material, this.write);
      const swap = this.read;
      this.read = this.write;
      this.write = swap;
      this.texture.value = this.read.texture;
    }
    this.last.set(x, y);
  }

  warm(): Promise<unknown> {
    return this.pass.compile(this.ctx.renderer, this.material, this.read);
  }

  release(): void {
    if (--this.users > 0) return;
    Wake.shared.delete(this.ctx);
    this.read.dispose();
    this.write.dispose();
    this.material.dispose();
    this.pass.dispose();
  }
}
