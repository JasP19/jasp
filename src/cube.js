import * as THREE from '../vendor/three.module.min.js';

const FACE_KEYS = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
const FACE_NORMALS = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1),
];

// Standard Western speedcube color scheme: White top, Green front, Red right.
const OUTER_COLORS = {
  px: 0xe62222, // Red
  nx: 0xff6e1a, // Orange
  py: 0xf0f3f8, // White
  ny: 0xfad016, // Yellow
  pz: 0x00b457, // Green
  nz: 0x1064eb, // Blue
};

const INTERNAL_COLOR = 0x141720;
const HALF_PI = Math.PI / 2;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Packs 4 segments along each outer bevel (8 across each 90° edge) while halving
// total triangle count compared to 14×14 subdivisions.
function remapAxisCoord(u) {
  const sign = u < 0 ? -1 : 1;
  const a = Math.abs(u) * 2; // [0, 1] across half-edge
  const k = 1 / 5; // 1/5 of grid steps sit in flat half-core, 4/5 pack into the bevel
  if (a <= k) {
    return sign * 0.33 * (a / k);
  }
  const t = (a - k) / (1 - k);
  // Slight bias toward edge boundary gives silky highlight roll-off across the fillet.
  const eased = Math.pow(t, 0.88);
  return sign * (0.33 + 0.17 * eased);
}

/**
 * Builds a single watertight sculpted stickerless speedcube cubie geometry.
 * Uses 10x10x10 BoxGeometry so the 6 material groups stay intact, packs segments
 * into bevels, blends Florian corner fillets symmetrically, computes analytic
 * normals, and adds subtle convex crown + injection-mold parting seam.
 */
function createSpeedcubeCubieGeometry() {
  const H = 0.49;
  const R_EDGE = 0.108;
  const R_CORNER = 0.162;
  const CROWN_HEIGHT = 0.0046;
  const SEAM_DEPTH = 0.0044;
  const SEAM_WIDTH = 0.013;

  const geo = new THREE.BoxGeometry(1, 1, 1, 10, 10, 10);
  const posAttr = geo.attributes.position;
  const normAttr = geo.attributes.normal;

  const q = new THREE.Vector3();
  const clamped = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const n = new THREE.Vector3();
  const faceOrigNorm = new THREE.Vector3();

  for (let i = 0; i < posAttr.count; i++) {
    const ux = posAttr.getX(i);
    const uy = posAttr.getY(i);
    const uz = posAttr.getZ(i);

    faceOrigNorm.set(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));

    q.set(
      remapAxisCoord(ux) * 2 * H,
      remapAxisCoord(uy) * 2 * H,
      remapAxisCoord(uz) * 2 * H
    );

    const ax = Math.abs(q.x);
    const ay = Math.abs(q.y);
    const az = Math.abs(q.z);

    // Sort |q| components for fully symmetric corner blending across face seams.
    let s0 = ax;
    let s1 = ay;
    let s2 = az;
    if (s0 > s1) { const tmp = s0; s0 = s1; s1 = tmp; }
    if (s1 > s2) { const tmp = s1; s1 = s2; s2 = tmp; }
    if (s0 > s1) { const tmp = s0; s0 = s1; s1 = tmp; }

    // 3-way corner weight rises smoothly when all 3 axes approach H.
    const cornerWeight = smoothstep(0.55 * H, 0.96 * H, s0);
    const R = R_EDGE + (R_CORNER - R_EDGE) * cornerWeight;
    const inner = H - R;

    clamped.set(
      Math.max(-inner, Math.min(inner, q.x)),
      Math.max(-inner, Math.min(inner, q.y)),
      Math.max(-inner, Math.min(inner, q.z))
    );
    delta.subVectors(q, clamped);
    const dLen = delta.length();

    if (dLen > 1e-6) {
      n.copy(delta).divideScalar(dLen);
      q.copy(clamped).addScaledVector(n, R);
    } else {
      n.copy(faceOrigNorm);
      q.set(
        faceOrigNorm.x !== 0 ? faceOrigNorm.x * H : q.x,
        faceOrigNorm.y !== 0 ? faceOrigNorm.y * H : q.y,
        faceOrigNorm.z !== 0 ? faceOrigNorm.z * H : q.z
      );
    }

    // Subtle convex cap crown across the flat center of each face.
    if (s1 < inner) {
      const fx = Math.max(0, 1 - (s0 / inner) * (s0 / inner));
      const fy = Math.max(0, 1 - (s1 / inner) * (s1 / inner));
      const crown = CROWN_HEIGHT * fx * fy;
      q.addScaledVector(n, crown);
    }

    // Razor-subtle molded parting recess strictly along diagonal 2-face / 3-face seams.
    const seamMask = smoothstep(inner * 0.96, H * 0.985, s1);
    if (seamMask > 0.001) {
      const dEdge = Math.min(Math.abs(ax - ay), Math.abs(ay - az), Math.abs(az - ax));
      const recess = Math.exp(-Math.pow(dEdge / SEAM_WIDTH, 2.0)) * seamMask * SEAM_DEPTH;
      q.addScaledVector(n, -recess);
    }

    posAttr.setXYZ(i, q.x, q.y, q.z);
    normAttr.setXYZ(i, n.x, n.y, n.z);
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/**
 * Generates a subtle tileable polymer micro-grain roughness map so glossy UV-coated
 * plastic highlights feel genuinely tactile instead of sterile CG.
 */
function createPolymerRoughnessTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Deterministic PRNG for consistent visual texture.
  let seed = 42197;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  // Multi-octave soft noise buffer blended for micro-grain ABS plastic feel.
  const fine = new Float32Array(size * size);
  for (let i = 0; i < fine.length; i++) fine[i] = rand();

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const x1 = (x + 1) % size;
      const y1 = (y + 1) % size;
      const xm = (x - 1 + size) % size;
      const ym = (y - 1 + size) % size;

      const smooth =
        (fine[idx] * 2 + fine[y * size + x1] + fine[y * size + xm] + fine[y1 * size + x] + fine[ym * size + x]) / 6;
      const macro =
        0.5 + 0.5 * Math.sin((x / size) * Math.PI * 6) * Math.cos((y / size) * Math.PI * 6);

      // Roughness scalar stays high-ish inside map (~0.84..1.0) so material.roughness=0.22 stays glossy.
      const v = Math.round((0.83 + smooth * 0.13 + macro * 0.04) * 255);
      const o = idx * 4;
      data[o] = v;
      data[o + 1] = v;
      data[o + 2] = v;
      data[o + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function snapQuaternionToRightAngles(quaternion) {
  const mat = new THREE.Matrix4().makeRotationFromQuaternion(quaternion);
  const e = mat.elements;
  for (let i = 0; i < 12; i++) {
    if (i === 3 || i === 7 || i === 11) continue;
    const rounded = Math.round(e[i]);
    e[i] = Object.is(rounded, -0) ? 0 : rounded;
  }
  quaternion.setFromRotationMatrix(mat).normalize();
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function normalizeQuarterTurn(steps) {
  let s = ((steps % 4) + 4) % 4;
  if (s === 3) s = -1;
  return s;
}

function faceKeyFromLocalNormal(v) {
  const ax = Math.abs(v.x);
  const ay = Math.abs(v.y);
  const az = Math.abs(v.z);
  if (ax >= ay && ax >= az) return v.x >= 0 ? 'px' : 'nx';
  if (ay >= ax && ay >= az) return v.y >= 0 ? 'py' : 'ny';
  return v.z >= 0 ? 'pz' : 'nz';
}

export function createRubiksCube({ onStateChange } = {}) {
  const root = new THREE.Group();
  const cubeGroup = new THREE.Group();
  root.add(cubeGroup);

  const cubieGeometry = createSpeedcubeCubieGeometry();
  const roughnessMap = createPolymerRoughnessTexture();

  // Shared physical material pool for the 6 outer colors + internal dark charcoal.
  const outerMaterials = {};
  for (const key of FACE_KEYS) {
    outerMaterials[key] = new THREE.MeshPhysicalMaterial({
      color: OUTER_COLORS[key],
      roughness: 0.22,
      roughnessMap,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      ior: 1.49,
      reflectivity: 0.68,
      envMapIntensity: 1.34,
    });
  }

  const internalMaterial = new THREE.MeshPhysicalMaterial({
    color: INTERNAL_COLOR,
    roughness: 0.48,
    metalness: 0.05,
    clearcoat: 0.15,
    clearcoatRoughness: 0.4,
    envMapIntensity: 0.6,
  });

  // Solid dark spherical internal core fills mid-turn gaps with authentic mechanism mass.
  const coreGeo = new THREE.SphereGeometry(1.16, 28, 20);
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x0d0f16,
    roughness: 0.55,
    metalness: 0.25,
    envMapIntensity: 0.5,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  cubeGroup.add(coreMesh);

  const cubies = [];
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        if (x === 0 && y === 0 && z === 0) continue;

        const isOuter = {
          px: x === 1,
          nx: x === -1,
          py: y === 1,
          ny: y === -1,
          pz: z === 1,
          nz: z === -1,
        };

        const mats = FACE_KEYS.map((key) =>
          isOuter[key] ? outerMaterials[key] : internalMaterial
        );

        const initialColors = {
          px: isOuter.px ? 'px' : null,
          nx: isOuter.nx ? 'nx' : null,
          py: isOuter.py ? 'py' : null,
          ny: isOuter.ny ? 'ny' : null,
          pz: isOuter.pz ? 'pz' : null,
          nz: isOuter.nz ? 'nz' : null,
        };

        const mesh = new THREE.Mesh(cubieGeometry, mats);
        mesh.position.set(x, y, z);
        mesh.userData = {
          home: new THREE.Vector3(x, y, z),
          grid: new THREE.Vector3(x, y, z),
          initialColors,
        };
        cubeGroup.add(mesh);
        cubies.push(mesh);
      }
    }
  }

  // Turn state
  let pivotGroup = null;
  let activeCubies = [];
  let activeAxis = null;
  let activeLayer = 0;
  let interactiveAngle = 0;
  let activeAnim = null;
  const moveQueue = [];
  const moveHistory = [];
  let moveCount = 0;
  let scrambledState = false;
  let lastSolved = true;
  let interactionActive = false;
  let floatWeight = 1.0;

  const invQuatTmp = new THREE.Quaternion();
  const localNormTmp = new THREE.Vector3();

  function isSolved() {
    for (let f = 0; f < 6; f++) {
      const worldN = FACE_NORMALS[f];
      const axis = worldN.x !== 0 ? 'x' : worldN.y !== 0 ? 'y' : 'z';
      const side = worldN[axis];
      let expectedColor = null;

      for (let i = 0; i < cubies.length; i++) {
        const c = cubies[i];
        if (Math.round(c.userData.grid[axis]) !== side) continue;
        invQuatTmp.copy(c.quaternion).invert();
        localNormTmp.copy(worldN).applyQuaternion(invQuatTmp);
        const key = faceKeyFromLocalNormal(localNormTmp);
        const color = c.userData.initialColors[key];
        if (!color) return false;
        if (expectedColor === null) {
          expectedColor = color;
        } else if (color !== expectedColor) {
          return false;
        }
      }
    }
    return true;
  }

  function isBusy() {
    return pivotGroup !== null || activeAnim !== null || moveQueue.length > 0;
  }

  function isInteractive() {
    return pivotGroup !== null && activeAnim === null;
  }

  function emitState({ justSolved = false } = {}) {
    if (!onStateChange) return;
    onStateChange({
      solved: lastSolved,
      moves: moveCount,
      canUndo: moveHistory.length > 0 && !isBusy(),
      justSolved,
      busy: isBusy(),
      scrambled: scrambledState,
    });
  }

  function attachSlice(axis, layer) {
    pivotGroup = new THREE.Group();
    cubeGroup.add(pivotGroup);
    activeAxis = axis;
    activeLayer = layer;
    activeCubies = [];
    for (let i = 0; i < cubies.length; i++) {
      const c = cubies[i];
      if (Math.round(c.userData.grid[axis]) === layer) {
        pivotGroup.attach(c);
        activeCubies.push(c);
      }
    }
  }

  function finalizeSlice() {
    if (!pivotGroup) return;
    pivotGroup.updateMatrixWorld(true);
    for (let i = 0; i < activeCubies.length; i++) {
      const c = activeCubies[i];
      cubeGroup.attach(c);
      c.position.set(
        Math.round(c.position.x),
        Math.round(c.position.y),
        Math.round(c.position.z)
      );
      c.userData.grid.copy(c.position);
      snapQuaternionToRightAngles(c.quaternion);
    }
    cubeGroup.remove(pivotGroup);
    pivotGroup = null;
    activeCubies = [];
    activeAxis = null;
    activeLayer = 0;
    interactiveAngle = 0;
  }

  function beginInteractiveTurn(axis, layer) {
    if (isBusy()) return false;
    attachSlice(axis, layer);
    interactiveAngle = 0;
    return true;
  }

  function updateInteractiveTurn(angleRad) {
    if (!pivotGroup || activeAnim) return;
    interactiveAngle = angleRad;
    pivotGroup.rotation[activeAxis] = angleRad;
  }

  function commitInteractiveTurn(quarterSteps, onDone) {
    if (!pivotGroup || activeAnim) {
      if (onDone) onDone(false);
      return;
    }

    const startAngle = interactiveAngle;
    const targetAngle = quarterSteps * HALF_PI;
    const delta = Math.abs(targetAngle - startAngle);
    const duration = Math.max(0.085, Math.min(0.16, 0.08 + delta * 0.055));

    activeAnim = {
      startAngle,
      targetAngle,
      elapsed: 0,
      duration,
      easing: easeOutCubic,
      recordMove: quarterSteps !== 0,
      quarterSteps,
      isUndo: false,
      isScramble: false,
      onDone,
    };
  }

  function startQueuedMove(move) {
    attachSlice(move.axis, move.layer);
    const targetAngle = move.dir * HALF_PI;
    activeAnim = {
      startAngle: 0,
      targetAngle,
      elapsed: 0,
      duration: Math.max(0.06, (move.durationMs || 180) / 1000),
      easing: move.isScramble ? easeOutCubic : easeInOutQuad,
      recordMove: !!move.record,
      quarterSteps: move.dir,
      isUndo: !!move.isUndo,
      isScramble: !!move.isScramble,
      onDone: move.onDone || null,
    };
    emitState();
  }

  function enqueueMove(axis, layer, dir, durationMs = 175, options = {}) {
    const move = {
      axis,
      layer,
      dir,
      durationMs,
      record: options.record !== false,
      isUndo: !!options.isUndo,
      isScramble: !!options.isScramble,
      onDone: options.onDone || null,
    };

    if (!pivotGroup && !activeAnim && moveQueue.length === 0) {
      startQueuedMove(move);
    } else {
      moveQueue.push(move);
    }
  }

  function scramble(steps = 20) {
    if (isBusy()) return;
    moveHistory.length = 0;
    moveCount = 0;
    scrambledState = true;

    const axes = ['x', 'y', 'z'];
    const layers = [-1, 1];
    let prevAxis = null;

    for (let i = 0; i < steps; i++) {
      let axis;
      do {
        axis = axes[Math.floor(Math.random() * axes.length)];
      } while (axis === prevAxis);
      prevAxis = axis;

      const layer = layers[Math.floor(Math.random() * layers.length)];
      const dir = Math.random() < 0.5 ? 1 : -1;
      enqueueMove(axis, layer, dir, 85, { record: false, isScramble: true });
    }
  }

  function undo() {
    if (isBusy() || moveHistory.length === 0) return false;
    const last = moveHistory.pop();
    moveCount = Math.max(0, moveCount - 1);
    enqueueMove(last.axis, last.layer, -last.dir, 155, { record: false, isUndo: true });
    return true;
  }

  function reset() {
    moveQueue.length = 0;
    if (pivotGroup) {
      finalizeSlice();
    }
    activeAnim = null;

    for (let i = 0; i < cubies.length; i++) {
      const c = cubies[i];
      c.position.copy(c.userData.home);
      c.userData.grid.copy(c.userData.home);
      c.quaternion.identity();
    }
    moveHistory.length = 0;
    moveCount = 0;
    scrambledState = false;
    lastSolved = true;
    emitState({ justSolved: false });
  }

  function setInteractionActive(active) {
    interactionActive = active;
  }

  function update(timeSec, dt) {
    // Gently damp zero-G floating levitation while the user is interacting or turning.
    const wantsFloat = !interactionActive && !isBusy();
    const targetWeight = wantsFloat ? 1.0 : 0.0;
    floatWeight += (targetWeight - floatWeight) * Math.min(1, dt * 3.8);
    root.position.y = Math.sin(timeSec * 0.92) * 0.095 * floatWeight;

    if (activeAnim && pivotGroup) {
      activeAnim.elapsed += dt;
      const t = Math.min(1, activeAnim.elapsed / activeAnim.duration);
      const eased = activeAnim.easing(t);
      pivotGroup.rotation[activeAxis] =
        activeAnim.startAngle + (activeAnim.targetAngle - activeAnim.startAngle) * eased;

      if (t >= 1) {
        const finished = activeAnim;
        const axis = activeAxis;
        const layer = activeLayer;
        activeAnim = null;
        finalizeSlice();

        if (finished.recordMove) {
          const normDir = normalizeQuarterTurn(finished.quarterSteps);
          if (normDir !== 0) {
            moveHistory.push({ axis, layer, dir: normDir });
            moveCount += 1;
          }
        }

        const wasSolved = lastSolved;
        const nowSolved = isSolved();
        lastSolved = nowSolved;

        const justSolved =
          !finished.isScramble &&
          !finished.isUndo &&
          finished.recordMove &&
          !wasSolved &&
          nowSolved;

        if (nowSolved && !finished.isScramble) {
          scrambledState = false;
        }

        if (finished.onDone) finished.onDone(finished.recordMove);

        if (moveQueue.length > 0) {
          startQueuedMove(moveQueue.shift());
        } else {
          emitState({ justSolved });
        }
      }
    }
  }

  function dispose() {
    cubieGeometry.dispose();
    roughnessMap.dispose();
    coreGeo.dispose();
    coreMat.dispose();
    internalMaterial.dispose();
    for (const key of FACE_KEYS) {
      outerMaterials[key].dispose();
    }
  }

  // Initial state broadcast
  emitState();

  return {
    root,
    cubeGroup,
    cubies,
    beginInteractiveTurn,
    updateInteractiveTurn,
    commitInteractiveTurn,
    enqueueMove,
    scramble,
    undo,
    reset,
    isSolved,
    isBusy,
    isInteractive,
    setInteractionActive,
    getMoveCount: () => moveCount,
    update,
    dispose,
  };
}
