import * as THREE from '../vendor/three.module.min.js';
import { computeDefaultDistance } from './scene.js';

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const LOCAL_RIGHT = new THREE.Vector3(1, 0, 0);

function makeHeroQuaternion() {
  // Shows White top (+Y), Green front-left (+Z), and Red front-right (+X).
  const qYaw = new THREE.Quaternion().setFromAxisAngle(WORLD_UP, THREE.MathUtils.degToRad(36));
  const qPitch = new THREE.Quaternion().setFromAxisAngle(LOCAL_RIGHT, THREE.MathUtils.degToRad(-26));
  return qYaw.multiply(qPitch).normalize();
}

function axisKeyFromVector(v) {
  const ax = Math.abs(v.x);
  const ay = Math.abs(v.y);
  const az = Math.abs(v.z);
  if (ax >= ay && ax >= az) return { axis: 'x', sign: v.x >= 0 ? 1 : -1 };
  if (ay >= ax && ay >= az) return { axis: 'y', sign: v.y >= 0 ? 1 : -1 };
  return { axis: 'z', sign: v.z >= 0 ? 1 : -1 };
}

function getFaceTangents(normal) {
  if (Math.abs(normal.y) > 0.5) {
    return [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)];
  }
  if (Math.abs(normal.x) > 0.5) {
    return [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
  }
  return [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)];
}

export function createControls({ domElement, camera, cube, onFirstInteract, onUndo }) {
  const defaultQuat = makeHeroQuaternion();
  const orbitQuat = defaultQuat.clone();

  let defaultDistance = computeDefaultDistance(camera.aspect);
  let distance = defaultDistance;
  let targetDistance = defaultDistance;

  let velYaw = 0;
  let velPitch = 0;
  let resettingView = false;

  const qDeltaYaw = new THREE.Quaternion();
  const qDeltaPitch = new THREE.Quaternion();
  const rightAxisTmp = new THREE.Vector3();
  const upAxisTmp = new THREE.Vector3();

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const localCamPos = new THREE.Vector3();
  const localCamDir = new THREE.Vector3();
  const localHit = new THREE.Vector3();
  const offsetTmp = new THREE.Vector3();
  const projTmp = new THREE.Vector3();
  const rotAxisTmp = new THREE.Vector3();

  const pointers = new Map();
  let mode = 'idle'; // 'idle' | 'pending' | 'orbit' | 'turn' | 'pinch'
  let activePointerId = null;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let dragInfo = null;
  let pinchState = null;
  let firstInteracted = false;

  function notifyFirstInteract() {
    if (!firstInteracted) {
      firstInteracted = true;
      if (onFirstInteract) onFirstInteract();
    }
  }

  function clampDistance(d) {
    const minDist = 5.8;
    const maxDist = Math.max(24, defaultDistance * 1.65);
    return Math.max(minDist, Math.min(maxDist, d));
  }

  function applyOrbitDelta(dx, dy) {
    const speed = 0.0058;
    const dYaw = -dx * speed;
    const dPitch = -dy * speed;

    // Rotate around camera's current local Up and local Right axes (gimbal-lock-free).
    upAxisTmp.set(0, 1, 0).applyQuaternion(orbitQuat).normalize();
    rightAxisTmp.set(1, 0, 0).applyQuaternion(orbitQuat).normalize();
    qDeltaYaw.setFromAxisAngle(upAxisTmp, dYaw);
    qDeltaPitch.setFromAxisAngle(rightAxisTmp, dPitch);

    orbitQuat.premultiply(qDeltaYaw).premultiply(qDeltaPitch).normalize();
    velYaw = dYaw;
    velPitch = dPitch;
  }

  function projectToScreen(worldPoint) {
    const rect = domElement.getBoundingClientRect();
    projTmp.copy(worldPoint).project(camera);
    return {
      x: (projTmp.x * 0.5 + 0.5) * rect.width,
      y: (-projTmp.y * 0.5 + 0.5) * rect.height,
    };
  }

  function getPointerNDC(clientX, clientY) {
    const rect = domElement.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    return ndc;
  }

  function pickExteriorFace(clientX, clientY) {
    raycaster.setFromCamera(getPointerNDC(clientX, clientY), camera);
    const hits = raycaster.intersectObjects(cube.cubies, false);
    if (!hits.length) return null;

    const hit = hits[0];
    const cubie = hit.object;
    const grid = cubie.userData.grid;

    // Transform hit point and camera origin into cubeGroup local space.
    cube.cubeGroup.updateMatrixWorld(true);
    localHit.copy(hit.point);
    cube.cubeGroup.worldToLocal(localHit);

    localCamPos.copy(camera.position);
    cube.cubeGroup.worldToLocal(localCamPos);
    localCamDir.subVectors(localCamPos, localHit).normalize();

    offsetTmp.subVectors(localHit, cubie.position);

    // Choose the exterior face normal maximizing (localHit - cubie.position) · n,
    // which is completely immune to tilted fillet/bevel vertex normals.
    const candidates = [];
    if (Math.round(grid.x) === 1) candidates.push(new THREE.Vector3(1, 0, 0));
    if (Math.round(grid.x) === -1) candidates.push(new THREE.Vector3(-1, 0, 0));
    if (Math.round(grid.y) === 1) candidates.push(new THREE.Vector3(0, 1, 0));
    if (Math.round(grid.y) === -1) candidates.push(new THREE.Vector3(0, -1, 0));
    if (Math.round(grid.z) === 1) candidates.push(new THREE.Vector3(0, 0, 1));
    if (Math.round(grid.z) === -1) candidates.push(new THREE.Vector3(0, 0, -1));

    let bestNormal = null;
    let bestScore = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const n = candidates[i];
      if (n.dot(localCamDir) <= -0.15) continue;
      const score = offsetTmp.dot(n);
      if (score > bestScore) {
        bestScore = score;
        bestNormal = n;
      }
    }

    if (!bestNormal) return null;

    const [t1, t2] = getFaceTangents(bestNormal);
    const wOrigin = cube.cubeGroup.localToWorld(localHit.clone());
    const w1 = cube.cubeGroup.localToWorld(localHit.clone().add(t1));
    const w2 = cube.cubeGroup.localToWorld(localHit.clone().add(t2));

    const p0 = projectToScreen(wOrigin);
    const p1 = projectToScreen(w1);
    const p2 = projectToScreen(w2);

    const s1x = p1.x - p0.x;
    const s1y = p1.y - p0.y;
    const s1Len = Math.hypot(s1x, s1y) || 1;

    const s2x = p2.x - p0.x;
    const s2y = p2.y - p0.y;
    const s2Len = Math.hypot(s2x, s2y) || 1;

    return {
      cubie,
      normal: bestNormal,
      tangents: [
        { vec: t1, sx: s1x / s1Len, sy: s1y / s1Len, pxPerUnit: s1Len },
        { vec: t2, sx: s2x / s2Len, sy: s2y / s2Len, pxPerUnit: s2Len },
      ],
      lockedTangent: null,
      rotAxis: null,
      rotSign: 1,
      angle: 0,
      angVel: 0,
      lastTime: performance.now(),
    };
  }

  function updatePinchState() {
    const vals = Array.from(pointers.values());
    if (vals.length < 2) return null;
    const a = vals[0];
    const b = vals[1];
    return {
      midX: (a.x + b.x) * 0.5,
      midY: (a.y + b.y) * 0.5,
      dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
    };
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) {
      return;
    }

    notifyFirstInteract();
    resettingView = false;

    try {
      domElement.setPointerCapture(e.pointerId);
    } catch {}

    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    cube.setInteractionActive(true);
    domElement.classList.add('is-dragging');

    // Entering two-finger gesture: cancel any in-progress single-finger slice turn cleanly.
    if (pointers.size >= 2) {
      if (mode === 'turn' && cube.isInteractive()) {
        cube.commitInteractiveTurn(0);
      }
      dragInfo = null;
      mode = 'pinch';
      velYaw = 0;
      velPitch = 0;
      pinchState = updatePinchState();
      return;
    }

    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;
    velYaw = 0;
    velPitch = 0;

    // Right or middle mouse button always orbits.
    if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)) {
      mode = 'orbit';
      dragInfo = null;
      return;
    }

    if (!cube.isBusy()) {
      const hitFace = pickExteriorFace(e.clientX, e.clientY);
      if (hitFace) {
        dragInfo = hitFace;
        mode = 'pending';
        return;
      }
    }

    dragInfo = null;
    mode = 'orbit';
  }

  function onPointerMove(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });

    if (mode === 'pinch' && pointers.size >= 2) {
      const next = updatePinchState();
      if (pinchState && next) {
        const dx = next.midX - pinchState.midX;
        const dy = next.midY - pinchState.midY;
        applyOrbitDelta(dx, dy);

        const ratio = pinchState.dist / next.dist;
        targetDistance = clampDistance(targetDistance * ratio);
      }
      pinchState = next;
      return;
    }

    if (e.pointerId !== activePointerId) return;

    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    if (mode === 'orbit') {
      applyOrbitDelta(dx, dy);
      return;
    }

    if (mode === 'pending' && dragInfo) {
      const totalDx = e.clientX - startX;
      const totalDy = e.clientY - startY;
      const deadzone = e.pointerType === 'touch' ? 11 : 10;
      if (Math.hypot(totalDx, totalDy) < deadzone) return;

      const t0 = dragInfo.tangents[0];
      const t1 = dragInfo.tangents[1];
      const dot0 = Math.abs(totalDx * t0.sx + totalDy * t0.sy);
      const dot1 = Math.abs(totalDx * t1.sx + totalDy * t1.sy);
      const chosen = dot0 >= dot1 ? t0 : t1;

      // Right-hand rule: rotation axis r = n × t so +θ moves face point along t.
      rotAxisTmp.crossVectors(dragInfo.normal, chosen.vec).normalize();
      const { axis, sign } = axisKeyFromVector(rotAxisTmp);
      const layer = Math.round(dragInfo.cubie.userData.grid[axis]);

      if (!cube.beginInteractiveTurn(axis, layer)) {
        dragInfo = null;
        mode = 'orbit';
        return;
      }

      dragInfo.lockedTangent = chosen;
      dragInfo.rotAxis = axis;
      dragInfo.rotSign = sign;
      dragInfo.lastTime = performance.now();
      mode = 'turn';
    }

    if (mode === 'turn' && dragInfo && dragInfo.lockedTangent) {
      const now = performance.now();
      const dt = Math.max(0.004, (now - dragInfo.lastTime) / 1000);
      dragInfo.lastTime = now;

      const totalDx = e.clientX - startX;
      const totalDy = e.clientY - startY;
      const lt = dragInfo.lockedTangent;
      const projPx = totalDx * lt.sx + totalDy * lt.sy;

      const prevAngle = dragInfo.angle;
      const nextAngle = dragInfo.rotSign * (projPx / Math.max(lt.pxPerUnit, 40)) * 1.15;
      const instVel = (nextAngle - prevAngle) / dt;
      dragInfo.angVel = dragInfo.angVel * 0.55 + instVel * 0.45;
      dragInfo.angle = nextAngle;
      cube.updateInteractiveTurn(nextAngle);
    }
  }

  function finishPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    const pointerType = pointers.get(e.pointerId).type;
    pointers.delete(e.pointerId);

    try {
      domElement.releasePointerCapture(e.pointerId);
    } catch {}

    if (mode === 'pinch') {
      if (pointers.size < 2) {
        pinchState = null;
        mode = 'idle';
        activePointerId = null;
      }
    } else if (e.pointerId === activePointerId) {
      if (mode === 'turn' && dragInfo) {
        const angle = dragInfo.angle;
        const angVel = dragInfo.angVel;
        const halfPi = Math.PI / 2;

        let quarterSteps = Math.round(angle / halfPi);
        if (quarterSteps === 0) {
          if (Math.abs(angle) > 0.38) {
            quarterSteps = Math.sign(angle);
          } else if (Math.abs(angle) > 0.18 && Math.abs(angVel) > 1.8) {
            quarterSteps = Math.sign(angVel);
          }
        }

        // Prevent runaway multi-spins from an erratic spike.
        quarterSteps = Math.max(-2, Math.min(2, quarterSteps));

        cube.commitInteractiveTurn(quarterSteps, (committed) => {
          if (committed && pointerType === 'touch' && navigator.vibrate) {
            try {
              navigator.vibrate(8);
            } catch {}
          }
        });
      }

      dragInfo = null;
      mode = 'idle';
      activePointerId = null;
    }

    if (pointers.size === 0) {
      cube.setInteractionActive(false);
      domElement.classList.remove('is-dragging');
    }
  }

  function onWheel(e) {
    e.preventDefault();
    notifyFirstInteract();
    resettingView = false;
    const factor = 1 + Math.max(-0.22, Math.min(0.22, e.deltaY * 0.0012));
    targetDistance = clampDistance(targetDistance * factor);
  }

  function onContextMenu(e) {
    e.preventDefault();
  }

  function onKeyDown(e) {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (onUndo) onUndo();
      return;
    }

    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const key = e.key.toLowerCase();
    if (key === ' ') {
      e.preventDefault();
      notifyFirstInteract();
      cube.scramble();
      return;
    }
    if (key === 'z') {
      e.preventDefault();
      if (onUndo) onUndo();
      return;
    }

    const dirSign = e.shiftKey ? -1 : 1;
    const moves = {
      u: ['y', 1, -1 * dirSign],
      d: ['y', -1, 1 * dirSign],
      r: ['x', 1, -1 * dirSign],
      l: ['x', -1, 1 * dirSign],
      f: ['z', 1, -1 * dirSign],
      b: ['z', -1, 1 * dirSign],
    };

    if (moves[key]) {
      e.preventDefault();
      notifyFirstInteract();
      const [axis, layer, dir] = moves[key];
      cube.enqueueMove(axis, layer, dir, 175, { record: true });
    }
  }

  function resetView() {
    velYaw = 0;
    velPitch = 0;
    targetDistance = defaultDistance;
    resettingView = true;
  }

  function handleResize(aspect) {
    const prevDefault = defaultDistance;
    defaultDistance = computeDefaultDistance(aspect);
    const ratio = prevDefault > 0 ? targetDistance / prevDefault : 1;
    targetDistance = clampDistance(defaultDistance * ratio);
    distance = clampDistance(distance * (defaultDistance / (prevDefault || defaultDistance)));
  }

  function update(dt) {
    if (resettingView) {
      const alpha = Math.min(1, dt * 7.5);
      orbitQuat.slerp(defaultQuat, alpha);
      if (orbitQuat.angleTo(defaultQuat) < 0.002 && Math.abs(targetDistance - distance) < 0.01) {
        orbitQuat.copy(defaultQuat);
        resettingView = false;
      }
    } else if (mode !== 'orbit' && mode !== 'pinch') {
      if (Math.abs(velYaw) > 0.0001 || Math.abs(velPitch) > 0.0001) {
        upAxisTmp.set(0, 1, 0).applyQuaternion(orbitQuat).normalize();
        rightAxisTmp.set(1, 0, 0).applyQuaternion(orbitQuat).normalize();
        qDeltaYaw.setFromAxisAngle(upAxisTmp, velYaw);
        qDeltaPitch.setFromAxisAngle(rightAxisTmp, velPitch);
        orbitQuat.premultiply(qDeltaYaw).premultiply(qDeltaPitch).normalize();

        const damp = Math.pow(0.004, dt);
        velYaw *= damp;
        velPitch *= damp;
      }
    }

    distance += (targetDistance - distance) * Math.min(1, dt * 11.5);
    camera.position.set(0, 0, distance).applyQuaternion(orbitQuat);
    camera.quaternion.copy(orbitQuat);
  }

  domElement.addEventListener('pointerdown', onPointerDown);
  domElement.addEventListener('pointermove', onPointerMove);
  domElement.addEventListener('pointerup', finishPointer);
  domElement.addEventListener('pointercancel', finishPointer);
  domElement.addEventListener('wheel', onWheel, { passive: false });
  domElement.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);

  // Set initial camera framing immediately.
  update(0.016);

  function dispose() {
    domElement.removeEventListener('pointerdown', onPointerDown);
    domElement.removeEventListener('pointermove', onPointerMove);
    domElement.removeEventListener('pointerup', finishPointer);
    domElement.removeEventListener('pointercancel', finishPointer);
    domElement.removeEventListener('wheel', onWheel);
    domElement.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('keydown', onKeyDown);
  }

  return {
    resetView,
    handleResize,
    update,
    dispose,
    getDistance: () => distance,
    getDefaultDistance: () => defaultDistance,
  };
}
