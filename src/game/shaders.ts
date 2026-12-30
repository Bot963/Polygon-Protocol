import * as THREE from 'three';

/**
 * Custom GLSL holographic Aegis barrier shader with animated hexagonal scanlines,
 * Fresnel edge glow, and live bullet-impact ripple distortion.
 */
export function createHoloShieldMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uHitTime: { value: -10 },
      uHitPos: { value: new THREE.Vector3(0, 0, -1.8) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      uniform float uTime;
      uniform float uHitTime;
      uniform vec3 uHitPos;

      void main() {
        vUv = uv;
        vLocalPos = position;
        vec3 displaced = position;
        float age = uTime - uHitTime;
        if (age >= 0.0 && age < 0.7) {
          float d = distance(position, uHitPos);
          float ripple = sin(d * 10.0 - age * 26.0) * exp(-d * 1.4) * (1.0 - age / 0.7);
          displaced += normal * ripple * 0.22;
        }
        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uHitTime;
      uniform vec3 uHitPos;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      float hexDist(vec2 p) {
        p = abs(p);
        return max(dot(p, normalize(vec2(1.0, 1.73205))), p.x);
      }

      float hexGrid(vec2 uv) {
        vec2 r = vec2(1.0, 1.73205);
        vec2 h = r * 0.5;
        vec2 a = mod(uv, r) - h;
        vec2 b = mod(uv - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float d = 0.5 - hexDist(gv);
        return smoothstep(0.08, 0.015, d);
      }

      void main() {
        float fresnel = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDir))), 2.2);
        float hex = hexGrid(vUv * vec2(14.0, 6.0));
        float scan = 0.5 + 0.5 * sin(vUv.y * 42.0 - uTime * 7.5);
        float rim = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float edgeGlow = 1.0 - rim;

        float impactFlash = 0.0;
        float age = uTime - uHitTime;
        if (age >= 0.0 && age < 0.75) {
          float d = distance(vLocalPos, uHitPos);
          float ring = exp(-pow((d - age * 5.2) * 3.0, 2.0));
          impactFlash = ring * (1.0 - age / 0.75) * 1.9;
        }

        float alpha = (0.18 + hex * 0.38 + fresnel * 0.55 + edgeGlow * 0.55 + scan * 0.08 + impactFlash);
        vec3 col = uColor * (1.0 + hex * 0.55 + fresnel * 0.8) + vec3(1.0) * (impactFlash * 0.85 + edgeGlow * 0.35);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
  });
}

/**
 * Custom GLSL Fresnel distortion aura shader for Circle ("The Flux") & Overdrive
 */
export function createPhaseAuraMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vPos;
      uniform float uTime;
      void main() {
        vPos = position;
        float pulse = 1.0 + 0.04 * sin(position.y * 8.0 - uTime * 9.0);
        vec4 worldPos = modelMatrix * vec4(position * pulse, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        float fresnel = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDir))), 2.6);
        float scan = 0.65 + 0.35 * sin(vPos.y * 26.0 - uTime * 11.0);
        vec3 col = uColor * fresnel * scan * 1.65 * uIntensity;
        float alpha = fresnel * scan * 0.68 * uIntensity;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
      }
    `,
  });
}

/**
 * Subtle Cinema Vignette + Dynamic Impact Chromatic Aberration Post-Process Shader
 */
export const ChromaticVignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    uAberration: { value: 0.0012 },
    uVignette: { value: 0.42 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uAberration;
    uniform float uVignette;
    varying vec2 vUv;
    void main() {
      vec2 dir = vUv - 0.5;
      float dist = length(dir);
      vec2 offset = dir * dist * uAberration;

      float r = texture2D(tDiffuse, vUv + offset).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - offset).b;

      vec3 col = vec3(r, g, b);
      float vig = smoothstep(0.95, 0.36, dist);
      col *= mix(1.0 - uVignette, 1.0, vig);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
