import {
  BufferAttribute,
  BufferGeometry,
  Camera,
  Mesh,
  Scene,
  type ShaderMaterial,
  type WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';

/** One triangle that covers clip space; pair with FULLSCREEN_VERT. */
export function fullscreenTriangle(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return geometry;
}

/** Runs full-screen materials into render targets and leaves renderer state as it found it. */
export class ScreenPass {
  private readonly scene = new Scene();
  private readonly camera = new Camera();
  private readonly geometry = fullscreenTriangle();
  private readonly mesh = new Mesh(this.geometry);

  constructor() {
    this.mesh.frustumCulled = false;
    this.scene.matrixAutoUpdate = false;
    this.scene.add(this.mesh);
  }

  render(renderer: WebGLRenderer, material: ShaderMaterial, target: WebGLRenderTarget): void {
    const previous = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    this.mesh.material = material;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(previous);
    renderer.autoClear = autoClear;
  }

  /** Compiles a material for a target like the given one, without blocking. */
  compile(renderer: WebGLRenderer, material: ShaderMaterial, target: WebGLRenderTarget): Promise<unknown> {
    const previous = renderer.getRenderTarget();
    this.mesh.material = material;
    renderer.setRenderTarget(target);
    const done = renderer.compileAsync(this.scene, this.camera);
    renderer.setRenderTarget(previous);
    return done;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}
