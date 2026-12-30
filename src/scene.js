import * as THREE from '../vendor/three.module.min.js';

export function computeDefaultDistance(aspect) {
  return Math.max(11.4, 8.6 / Math.max(aspect, 0.35));
}

function buildEnvironmentMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x040712);

  const geometries = [];
  const materials = [];

  function addPanel(w, h, color, pos, lookAt) {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(color[0], color[1], color[2], THREE.LinearSRGBColorSpace),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
    geometries.push(geo);
    materials.push(mat);
  }

  // Deep enclosure shell so reflections never drop to pure flat zero.
  const domeGeo = new THREE.SphereGeometry(28, 24, 16);
  const domeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x070c1e),
    side: THREE.BackSide,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));
  geometries.push(domeGeo);
  materials.push(domeMat);

  // Overhead cool-white studio softbox for crisp curved specular streaks.
  addPanel(14, 10, [2.5, 2.6, 2.9], [1.5, 11.5, 5.5], [0, 0, 0]);
  // Secondary narrow kicker strip to accentuate rounded speedcube fillets.
  addPanel(16, 2.6, [1.9, 2.15, 2.55], [-5.5, 9.0, 8.0], [0, 0, 0]);
  // Front-left cool cyan cosmic rim panel.
  addPanel(9, 11, [0.42, 1.95, 2.55], [-11.5, 2.8, 1.0], [0, 0, 0]);
  // Right-back warm amber-gold rim panel.
  addPanel(9, 10, [2.45, 1.38, 0.62], [11.5, 2.4, -5.5], [0, 0, 0]);
  // Upper-back deep indigo-violet nebula bounce.
  addPanel(18, 10, [0.58, 0.44, 1.32], [0.0, 6.5, -13.0], [0, 0, 0]);
  // Soft front fill strip so dark bevel creases keep subtle shape.
  addPanel(10, 6, [0.42, 0.48, 0.66], [2.5, 1.5, 12.5], [0, 0, 0]);
  // Bottom cosmic bounce so yellow/underside caps remain luminous.
  addPanel(18, 18, [0.28, 0.32, 0.5], [0.0, -11.5, 0.0], [0, 0, 0]);

  const envRT = pmrem.fromScene(envScene, 0.035);

  pmrem.dispose();
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();

  return envRT;
}

function createNebulaSkyDome(renderer) {
  // Bake the seamless 3D FBM nebula once at startup into a cubemap so runtime
  // rendering performs a single textureCube lookup instead of 20 octaves/pixel.
  const bakeGeo = new THREE.SphereGeometry(10, 32, 24);
  const bakeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vWorldDir;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);

        float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
        float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
        float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
        float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
        float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
        float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
        float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
        float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

        float nx00 = mix(n000, n100, f.x);
        float nx10 = mix(n010, n110, f.x);
        float nx01 = mix(n001, n101, f.x);
        float nx11 = mix(n011, n111, f.x);

        float nxy0 = mix(nx00, nx10, f.y);
        float nxy1 = mix(nx01, nx11, f.y);
        return mix(nxy0, nxy1, f.z);
      }

      float fbm(vec3 p) {
        float val = 0.0;
        float amp = 0.52;
        mat3 rot = mat3(
          0.80, -0.60, 0.00,
          0.60,  0.80, 0.00,
          0.00,  0.00, 1.00
        );
        for (int i = 0; i < 5; i++) {
          val += amp * noise3(p);
          p = rot * p * 2.07 + vec3(13.1, 7.7, 5.3);
          amp *= 0.5;
        }
        return val;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);

        // Tilt galactic plane diagonally behind the cube hero angle.
        vec3 gDir = normalize(vec3(
          dir.x * 0.88 - dir.y * 0.42 + dir.z * 0.21,
          dir.x * 0.40 + dir.y * 0.89 - dir.z * 0.22,
          -dir.x * 0.25 + dir.y * 0.12 + dir.z * 0.96
        ));

        float band = exp(-pow(gDir.y * 2.45, 2.0));
        float broadBand = exp(-pow(gDir.y * 1.15, 2.0));

        vec3 p = gDir * 2.4;
        float warp = fbm(p * 0.95);
        float cloudA = fbm(p + vec3(warp * 1.35, -warp * 0.65, 2.1));
        float cloudB = fbm(p * 1.85 - vec3(warp * 0.9, 1.7, -warp * 0.8));
        float wisps = smoothstep(0.42, 0.84, cloudB) * band;

        // Dark dust lane carving subtle structure through the Milky Way band.
        float dustNoise = fbm(gDir * 3.8 + vec3(1.4, -0.7, 3.2));
        float dustLane = smoothstep(0.44, 0.72, dustNoise) * exp(-pow(gDir.y * 6.0, 2.0));

        // Base deep obsidian-indigo space gradient for dramatic star contrast.
        vec3 deepVoid = vec3(0.004, 0.007, 0.019);
        vec3 midnight = vec3(0.018, 0.028, 0.082);
        vec3 col = mix(deepVoid, midnight, broadBand * 0.82 + 0.18 * cloudA);

        // Rich cosmic nebula palette: indigo, cyan-teal wisps, violet-magenta, warm core.
        vec3 indigo = vec3(0.08, 0.10, 0.32);
        vec3 violet = vec3(0.28, 0.10, 0.45);
        vec3 cyanWisp = vec3(0.05, 0.44, 0.58);
        vec3 warmCore = vec3(0.50, 0.23, 0.25);

        col += indigo * smoothstep(0.30, 0.78, cloudA) * broadBand * 0.76;
        col += violet * smoothstep(0.38, 0.82, cloudB) * band * 0.62;
        col += cyanWisp * wisps * smoothstep(0.32, 0.84, cloudA + 0.18) * 0.64;

        // Subtle off-center galactic core glow lobes.
        float coreDistA = length(dir - normalize(vec3(-0.62, 0.30, -0.72)));
        float coreDistB = length(dir - normalize(vec3(0.58, -0.18, -0.79)));
        col += cyanWisp * exp(-coreDistA * 2.55) * (0.32 + 0.36 * cloudA);
        col += warmCore * exp(-coreDistB * 2.75) * (0.28 + 0.32 * cloudB);

        // Soft galactic dust occlusion for crisp depth contrast.
        col *= 1.0 - dustLane * 0.54;

        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
      }
    `,
  });

  const bakeScene = new THREE.Scene();
  bakeScene.add(new THREE.Mesh(bakeGeo, bakeMat));

  const cubeRT = new THREE.WebGLCubeRenderTarget(512, {
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const cubeCam = new THREE.CubeCamera(0.1, 20, cubeRT);
  cubeCam.update(renderer, bakeScene);

  bakeGeo.dispose();
  bakeMat.dispose();

  const geo = new THREE.SphereGeometry(95, 32, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSkyCube: { value: cubeRT.texture },
      uTime: { value: 0 },
      uPulse: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vWorldDir;
      uniform samplerCube uSkyCube;
      uniform float uTime;
      uniform float uPulse;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float a = uTime * 0.005;
        float ca = cos(a);
        float sa = sin(a);
        vec3 rotDir = vec3(ca * dir.x + sa * dir.z, dir.y, -sa * dir.x + ca * dir.z);

        vec3 col = textureCube(uSkyCube, rotDir).rgb;
        col *= 1.0 + uPulse * 0.28;

        // Micro-dither to eliminate 8-bit gradient banding on dark displays.
        float dither = (hash21(gl_FragCoord.xy) - 0.5) / 255.0;
        gl_FragColor = vec4(max(col + dither, vec3(0.0)), 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, material: mat, geometry: geo, cubeRT };
}

function createStarLayer({
  count,
  minRadius,
  maxRadius,
  sizeMin,
  sizeMax,
  bandConcentration = 0.0,
  heroSparkle = false,
  opacity = 1.0,
  seed = 1,
}) {
  let s = seed >>> 0;
  function rand() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  }

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  const palette = [
    new THREE.Color(0xcde2ff), // cool blue-white
    new THREE.Color(0xa6cbff), // blue giant tint
    new THREE.Color(0xf6f8ff), // crisp white
    new THREE.Color(0xfff0d4), // soft gold
    new THREE.Color(0xffd2b8), // faint rose-amber
    new THREE.Color(0xdad1ff), // pale lavender
  ];

  // Inverse tilt matching galactic plane in the sky dome.
  const tilt = new THREE.Euler(0.24, 0.22, -0.44);
  const tmp = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    let y;
    if (rand() < bandConcentration) {
      // Gaussian-like distribution around the galactic equator.
      const g = (rand() + rand() + rand()) / 3 - 0.5;
      y = Math.max(-1, Math.min(1, g * 1.15));
    } else {
      y = rand() * 2 - 1;
    }
    const rPlane = Math.sqrt(Math.max(0, 1 - y * y));
    const r = minRadius + Math.pow(rand(), 0.72) * (maxRadius - minRadius);

    tmp.set(Math.cos(theta) * rPlane * r, y * r, Math.sin(theta) * rPlane * r);
    if (bandConcentration > 0) tmp.applyEuler(tilt);

    positions[i * 3] = tmp.x;
    positions[i * 3 + 1] = tmp.y;
    positions[i * 3 + 2] = tmp.z;

    const c = palette[Math.floor(rand() * palette.length)];
    const brightness = 0.65 + rand() * 0.35;
    colors[i * 3] = c.r * brightness;
    colors[i * 3 + 1] = c.g * brightness;
    colors[i * 3 + 2] = c.b * brightness;

    const sizeBias = heroSparkle ? rand() : Math.pow(rand(), 2.6);
    sizes[i] = sizeMin + sizeBias * (sizeMax - sizeMin);
    phases[i] = rand() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uOpacity: { value: opacity },
      uSparkle: { value: heroSparkle ? 1.0 : 0.0 },
      uPulse: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPhase;
      varying vec3 vColor;
      varying float vTwinkle;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uPulse;

      void main() {
        vColor = color;
        float tw = 0.78 + 0.22 * sin(uTime * (0.9 + fract(aPhase) * 1.4) + aPhase * 6.2831);
        vTwinkle = tw * (1.0 + uPulse * 0.55);

        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (58.0 / max(-mvPosition.z, 1.0)) * (1.0 + uPulse * 0.24);
        gl_PointSize = clamp(gl_PointSize, 1.5, 48.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vColor;
      varying float vTwinkle;
      uniform float uOpacity;
      uniform float uSparkle;

      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv) * 2.0;
        if (d > 1.0) discard;

        float core = exp(-d * d * 5.8);
        float halo = exp(-d * d * 2.3) * 0.55;
        float alpha = core + halo;

        if (uSparkle > 0.5) {
          float ax = exp(-abs(uv.y) * 28.0) * exp(-abs(uv.x) * 3.8);
          float ay = exp(-abs(uv.x) * 28.0) * exp(-abs(uv.y) * 3.8);
          alpha += (ax + ay) * 0.58 * (1.0 - d);
        }

        vec3 col = mix(vColor, vec3(1.0), core * 0.45);
        gl_FragColor = vec4(col * vTwinkle, alpha * uOpacity * vTwinkle);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  return { points, material: mat, geometry: geo };
}

export function createSceneContext(container) {
  const width = Math.max(container.clientWidth || window.innerWidth, 1);
  const height = Math.max(container.clientHeight || window.innerHeight, 1);
  const aspect = width / height;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x040712);

  const camera = new THREE.PerspectiveCamera(36, aspect, 0.1, 200);
  const defaultDist = computeDefaultDistance(aspect);
  camera.position.set(0, 0, defaultDist);

  // Baked HDR studio + cosmic rim environment reflections.
  const envRT = buildEnvironmentMap(renderer);
  scene.environment = envRT.texture;

  // Directional key + dual cosmic rims + soft hemisphere fill.
  const keyLight = new THREE.DirectionalLight(0xf6f9ff, 1.65);
  keyLight.position.set(6, 10, 7);
  scene.add(keyLight);

  const cyanRim = new THREE.DirectionalLight(0x52dcff, 1.3);
  cyanRim.position.set(-9, 3, -4);
  scene.add(cyanRim);

  const goldRim = new THREE.DirectionalLight(0xffa45b, 1.12);
  goldRim.position.set(8, 2, -7);
  scene.add(goldRim);

  const hemiLight = new THREE.HemisphereLight(0x9fb8ff, 0x1a1530, 0.42);
  scene.add(hemiLight);

  // Galaxy nebula sky dome (baked once into cubemap for fast rendering).
  const nebula = createNebulaSkyDome(renderer);
  scene.add(nebula.mesh);

  // Multi-layer 3D starfield & near parallax stardust.
  const farStars = createStarLayer({
    count: 1800,
    minRadius: 42,
    maxRadius: 86,
    sizeMin: 2.8,
    sizeMax: 8.2,
    bandConcentration: 0.52,
    heroSparkle: false,
    opacity: 0.98,
    seed: 104729,
  });
  scene.add(farStars.points);

  const heroStars = createStarLayer({
    count: 46,
    minRadius: 44,
    maxRadius: 78,
    sizeMin: 11.0,
    sizeMax: 21.0,
    bandConcentration: 0.45,
    heroSparkle: true,
    opacity: 1.0,
    seed: 91373,
  });
  scene.add(heroStars.points);

  // Strictly outside the cube diagonal radius (~2.6) so motes never clip through cubies.
  const nearDust = createStarLayer({
    count: 130,
    minRadius: 5.8,
    maxRadius: 18.0,
    sizeMin: 2.2,
    sizeMax: 4.8,
    bandConcentration: 0.12,
    heroSparkle: false,
    opacity: 0.48,
    seed: 33921,
  });
  scene.add(nearDust.points);

  let shimmer = 0;

  function triggerSolveShimmer() {
    shimmer = 1.0;
  }

  function update(timeSec, dt) {
    if (shimmer > 0.001) {
      shimmer = Math.max(0, shimmer - dt * 0.72);
    } else {
      shimmer = 0;
    }

    const pulse = Math.sin(shimmer * Math.PI);
    nebula.material.uniforms.uTime.value = timeSec;
    nebula.material.uniforms.uPulse.value = pulse;

    farStars.material.uniforms.uTime.value = timeSec;
    farStars.material.uniforms.uPulse.value = pulse;
    heroStars.material.uniforms.uTime.value = timeSec;
    heroStars.material.uniforms.uPulse.value = pulse;
    nearDust.material.uniforms.uTime.value = timeSec;
    nearDust.material.uniforms.uPulse.value = pulse;

    // Gentle drift on distant cosmic field and near parallax motes.
    farStars.points.rotation.y = timeSec * 0.0035;
    heroStars.points.rotation.y = timeSec * 0.0042;
    nearDust.points.rotation.y = timeSec * 0.022;
    nearDust.points.rotation.x = Math.sin(timeSec * 0.07) * 0.06;
  }

  function resize(newWidth, newHeight) {
    const w = Math.max(newWidth, 1);
    const h = Math.max(newHeight, 1);
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    farStars.material.uniforms.uPixelRatio.value = pr;
    heroStars.material.uniforms.uPixelRatio.value = pr;
    nearDust.material.uniforms.uPixelRatio.value = pr;
  }

  function dispose() {
    envRT.dispose();
    nebula.geometry.dispose();
    nebula.material.dispose();
    nebula.cubeRT.dispose();
    farStars.geometry.dispose();
    farStars.material.dispose();
    heroStars.geometry.dispose();
    heroStars.material.dispose();
    nearDust.geometry.dispose();
    nearDust.material.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  }

  return {
    renderer,
    scene,
    camera,
    triggerSolveShimmer,
    update,
    resize,
    dispose,
  };
}
