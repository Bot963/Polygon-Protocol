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

/**
 * Custom GLSL swirling dark-violet / indigo logarithmic spiral accretion vortex
 * matching Section 03 Void Gravity Wells on the reference sheet.
 */
export function createVortexMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uFade: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uFade;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);
        float twist = angle + log(max(r, 0.04)) * 4.2 - uTime * 3.4;

        float arm1 = pow(0.5 + 0.5 * sin(twist * 3.0), 2.8);
        float arm2 = pow(0.5 + 0.5 * sin(twist * 5.0 - uTime * 1.8), 4.0);
        float swirl = arm1 * 0.8 + arm2 * 0.55;

        // Bright lavender-indigo rim around a pitch-dark singularity core
        float coreMask = smoothstep(0.14, 0.34, r);
        float edgeMask = 1.0 - smoothstep(0.68, 1.0, r);
        float ringGlow = exp(-pow((r - 0.25) * 9.0, 2.0));

        vec3 darkVoid = vec3(0.03, 0.01, 0.08);
        vec3 indigo = vec3(0.32, 0.14, 0.72);
        vec3 violet = vec3(0.62, 0.24, 1.0);
        vec3 lavender = vec3(0.84, 0.72, 1.0);

        vec3 col = mix(darkVoid, indigo, swirl * coreMask);
        col += violet * (arm1 * 0.65 + ringGlow * 0.9) * coreMask;
        col += lavender * (arm2 * 0.55 + ringGlow * 0.75) * coreMask;

        float coreShadow = 1.0 - smoothstep(0.08, 0.2, r);
        col = mix(col, vec3(0.01, 0.0, 0.03), coreShadow * 0.92);

        float alpha = clamp((swirl * 0.85 + ringGlow * 0.95 + coreShadow * 0.95) * edgeMask * uFade, 0.0, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL scrolling rainbow / prismatic plasma hyper-beam shader
 * matching Section 01 Overdrive armament on the reference sheet.
 */
export function createPrismaticBeamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.55 },
      uIntensity: { value: 0.32 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        // Flowing saturated tri-chromatic prismatic bands: Cyan #00d8ff, Magenta #ec4899, Amber #f59e0b
        vec3 cyan = vec3(0.0, 0.847, 1.0);
        vec3 magenta = vec3(0.925, 0.282, 0.6);
        vec3 amber = vec3(0.961, 0.62, 0.043);

        float flow = vUv.y * 5.0 - uTime * 11.0;
        float band = fract(vUv.x * 3.0 + sin(flow * 1.1) * 0.14 - uTime * 0.95);
        vec3 col;
        if (band < 0.333) {
          col = mix(cyan, magenta, smoothstep(0.0, 0.333, band));
        } else if (band < 0.666) {
          col = mix(magenta, amber, smoothstep(0.333, 0.666, band));
        } else {
          col = mix(amber, cyan, smoothstep(0.666, 1.0, band));
        }

        // Strict low emissivity so beam stays vivid cyan/magenta/amber without white-out on mobile
        float pulse = 0.5 + 0.5 * sin(flow * 2.0);
        float intensity = uIntensity + 0.06 * pulse;
        float edgeFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        float alpha = mix(0.18, uOpacity, edgeFade);
        gl_FragColor = vec4(col * (intensity + 0.36), alpha);
      }
    `,
  });
}

/**
 * Custom GLSL turbulent boiling plasma shader for Small Stars and Supergiant Big Stars.
 */
export function createStarSurfaceMaterial(
  colorCoreHex: number,
  colorEdgeHex: number,
  colorHotHex = 0xffffff,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCore: { value: new THREE.Color(colorCoreHex) },
      uEdge: { value: new THREE.Color(colorEdgeHex) },
      uHot: { value: new THREE.Color(colorHotHex) },
      uPulse: { value: 1.0 },
      uIntensity: { value: 0.78 },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      uniform float uTime;
      void main() {
        vLocal = position;
        float boil = 0.045 * sin(position.x * 7.0 + uTime * 3.8)
                   * cos(position.y * 6.5 - uTime * 3.1)
                   + 0.03 * sin(position.z * 9.0 + uTime * 5.2);
        vec3 displaced = position * (1.0 + boil);
        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uCore;
      uniform vec3 uEdge;
      uniform vec3 uHot;
      uniform float uPulse;
      uniform float uIntensity;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vLocal;

      float hash3(vec3 p) {
        return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
      }

      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float n000 = hash3(i + vec3(0.0, 0.0, 0.0));
        float n100 = hash3(i + vec3(1.0, 0.0, 0.0));
        float n010 = hash3(i + vec3(0.0, 1.0, 0.0));
        float n110 = hash3(i + vec3(1.0, 1.0, 0.0));
        float n001 = hash3(i + vec3(0.0, 0.0, 1.0));
        float n101 = hash3(i + vec3(1.0, 0.0, 1.0));
        float n011 = hash3(i + vec3(0.0, 1.0, 1.0));
        float n111 = hash3(i + vec3(1.0, 1.0, 1.0));
        return mix(
          mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
          mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
          f.z
        );
      }

      void main() {
        vec3 n = normalize(vLocal);
        float f1 = noise3(n * 3.8 + vec3(uTime * 0.45, -uTime * 0.35, uTime * 0.25));
        float f2 = noise3(n * 7.6 - vec3(uTime * 0.8, uTime * 0.55, -uTime * 0.6));
        float plasma = f1 * 0.65 + f2 * 0.35;

        float ndv = max(dot(normalize(vNormalW), normalize(vViewDir)), 0.0);
        float limb = pow(1.0 - ndv, 2.2);

        vec3 col = mix(uEdge, uCore, smoothstep(0.18, 0.72, plasma));
        col = mix(col, uHot, smoothstep(0.72, 0.96, plasma) * 0.45);
        col += uEdge * limb * 0.48;
        col *= (0.92 + 0.12 * sin(uTime * 4.5)) * uPulse * uIntensity;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Custom GLSL additive Fresnel corona shell around stars.
 */
export function createStarCoronaMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uFade: { value: 1.0 },
      uIntensity: { value: 0.65 },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uFade;
      uniform float uIntensity;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      void main() {
        float rim = clamp(dot(normalize(-vNormalW), normalize(vViewDir)), 0.0, 1.0);
        float glow = pow(1.0 - rim, 2.4);
        float flare = 0.8 + 0.2 * sin(atan(vLocal.z, vLocal.x) * 8.0 - uTime * 3.5)
                          * cos(vLocal.y * 5.0 + uTime * 2.2);
        // Capped corona intensity (0.45 mobile / 0.65 desktop) with NormalBlending so stars never blind the screen
        vec3 col = uColor * (0.55 + glow * flare * uIntensity);
        float alpha = clamp(glow * flare * 0.55 * uFade, 0.0, 0.52);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Warped swirling violet/white relativistic accretion disk shader for Black Holes.
 */
export function createAccretionDiskMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uFade: { value: 1.0 },
      uIntensity: { value: 0.30 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uFade;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0 || r < 0.16) discard;
        float ang = atan(p.y, p.x);
        float spiral = ang + 1.6 / max(r, 0.2) - uTime * 3.6;

        float band1 = pow(0.5 + 0.5 * sin(spiral * 3.0), 2.2);
        float band2 = pow(0.5 + 0.5 * sin(spiral * 5.0 + r * 9.0 - uTime * 2.2), 3.0);
        float ring = exp(-pow((r - 0.32) * 8.5, 2.0));
        float outerFade = 1.0 - smoothstep(0.62, 1.0, r);
        float innerEdge = smoothstep(0.16, 0.26, r);

        // Rich dark-violet & indigo translucent accretion disk (no blinding white-hot flare)
        vec3 deepIndigo = vec3(0.16, 0.14, 0.48);
        vec3 darkViolet = vec3(0.38, 0.12, 0.72);
        vec3 innerOrchid = vec3(0.58, 0.32, 0.88);

        vec3 col = deepIndigo * (0.45 + band1 * 0.45)
                 + darkViolet * (band1 * 0.55 + band2 * 0.40)
                 + innerOrchid * ring * (0.45 + uIntensity);
        col *= (0.72 + uIntensity * 0.65);
        float alpha = clamp((band1 * 0.45 + band2 * 0.30 + ring * 0.65) * outerFade * innerEdge * uFade, 0.0, 0.55);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Diegetic radial Hydrogen Fuel Ring shader around Big Stars:
 * Steadily shrinks angular fill from 1.0 -> 0.0 over the star's lifetime,
 * shifting color from cool blue/gold into urgent flashing crimson-white before Supernova!
 */
export function createHydrogenRingMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uFuel: { value: 1.0 },
      uColor: { value: new THREE.Color(colorHex) },
      uWarnColor: { value: new THREE.Color(0xff3822) },
      uFade: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uFuel;
      uniform vec3 uColor;
      uniform vec3 uWarnColor;
      uniform float uFade;
      varying vec3 vLocal;
      void main() {
        float ang = atan(vLocal.x, -vLocal.z);
        float norm = (ang + 3.14159265) / 6.2831853;
        if (norm > uFuel) discard;

        float warn = smoothstep(0.38, 0.05, uFuel);
        float strobe = warn > 0.0 ? (0.72 + 0.28 * sin(uTime * 22.0)) : 1.0;
        vec3 col = mix(uColor, uWarnColor, warn);
        col = mix(col, vec3(1.0), smoothstep(0.12, 0.0, uFuel) * (0.4 + 0.6 * abs(sin(uTime * 30.0))));

        // Crisp glowing leading tip edge of the fuel arc
        float tip = exp(-pow(abs(norm - uFuel) * 32.0, 2.0));
        col += vec3(1.0) * tip * 0.9;

        gl_FragColor = vec4(col * (1.35 * strobe), clamp((0.88 + tip * 0.2) * uFade, 0.0, 1.0));
      }
    `,
  });
}


