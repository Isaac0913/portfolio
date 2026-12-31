import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  RawShaderMaterial,
  RGBAFormat,
  Scene,
  Vector2,
  Vector4,
  WebGLRenderTarget,
  UnsignedByteType,
  type Camera,
  type IUniform,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { WorldUniforms } from '../types';
import {
  COMPOSITE_FRAG,
  DOWN_FRAG,
  FADE_FRAG,
  FIRST_DOWN_FRAG,
  FULLSCREEN_VERT,
  RAYS_FRAG,
  UP_FRAG,
} from './shaders';

type Uniforms = Record<string, IUniform>;

const CHAIN = 4;

export interface PassState {
  /** Light position in screen uv. */
  lightPos: Vector2;
  rays: number;
  pulseAt: Vector2;
  /** 0 when idle, otherwise progress 0..1. */
  pulse: number;
  aspect: number;
  /** Text on screen: x0, y0, x1, y1 in uv; empty when z <= x. The last one is the hero name. */
  readonly text: readonly Vector4[];
  /** Navigation in uv: right end of the logo, left end of the links. */
  readonly bar: Vector2;
}

export interface Passes {
  readonly target: WebGLRenderTarget;
  readonly state: PassState;
  setSize(width: number, height: number): void;
  /** Scene, blur chain, glass, shafts, composite. */
  render(scene: Scene, glass: Scene | null, camera: Camera): void;
  /** Reduced motion: compose into a held still instead of the screen. */
  hold(scene: Scene, glass: Scene | null, camera: Camera, width: number, height: number): void;
  /** Dissolve from the previous held still to the latest one. */
  dissolve(mix: number): void;
  releaseStills(): void;
  /** Compiles every pass without blocking. */
  warm(): Promise<unknown>;
  /** Frees GPU memory. Everything is created again if the passes are used afterwards. */
  dispose(): void;
}

function makeTarget(type: typeof HalfFloatType | typeof UnsignedByteType, depth: boolean, samples: number) {
  return new WebGLRenderTarget(1, 1, {
    type,
    format: RGBAFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    wrapS: ClampToEdgeWrapping,
    wrapT: ClampToEdgeWrapping,
    depthBuffer: depth,
    samples,
    generateMipmaps: false,
  });
}

export function createPasses(renderer: WebGLRenderer, shared: WorldUniforms, samples: number): Passes {
  // The glass layers sample the resolved texture while drawing into the
  // multisampled buffer, which is only legal when the two are separate: samples >= 2.
  const target = makeTarget(HalfFloatType, true, Math.max(2, samples));
  target.resolveDepthBuffer = false;
  const down = Array.from({ length: CHAIN }, () => makeTarget(HalfFloatType, false, 0));
  const up = Array.from({ length: CHAIN - 1 }, () => makeTarget(HalfFloatType, false, 0));
  const raysA = makeTarget(HalfFloatType, false, 0);
  const raysB = makeTarget(HalfFloatType, false, 0);
  let stills: [WebGLRenderTarget, WebGLRenderTarget] | null = null;

  const tri = new BufferGeometry();
  tri.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new Mesh(tri);
  quad.frustumCulled = false;
  const quadScene = new Scene();
  quadScene.matrixAutoUpdate = false;
  quadScene.add(quad);
  const quadCamera = new OrthographicCamera();

  const materials: RawShaderMaterial[] = [];
  const material = (fragmentShader: string, uniforms: Uniforms): RawShaderMaterial => {
    const m = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
    });
    materials.push(m);
    return m;
  };

  const firstDown = material(FIRST_DOWN_FRAG, { tSrc: { value: null }, uTexel: { value: new Vector2() } });
  const downMat = material(DOWN_FRAG, { tSrc: { value: null }, uTexel: { value: new Vector2() } });
  const upMat = material(UP_FRAG, {
    tSrc: { value: null },
    tSharp: { value: null },
    uTexel: { value: new Vector2() },
    uSharp: { value: 0 },
  });
  const state: PassState = {
    lightPos: new Vector2(0.5, 1),
    rays: 0,
    pulseAt: new Vector2(0.5, 0.5),
    pulse: 0,
    aspect: 1,
    text: Array.from({ length: 4 }, () => new Vector4()),
    bar: new Vector2(0.2, 0.6),
  };
  const uAspect: IUniform<number> = { value: 1 };
  const raysMat = material(RAYS_FRAG, {
    tSrc: { value: null },
    uLightPos: { value: state.lightPos },
    uAspect,
    uTime: shared.uTime,
    uSpan: { value: 1 },
    uFirst: { value: 1 },
    uDay: shared.uDay,
  });
  const uSeed: IUniform<number> = { value: 0 };
  const compositeMat = material(COMPOSITE_FRAG, {
    tScene: { value: target.texture },
    tBlur: { value: up[0].texture },
    tWide: { value: up[CHAIN - 2].texture },
    tRays: { value: raysB.texture },
    uGround: shared.uGround,
    uHaze: shared.uHaze,
    uLight: shared.uLight,
    uAccent: shared.uAccent,
    uCalm: shared.uCalm,
    uCalmStrength: shared.uCalmStrength,
    uDay: shared.uDay,
    uVelocity: shared.uVelocity,
    uRays: { value: 0 },
    uIntro: shared.uIntro,
    uAspect,
    uSeed,
    uPulseAt: { value: state.pulseAt },
    uPulse: { value: 0 },
    uText: { value: state.text },
    uBar: { value: state.bar },
  });
  const fadeMat = material(FADE_FRAG, { tFrom: { value: null }, tTo: { value: null }, uMix: { value: 1 } });

  const blit = (mat: RawShaderMaterial, to: WebGLRenderTarget | null): void => {
    quad.material = mat;
    renderer.setRenderTarget(to);
    renderer.render(quadScene, quadCamera);
  };

  const setSource = (mat: RawShaderMaterial, tex: Texture, w: number, h: number): void => {
    mat.uniforms.tSrc.value = tex;
    (mat.uniforms.uTexel.value as Vector2).set(1 / w, 1 / h);
  };

  function blurChain(): void {
    setSource(firstDown, target.texture, target.width, target.height);
    blit(firstDown, down[0]);
    for (let i = 1; i < CHAIN; i++) {
      setSource(downMat, down[i - 1].texture, down[i - 1].width, down[i - 1].height);
      blit(downMat, down[i]);
    }
    let src = down[CHAIN - 1];
    for (let i = CHAIN - 2; i >= 0; i--) {
      setSource(upMat, src.texture, src.width, src.height);
      upMat.uniforms.tSharp.value = down[i].texture;
      upMat.uniforms.uSharp.value = i === CHAIN - 2 ? 0.25 : 0.4;
      blit(upMat, up[i]);
      src = up[i];
    }
  }

  function shafts(): void {
    if (state.rays < 0.01) return;
    const u = raysMat.uniforms;
    // The softened level: a crisp silhouette would cut a hard line through the light.
    u.tSrc.value = up[1].texture;
    u.uFirst.value = 1;
    u.uSpan.value = 0.85;
    blit(raysMat, raysA);
    u.tSrc.value = raysA.texture;
    u.uFirst.value = 0;
    u.uSpan.value = 0.11;
    blit(raysMat, raysB);
  }

  function compose(scene: Scene, glass: Scene | null, camera: Camera, out: WebGLRenderTarget | null): void {
    uAspect.value = state.aspect;
    shared.uScene.value = null;
    shared.uSceneBlur.value = null;
    renderer.setRenderTarget(target);
    renderer.setClearColor(shared.uGround.value, 1);
    renderer.clear();
    renderer.render(scene, camera);
    blurChain();
    shafts();
    if (glass) {
      shared.uScene.value = target.texture;
      shared.uSceneBlur.value = up[0].texture;
      renderer.setRenderTarget(target);
      renderer.render(glass, camera);
    }
    const c = compositeMat.uniforms;
    c.uRays.value = state.rays;
    c.uPulse.value = state.pulse;
    uSeed.value = (uSeed.value + 17.31) % 311;
    blit(compositeMat, out);
  }

  return {
    target,
    state,
    setSize(width, height) {
      target.setSize(width, height);
      let w = width / 4;
      let h = height / 4;
      for (let i = 0; i < CHAIN; i++) {
        const cw = Math.max(2, Math.round(w));
        const ch = Math.max(2, Math.round(h));
        down[i].setSize(cw, ch);
        if (i < CHAIN - 1) up[i].setSize(cw, ch);
        w /= 2;
        h /= 2;
      }
      raysA.setSize(down[0].width, down[0].height);
      raysB.setSize(down[0].width, down[0].height);
    },
    render(scene, glass, camera) {
      compose(scene, glass, camera, null);
    },
    hold(scene, glass, camera, width, height) {
      stills ??= [makeTarget(UnsignedByteType, false, 0), makeTarget(UnsignedByteType, false, 0)];
      stills.reverse();
      stills[1].setSize(width, height);
      compose(scene, glass, camera, stills[1]);
    },
    dissolve(mix) {
      if (!stills) return;
      fadeMat.uniforms.tFrom.value = stills[0].texture;
      fadeMat.uniforms.tTo.value = stills[1].texture;
      fadeMat.uniforms.uMix.value = mix;
      blit(fadeMat, null);
    },
    warm() {
      const jobs = materials.map((m) => {
        quad.material = m;
        return renderer.compileAsync(quadScene, quadCamera);
      });
      return Promise.all(jobs);
    },
    releaseStills() {
      stills?.forEach((s) => s.dispose());
      stills = null;
    },
    dispose() {
      [target, ...down, ...up, raysA, raysB].forEach((t) => t.dispose());
      stills?.forEach((s) => s.dispose());
      stills = null;
      materials.forEach((m) => m.dispose());
      tri.dispose();
      shared.uScene.value = null;
      shared.uSceneBlur.value = null;
    },
  };
}
