import * as THREE from 'three';

type WoodKind = 'mahogany' | 'rosewood' | 'maple' | 'koa' | 'ebony';

const textureCache = new Map<WoodKind, THREE.CanvasTexture>();

function createSeededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

export function getWoodTexture(kind: WoodKind): THREE.CanvasTexture {
  const cached = textureCache.get(kind);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const palettes: Record<
      WoodKind,
      { base: string; grain1: string; grain2: string; highlight: string; seed: number; curly?: boolean }
    > = {
      mahogany: {
        base: '#5c2d1e',
        grain1: '#3a180e',
        grain2: '#7a3f29',
        highlight: '#9c563a',
        seed: 101,
      },
      rosewood: {
        base: '#3b221d',
        grain1: '#241310',
        grain2: '#57322a',
        highlight: '#704338',
        seed: 202,
      },
      maple: {
        base: '#d8b282',
        grain1: '#bc915c',
        grain2: '#e8caa0',
        highlight: '#f5dec0',
        seed: 303,
      },
      koa: {
        base: '#9b5a28',
        grain1: '#633412',
        grain2: '#c87c3e',
        highlight: '#e39e5c',
        seed: 404,
        curly: true,
      },
      ebony: {
        base: '#232229',
        grain1: '#151419',
        grain2: '#33313b',
        highlight: '#454350',
        seed: 505,
      },
    };

    const p = palettes[kind];
    const rand = createSeededRandom(p.seed);

    ctx.fillStyle = p.base;
    ctx.fillRect(0, 0, 512, 512);

    // Longitudinal wood grain fibers
    for (let i = 0; i < 220; i++) {
      const x = rand() * 512;
      const width = 0.8 + rand() * 3.2;
      ctx.strokeStyle = rand() > 0.45 ? p.grain1 : p.grain2;
      ctx.globalAlpha = 0.16 + rand() * 0.28;
      ctx.lineWidth = width;
      ctx.beginPath();
      const wobble = (rand() - 0.5) * 14;
      const wobble2 = (rand() - 0.5) * 14;
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + wobble, 170, x + wobble2, 340, x + (rand() - 0.5) * 6, 512);
      ctx.stroke();
    }

    // Subtle figured curly tiger-stripe sheen for Koa
    if (p.curly) {
      for (let y = 0; y < 512; y += 16) {
        const grad = ctx.createLinearGradient(0, y, 0, y + 16);
        grad.addColorStop(0, 'rgba(255,210,150,0)');
        grad.addColorStop(0.5, 'rgba(255,205,135,0.16)');
        grad.addColorStop(1, 'rgba(30,12,0,0.08)');
        ctx.globalAlpha = 0.65;
        ctx.fillStyle = grad;
        ctx.fillRect(0, y, 512, 16);
      }
    }

    // Fine wood pores
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = p.grain1;
    for (let i = 0; i < 700; i++) {
      const px = rand() * 512;
      const py = rand() * 512;
      ctx.fillRect(px, py, 1, 4 + rand() * 14);
    }

    // Soft central highlight sheen
    const sheen = ctx.createLinearGradient(0, 0, 512, 0);
    sheen.addColorStop(0, 'rgba(0,0,0,0.22)');
    sheen.addColorStop(0.35, 'rgba(255,255,255,0.04)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.09)');
    sheen.addColorStop(0.65, 'rgba(255,255,255,0.04)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, 512, 512);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.32, 0.32);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(kind, tex);
  return tex;
}
