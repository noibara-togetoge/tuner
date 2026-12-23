import * as THREE from 'three';
import { StringSpec, TuningPreset } from '../data/instruments';
import { getWoodTexture } from './textures';

export interface PegRig {
  stringNumber: number;
  spec: StringSpec;
  group: THREE.Group;
  buttonMesh: THREE.Mesh;
  haloMesh: THREE.Mesh;
  hitTarget: THREE.Mesh;
  labelAnchor: THREE.Vector3;
  baseRotationY: number;
  pegSide: 'left' | 'right';
}

export interface StringRig {
  stringNumber: number;
  spec: StringSpec;
  /** Vibrating fretboard portion (from bottom of neck to nut) */
  fretSegment: THREE.Line;
  fretPositions: Float32Array;
  baseFretX: number;
  nutY: number;
  bottomY: number;
  /** Static headstock portion (from nut to tuning post) */
  headMesh: THREE.Mesh;
  glowMesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  lineMaterial: THREE.LineBasicMaterial;
  glowMaterial: THREE.MeshBasicMaterial;
  baseColor: THREE.Color;
  wasVibrating: boolean;
}

export interface HeadstockModel {
  root: THREE.Group;
  pegs: Map<number, PegRig>;
  strings: Map<number, StringRig>;
  /** For chromatic tuning fork model */
  chromaticFork?: {
    prongs: THREE.Mesh;
    halo: THREE.Mesh;
    haloMat: THREE.MeshBasicMaterial;
    innerRing: THREE.Mesh;
    innerRingMat: THREE.MeshBasicMaterial;
  };
  dispose: () => void;
}

const STRING_SEGMENTS = 28;

function createGuitarHeadstockShape(): THREE.Shape {
  // Classic refined 3+3 open-book / studio acoustic-electric silhouette
  const s = new THREE.Shape();
  s.moveTo(-0.76, 0.0);
  s.bezierCurveTo(-0.84, 0.35, -1.16, 0.62, -1.2, 1.05);
  s.lineTo(-1.14, 3.05);
  s.bezierCurveTo(-1.12, 3.45, -0.78, 3.68, -0.32, 3.62);
  // Subtle open-book dip at crown
  s.bezierCurveTo(-0.14, 3.59, -0.05, 3.52, 0.0, 3.47);
  s.bezierCurveTo(0.05, 3.52, 0.14, 3.59, 0.32, 3.62);
  s.bezierCurveTo(0.78, 3.68, 1.12, 3.45, 1.14, 3.05);
  s.lineTo(1.2, 1.05);
  s.bezierCurveTo(1.16, 0.62, 0.84, 0.35, 0.76, 0.0);
  s.closePath();
  return s;
}

function createBass4InlineShape(): THREE.Shape {
  // Iconic long Fender/modern bass headstock silhouette (4-inline on left)
  const s = new THREE.Shape();
  s.moveTo(-0.72, 0.0);
  s.bezierCurveTo(-0.98, 0.35, -1.16, 0.75, -1.14, 1.45);
  s.lineTo(-1.02, 3.55);
  s.bezierCurveTo(-1.0, 4.28, -0.58, 4.72, 0.02, 4.72);
  s.bezierCurveTo(0.68, 4.72, 0.98, 4.24, 0.86, 3.62);
  s.bezierCurveTo(0.76, 3.12, 0.48, 2.75, 0.5, 2.1);
  s.bezierCurveTo(0.52, 1.32, 0.78, 0.65, 0.72, 0.0);
  s.closePath();
  return s;
}

function createBass5Shape(): THREE.Shape {
  // Modern 4+1 5-string bass headstock (4 left, 1 right)
  const s = new THREE.Shape();
  s.moveTo(-0.82, 0.0);
  s.bezierCurveTo(-1.08, 0.35, -1.26, 0.78, -1.24, 1.4);
  s.lineTo(-1.08, 3.6);
  s.bezierCurveTo(-1.04, 4.3, -0.55, 4.65, 0.04, 4.62);
  s.bezierCurveTo(0.62, 4.58, 0.96, 4.1, 0.86, 3.4);
  s.bezierCurveTo(0.78, 2.85, 0.85, 2.0, 1.18, 1.32);
  s.bezierCurveTo(1.26, 0.92, 1.05, 0.35, 0.82, 0.0);
  s.closePath();
  return s;
}

function createUkuleleHeadstockShape(): THREE.Shape {
  // Compact graceful Hawaiian Koa 2+2 ukulele headstock
  const s = new THREE.Shape();
  s.moveTo(-0.56, 0.0);
  s.bezierCurveTo(-0.66, 0.35, -0.92, 0.62, -0.94, 1.02);
  s.lineTo(-0.98, 2.42);
  s.bezierCurveTo(-0.98, 2.86, -0.55, 3.16, 0.0, 3.18);
  s.bezierCurveTo(0.55, 3.16, 0.98, 2.86, 0.98, 2.42);
  s.lineTo(0.94, 1.02);
  s.bezierCurveTo(0.92, 0.62, 0.66, 0.35, 0.56, 0.0);
  s.closePath();
  return s;
}

function createCloverLeafButtonGeo(scale = 1): THREE.ExtrudeGeometry {
  // Classic bass elephant-ear / clover tuning key
  const s = new THREE.Shape();
  s.moveTo(0, -0.14 * scale);
  s.bezierCurveTo(0.18 * scale, -0.2 * scale, 0.45 * scale, -0.44 * scale, 0.68 * scale, -0.34 * scale);
  s.bezierCurveTo(0.84 * scale, -0.26 * scale, 0.84 * scale, -0.04 * scale, 0.78 * scale, 0);
  s.bezierCurveTo(0.84 * scale, 0.04 * scale, 0.84 * scale, 0.26 * scale, 0.68 * scale, 0.34 * scale);
  s.bezierCurveTo(0.45 * scale, 0.44 * scale, 0.18 * scale, 0.2 * scale, 0, 0.14 * scale);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, {
    depth: 0.08 * scale,
    bevelEnabled: true,
    bevelThickness: 0.025 * scale,
    bevelSize: 0.025 * scale,
    bevelSegments: 3,
  });
}

function createDiecastButtonGeo(scale = 1): THREE.ExtrudeGeometry {
  // Sleek Grover-style kidney bean guitar/ukulele tuner key
  const s = new THREE.Shape();
  s.moveTo(0, -0.11 * scale);
  s.bezierCurveTo(0.16 * scale, -0.24 * scale, 0.46 * scale, -0.28 * scale, 0.54 * scale, -0.1 * scale);
  s.bezierCurveTo(0.58 * scale, 0, 0.58 * scale, 0, 0.54 * scale, 0.1 * scale);
  s.bezierCurveTo(0.46 * scale, 0.28 * scale, 0.16 * scale, 0.24 * scale, 0, 0.11 * scale);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, {
    depth: 0.1 * scale,
    bevelEnabled: true,
    bevelThickness: 0.03 * scale,
    bevelSize: 0.025 * scale,
    bevelSegments: 3,
  });
}

function createCylinderBetween(
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  radius: number,
  material: THREE.Material
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, 10);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(p1).add(p2).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

export function buildChromaticModel(): HeadstockModel {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Sculptural Studio Tuning Fork
  const metalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdbe4f0,
      metalness: 0.92,
      roughness: 0.18,
    })
  );

  // U-shaped prongs built via TubeGeometry along CatmullRomCurve3
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.48, 2.2, 0),
    new THREE.Vector3(-0.48, 0.5, 0),
    new THREE.Vector3(-0.42, -0.25, 0),
    new THREE.Vector3(0, -0.58, 0),
    new THREE.Vector3(0.42, -0.25, 0),
    new THREE.Vector3(0.48, 0.5, 0),
    new THREE.Vector3(0.48, 2.2, 0),
  ]);
  const prongGeo = track(new THREE.TubeGeometry(curve, 64, 0.125, 16, false));
  const prongs = new THREE.Mesh(prongGeo, metalMat);
  root.add(prongs);

  // End caps for prongs
  const capGeo = track(new THREE.SphereGeometry(0.125, 16, 12));
  const capL = new THREE.Mesh(capGeo, metalMat);
  capL.position.set(-0.48, 2.2, 0);
  const capR = new THREE.Mesh(capGeo, metalMat);
  capR.position.set(0.48, 2.2, 0);
  root.add(capL, capR);

  // Stem & base ball
  const stemGeo = track(new THREE.CylinderGeometry(0.11, 0.12, 1.6, 20));
  const stem = new THREE.Mesh(stemGeo, metalMat);
  stem.position.set(0, -1.38, 0);
  const baseGeo = track(new THREE.SphereGeometry(0.22, 20, 16));
  const base = new THREE.Mesh(baseGeo, metalMat);
  base.position.set(0, -2.18, 0);
  root.add(stem, base);

  // Outer resonance halo ring
  const haloGeo = track(new THREE.TorusGeometry(1.68, 0.032, 16, 96));
  const haloMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
    })
  );
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.set(0, 0.65, -0.15);
  root.add(halo);

  // Inner subtle frequency ring
  const innerRingGeo = track(new THREE.TorusGeometry(1.18, 0.018, 12, 72));
  const innerRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.32,
    })
  );
  const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  innerRing.position.set(0, 0.65, -0.15);
  root.add(innerRing);

  root.position.set(0, 0.45, 0);

  return {
    root,
    pegs: new Map(),
    strings: new Map(),
    chromaticFork: {
      prongs,
      halo,
      haloMat,
      innerRing,
      innerRingMat,
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export function buildHeadstockModel(tuning: TuningPreset): HeadstockModel {
  const root = new THREE.Group();
  const pegs = new Map<number, PegRig>();
  const strings = new Map<number, StringRig>();
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const style = tuning.headstockStyle;
  const isBass = style === 'bass-4inline' || style === 'bass-4plus1';
  const isUke = style === 'ukulele-2x2';

  // Dimensions & styling per instrument
  const nutWidth = isUke ? 1.12 : isBass ? (style === 'bass-4plus1' ? 1.62 : 1.42) : 1.52;
  const neckBottomY = -3.4;
  const headstockDepth = isUke ? 0.24 : 0.30;

  // Materials
  const headWoodTex = getWoodTexture(isUke ? 'koa' : isBass ? 'maple' : 'mahogany');
  const fretboardTex = getWoodTexture(isBass ? 'ebony' : 'rosewood');
  const neckBackTex = getWoodTexture(isUke ? 'koa' : isBass ? 'maple' : 'mahogany');

  const headMat = track(
    new THREE.MeshStandardMaterial({
      map: headWoodTex,
      roughness: isBass ? 0.42 : 0.32,
      metalness: 0.05,
    })
  );

  const fretboardMat = track(
    new THREE.MeshStandardMaterial({
      map: fretboardTex,
      roughness: 0.58,
      metalness: 0.04,
    })
  );

  const neckBackMat = track(
    new THREE.MeshStandardMaterial({
      map: neckBackTex,
      roughness: 0.45,
      metalness: 0.05,
    })
  );

  const chromeMat = track(
    new THREE.MeshStandardMaterial({
      color: isUke ? 0xeef2f7 : 0xd8dee9,
      metalness: 0.9,
      roughness: 0.18,
    })
  );

  const goldAccentMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd9b56c,
      metalness: 0.85,
      roughness: 0.24,
    })
  );

  const boneNutMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf4ede0,
      roughness: 0.35,
      metalness: 0.04,
    })
  );

  const fretWireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd4dbe5,
      metalness: 0.88,
      roughness: 0.22,
    })
  );

  const inlayMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.2,
      metalness: 0.25,
      emissive: 0x334155,
      emissiveIntensity: 0.15,
    })
  );

  // 1. Headstock Slab (Extruded silhouette with smooth bevel)
  const headShape =
    style === 'bass-4inline'
      ? createBass4InlineShape()
      : style === 'bass-4plus1'
        ? createBass5Shape()
        : style === 'ukulele-2x2'
          ? createUkuleleHeadstockShape()
          : createGuitarHeadstockShape();

  const headGeo = track(
    new THREE.ExtrudeGeometry(headShape, {
      depth: headstockDepth,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.04,
      bevelSegments: 4,
    })
  );
  // Center slab along Z slightly behind nut plane (front face at z = 0)
  headGeo.translate(0, 0, -headstockDepth);
  const headMesh = new THREE.Mesh(headGeo, headMat);
  root.add(headMesh);

  // Decorative studio inlay badge on headstock crown
  const badgeGeo = track(new THREE.RingGeometry(0.11, 0.15, 24));
  const badgeMesh = new THREE.Mesh(badgeGeo, isUke ? inlayMat : goldAccentMat);
  badgeMesh.position.set(
    style === 'bass-4inline' ? -0.18 : 0,
    isUke ? 2.68 : isBass ? 3.92 : 3.05,
    0.052
  );
  root.add(badgeMesh);

  // Truss rod cover for Guitar
  if (style === 'guitar-3x3') {
    const trShape = new THREE.Shape();
    trShape.moveTo(-0.18, 0.16);
    trShape.lineTo(0.18, 0.16);
    trShape.lineTo(0.09, 0.72);
    trShape.lineTo(-0.09, 0.72);
    trShape.closePath();
    const trGeo = track(new THREE.ExtrudeGeometry(trShape, { depth: 0.025, bevelEnabled: false }));
    const trMat = track(
      new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.35, metalness: 0.1 })
    );
    const trMesh = new THREE.Mesh(trGeo, trMat);
    trMesh.position.set(0, 0, 0.045);
    root.add(trMesh);
  }

  // 2. Neck & Fretboard extending downward from y = 0 to neckBottomY
  const neckLen = Math.abs(neckBottomY);
  const bottomWidth = nutWidth * 1.14;

  // Tapered fretboard shape
  const fbShape = new THREE.Shape();
  fbShape.moveTo(-nutWidth / 2, 0);
  fbShape.lineTo(nutWidth / 2, 0);
  fbShape.lineTo(bottomWidth / 2, neckBottomY);
  fbShape.lineTo(-bottomWidth / 2, neckBottomY);
  fbShape.closePath();

  const fbGeo = track(
    new THREE.ExtrudeGeometry(fbShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2,
    })
  );
  fbGeo.translate(0, 0, -0.06);
  const fbMesh = new THREE.Mesh(fbGeo, fretboardMat);
  root.add(fbMesh);

  // Rounded neck back strictly behind the fretboard (-Z hemisphere: theta from PI/2 through PI to 3PI/2)
  const neckBackGeo = track(
    new THREE.CylinderGeometry(
      nutWidth * 0.49,
      bottomWidth * 0.49,
      neckLen,
      24,
      1,
      false,
      Math.PI * 0.5,
      Math.PI
    )
  );
  const neckBackMesh = new THREE.Mesh(neckBackGeo, neckBackMat);
  neckBackMesh.position.set(0, neckBottomY / 2, -0.06);
  neckBackMesh.scale.set(1, 1, 0.65);
  root.add(neckBackMesh);

  // 3. Bone Nut at y = 0
  const nutGeo = track(new THREE.BoxGeometry(nutWidth + 0.02, 0.11, 0.16));
  const nutMesh = new THREE.Mesh(nutGeo, boneNutMat);
  nutMesh.position.set(0, 0.02, 0.09);
  root.add(nutMesh);

  // 4. Fret Wires + Pearloid Fret Inlays
  const fretYs = isBass
    ? [-0.95, -1.85, -2.7]
    : isUke
      ? [-0.62, -1.2, -1.75, -2.27, -2.76, -3.22]
      : [-0.76, -1.48, -2.16, -2.8, -3.38];

  fretYs.forEach((fy, idx) => {
    const t = Math.abs(fy) / neckLen;
    const widthAtFret = THREE.MathUtils.lerp(nutWidth, bottomWidth, t);
    const fretGeo = track(new THREE.CylinderGeometry(0.018, 0.018, widthAtFret - 0.02, 8));
    fretGeo.rotateZ(Math.PI / 2);
    const fretMesh = new THREE.Mesh(fretGeo, fretWireMat);
    fretMesh.position.set(0, fy, 0.098);
    root.add(fretMesh);

    // Pearloid dot inlay on 3rd fret (index 2) and 5th fret (index 4)
    if (idx === 2 || idx === 4) {
      const prevY = fretYs[idx - 1];
      const midY = (fy + prevY) * 0.5;
      const dotGeo = track(new THREE.CylinderGeometry(0.085, 0.085, 0.01, 20));
      dotGeo.rotateX(Math.PI / 2);
      const dot = new THREE.Mesh(dotGeo, inlayMat);
      dot.position.set(0, midY, 0.097);
      root.add(dot);
    }
  });

  // 5. Tuning Pegs & Strings
  const buttonGeo = track(
    isBass
      ? createCloverLeafButtonGeo(0.95)
      : isUke
        ? createDiecastButtonGeo(0.8)
        : createDiecastButtonGeo(0.92)
  );
  const postGeo = track(new THREE.CylinderGeometry(isBass ? 0.105 : 0.072, isBass ? 0.105 : 0.072, 0.34, 16));
  postGeo.rotateX(Math.PI / 2);
  const bushingGeo = track(new THREE.CylinderGeometry(isBass ? 0.165 : 0.115, isBass ? 0.18 : 0.125, 0.06, 18));
  bushingGeo.rotateX(Math.PI / 2);
  const shaftGeo = track(new THREE.CylinderGeometry(0.042, 0.042, 0.42, 10));
  shaftGeo.rotateZ(Math.PI / 2);
  const haloGeo = track(new THREE.TorusGeometry(isBass ? 0.42 : 0.31, 0.032, 14, 40));
  const hitGeo = track(new THREE.SphereGeometry(isBass ? 0.54 : 0.42, 12, 12));
  const hitMat = track(new THREE.MeshBasicMaterial({ visible: false }));

  const count = tuning.strings.length;
  const nutEdgeMargin = isUke ? 0.13 : 0.16;

  // Helper to compute exact 3D post coordinate for each string
  const getPostCoords = (s: StringSpec): { post: THREE.Vector3; buttonDir: number; buttonX: number } => {
    if (style === 'guitar-3x3') {
      const yLevels = [1.08, 1.92, 2.76];
      const y = yLevels[s.pegOrder] ?? 1.08;
      const xSign = s.pegSide === 'left' ? -1 : 1;
      const x = xSign * (0.72 - s.pegOrder * 0.03);
      return {
        post: new THREE.Vector3(x, y, 0.14),
        buttonDir: xSign,
        buttonX: xSign * 1.18,
      };
    }
    if (style === 'bass-4inline') {
      const yLevels = [1.05, 1.96, 2.86, 3.74];
      const y = yLevels[s.pegOrder] ?? 1.05;
      const x = -0.64 + s.pegOrder * 0.08;
      return {
        post: new THREE.Vector3(x, y, 0.16),
        buttonDir: -1,
        buttonX: -1.1,
      };
    }
    if (style === 'bass-4plus1') {
      if (s.pegSide === 'left') {
        const yLevels = [1.02, 1.9, 2.78, 3.64];
        const y = yLevels[s.pegOrder] ?? 1.02;
        const x = -0.74 + s.pegOrder * 0.09;
        return {
          post: new THREE.Vector3(x, y, 0.16),
          buttonDir: -1,
          buttonX: -1.2,
        };
      }
      return {
        post: new THREE.Vector3(0.68, 1.12, 0.16),
        buttonDir: 1,
        buttonX: 1.16,
      };
    }
    // Ukulele 2+2
    const yLevels = [1.15, 2.15];
    const y = yLevels[s.pegOrder] ?? 1.15;
    const xSign = s.pegSide === 'left' ? -1 : 1;
    const x = xSign * 0.56;
    return {
      post: new THREE.Vector3(x, y, 0.12),
      buttonDir: xSign,
      buttonX: xSign * 0.96,
    };
  };

  tuning.strings.forEach((spec, idx) => {
    const frac = count > 1 ? idx / (count - 1) : 0.5;
    const nutX = THREE.MathUtils.lerp(
      -nutWidth / 2 + nutEdgeMargin,
      nutWidth / 2 - nutEdgeMargin,
      frac
    );
    const bottomX = THREE.MathUtils.lerp(
      -bottomWidth / 2 + nutEdgeMargin * 1.05,
      bottomWidth / 2 - nutEdgeMargin * 1.05,
      frac
    );

    const { post, buttonDir, buttonX } = getPostCoords(spec);

    // Tuning post & bushing on headstock face
    const postMesh = new THREE.Mesh(postGeo, chromeMat);
    postMesh.position.set(post.x, post.y, 0.08);
    const bushingMesh = new THREE.Mesh(bushingGeo, chromeMat);
    bushingMesh.position.set(post.x, post.y, 0.045);
    root.add(postMesh, bushingMesh);

    // Animated Peg Key Assembly on headstock side
    const pegGroup = new THREE.Group();
    pegGroup.position.set(buttonX, post.y, -headstockDepth * 0.48);

    const shaft = new THREE.Mesh(shaftGeo, chromeMat);
    shaft.position.set(buttonDir * 0.14, 0, 0);
    pegGroup.add(shaft);

    const pegMat = track(
      new THREE.MeshStandardMaterial({
        color: isUke ? 0xf2eee6 : 0xe2e8f0,
        metalness: isUke ? 0.15 : 0.88,
        roughness: isUke ? 0.25 : 0.2,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0,
      })
    );

    const buttonMesh = new THREE.Mesh(buttonGeo, pegMat);
    // Orient button outward from headstock side
    if (buttonDir < 0) {
      buttonMesh.rotation.y = Math.PI;
      buttonMesh.position.set(-0.28, 0, 0.04);
    } else {
      buttonMesh.position.set(0.28, 0, -0.04);
    }
    pegGroup.add(buttonMesh);

    // Emissive visual halo around active peg
    const haloMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0,
        depthTest: false,
      })
    );
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.position.set(buttonDir * 0.58, 0, 0);
    haloMesh.rotation.y = Math.PI * 0.14 * buttonDir;
    pegGroup.add(haloMesh);

    // Generous invisible raycast target for easy tapping on mobile
    const hitTarget = new THREE.Mesh(hitGeo, hitMat);
    hitTarget.position.set(buttonDir * 0.52, 0, 0);
    hitTarget.userData = { stringNumber: spec.stringNumber };
    pegGroup.add(hitTarget);

    root.add(pegGroup);

    const labelAnchor = new THREE.Vector3(
      buttonX + buttonDir * (isBass ? 1.18 : isUke ? 0.96 : 1.06),
      post.y,
      0.08
    );

    pegs.set(spec.stringNumber, {
      stringNumber: spec.stringNumber,
      spec,
      group: pegGroup,
      buttonMesh,
      haloMesh,
      hitTarget,
      labelAnchor,
      baseRotationY: buttonMesh.rotation.y,
      pegSide: spec.pegSide,
    });

    // Metallic / Nylon String Material
    const isWound =
      (style === 'guitar-3x3' && spec.stringNumber >= 4) || isBass;
    const baseHex = isUke
      ? 0xe8edf5
      : isWound
        ? isBass
          ? 0xbec7d5
          : 0xd4a46a // Phosphor bronze wound acoustic/hybrid tone
        : 0xdce4ee;

    const baseColor = new THREE.Color(baseHex);
    const stringMat = track(
      new THREE.MeshStandardMaterial({
        color: baseColor.clone(),
        metalness: isUke ? 0.08 : 0.82,
        roughness: isUke ? 0.35 : 0.25,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0,
      })
    );

    const radius = (isBass ? 0.022 : 0.012) + spec.gauge * (isBass ? 0.028 : 0.015);
    const nutPoint = new THREE.Vector3(nutX, 0.02, 0.175);
    const postPoint = new THREE.Vector3(post.x, post.y, 0.18);

    // Headstock string segment (nut -> post)
    const headStrMesh = createCylinderBetween(nutPoint, postPoint, radius, stringMat);
    track(headStrMesh.geometry);
    headStrMesh.userData = { stringNumber: spec.stringNumber };
    root.add(headStrMesh);

    // Fretboard glow core cylinder (bottom -> nut) for crisp visibility & active glow
    const bottomPoint = new THREE.Vector3(bottomX, neckBottomY, 0.175);
    const glowMat = track(
      new THREE.MeshBasicMaterial({
        color: baseHex,
        transparent: true,
        opacity: 0.0,
      })
    );
    const glowMesh = createCylinderBetween(bottomPoint, nutPoint, radius * 2.7, glowMat);
    track(glowMesh.geometry);
    glowMesh.userData = { stringNumber: spec.stringNumber };
    root.add(glowMesh);

    // High-resolution multi-segment vibrating string over the fretboard
    const fretPositions = new Float32Array((STRING_SEGMENTS + 1) * 3);
    for (let i = 0; i <= STRING_SEGMENTS; i++) {
      const t = i / STRING_SEGMENTS;
      fretPositions[i * 3] = THREE.MathUtils.lerp(bottomX, nutX, t);
      fretPositions[i * 3 + 1] = THREE.MathUtils.lerp(neckBottomY, 0.02, t);
      fretPositions[i * 3 + 2] = 0.178;
    }
    const lineGeo = track(new THREE.BufferGeometry());
    lineGeo.setAttribute('position', new THREE.BufferAttribute(fretPositions, 3));
    const lineMat = track(
      new THREE.LineBasicMaterial({
        color: baseColor.clone(),
        linewidth: 2,
      })
    );
    const fretLine = new THREE.Line(lineGeo, lineMat);
    root.add(fretLine);

    // Also add solid physical fretboard cylinder so thick bass/guitar strings look weighty
    const solidFretMesh = createCylinderBetween(bottomPoint, nutPoint, radius, stringMat);
    track(solidFretMesh.geometry);
    solidFretMesh.userData = { stringNumber: spec.stringNumber };
    root.add(solidFretMesh);

    strings.set(spec.stringNumber, {
      stringNumber: spec.stringNumber,
      spec,
      fretSegment: fretLine,
      fretPositions,
      baseFretX: (bottomX + nutX) * 0.5,
      nutY: 0.02,
      bottomY: neckBottomY,
      headMesh: headStrMesh,
      glowMesh,
      material: stringMat,
      lineMaterial: lineMat,
      glowMaterial: glowMat,
      baseColor,
      wasVibrating: false,
    });
  });

  // Center the headstock + upper fretboard cleanly in the camera viewport
  const verticalOffset = isBass ? -0.92 : isUke ? -0.18 : -0.42;
  root.position.set(0, verticalOffset, 0);

  return {
    root,
    pegs,
    strings,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
