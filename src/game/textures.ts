import * as THREE from 'three';

export interface ProceduralTexturePack {
  hullMap: THREE.CanvasTexture;
  hullBumpMap: THREE.CanvasTexture;
  circuitEmissiveMap: THREE.CanvasTexture;
  armorMap: THREE.CanvasTexture;
  armorBumpMap: THREE.CanvasTexture;
  scorchTexture: THREE.CanvasTexture;
  rockMap: THREE.CanvasTexture;
  rockBumpMap: THREE.CanvasTexture;
  bioChitinMap: THREE.CanvasTexture;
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
  hctx.fillStyle = '#bccbe0';
  hctx.fillRect(0, 0, size, size);

  // Micro carbon weave diagonal pattern
  hctx.fillStyle = 'rgba(255,255,255,0.09)';
  for (let y = 0; y < size; y += 8) {
    for (let x = 0; x < size; x += 8) {
      if (((x + y) / 8) % 2 === 0) hctx.fillRect(x, y, 4, 4);
    }
  }

  // Hex hull plates with subtle panel luminance variation
  drawHexGrid(hctx, size, 28, '#5a6b84', 2.6, (_cx, _cy, c, r) => {
    const hash = Math.abs(Math.sin(c * 12.9898 + r * 78.233)) % 1;
    const v = 165 + Math.floor(hash * 55);
    return `rgb(${v}, ${Math.min(255, v + 8)}, ${Math.min(255, v + 18)})`;
  });

  // Panel rivets & beveled seams
  hctx.strokeStyle = 'rgba(235, 245, 255, 0.45)';
  hctx.lineWidth = 2.0;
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
  actx.fillStyle = '#c4ccd8';
  actx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const shade = 172 + Math.floor(Math.sin(y * 0.7) * 14 + Math.random() * 20);
    actx.fillStyle = `rgb(${shade},${Math.min(255, shade + 4)},${Math.min(255, shade + 10)})`;
    actx.fillRect(0, y, size, 2);
  }
  // Panel grooves + crisp beveled highlights
  actx.strokeStyle = '#6d788b';
  actx.lineWidth = 5;
  actx.strokeRect(10, 10, size - 20, size - 20);
  actx.beginPath();
  actx.moveTo(0, size / 2);
  actx.lineTo(size, size / 2);
  actx.moveTo(size / 2, 0);
  actx.lineTo(size / 2, size);
  actx.stroke();

  // Rivets
  actx.fillStyle = '#eef4ff';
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

  // 5. Cratered Asteroid / Meteor Rock (Color + Bump)
  const rockCanvas = document.createElement('canvas');
  rockCanvas.width = size;
  rockCanvas.height = size;
  const rctx = rockCanvas.getContext('2d')!;
  rctx.fillStyle = '#a8a098';
  rctx.fillRect(0, 0, size, size);

  const rockBumpCanvas = document.createElement('canvas');
  rockBumpCanvas.width = size;
  rockBumpCanvas.height = size;
  const rbctx = rockBumpCanvas.getContext('2d')!;
  rbctx.fillStyle = '#808080';
  rbctx.fillRect(0, 0, size, size);

  // Coarse basalt mineral patches
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const rad = 8 + Math.random() * 28;
    const tone = 115 + Math.floor(Math.random() * 78);
    const warm = Math.floor(Math.random() * 22);
    rctx.fillStyle = `rgba(${Math.min(255, tone + warm)}, ${Math.min(255, tone + 8)}, ${tone}, 0.45)`;
    rctx.beginPath();
    rctx.arc(x, y, rad, 0, Math.PI * 2);
    rctx.fill();

    const bt = 80 + Math.floor(Math.random() * 100);
    rbctx.fillStyle = `rgba(${bt}, ${bt}, ${bt}, 0.4)`;
    rbctx.beginPath();
    rbctx.arc(x, y, rad * 0.9, 0, Math.PI * 2);
    rbctx.fill();
  }

  // Impact craters with raised rims
  for (let i = 0; i < 36; i++) {
    const cx = Math.random() * size;
    const cy = Math.random() * size;
    const cr = 10 + Math.random() * 34;

    const cg = rctx.createRadialGradient(cx - cr * 0.15, cy - cr * 0.15, cr * 0.1, cx, cy, cr);
    cg.addColorStop(0, 'rgba(65, 58, 55, 0.88)');
    cg.addColorStop(0.72, 'rgba(115, 108, 102, 0.5)');
    cg.addColorStop(0.88, 'rgba(215, 205, 195, 0.65)');
    cg.addColorStop(1, 'rgba(168, 160, 152, 0)');
    rctx.fillStyle = cg;
    rctx.beginPath();
    rctx.arc(cx, cy, cr, 0, Math.PI * 2);
    rctx.fill();

    const bg = rbctx.createRadialGradient(cx, cy, cr * 0.05, cx, cy, cr);
    bg.addColorStop(0, 'rgba(18, 18, 18, 0.9)');
    bg.addColorStop(0.68, 'rgba(65, 65, 65, 0.65)');
    bg.addColorStop(0.86, 'rgba(220, 220, 220, 0.78)');
    bg.addColorStop(1, 'rgba(128, 128, 128, 0)');
    rbctx.fillStyle = bg;
    rbctx.beginPath();
    rbctx.arc(cx, cy, cr, 0, Math.PI * 2);
    rbctx.fill();
  }

  // Subtle glowing magma fissures inside deep rock
  rctx.strokeStyle = 'rgba(255, 110, 42, 0.22)';
  rctx.lineWidth = 1.6;
  for (let i = 0; i < 14; i++) {
    let x = Math.random() * size;
    let y = Math.random() * size;
    rctx.beginPath();
    rctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (Math.random() - 0.5) * 65;
      y += (Math.random() - 0.5) * 65;
      rctx.lineTo(x, y);
    }
    rctx.stroke();
  }

  const rockMap = new THREE.CanvasTexture(rockCanvas);
  rockMap.colorSpace = THREE.SRGBColorSpace;
  rockMap.wrapS = THREE.RepeatWrapping;
  rockMap.wrapT = THREE.RepeatWrapping;
  rockMap.anisotropy = maxAnisotropy;

  const rockBumpMap = new THREE.CanvasTexture(rockBumpCanvas);
  rockBumpMap.wrapS = THREE.RepeatWrapping;
  rockBumpMap.wrapT = THREE.RepeatWrapping;
  rockBumpMap.anisotropy = maxAnisotropy;

  // 6. Alien Bio-Chitin Carapace texture (Bio-Wasp Swarmers)
  const bioCanvas = document.createElement('canvas');
  bioCanvas.width = size;
  bioCanvas.height = size;
  const bctx = bioCanvas.getContext('2d')!;
  const bioGrad = bctx.createLinearGradient(0, 0, 0, size);
  bioGrad.addColorStop(0, '#102826');
  bioGrad.addColorStop(0.5, '#1d1632');
  bioGrad.addColorStop(1, '#0e241f');
  bctx.fillStyle = bioGrad;
  bctx.fillRect(0, 0, size, size);

  // Segmented overlapping carapace bands
  for (let y = 0; y < size; y += 36) {
    const segGrad = bctx.createLinearGradient(0, y, 0, y + 36);
    segGrad.addColorStop(0, 'rgba(60, 255, 165, 0.28)');
    segGrad.addColorStop(0.28, 'rgba(20, 46, 44, 0.72)');
    segGrad.addColorStop(0.85, 'rgba(255, 20, 128, 0.22)');
    segGrad.addColorStop(1, 'rgba(6, 10, 14, 0.92)');
    bctx.fillStyle = segGrad;
    bctx.fillRect(0, y, size, 36);

    bctx.strokeStyle = 'rgba(110, 255, 185, 0.35)';
    bctx.lineWidth = 2;
    bctx.beginPath();
    for (let x = 0; x <= size; x += 32) {
      const oy = y + Math.sin((x / size) * Math.PI * 6) * 5;
      if (x === 0) bctx.moveTo(x, oy);
      else bctx.lineTo(x, oy);
    }
    bctx.stroke();
  }

  const bioChitinMap = new THREE.CanvasTexture(bioCanvas);
  bioChitinMap.colorSpace = THREE.SRGBColorSpace;
  bioChitinMap.wrapS = THREE.RepeatWrapping;
  bioChitinMap.wrapT = THREE.RepeatWrapping;
  bioChitinMap.anisotropy = maxAnisotropy;

  return {
    hullMap,
    hullBumpMap,
    circuitEmissiveMap,
    armorMap,
    armorBumpMap,
    scorchTexture,
    rockMap,
    rockBumpMap,
    bioChitinMap,
    dispose: () => {
      hullMap.dispose();
      hullBumpMap.dispose();
      circuitEmissiveMap.dispose();
      armorMap.dispose();
      armorBumpMap.dispose();
      scorchTexture.dispose();
      rockMap.dispose();
      rockBumpMap.dispose();
      bioChitinMap.dispose();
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
        vec3 col = mix(vec3(0.08, 0.12, 0.24), vec3(0.28, 0.42, 0.68), max(0.0, n.y));
        col += vec3(0.0, 0.48, 0.62) * exp(-pow(n.x + 0.65, 2.0) * 4.5) * 0.72;
        col += vec3(0.62, 0.36, 0.08) * exp(-pow(n.x - 0.65, 2.0) * 4.5) * 0.65;
        col += vec3(0.55, 0.10, 0.42) * exp(-pow(n.z + 0.7, 2.0) * 4.0) * 0.58;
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
