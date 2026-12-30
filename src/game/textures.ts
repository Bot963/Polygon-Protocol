import * as THREE from 'three';

export interface ProceduralTexturePack {
  hullMap: THREE.CanvasTexture;
  hullBumpMap: THREE.CanvasTexture;
  circuitEmissiveMap: THREE.CanvasTexture;
  armorMap: THREE.CanvasTexture;
  armorBumpMap: THREE.CanvasTexture;
  scorchTexture: THREE.CanvasTexture;
  dispose: () => void;
}

function drawHexGrid(
  ctx: CanvasRenderingContext2D,
  size: number,
  radius: number,
  strokeStyle: string,
  lineWidth: number,
  fillFn?: (cx: number, cy: number, i: number, j: number) => string | null,
): void {
  const dx = radius * 1.5;
  const dy = radius * Math.sqrt(3);
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = strokeStyle;

  for (let row = -1; row < Math.ceil(size / dy) + 2; row++) {
    for (let col = -1; col < Math.ceil(size / dx) + 2; col++) {
      const cx = col * dx;
      const cy = row * dy + (col % 2 === 0 ? 0 : dy / 2);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        const px = cx + Math.cos(a) * radius;
        const py = cy + Math.sin(a) * radius;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      if (fillFn) {
        const f = fillFn(cx, cy, col, row);
        if (f) {
          ctx.fillStyle = f;
          ctx.fill();
        }
      }
      ctx.stroke();
    }
  }
}

export function createProceduralTextures(maxAnisotropy = 4): ProceduralTexturePack {
  const size = 512;

  // 1. Carbon-fiber / Hex-grid hull plating (Color + Bump)
  const hullCanvas = document.createElement('canvas');
  hullCanvas.width = size;
  hullCanvas.height = size;
  const hctx = hullCanvas.getContext('2d')!;
  hctx.fillStyle = '#1b2130';
  hctx.fillRect(0, 0, size, size);

  // Micro carbon weave diagonal pattern
  hctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = 0; y < size; y += 8) {
    for (let x = 0; x < size; x += 8) {
      if (((x + y) / 8) % 2 === 0) hctx.fillRect(x, y, 4, 4);
    }
  }

  // Hex hull plates with slight shade variation
  drawHexGrid(hctx, size, 28, '#0c0f18', 3.0, (_cx, _cy, c, r) => {
    const hash = Math.abs(Math.sin(c * 12.9898 + r * 78.233)) % 1;
    const v = 22 + Math.floor(hash * 18);
    return `rgb(${v}, ${v + 6}, ${v + 18})`;
  });

  // Panel rivets & beveled seams
  hctx.strokeStyle = 'rgba(130, 175, 220, 0.22)';
  hctx.lineWidth = 1.5;
  hctx.strokeRect(24, 24, size - 48, size - 48);
  hctx.strokeRect(128, 128, size - 256, size - 256);

  const hullMap = new THREE.CanvasTexture(hullCanvas);
  hullMap.colorSpace = THREE.SRGBColorSpace;
  hullMap.wrapS = THREE.RepeatWrapping;
  hullMap.wrapT = THREE.RepeatWrapping;
  hullMap.anisotropy = maxAnisotropy;

  // Hull Bump Map (linear space)
  const hullBumpCanvas = document.createElement('canvas');
  hullBumpCanvas.width = size;
  hullBumpCanvas.height = size;
  const hbctx = hullBumpCanvas.getContext('2d')!;
  hbctx.fillStyle = '#909090';
  hbctx.fillRect(0, 0, size, size);
  drawHexGrid(hbctx, size, 28, '#1e1e1e', 5.0, (_cx, _cy, c, r) => {
    const hash = Math.abs(Math.sin(c * 31.1 + r * 17.7)) % 1;
    const g = 128 + Math.floor(hash * 64);
    return `rgb(${g},${g},${g})`;
  });
  hbctx.fillStyle = '#2a2a2a';
  hbctx.fillRect(0, size * 0.48, size, 6);
  hbctx.fillRect(size * 0.48, 0, 6, size);

  const hullBumpMap = new THREE.CanvasTexture(hullBumpCanvas);
  hullBumpMap.wrapS = THREE.RepeatWrapping;
  hullBumpMap.wrapT = THREE.RepeatWrapping;
  hullBumpMap.anisotropy = maxAnisotropy;

  // 2. Circuit-trace emissive seam map
  const circuitCanvas = document.createElement('canvas');
  circuitCanvas.width = size;
  circuitCanvas.height = size;
  const cctx = circuitCanvas.getContext('2d')!;
  cctx.fillStyle = '#000000';
  cctx.fillRect(0, 0, size, size);
  cctx.strokeStyle = '#ffffff';
  cctx.lineCap = 'round';
  cctx.lineJoin = 'round';

  for (let i = 0; i < 34; i++) {
    cctx.lineWidth = i % 4 === 0 ? 3.5 : 1.8;
    let x = ((i * 73) % size);
    let y = ((i * 41) % size);
    cctx.beginPath();
    cctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      const dir = (i + s) % 4;
      const len = 36 + ((i * 19 + s * 29) % 72);
      if (dir === 0) x += len;
      else if (dir === 1) y += len;
      else if (dir === 2) x -= len;
      else y -= len;
      cctx.lineTo(x, y);
    }
    cctx.stroke();
    cctx.fillStyle = '#ffffff';
    cctx.beginPath();
    cctx.arc(x, y, i % 4 === 0 ? 5.5 : 3.2, 0, Math.PI * 2);
    cctx.fill();
  }
  drawHexGrid(cctx, size, 64, 'rgba(255,255,255,0.45)', 2.0);

  const circuitEmissiveMap = new THREE.CanvasTexture(circuitCanvas);
  circuitEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  circuitEmissiveMap.wrapS = THREE.RepeatWrapping;
  circuitEmissiveMap.wrapT = THREE.RepeatWrapping;
  circuitEmissiveMap.anisotropy = maxAnisotropy;

  // 3. Brushed industrial dark-steel armor (Bulwark & Architect)
  const armorCanvas = document.createElement('canvas');
  armorCanvas.width = size;
  armorCanvas.height = size;
  const actx = armorCanvas.getContext('2d')!;
  actx.fillStyle = '#1b1d26';
  actx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const shade = 24 + Math.floor(Math.sin(y * 0.7) * 6 + Math.random() * 10);
    actx.fillStyle = `rgb(${shade},${shade + 2},${shade + 6})`;
    actx.fillRect(0, y, size, 2);
  }
  // Panel grooves + caution corner ticks
  actx.strokeStyle = '#090a0f';
  actx.lineWidth = 6;
  actx.strokeRect(10, 10, size - 20, size - 20);
  actx.beginPath();
  actx.moveTo(0, size / 2);
  actx.lineTo(size, size / 2);
  actx.moveTo(size / 2, 0);
  actx.lineTo(size / 2, size);
  actx.stroke();

  // Rivets
  actx.fillStyle = '#525b70';
  [32, size - 32, size / 2 - 22, size / 2 + 22].forEach((px) => {
    [32, size - 32, size / 2 - 22, size / 2 + 22].forEach((py) => {
      actx.beginPath();
      actx.arc(px, py, 5, 0, Math.PI * 2);
      actx.fill();
    });
  });

  const armorMap = new THREE.CanvasTexture(armorCanvas);
  armorMap.colorSpace = THREE.SRGBColorSpace;
  armorMap.wrapS = THREE.RepeatWrapping;
  armorMap.wrapT = THREE.RepeatWrapping;
  armorMap.anisotropy = maxAnisotropy;

  const armorBumpCanvas = document.createElement('canvas');
  armorBumpCanvas.width = size;
  armorBumpCanvas.height = size;
  const abctx = armorBumpCanvas.getContext('2d')!;
  abctx.fillStyle = '#999999';
  abctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 3) {
    const v = 135 + Math.floor(Math.random() * 28);
    abctx.fillStyle = `rgb(${v},${v},${v})`;
    abctx.fillRect(0, y, size, 2);
  }
  abctx.strokeStyle = '#141414';
  abctx.lineWidth = 10;
  abctx.strokeRect(10, 10, size - 20, size - 20);
  abctx.beginPath();
  abctx.moveTo(0, size / 2);
  abctx.lineTo(size, size / 2);
  abctx.moveTo(size / 2, 0);
  abctx.lineTo(size / 2, size);
  abctx.stroke();

  const armorBumpMap = new THREE.CanvasTexture(armorBumpCanvas);
  armorBumpMap.wrapS = THREE.RepeatWrapping;
  armorBumpMap.wrapT = THREE.RepeatWrapping;
  armorBumpMap.anisotropy = maxAnisotropy;

  // 4. Radial Scorch Mark Decal Texture
  const sSize = 256;
  const scorchCanvas = document.createElement('canvas');
  scorchCanvas.width = sSize;
  scorchCanvas.height = sSize;
  const sctx = scorchCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(sSize / 2, sSize / 2, 8, sSize / 2, sSize / 2, sSize / 2);
  grad.addColorStop(0, 'rgba(6, 5, 10, 0.92)');
  grad.addColorStop(0.45, 'rgba(12, 10, 20, 0.65)');
  grad.addColorStop(0.75, 'rgba(30, 18, 42, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, sSize, sSize);

  // Radial soot streaks
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + Math.random() * 0.2;
    const len = 55 + Math.random() * 68;
    sctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    sctx.lineWidth = 4 + Math.random() * 8;
    sctx.beginPath();
    sctx.moveTo(sSize / 2, sSize / 2);
    sctx.lineTo(sSize / 2 + Math.cos(a) * len, sSize / 2 + Math.sin(a) * len);
    sctx.stroke();
  }

  const scorchTexture = new THREE.CanvasTexture(scorchCanvas);
  scorchTexture.colorSpace = THREE.SRGBColorSpace;

  return {
    hullMap,
    hullBumpMap,
    circuitEmissiveMap,
    armorMap,
    armorBumpMap,
    scorchTexture,
    dispose: () => {
      hullMap.dispose();
      hullBumpMap.dispose();
      circuitEmissiveMap.dispose();
      armorMap.dispose();
      armorBumpMap.dispose();
      scorchTexture.dispose();
    },
  };
}

/**
 * Generates a procedural dark-nebula / cyber-grid PMREM environment map
 * so metallic armor surfaces reflect vivid cyan, amber, and magenta highlights.
 */
export function createCyberEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x05060f);

  // Soft overhead cyber sky dome gradient
  const domeGeo = new THREE.SphereGeometry(24, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      void main() {
        vec3 n = normalize(vPos);
        vec3 col = mix(vec3(0.03, 0.04, 0.11), vec3(0.08, 0.14, 0.28), max(0.0, n.y));
        col += vec3(0.0, 0.28, 0.36) * exp(-pow(n.x + 0.65, 2.0) * 6.0) * 0.55;
        col += vec3(0.38, 0.18, 0.02) * exp(-pow(n.x - 0.65, 2.0) * 6.0) * 0.5;
        col += vec3(0.32, 0.02, 0.22) * exp(-pow(n.z + 0.7, 2.0) * 5.0) * 0.45;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Studio neon strip light panels for sharp metallic specular streaks
  const stripGeo = new THREE.PlaneGeometry(18, 2.4);
  const strips: Array<{ pos: [number, number, number]; rot: [number, number, number]; color: number }> = [
    { pos: [-10, 9, -6], rot: [Math.PI * 0.35, 0.6, 0], color: 0x00f0ff },
    { pos: [10, 8, -4], rot: [Math.PI * 0.35, -0.6, 0], color: 0xffb800 },
    { pos: [0, 14, 6], rot: [Math.PI * 0.5, 0, 0], color: 0xd8ecff },
    { pos: [0, 6, -14], rot: [0, 0, 0], color: 0xff007a },
  ];
  strips.forEach((s) => {
    const m = new THREE.MeshBasicMaterial({ color: s.color, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(stripGeo, m);
    mesh.position.set(...s.pos);
    mesh.rotation.set(...s.rot);
    envScene.add(mesh);
  });

  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();

  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });

  return target.texture;
}
