// Film-camera post chain (Block 2 quality pass — «усилить старое кино»):
// RenderPass → UnrealBloom (halation on practicals) → OutputPass (ACES→sRGB)
// → FXAA → film grade: gate weave, projector flicker, scratches & dust specks,
// stronger grain, chromatic aberration, vignette, split-tone.
// Spike API kept for strong moments (QUESTIONS.md п.29).

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';

const FilmGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrain: { value: 0.06 },
    uVignette: { value: 0.44 },
    uChroma: { value: 0.001 },
    uBarrel: { value: 0.055 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uChroma;
    uniform float uBarrel;
    varying vec2 vUv;

    vec2 barrel(vec2 uv, float k) {
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);
      return uv + c * (k * r2 + k * r2 * r2 * 0.45);
    }

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      // gate weave: the frame jitters in the projector gate
      vec2 weave = vec2(
        sin(uTime * 1.9) * 0.0005 + sin(uTime * 4.7 + 2.0) * 0.0003,
        cos(uTime * 1.3 + 0.5) * 0.0004 + sin(uTime * 5.3) * 0.0002
      );
      vec2 uv = barrel(vUv + weave, uBarrel);

      // soft film edge falloff outside the frame
      vec2 e = smoothstep(vec2(0.0), vec2(0.014), uv)
             * (1.0 - smoothstep(vec2(0.986), vec2(1.0), uv));
      float edge = e.x * e.y;

      vec2 dir = uv - 0.5;
      float r = texture2D(tDiffuse, uv + dir * uChroma).r;
      float g = texture2D(tDiffuse, uv).g;
      float b = texture2D(tDiffuse, uv - dir * uChroma).b;
      vec3 col = vec3(r, g, b);

      // film grade: warm highlights, slightly cool-green shadows
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 shadowed = col * vec3(0.955, 1.0, 0.965);
      vec3 lifted = col * vec3(1.06, 1.015, 0.935);
      col = mix(shadowed, lifted, smoothstep(0.12, 0.78, luma));

      // gentle S-curve contrast
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.17);
      // faded black lift (expired stock)
      col = col * 0.975 + 0.016;

      // projector exposure flicker (very subtle, two beat frequencies)
      float flick = 1.0
        + 0.008 * sin(uTime * 8.7)
        + 0.005 * sin(uTime * 23.3 + 1.7)
        + 0.004 * (hash(vec2(floor(uTime * 24.0), 3.7)) - 0.5);
      col *= flick;

      // vignette (always on)
      float d = length(dir);
      col *= 1.0 - uVignette * smoothstep(0.30, 0.92, d);

      // grain — stronger in the shadows, slight per-channel colour noise
      float n1 = hash(vUv * vec2(1280.0, 720.0) + fract(uTime) * 61.7);
      float n2 = hash(vUv * vec2(641.0, 379.0) - fract(uTime * 0.73) * 47.3);
      float grain = n1 * 0.65 + n2 * 0.35 - 0.5;
      col += grain * uGrain * (0.55 + 0.45 * (1.0 - luma));
      vec3 cnoise = vec3(
        hash(vUv * 913.0 + fract(uTime) * 17.0),
        hash(vUv * 771.0 + fract(uTime) * 29.0),
        hash(vUv * 613.0 + fract(uTime * 0.9) * 13.0)
      ) - 0.5;
      col += cnoise * uGrain * 0.2;

      // occasional emulsion scratch (vertical bright line) + dust specks
      float band = floor(uTime * 1.4);
      float sx = hash(vec2(band, 7.3));
      float sOn = step(0.85, hash(vec2(band, 1.1)));
      float sLine = (1.0 - smoothstep(0.0, 0.0009, abs(vUv.x - sx)))
                  * sOn
                  * step(0.25, hash(vec2(band, floor(vUv.y * 36.0))));
      col = mix(col, col * 1.2 + 0.03, sLine * 0.3);

      float speck = step(0.9995, hash(floor(vUv * vec2(340.0, 255.0)) + floor(uTime * 9.0)));
      col *= 1.0 - speck * 0.35;

      gl_FragColor = vec4(col * edge, 1.0);
    }
  `,
};

export interface GradeState {
  staminaNorm: number;
  exhausted: boolean;
}

export class PostFX {
  private readonly composer: EffectComposer;
  private readonly grade: ShaderPass;
  private readonly fxaa: ShaderPass;
  private readonly bloom: UnrealBloomPass;
  private readonly renderer: THREE.WebGLRenderer;
  private chromaSpike = 0;
  private time = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
  ) {
    this.renderer = renderer;
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));

    // halation: practicals bleed like film highlights (in linear HDR, pre-Output)
    this.bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.26, 0.6, 0.85);
    this.composer.addPass(this.bloom);

    this.composer.addPass(new OutputPass());

    this.fxaa = new ShaderPass(FXAAShader);
    this.composer.addPass(this.fxaa);

    this.grade = new ShaderPass(FilmGradeShader);
    this.composer.addPass(this.grade);

    this.setSize(width, height);
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(width, height);
    this.bloom.setSize(width, height);
    const pr = this.renderer.getPixelRatio();
    this.fxaa.uniforms.resolution.value.set(1 / (width * pr), 1 / (height * pr));
  }

  /** brief chromatic-aberration spike for strong moments */
  spikeChroma(amount: number): void {
    this.chromaSpike = Math.max(this.chromaSpike, amount);
  }

  update(dt: number, state: GradeState): void {
    this.time += dt;
    this.chromaSpike *= Math.exp(-dt * 2.4);

    const u = this.grade.uniforms;
    u.uTime.value = this.time;
    u.uChroma.value = 0.001 + this.chromaSpike;
    u.uGrain.value = 0.06 + (state.exhausted ? 0.02 : 0);
    u.uVignette.value =
      0.44 + (state.exhausted ? 0.07 + 0.03 * Math.sin(this.time * 6) : 0);
    // exhausted breathing pulls the projector flicker harder
    this.bloom.strength = 0.26 + (state.exhausted ? 0.06 : 0);
  }

  render(): void {
    this.composer.render();
  }
}
