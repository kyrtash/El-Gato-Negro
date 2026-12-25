import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export interface CinematicGradeParams {
  vignette: number;
  colorTempShift: number; // -1 cool .. +1 warm
  contrastBoost: number;  // 0.85 .. 1.45
  saturation: number;     // 0.65 .. 1.25
  monochrome?: number;    // 0 = color .. 1 = silver-gelatin 1960 noir B&W
  grain?: number;         // 0..0.08 subtle 35mm grain
  letterbox?: number;     // 0..0.12 cinema widescreen matte bars
}

const FilmicGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.26 },
    uWarmth: { value: 0.035 },
    uTempShift: { value: 0.0 },
    uContrast: { value: 1.06 },
    uSaturation: { value: 0.96 },
    uMonochrome: { value: 0.0 },
    uGrain: { value: 0.0 },
    uLetterbox: { value: 0.0 },
    uTime: { value: 0.0 },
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
    uniform float uVignette;
    uniform float uWarmth;
    uniform float uTempShift;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uMonochrome;
    uniform float uGrain;
    uniform float uLetterbox;
    uniform float uTime;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      if (uLetterbox > 0.001 && (vUv.y < uLetterbox || vUv.y > 1.0 - uLetterbox)) {
        gl_FragColor = vec4(0.02, 0.02, 0.024, 1.0);
        return;
      }

      vec4 col = texture2D(tDiffuse, vUv);
      vec3 c = col.rgb;

      // Color temperature & split-tone grading
      float temp = uTempShift * 0.085;
      c.r += temp;
      c.b -= temp;

      // Saturation adjustment around perceptual luminance
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(lum), c, uSaturation);

      // Contrast around 0.46 perceptual sRGB pivot without crushing deep shadows to flat black
      c = (c - 0.46) * clamp(uContrast, 0.82, 1.22) + 0.46;
      c = max(c, vec3(0.0));
      c = mix(c, c * c * (3.0 - 2.0 * clamp(c, 0.0, 1.0)), 0.06 * clamp(uContrast - 0.9, 0.0, 1.0));

      // Subtle warm highlight / cool shadow split-tone when in color mode
      float colorWeight = 1.0 - clamp(uMonochrome, 0.0, 1.0);
      c += vec3(uWarmth * lum, uWarmth * 0.45 * lum, -uWarmth * 0.35 * lum) * colorWeight;
      c -= vec3(0.0, 0.0, 0.010 * (1.0 - lum)) * colorWeight;

      // Authentic 1960 Silver-Gelatin B&W Emulsion (luminous midtones + cool selenium highlights)
      if (uMonochrome > 0.001) {
        float monoLum = dot(clamp(c, 0.0, 1.0), vec3(0.26, 0.62, 0.12));
        monoLum = clamp((monoLum - 0.46) * 1.12 + 0.47, 0.0, 1.0);
        vec3 silver = vec3(monoLum * 0.99, monoLum * 0.995, monoLum * 1.02);
        c = mix(c, silver, clamp(uMonochrome, 0.0, 1.0));
      }

      // Vignette (soft cinema optical falloff, never blacking out corner subjects)
      vec2 d = vUv - vec2(0.5);
      float dist = dot(d, d);
      float vig = clamp(1.0 - dist * (0.95 * uVignette + 0.25), 0.52, 1.0);
      c *= vig;

      // Organic 35mm film grain
      if (uGrain > 0.0005) {
        float n = hash12(vUv * 640.0 + vec2(fract(uTime * 17.3) * 100.0, fract(uTime * 11.7) * 100.0)) - 0.5;
        c += vec3(n * uGrain);
      }

      gl_FragColor = vec4(clamp(c, 0.0, 1.0), col.a);
    }
  `,
};

export class CinematicPost {
  readonly renderer: THREE.WebGLRenderer;
  readonly composer: EffectComposer;
  readonly renderPass: RenderPass;
  readonly bokehPass: BokehPass | null;
  readonly bloomPass: UnrealBloomPass | null;
  readonly vignettePass: ShaderPass;
  readonly outputPass: OutputPass;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    opts?: { enableHeavyPasses?: boolean }
  ) {
    const enableHeavy = opts?.enableHeavyPasses !== false;
    this.renderer = renderer;
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    if (enableHeavy) {
      this.bokehPass = new BokehPass(scene, camera, {
        focus: 3.0,
        aperture: 0.00025,
        maxblur: 0.01,
      });
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.22, 0.36, 0.85);
      this.composer.addPass(this.bokehPass);
      this.composer.addPass(this.bloomPass);
    } else {
      this.bokehPass = null;
      this.bloomPass = null;
    }

    this.outputPass = new OutputPass();
    this.vignettePass = new ShaderPass(FilmicGradingShader);
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.vignettePass);
  }

  setCamera(camera: THREE.Camera) {
    this.renderPass.camera = camera;
    if (this.bokehPass) {
      this.bokehPass.camera = camera;
    }
  }

  setDepthOfField(focus: number, aperture: number, maxblur: number, enabled = true) {
    if (!this.bokehPass) return;
    this.bokehPass.enabled = enabled && aperture > 0.00001 && maxblur > 0.0001;
    const uniforms = this.bokehPass.uniforms as Record<string, THREE.IUniform>;
    uniforms['focus'].value = Math.max(0.25, focus);
    uniforms['aperture'].value = Math.max(0, aperture);
    uniforms['maxblur'].value = Math.max(0, Math.min(0.025, maxblur));
  }

  setGrading(grade: CinematicGradeParams, tSec = 0) {
    this.vignettePass.uniforms['uVignette'].value = grade.vignette;
    this.vignettePass.uniforms['uTempShift'].value = grade.colorTempShift;
    this.vignettePass.uniforms['uContrast'].value = grade.contrastBoost;
    this.vignettePass.uniforms['uSaturation'].value = grade.saturation;
    this.vignettePass.uniforms['uMonochrome'].value = grade.monochrome ?? 0;
    this.vignettePass.uniforms['uGrain'].value = grade.grain ?? 0;
    this.vignettePass.uniforms['uLetterbox'].value = grade.letterbox ?? 0;
    this.vignettePass.uniforms['uTime'].value = tSec;
  }

  setSize(width: number, height: number) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    this.composer.setSize(w, h);
    this.bokehPass?.setSize(w, h);
    this.bloomPass?.setSize(w, h);
  }

  render() {
    this.composer.render();
  }

  dispose() {
    this.bokehPass?.dispose();
    this.bloomPass?.dispose();
    this.composer.dispose();
  }
}
