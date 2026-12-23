import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { InstrumentId, TuningPreset, midiToFrequency } from '../data/instruments';
import {
  HeadstockModel,
  buildChromaticModel,
  buildHeadstockModel,
} from '../three/buildHeadstock';

export interface Instrument3DStageProps {
  instrumentId: InstrumentId;
  tuning: TuningPreset;
  a4Freq: number;
  /** Currently active string number (auto-detected or manually locked) */
  activeStringNumber: number | null;
  /** Manually locked string number (null if auto mode) */
  lockedStringNumber: number | null;
  /** Current cents offset from target (-50..+50, null if silent) */
  cents: number | null;
  /** Whether a pitch is actively sounding right now */
  isActive: boolean;
  /** Real-time normalized input level (0..1) for string vibration */
  inputLevel: number;
  /** Callback when user clicks a 3D peg or floating peg pill */
  onSelectString: (stringNumber: number) => void;
}

const COLOR_IN_TUNE = new THREE.Color(0x10b981);
const COLOR_FLAT = new THREE.Color(0xf59e0b);
const COLOR_SHARP = new THREE.Color(0x38bdf8);
const COLOR_LOCKED = new THREE.Color(0x94a3b8);
const COLOR_BLACK = new THREE.Color(0x000000);

export const Instrument3DStage: React.FC<Instrument3DStageProps> = ({
  instrumentId,
  tuning,
  a4Freq,
  activeStringNumber,
  lockedStringNumber,
  cents,
  isActive,
  inputLevel,
  onSelectString,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const pillRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const [hoveredString, setHoveredString] = useState<number | null>(null);
  const [webglError, setWebglError] = useState(false);

  // Keep live tuner state in a ref so the 60fps Three.js loop never tears down
  const liveRef = useRef({
    activeStringNumber,
    lockedStringNumber,
    cents,
    isActive,
    inputLevel,
    hoveredString,
    a4Freq,
    onSelectString,
  });

  useEffect(() => {
    liveRef.current = {
      activeStringNumber,
      lockedStringNumber,
      cents,
      isActive,
      inputLevel,
      hoveredString,
      a4Freq,
      onSelectString,
    };
  }, [
    activeStringNumber,
    lockedStringNumber,
    cents,
    isActive,
    inputLevel,
    hoveredString,
    a4Freq,
    onSelectString,
  ]);

  useEffect(() => {
    const stage = stageRef.current;
    const canvasHost = canvasHostRef.current;
    if (!stage || !canvasHost) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    setWebglError(false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.32;
    canvasHost.innerHTML = '';
    canvasHost.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    const onContextRestored = () => {
      setWebglError(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();

    const isBass =
      tuning.headstockStyle === 'bass-4inline' ||
      tuning.headstockStyle === 'bass-4plus1';
    const isUke = tuning.headstockStyle === 'ukulele-2x2';

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
    camera.lookAt(0, 0.25, 0);

    // Rich Studio 3-point + Rim lighting so wood grain, frets, strings, and chrome pop cleanly
    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x243044, 1.25);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff8ed, 2.5);
    keyLight.position.set(4.5, 6.5, 8.5);
    scene.add(keyLight);

    const frontFill = new THREE.DirectionalLight(0xdbeafe, 0.95);
    frontFill.position.set(-3.5, 2.5, 6.5);
    scene.add(frontFill);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 1.55);
    rimLight.position.set(-5.5, 3.5, -4.5);
    scene.add(rimLight);

    const warmBounce = new THREE.PointLight(0xfde68a, 0.9, 24);
    warmBounce.position.set(3.2, -3.2, 5.5);
    scene.add(warmBounce);

    // Build instrument 3D model
    const model: HeadstockModel =
      instrumentId === 'chromatic'
        ? buildChromaticModel()
        : buildHeadstockModel(tuning);

    const pivot = new THREE.Group();
    pivot.add(model.root);
    scene.add(pivot);

    // Compute camera distance so full headstock + peg pills ALWAYS fit cleanly in any aspect ratio
    const baseZ = isBass
      ? 13.8
      : isUke
        ? 11.4
        : instrumentId === 'chromatic'
          ? 9.0
          : 12.6;

    let width = 0;
    let height = 0;

    const updateSize = () => {
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const nextW = Math.max(1, Math.min(2048, Math.round(rect.width)));
      const nextH = Math.max(1, Math.min(2048, Math.round(rect.height)));
      if (nextW === width && nextH === height) return;

      width = nextW;
      height = nextH;
      const aspect = width / height;
      camera.aspect = aspect;

      // Ensure horizontal span fits on narrow screens & vertical span fits on wide screens
      const narrowBoost = aspect < 0.9 ? Math.min(1.42, 0.9 / aspect) : 1.0;
      const wideBoost = aspect > 1.35 ? Math.min(1.14, 1 + (aspect - 1.35) * 0.14) : 1.0;
      camera.position.set(0, 0.25, baseZ * narrowBoost * wideBoost);
      camera.lookAt(0, 0.25, 0);
      camera.updateProjectionMatrix();

      renderer.setSize(width, height, false);
    };

    updateSize();
    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(stage);

    // Subtle pointer drag to inspect 3D headstock + raycasting for peg clicks
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let isDragging = false;
    let dragMoved = false;
    let lastX = 0;
    let lastY = 0;
    let targetRotY = -0.12;
    let targetRotX = 0.05;
    let currRotY = -0.12;
    let currRotX = 0.05;

    const getInteractables = (): THREE.Object3D[] => {
      const list: THREE.Object3D[] = [];
      model.pegs.forEach((p) => list.push(p.hitTarget, p.buttonMesh));
      model.strings.forEach((s) => list.push(s.headMesh, s.glowMesh));
      return list;
    };

    const raycastStringNumber = (clientX: number, clientY: number): number | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(getInteractables(), false);
      if (hits.length > 0) {
        const sn = hits[0].object.userData?.stringNumber;
        if (typeof sn === 'number') return sn;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      dragMoved = false;
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
        targetRotY = THREE.MathUtils.clamp(targetRotY + dx * 0.008, -0.68, 0.68);
        targetRotX = THREE.MathUtils.clamp(targetRotX + dy * 0.006, -0.35, 0.42);
        lastX = e.clientX;
        lastY = e.clientY;
      } else {
        const hit = raycastStringNumber(e.clientX, e.clientY);
        setHoveredString((prev) => (prev === hit ? prev : hit));
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (isDragging && !dragMoved) {
        const hit = raycastStringNumber(e.clientX, e.clientY);
        if (hit !== null) {
          liveRef.current.onSelectString(hit);
        }
      }
      isDragging = false;
    };

    const onPointerLeave = () => {
      isDragging = false;
      setHoveredString(null);
    };

    const domEl = renderer.domElement;
    domEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    domEl.addEventListener('pointerleave', onPointerLeave);

    const tmpVec = new THREE.Vector3();
    const clock = new THREE.Clock();
    let rafId = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (width <= 1 || height <= 1) return;

      const t = clock.getElapsedTime();
      const state = liveRef.current;

      // Gentle idle floating breath
      const idleY = Math.sin(t * 0.65) * 0.045;
      const idleX = Math.cos(t * 0.45) * 0.018;
      currRotY += (targetRotY + idleY - currRotY) * 0.08;
      currRotX += (targetRotX + idleX - currRotX) * 0.08;

      pivot.rotation.y = currRotY;
      pivot.rotation.x = currRotX;

      const inTune = state.isActive && state.cents !== null && Math.abs(state.cents) <= 2.5;
      const isFlat = state.isActive && state.cents !== null && state.cents < -2.5;
      const isSharp = state.isActive && state.cents !== null && state.cents > 2.5;

      const statusColor = inTune
        ? COLOR_IN_TUNE
        : isFlat
          ? COLOR_FLAT
          : isSharp
            ? COLOR_SHARP
            : COLOR_LOCKED;

      // Update Chromatic 3D Tuning Fork
      if (model.chromaticFork) {
        const { prongs, halo, haloMat, innerRing, innerRingMat } = model.chromaticFork;
        const vibAmp = state.isActive ? Math.max(0.004, state.inputLevel * 0.018) : 0;
        prongs.scale.x = 1 + Math.sin(t * 58) * vibAmp;
        halo.rotation.z =
          t * (state.cents ? THREE.MathUtils.clamp(state.cents * 0.04, -2.5, 2.5) : 0.15);
        innerRing.rotation.z = -t * 0.25;
        haloMat.color.lerp(state.isActive ? statusColor : COLOR_SHARP, 0.12);
        haloMat.opacity = state.isActive ? (inTune ? 0.92 : 0.68) : 0.34;
        innerRingMat.color.lerp(inTune ? COLOR_IN_TUNE : COLOR_LOCKED, 0.12);
        innerRingMat.opacity = inTune ? 0.72 : 0.28;
      }

      // Update Pegs & Strings
      model.pegs.forEach((peg, sn) => {
        const isTarget = sn === state.activeStringNumber;
        const isLocked = sn === state.lockedStringNumber;
        const isHover = sn === state.hoveredString;
        const btnMat = peg.buttonMesh.material as THREE.MeshStandardMaterial;
        const haloMat = peg.haloMesh.material as THREE.MeshBasicMaterial;

        if (isTarget && state.isActive) {
          btnMat.emissive.lerp(statusColor, 0.18);
          btnMat.emissiveIntensity = inTune ? 0.72 : 0.54;
          haloMat.color.lerp(statusColor, 0.2);
          haloMat.opacity = 0.55 + Math.sin(t * (inTune ? 3.5 : 7)) * 0.22;
          const pulse = 1 + Math.sin(t * (inTune ? 3.5 : 7)) * 0.09;
          peg.haloMesh.scale.set(pulse, pulse, 1);

          if (!inTune && state.cents !== null) {
            const turnDir = state.cents < 0 ? 1 : -1;
            const sideFlip = peg.pegSide === 'left' ? 1 : -1;
            peg.buttonMesh.rotation.x = Math.sin(t * 5.2) * 0.22 * turnDir * sideFlip;
          } else {
            peg.buttonMesh.rotation.x *= 0.85;
          }
        } else if (isLocked || isHover) {
          btnMat.emissive.lerp(COLOR_SHARP, 0.15);
          btnMat.emissiveIntensity = isHover ? 0.42 : 0.25;
          haloMat.color.set(0x38bdf8);
          haloMat.opacity = isHover ? 0.42 : 0.24;
          peg.haloMesh.scale.set(1, 1, 1);
          peg.buttonMesh.rotation.x *= 0.85;
        } else {
          btnMat.emissive.lerp(COLOR_BLACK, 0.15);
          btnMat.emissiveIntensity *= 0.85;
          haloMat.opacity *= 0.82;
          peg.buttonMesh.rotation.x *= 0.85;
        }
      });

      // Animate string glow & physical transverse vibration
      model.strings.forEach((str, sn) => {
        const isTarget = sn === state.activeStringNumber;
        const isLocked = sn === state.lockedStringNumber;
        const isHover = sn === state.hoveredString;

        if (isTarget && state.isActive) {
          str.material.emissive.lerp(statusColor, 0.2);
          str.material.emissiveIntensity = inTune ? 0.85 : 0.65;
          str.lineMaterial.color.lerp(statusColor, 0.25);
          str.glowMaterial.color.lerp(statusColor, 0.25);
          str.glowMaterial.opacity = 0.24 + state.inputLevel * 0.25;
        } else if (isLocked || isHover) {
          str.material.emissive.lerp(COLOR_SHARP, 0.16);
          str.material.emissiveIntensity = 0.28;
          str.lineMaterial.color.lerp(COLOR_SHARP, 0.18);
          str.glowMaterial.color.set(0x38bdf8);
          str.glowMaterial.opacity = 0.12;
        } else {
          str.material.emissive.lerp(COLOR_BLACK, 0.15);
          str.material.emissiveIntensity *= 0.85;
          str.lineMaterial.color.lerp(str.baseColor, 0.15);
          str.glowMaterial.opacity *= 0.82;
        }

        const vib =
          isTarget && state.isActive
            ? Math.max(0.014, state.inputLevel * 0.068)
            : 0;
        const posAttr = str.fretSegment.geometry.getAttribute(
          'position'
        ) as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const countVerts = posAttr.count;
        const nutX = arr[(countVerts - 1) * 3];
        const bottomX = arr[0];

        if (vib > 0.001) {
          const freqVisual = 52 + sn * 7;
          for (let i = 1; i < countVerts - 1; i++) {
            const u = i / (countVerts - 1);
            const baseX = THREE.MathUtils.lerp(bottomX, nutX, u);
            const env = Math.sin(u * Math.PI * 0.85);
            arr[i * 3] = baseX + Math.sin(t * freqVisual + u * 6) * vib * env;
          }
          posAttr.needsUpdate = true;
          str.wasVibrating = true;
        } else if (str.wasVibrating) {
          for (let i = 1; i < countVerts - 1; i++) {
            const u = i / (countVerts - 1);
            arr[i * 3] = THREE.MathUtils.lerp(bottomX, nutX, u);
          }
          posAttr.needsUpdate = true;
          str.wasVibrating = false;
        }
      });

      renderer.render(scene, camera);

      // Update projected peg pill coordinates directly on DOM (zero React re-renders)
      if (model.pegs.size > 0) {
        pivot.updateMatrixWorld(true);
        model.pegs.forEach((peg) => {
          const el = pillRefs.current.get(peg.stringNumber);
          if (!el) return;
          tmpVec.copy(peg.labelAnchor);
          model.root.localToWorld(tmpVec);
          tmpVec.project(camera);
          const rawX = (tmpVec.x + 1) * 0.5 * width;
          const rawY = (-tmpVec.y + 1) * 0.5 * height;
          const sx = THREE.MathUtils.clamp(rawX, 38, Math.max(38, width - 38));
          const sy = THREE.MathUtils.clamp(rawY, 22, Math.max(22, height - 42));
          el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
          el.style.opacity = '1';
        });
      }
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      domEl.removeEventListener('webglcontextlost', onContextLost);
      domEl.removeEventListener('webglcontextrestored', onContextRestored);
      domEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      domEl.removeEventListener('pointerleave', onPointerLeave);
      model.dispose();
      renderer.dispose();
      if (domEl.parentElement === canvasHost) {
        canvasHost.removeChild(domEl);
      }
    };
  }, [instrumentId, tuning]);

  const inTune = isActive && cents !== null && Math.abs(cents) <= 2.5;
  const isFlat = isActive && cents !== null && cents < -2.5;
  const isSharp = isActive && cents !== null && cents > 2.5;

  return (
    <div
      className="stage-3d"
      ref={stageRef}
      style={{ cursor: hoveredString !== null ? 'pointer' : 'grab' }}
      aria-label="3D楽器ヘッドストックモデル"
    >
      {/* Subtle ambient glow behind the 3D headstock */}
      <div
        className={`stage-aura ${
          inTune
            ? 'stage-aura--in-tune'
            : isFlat
              ? 'stage-aura--flat'
              : isSharp
                ? 'stage-aura--sharp'
                : ''
        }`}
      />

      {/* Dedicated out-of-flow WebGL canvas host (prevents any canvas-to-layout resize loop) */}
      <div className="stage-canvas-host" ref={canvasHostRef} />

      {webglError && (
        <div className="stage-fallback">
          3D表示（WebGL）が利用できない環境です。下部の弦ボタンから操作できます。
        </div>
      )}

      {/* Crisp 3D-projected peg labels positioned directly in rAF */}
      {instrumentId !== 'chromatic' &&
        tuning.strings.map((spec) => {
          const isTarget = spec.stringNumber === activeStringNumber;
          const isLocked = spec.stringNumber === lockedStringNumber;
          const freq = midiToFrequency(spec.midi, a4Freq);
          const pillState =
            isTarget && isActive
              ? inTune
                ? 'peg-pill--in-tune'
                : isFlat
                  ? 'peg-pill--flat'
                  : 'peg-pill--sharp'
              : isLocked
                ? 'peg-pill--locked'
                : '';

          return (
            <button
              key={spec.stringNumber}
              ref={(el) => {
                if (el) pillRefs.current.set(spec.stringNumber, el);
                else pillRefs.current.delete(spec.stringNumber);
              }}
              type="button"
              className={`peg-pill ${pillState}`}
              style={{ left: 0, top: 0, opacity: 0 }}
              onClick={() => onSelectString(spec.stringNumber)}
              title={`${spec.stringNumber}弦 ${spec.note}${spec.octave} (${freq.toFixed(1)}Hz) — クリックで固定＆基準音再生`}
            >
              <span className="peg-pill__num">{spec.stringNumber}</span>
              <span className="peg-pill__note">
                {spec.note}
                <sub>{spec.octave}</sub>
              </span>
            </button>
          );
        })}

      {/* Subtle interactive hint */}
      <div className="stage-hint">
        {instrumentId === 'chromatic'
          ? 'ドラッグで回転 • 全音階リアルタイム検出'
          : 'ペグをタップで弦を固定 & 基準音 • ドラッグで3D回転'}
      </div>
    </div>
  );
};
