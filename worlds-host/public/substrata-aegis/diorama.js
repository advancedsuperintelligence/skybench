import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { createTexturePack } from "./textures.js";

const COL_X = [-5.4, -2.2, 2.2, 5.4];
const ROW_Y = [2.7, 0.3, -2.1, -4.5];
const CELL_W = 2.8;
const CELL_H = 2.15;
const CELL_D = 2.6;
const CELL_Z = 0.15;
const FRONT_Z = 1.45;
const BACK_WALL_Z = -1.15;

export const GRID_POS = {
  cellX(col) {
    return COL_X[col] ?? 0;
  },
  cellY(row) {
    return ROW_Y[row] ?? 0;
  },
  ELEVATOR_X: 0
};

const CAMERA_PRESETS = {
  diorama: { az: 0.42, el: 0.30, dist: 28.8, target: new THREE.Vector3(0, 0.85, -0.3) },
  front: { az: 0.0, el: 0.04, dist: 26.2, target: new THREE.Vector3(0, 0.7, 0) },
  surface: { az: -0.34, el: 0.34, dist: 18.4, target: new THREE.Vector3(0, 5.2, -0.5) },
  closeup: { az: 0.2, el: 0.11, dist: 11.4, target: new THREE.Vector3(0, 0.8, 0.2) }
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function pseudoNoise(x, y, z = 0) {
  const s = Math.sin(x * 1.7 + y * 2.3 + z * 1.1) * 0.5
    + Math.cos(x * 3.1 - y * 1.9 + z * 2.7) * 0.3
    + Math.sin(x * 5.7 + y * 4.9 - z * 3.3) * 0.2;
  return s;
}

function mountainHeightAt(x, z) {
  // Base deck is at y = 3.9. Front cutaway is z = +1.45.
  // Sculpt twin alpine peaks behind the cutaway, with a flat terrace on the left flank for the airlock bunker.
  const zBack = clamp((1.45 - z) / 4.2, 0, 1);
  const edgeFade = clamp(1 - Math.pow(Math.abs(x) / 7.85, 2.4), 0.08, 1);

  const peak1 = 4.6 * Math.exp(-((x + 0.5) * (x + 0.5) / 14.0 + (z + 1.55) * (z + 1.55) / 5.2));
  const peak2 = 3.2 * Math.exp(-((x - 3.6) * (x - 3.6) / 10.5 + (z + 1.15) * (z + 1.15) / 4.5));
  const ridgeLeft = 2.0 * Math.exp(-((x + 4.4) * (x + 4.4) / 9.0 + (z + 1.85) * (z + 1.85) / 4.0));

  const crag = (pseudoNoise(x * 0.45, z * 0.55) * 0.48 + pseudoNoise(x * 1.1, z * 1.1) * 0.16) * zBack;
  let h = 3.92 + (peak1 + peak2 + ridgeLeft + crag) * edgeFade * (0.28 + 0.72 * Math.sqrt(zBack));

  // Flatten terrace on front-left flank for surface airlock entrance
  const airlockDist = Math.hypot((x + 5.25) * 0.85, (z - 0.15) * 1.0);
  if (airlockDist < 1.9) {
    const t = clamp(1 - airlockDist / 1.9, 0, 1);
    const smooth = t * t * (3 - 2 * t);
    h = lerp(h, 4.18, smooth * 0.88);
  }

  // Slight shoulder on right flank for wind turbine
  const turbineDist = Math.hypot((x - 5.1) * 0.9, (z + 0.35) * 0.9);
  if (turbineDist < 1.4) {
    const t = clamp(1 - turbineDist / 1.4, 0, 1);
    h = lerp(h, 5.05, t * t * 0.55);
  }

  return Math.max(3.92, h);
}

export function createDioramaScene(canvas) {
  const textures = createTexturePack();

  // Scene & studio atmosphere
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x080b12);
  scene.fog = new THREE.FogExp2(0x080b12, 0.0125);

  const initW = canvas.clientWidth || window.innerWidth || 1280;
  const initH = canvas.clientHeight || window.innerHeight || 720;

  const camera = new THREE.PerspectiveCamera(36, initW / initH, 0.2, 140);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
    preserveDrawingBuffer: true
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(initW, initH, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // PBR environment reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.48;

  // Post-processing pipeline with selective cinematic bloom
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.22, 0.48, 0.95);
  const outputPass = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);

  // Studio & alpine lighting rig
  const hemiLight = new THREE.HemisphereLight(0x9ec0eb, 0x1a1d28, 0.58);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffeed9, 1.85);
  sunLight.position.set(11, 18, 13);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 48;
  sunLight.shadow.camera.left = -12;
  sunLight.shadow.camera.right = 12;
  sunLight.shadow.camera.top = 12;
  sunLight.shadow.camera.bottom = -10;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight(0x5288d4, 0.95);
  rimLight.position.set(-14, 9, -10);
  scene.add(rimLight);

  const magmaUnderLight = new THREE.PointLight(0xff5e1a, 4.5, 16, 1.5);
  magmaUnderLight.position.set(0, -7.2, 1.0);
  scene.add(magmaUnderLight);

  // Shared PBR materials
  const mats = {
    rockStrata: new THREE.MeshStandardMaterial({
      map: textures.rockStrata.map,
      bumpMap: textures.rockStrata.bumpMap,
      bumpScale: 0.14,
      roughnessMap: textures.rockStrata.roughnessMap,
      roughness: 0.9,
      metalness: 0.08,
      emissive: new THREE.Color(0xff5a18),
      emissiveMap: textures.rockStrata.emissiveMap,
      emissiveIntensity: 1.55
    }),
    unexcavatedRock: new THREE.MeshStandardMaterial({
      map: textures.unexcavatedRock.map,
      bumpMap: textures.unexcavatedRock.bumpMap,
      bumpScale: 0.16,
      roughness: 0.88,
      metalness: 0.12,
      emissive: new THREE.Color(0xd98a3b),
      emissiveMap: textures.unexcavatedRock.emissiveMap,
      emissiveIntensity: 0.7
    }),
    deepRock: new THREE.MeshStandardMaterial({
      map: textures.deepRock.map,
      bumpMap: textures.deepRock.bumpMap,
      bumpScale: 0.18,
      roughness: 0.84,
      metalness: 0.16,
      emissive: new THREE.Color(0xff6b24),
      emissiveMap: textures.deepRock.emissiveMap,
      emissiveIntensity: 1.25
    }),
    concrete: new THREE.MeshStandardMaterial({
      map: textures.concrete.map,
      bumpMap: textures.concrete.bumpMap,
      bumpScale: 0.04,
      roughnessMap: textures.concrete.roughnessMap,
      roughness: 0.86,
      metalness: 0.06
    }),
    darkConcrete: new THREE.MeshStandardMaterial({
      map: textures.concrete.map,
      bumpMap: textures.concrete.bumpMap,
      bumpScale: 0.05,
      color: 0x5c6675,
      roughness: 0.85,
      metalness: 0.14
    }),
    metalFloor: new THREE.MeshStandardMaterial({
      map: textures.metalFloor.map,
      bumpMap: textures.metalFloor.bumpMap,
      bumpScale: 0.035,
      roughnessMap: textures.metalFloor.roughnessMap,
      roughness: 0.55,
      metalness: 0.68
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      color: 0x262e38,
      roughness: 0.42,
      metalness: 0.82
    }),
    brushedSteel: new THREE.MeshStandardMaterial({
      color: 0x7e8a99,
      roughness: 0.34,
      metalness: 0.84
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xc99a4a,
      roughness: 0.3,
      metalness: 0.88
    }),
    copper: new THREE.MeshStandardMaterial({
      color: 0xb86640,
      roughness: 0.34,
      metalness: 0.85
    }),
    hazard: new THREE.MeshStandardMaterial({
      map: textures.hazardStripe,
      roughness: 0.55,
      metalness: 0.25
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x9ed8ff,
      roughness: 0.08,
      metalness: 0.05,
      transmission: 0.72,
      transparent: true,
      opacity: 0.58,
      ior: 1.45
    }),
    waterGlass: new THREE.MeshPhysicalMaterial({
      color: 0x20d6e0,
      emissive: 0x0b5868,
      emissiveIntensity: 0.65,
      roughness: 0.1,
      metalness: 0.05,
      transparent: true,
      opacity: 0.66
    }),
    screenCyan: new THREE.MeshStandardMaterial({
      map: textures.screenCyan,
      emissiveMap: textures.screenCyan,
      emissive: 0xffffff,
      emissiveIntensity: 0.95,
      roughness: 0.25
    }),
    screenAmber: new THREE.MeshStandardMaterial({
      map: textures.screenAmber,
      emissiveMap: textures.screenAmber,
      emissive: 0xffffff,
      emissiveIntensity: 0.95,
      roughness: 0.25
    }),
    screenEmerald: new THREE.MeshStandardMaterial({
      map: textures.screenEmerald,
      emissiveMap: textures.screenEmerald,
      emissive: 0xffffff,
      emissiveIntensity: 0.95,
      roughness: 0.25
    }),
    foliage: new THREE.MeshStandardMaterial({
      color: 0x278a4e,
      roughness: 0.75,
      metalness: 0.04
    }),
    foliageBright: new THREE.MeshStandardMaterial({
      color: 0x3ec473,
      emissive: 0x114d28,
      emissiveIntensity: 0.45,
      roughness: 0.65
    }),
    warmWood: new THREE.MeshStandardMaterial({
      color: 0x7c5338,
      roughness: 0.68,
      metalness: 0.06
    }),
    creamPod: new THREE.MeshStandardMaterial({
      color: 0xd9d3c7,
      roughness: 0.42,
      metalness: 0.1
    })
  };

  // Root floating diorama group (for subtle floating feel or micro-tremor)
  const dioramaRoot = new THREE.Group();
  scene.add(dioramaRoot);

  // Floating studio base shadow
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 11),
    new THREE.MeshBasicMaterial({
      map: textures.studioShadow,
      transparent: true,
      depthWrite: false
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, -7.85, -0.4);
  scene.add(shadowPlane);

  // ---------------------------------------------------------------------------
  // 1. FLOATING GEOLOGICAL CUTAWAY BLOCK & STRUCTURAL GRID FRAME
  // ---------------------------------------------------------------------------
  function buildGeologicalBlock() {
    const geoGroup = new THREE.Group();

    // Sculpted back mountain rock mass (behind z = -1.16)
    const backGeo = new THREE.BoxGeometry(15.5, 10.6, 2.6, 26, 20, 6);
    const bp = backGeo.attributes.position;
    for (let i = 0; i < bp.count; i++) {
      let x = bp.getX(i);
      let y = bp.getY(i);
      let z = bp.getZ(i);
      // Taper bottom keel inward
      if (y < -3.4) {
        const t = clamp((-3.4 - y) / 1.9, 0, 1);
        x *= 1 - t * 0.16;
        if (z < 0) z *= 1 - t * 0.28;
      }
      // Keep front face (z > 1.25) flat so it seals cleanly behind rooms
      if (z < 1.15) {
        const n = pseudoNoise(x * 0.35, y * 0.4, z * 0.45);
        z += n * 0.32;
        x += pseudoNoise(y * 0.38, z * 0.5, x * 0.25) * 0.22;
      }
      if (y < -4.8) {
        y += pseudoNoise(x * 0.5, z * 0.5, 2) * 0.28;
      }
      bp.setXYZ(i, x, y, z);
    }
    backGeo.computeVertexNormals();
    const backRock = new THREE.Mesh(backGeo, mats.rockStrata);
    backRock.position.set(0, -1.35, -2.48);
    backRock.castShadow = true;
    backRock.receiveShadow = true;
    geoGroup.add(backRock);

    // Left & right cutaway geological rock flanks
    for (const side of [-1, 1]) {
      const flankGeo = new THREE.BoxGeometry(0.95, 9.75, 2.75, 4, 18, 6);
      const fp = flankGeo.attributes.position;
      for (let i = 0; i < fp.count; i++) {
        let x = fp.getX(i);
        let y = fp.getY(i);
        let z = fp.getZ(i);
        const isOuterX = side < 0 ? x < -0.2 : x > 0.2;
        if (isOuterX) {
          x += side * pseudoNoise(y * 0.45, z * 0.6, side * 3) * 0.22;
        }
        // Crisp slight chamfer on front cutaway edge
        if (z > 1.2 && isOuterX) {
          x -= side * 0.08;
        }
        fp.setXYZ(i, x, y, z);
      }
      flankGeo.computeVertexNormals();
      const flank = new THREE.Mesh(flankGeo, mats.rockStrata);
      flank.position.set(side * 7.32, -0.95, 0.08);
      flank.castShadow = true;
      flank.receiveShadow = true;
      geoGroup.add(flank);
    }

    // Bottom sheared bedrock keel beneath row 3 (y = -5.68 down to -6.65)
    const keelGeo = new THREE.BoxGeometry(15.2, 1.05, 2.8, 22, 4, 6);
    const kp = keelGeo.attributes.position;
    for (let i = 0; i < kp.count; i++) {
      let x = kp.getX(i);
      let y = kp.getY(i);
      let z = kp.getZ(i);
      if (y < 0) {
        const t = clamp(-y / 0.525, 0, 1);
        x *= 1 - t * 0.14;
        y -= Math.abs(pseudoNoise(x * 0.42, z * 0.55, 7)) * 0.32 * t;
      }
      kp.setXYZ(i, x, y, z);
    }
    keelGeo.computeVertexNormals();
    const keel = new THREE.Mesh(keelGeo, mats.rockStrata);
    keel.position.set(0, -6.18, 0.05);
    keel.castShadow = true;
    keel.receiveShadow = true;
    geoGroup.add(keel);

    // Glowing magma fissure veins along the bottom cutaway face
    const magmaMat = new THREE.MeshStandardMaterial({
      color: 0xff621a,
      emissive: 0xff4d0a,
      emissiveIntensity: 2.2,
      roughness: 0.3
    });
    const magmaPositions = [
      [-4.2, -6.12, 1.38, 1.7, 0.06, 0.15],
      [-1.1, -6.28, 1.36, 2.1, 0.07, -0.12],
      [2.5, -6.15, 1.38, 1.8, 0.06, 0.18],
      [4.9, -6.02, 1.35, 1.2, 0.05, -0.2]
    ];
    for (const [mx, my, mz, mw, mh, rz] of magmaPositions) {
      const vein = new THREE.Mesh(new THREE.BoxGeometry(mw, mh, 0.14), magmaMat);
      vein.position.set(mx, my, mz);
      vein.rotation.z = rz;
      geoGroup.add(vein);
    }

    // Horizontal reinforced floor slabs + front steel cutaway bevel lips
    const slabYs = [3.9, 1.5, -0.9, -3.3, -5.7];
    for (const sy of slabYs) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.24, 2.66), mats.darkConcrete);
      slab.position.set(0, sy, 0.14);
      slab.castShadow = true;
      slab.receiveShadow = true;
      geoGroup.add(slab);

      // Crisp front beveled steel lip
      const lip = new THREE.Mesh(new THREE.BoxGeometry(13.9, 0.12, 0.12), mats.darkSteel);
      lip.position.set(0, sy, FRONT_Z + 0.02);
      geoGroup.add(lip);
    }

    // Vertical structural load-bearing concrete pillars between columns
    const pillarXs = [-6.85, -3.8, -0.76, 0.76, 3.8, 6.85];
    for (const px of pillarXs) {
      const w = Math.abs(px) < 1 ? 0.16 : 0.36;
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(w, 9.6, 2.64), mats.darkConcrete);
      pillar.position.set(px, -0.9, 0.14);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      geoGroup.add(pillar);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, 9.62, 0.1), mats.darkSteel);
      trim.position.set(px, -0.9, FRONT_Z + 0.01);
      geoGroup.add(trim);
    }

    // Exposed vertical industrial utility pipes on the cutaway rock flanks
    for (const side of [-1, 1]) {
      const pipeX = side * 6.98;
      const mainPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 9.4, 10), mats.copper);
      mainPipe.position.set(pipeX, -0.9, FRONT_Z + 0.04);
      geoGroup.add(mainPipe);

      const auxPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 9.2, 8), mats.brass);
      auxPipe.position.set(pipeX + side * 0.16, -0.9, FRONT_Z - 0.04);
      geoGroup.add(auxPipe);

      for (let r = 0; r < 5; r++) {
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.18), mats.darkSteel);
        bracket.position.set(pipeX + side * 0.06, 3.1 - r * 2.1, FRONT_Z + 0.01);
        geoGroup.add(bracket);
      }
    }

    dioramaRoot.add(geoGroup);
  }

  // ---------------------------------------------------------------------------
  // 2. ALPINE SNOWY MOUNTAIN PEAK & SURFACE STRUCTURES (y >= 3.9)
  // ---------------------------------------------------------------------------
  const surfaceAnimated = {
    radarDish: null,
    turbineBlades: null,
    beaconLight: null,
    beaconBulbMat: null,
    auroraCurtains: []
  };

  function buildAlpineSurface() {
    const surfGroup = new THREE.Group();

    // Sculpted mountain terrain mesh
    const segX = 64;
    const segZ = 24;
    const width = 15.5;
    const depth = 5.2;
    const terrainGeo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    terrainGeo.rotateX(-Math.PI / 2);

    const pos = terrainGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    // First pass: set heights
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i) - 1.15; // z spans -3.75 to +1.45
      const y = mountainHeightAt(x, z);
      pos.setXYZ(i, x, y, z);
    }
    terrainGeo.computeVertexNormals();

    // Second pass: vertex colors based on slope + elevation (alpine granite vs crisp snow)
    const norm = terrainGeo.attributes.normal;
    const snowCol = new THREE.Color(0xc8d6e6);
    const shadeSnow = new THREE.Color(0x93aac4);
    const graniteCol = new THREE.Color(0x3a4352);
    const darkCrag = new THREE.Color(0x252c38);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const ny = norm.getY(i);
      const snowFactor = clamp((ny - 0.58) * 3.1 + (y - 4.8) * 0.14 + pseudoNoise(x * 0.9, z * 0.9) * 0.18, 0, 1);

      if (snowFactor > 0.5) {
        tmpCol.copy(shadeSnow).lerp(snowCol, clamp((snowFactor - 0.5) * 2, 0, 1));
      } else {
        tmpCol.copy(darkCrag).lerp(graniteCol, clamp(snowFactor * 2, 0, 1));
      }
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      bumpMap: textures.snowRock.bumpMap,
      bumpScale: 0.1,
      roughnessMap: textures.snowRock.roughnessMap,
      roughness: 0.9,
      metalness: 0.02
    });
    const mountainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    mountainMesh.castShadow = true;
    mountainMesh.receiveShadow = true;
    surfGroup.add(mountainMesh);

    // Front cross-section skirt along z = +1.45 sealing terrain to top slab at y = 3.9
    const skirtVerts = [];
    const skirtUvs = [];
    const steps = 48;
    for (let i = 0; i < steps; i++) {
      const x0 = -width / 2 + (i / steps) * width;
      const x1 = -width / 2 + ((i + 1) / steps) * width;
      const y0 = mountainHeightAt(x0, FRONT_Z);
      const y1 = mountainHeightAt(x1, FRONT_Z);
      const yBot = 3.88;
      skirtVerts.push(
        x0, yBot, FRONT_Z, x1, yBot, FRONT_Z, x1, y1, FRONT_Z,
        x0, yBot, FRONT_Z, x1, y1, FRONT_Z, x0, y0, FRONT_Z
      );
      const u0 = i / steps;
      const u1 = (i + 1) / steps;
      skirtUvs.push(u0, 0, u1, 0, u1, 0.25, u0, 0, u1, 0.25, u0, 0.25);
    }
    const skirtGeo = new THREE.BufferGeometry();
    skirtGeo.setAttribute("position", new THREE.Float32BufferAttribute(skirtVerts, 3));
    skirtGeo.setAttribute("uv", new THREE.Float32BufferAttribute(skirtUvs, 2));
    skirtGeo.computeVertexNormals();
    const skirtMesh = new THREE.Mesh(skirtGeo, mats.rockStrata);
    surfGroup.add(skirtMesh);

    // Layered snow-dusted alpine evergreen pine trees
    const pineTrunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.9 });
    const pineNeedlesMat = new THREE.MeshStandardMaterial({ color: 0x1e4434, roughness: 0.85 });
    const pineSnowMat = new THREE.MeshStandardMaterial({ color: 0xe6effa, roughness: 0.72 });

    const treeCoords = [
      [-6.5, 0.7, 0.9], [-6.1, -0.8, 1.05], [-3.8, 0.75, 0.85], [-3.2, -0.5, 1.1],
      [-2.4, 0.6, 0.78], [-1.7, -0.1, 0.95], [0.4, 0.85, 0.82], [1.1, 0.2, 1.0],
      [2.6, 0.65, 0.92], [3.3, 0.1, 1.05], [4.1, 0.8, 0.85], [6.2, 0.5, 0.96],
      [6.6, -0.5, 1.08], [5.8, -1.3, 0.88], [-4.8, -1.7, 0.9], [-2.8, -2.1, 0.95],
      [2.1, -2.2, 0.92], [4.5, -1.9, 1.0]
    ];

    for (const [tx, tz, sc] of treeCoords) {
      const ty = mountainHeightAt(tx, tz);
      const tree = new THREE.Group();
      tree.position.set(tx, ty - 0.04, tz);
      tree.scale.setScalar(sc);

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 0.34, 6), pineTrunkMat);
      trunk.position.y = 0.15;
      tree.add(trunk);

      for (let tier = 0; tier < 3; tier++) {
        const r = 0.28 - tier * 0.065;
        const h = 0.38 - tier * 0.04;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), pineNeedlesMat);
        cone.position.y = 0.35 + tier * 0.22;
        cone.castShadow = true;
        tree.add(cone);

        const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.78, h * 0.42, 7), pineSnowMat);
        cap.position.y = 0.45 + tier * 0.22;
        tree.add(cap);
      }
      surfGroup.add(tree);
    }

    // Surface concrete blast-door airlock entrance on the left flank
    const bunker = new THREE.Group();
    const bx = -5.25;
    const bz = 0.2;
    const by = mountainHeightAt(bx, bz);
    bunker.position.set(bx, by, bz);

    const bunkerPad = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.22, 1.7), mats.darkConcrete);
    bunkerPad.position.y = 0.05;
    bunkerPad.receiveShadow = true;
    bunker.add(bunkerPad);

    const bunkerBody = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.95, 1.15), mats.concrete);
    bunkerBody.position.set(0, 0.58, -0.15);
    bunkerBody.castShadow = true;
    bunkerBody.receiveShadow = true;
    bunker.add(bunkerBody);

    const bunkerRoof = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.14, 1.32), mats.darkSteel);
    bunkerRoof.position.set(0, 1.1, -0.12);
    bunker.add(bunkerRoof);

    // Blast door face + hazard trim
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.72, 0.12), mats.darkSteel);
    doorFrame.position.set(0, 0.52, 0.44);
    bunker.add(doorFrame);

    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.58, 0.08), mats.brushedSteel);
    doorPanel.position.set(0, 0.5, 0.48);
    bunker.add(doorPanel);

    const hazardBar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.11, 0.06), mats.hazard);
    hazardBar.position.set(0, 0.94, 0.44);
    bunker.add(hazardBar);

    const bunkerBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0xffb833, emissive: 0xffa01a, emissiveIntensity: 2.2 })
    );
    bunkerBeacon.position.set(0.68, 1.24, 0.28);
    bunker.add(bunkerBeacon);

    // Comm mast beside surface bunker
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 1.25, 8), mats.brushedSteel);
    mast.position.set(-0.68, 1.72, -0.35);
    bunker.add(mast);

    surfGroup.add(bunker);

    // Rotating alpine radar array on mid-ridge
    const radarX = 1.45;
    const radarZ = -0.65;
    const radarY = mountainHeightAt(radarX, radarZ);
    const radarBase = new THREE.Group();
    radarBase.position.set(radarX, radarY, radarZ);

    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 0.55, 8), mats.darkConcrete);
    pedestal.position.y = 0.22;
    radarBase.add(pedestal);

    const radarTurret = new THREE.Group();
    radarTurret.position.y = 0.55;
    const turretMast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.36, 8), mats.darkSteel);
    turretMast.position.y = 0.16;
    radarTurret.add(turretMast);

    const dish = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42),
      new THREE.MeshStandardMaterial({ color: 0xdbe3ec, roughness: 0.38, metalness: 0.4, side: THREE.DoubleSide })
    );
    dish.rotation.x = Math.PI * 0.65;
    dish.position.set(0, 0.42, 0.08);
    radarTurret.add(dish);

    const dishTip = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0x4ae8ff, emissive: 0x38d9ff, emissiveIntensity: 2.4 })
    );
    dishTip.position.set(0, 0.48, 0.26);
    radarTurret.add(dishTip);

    radarBase.add(radarTurret);
    surfaceAnimated.radarDish = radarTurret;
    surfGroup.add(radarBase);

    // Alpine wind turbine on right shoulder
    const turbX = 5.1;
    const turbZ = -0.35;
    const turbY = mountainHeightAt(turbX, turbZ);
    const turbine = new THREE.Group();
    turbine.position.set(turbX, turbY, turbZ);

    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.12, 2.05, 10),
      new THREE.MeshStandardMaterial({ color: 0xd8e0ea, roughness: 0.35, metalness: 0.35 })
    );
    tower.position.y = 0.98;
    tower.castShadow = true;
    turbine.add(tower);

    const nacelle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.38), mats.darkSteel);
    nacelle.position.set(0, 2.02, 0.04);
    turbine.add(nacelle);

    const hub = new THREE.Group();
    hub.position.set(0, 2.02, 0.24);
    const hubCap = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.18, 10), mats.brass);
    hubCap.rotation.x = Math.PI / 2;
    hub.add(hubCap);

    const bladeMat = new THREE.MeshStandardMaterial({ color: 0xeaf0f6, roughness: 0.32, metalness: 0.2 });
    for (let b = 0; b < 3; b++) {
      const bladeWrap = new THREE.Group();
      bladeWrap.rotation.z = (b * Math.PI * 2) / 3;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.88, 0.02), bladeMat);
      blade.position.y = 0.46;
      blade.rotation.y = 0.22;
      bladeWrap.add(blade);
      hub.add(bladeWrap);
    }
    turbine.add(hub);
    surfaceAnimated.turbineBlades = hub;
    surfGroup.add(turbine);

    // Summit Mountain Beacon spire (intensifies when Mountain Beacon milestone is won)
    const sumX = -0.5;
    const sumZ = -1.55;
    const sumY = mountainHeightAt(sumX, sumZ);
    const summitSpire = new THREE.Group();
    summitSpire.position.set(sumX, sumY - 0.08, sumZ);

    const spireBase = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, 0.55, 8), mats.darkSteel);
    spireBase.position.y = 0.24;
    summitSpire.add(spireBase);

    const spireRod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 0.95, 8), mats.brass);
    spireRod.position.y = 0.92;
    summitSpire.add(spireRod);

    const beaconBulbMat = new THREE.MeshStandardMaterial({
      color: 0xffd57a,
      emissive: 0xffaa2b,
      emissiveIntensity: 1.8,
      roughness: 0.15
    });
    const beaconBulb = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 1), beaconBulbMat);
    beaconBulb.position.y = 1.48;
    summitSpire.add(beaconBulb);

    const beaconLight = new THREE.PointLight(0xffb84d, 1.4, 9, 1.6);
    beaconLight.position.y = 1.6;
    summitSpire.add(beaconLight);

    surfaceAnimated.beaconLight = beaconLight;
    surfaceAnimated.beaconBulbMat = beaconBulbMat;
    surfGroup.add(summitSpire);

    // Aurora shimmering curtains (feathered edges, visible during "aurora" weather)
    for (let i = 0; i < 3; i++) {
      const aGeo = new THREE.PlaneGeometry(15, 4.2, 20, 4);
      const aMat = new THREE.MeshBasicMaterial({
        map: textures.auroraCurtain,
        color: i === 1 ? 0x62ffd4 : 0x70beff,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const curtain = new THREE.Mesh(aGeo, aMat);
      curtain.position.set((i - 1) * 2.1, 9.6 + i * 0.45, -3.4 - i * 0.9);
      curtain.rotation.y = (i - 1) * 0.14;
      surfGroup.add(curtain);
      surfaceAnimated.auroraCurtains.push({ mesh: curtain, mat: aMat, phase: i * 1.9 });
    }

    dioramaRoot.add(surfGroup);
  }

  // ---------------------------------------------------------------------------
  // 3. CENTRAL MAG-RAIL ELEVATOR SHAFT & ANIMATED CAR (x = 0)
  // ---------------------------------------------------------------------------
  const elevatorRig = {
    car: null,
    pulley: null,
    currentY: ROW_Y[0],
    targetY: ROW_Y[0],
    levelLeds: []
  };

  function buildElevatorShaft() {
    const shaft = new THREE.Group();
    shaft.position.set(GRID_POS.ELEVATOR_X, 0, 0);

    // Back steel spine
    const spine = new THREE.Mesh(new THREE.BoxGeometry(1.36, 9.6, 0.22), mats.darkSteel);
    spine.position.set(0, -0.9, BACK_WALL_Z + 0.1);
    shaft.add(spine);

    // Twin vertical brass Mag-Rail guide rails
    for (const rx of [-0.52, 0.52]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 9.5, 10), mats.brass);
      rail.position.set(rx, -0.9, 0.25);
      shaft.add(rail);

      const glowStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.025, 9.4, 0.025),
        new THREE.MeshStandardMaterial({ color: 0x5be7ff, emissive: 0x38d9ff, emissiveIntensity: 1.3 })
      );
      glowStrip.position.set(rx * 1.15, -0.9, 0.02);
      shaft.add(glowStrip);
    }

    // Floor indicator LEDs at each of the 4 levels
    for (let r = 0; r < 4; r++) {
      const ledMat = new THREE.MeshStandardMaterial({
        color: 0x5be7ff,
        emissive: 0x38d9ff,
        emissiveIntensity: 0.6
      });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.06, 0.06), ledMat);
      led.position.set(0, ROW_Y[r] + 0.98, FRONT_Z - 0.18);
      shaft.add(led);
      elevatorRig.levelLeds.push(ledMat);
    }

    // Overhead drive wheel at top of shaft
    const pulley = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.055, 8, 18), mats.brass);
    pulley.position.set(0, 3.68, 0.1);
    shaft.add(pulley);
    elevatorRig.pulley = pulley;

    // Animated Glass-and-Brass Mag-Rail Elevator Car
    const car = new THREE.Group();
    car.position.set(0, ROW_Y[0], 0.24);

    const floorDeck = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.12, 1.24), mats.darkSteel);
    floorDeck.position.y = -0.82;
    car.add(floorDeck);

    const roofDeck = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.12, 1.24), mats.darkSteel);
    roofDeck.position.y = 0.82;
    car.add(roofDeck);

    // Brass corner pillars
    for (const cx of [-0.5, 0.5]) {
      for (const cz of [-0.54, 0.54]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.6, 8), mats.brass);
        post.position.set(cx, 0, cz);
        car.add(post);
      }
    }

    // Glass cab walls (back & sides, open/glass front)
    const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.48, 1.08), mats.glass);
    car.add(cabGlass);

    // Glowing mag-lev halo rings top and bottom
    const magRingMat = new THREE.MeshStandardMaterial({
      color: 0xffc864,
      emissive: 0xffaa33,
      emissiveIntensity: 1.9
    });
    const topHalo = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.04, 1.02), magRingMat);
    topHalo.position.y = 0.74;
    car.add(topHalo);

    const botHalo = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.04, 1.02), magRingMat);
    botHalo.position.y = -0.74;
    car.add(botHalo);

    shaft.add(car);
    elevatorRig.car = car;
    dioramaRoot.add(shaft);
  }

  // ---------------------------------------------------------------------------
  // 4. ROOM INTERIOR BUILDERS (8 ROOM TYPES + TIER 1/2/3 UPGRADES)
  // ---------------------------------------------------------------------------
  function buildRoomShell(accentColor = 0x38d9ff) {
    const shell = new THREE.Group();

    // Back concrete wall
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(CELL_W, CELL_H, 0.14), mats.concrete);
    backWall.position.set(0, 0, -CELL_D / 2 + 0.07);
    backWall.receiveShadow = true;
    shell.add(backWall);

    // Left & right side walls
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.1, CELL_H, CELL_D), mats.concrete);
    leftWall.position.set(-CELL_W / 2 + 0.05, 0, 0);
    leftWall.receiveShadow = true;
    shell.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.1, CELL_H, CELL_D), mats.concrete);
    rightWall.position.set(CELL_W / 2 - 0.05, 0, 0);
    rightWall.receiveShadow = true;
    shell.add(rightWall);

    // Industrial steel deck floor
    const floor = new THREE.Mesh(new THREE.BoxGeometry(CELL_W - 0.08, 0.08, CELL_D - 0.04), mats.metalFloor);
    floor.position.set(0, -CELL_H / 2 + 0.04, 0);
    floor.receiveShadow = true;
    shell.add(floor);

    // Ceiling fixture + glowing light bar
    const ceilingBar = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 0.24), mats.darkSteel);
    ceilingBar.position.set(0, CELL_H / 2 - 0.06, 0.1);
    shell.add(ceilingBar);

    const lightTube = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.04, 0.12),
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 1.9
      })
    );
    lightTube.position.set(0, CELL_H / 2 - 0.11, 0.1);
    shell.add(lightTube);

    return shell;
  }

  function buildTierBadges(group, tier, accentColor) {
    if (tier >= 2) {
      const stripMat = new THREE.MeshStandardMaterial({
        color: 0xd9a84e,
        emissive: accentColor,
        emissiveIntensity: 0.75,
        roughness: 0.3,
        metalness: 0.8
      });
      const trim = new THREE.Mesh(new THREE.BoxGeometry(CELL_W - 0.22, 0.055, 0.06), stripMat);
      trim.position.set(0, CELL_H / 2 - 0.05, CELL_D / 2 - 0.06);
      group.add(trim);
    }
    if (tier >= 3) {
      const glowMat = new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 2.0
      });
      for (const sx of [-CELL_W / 2 + 0.16, CELL_W / 2 - 0.16]) {
        const pillarLight = new THREE.Mesh(new THREE.BoxGeometry(0.045, CELL_H - 0.3, 0.045), glowMat);
        pillarLight.position.set(sx, 0, CELL_D / 2 - 0.12);
        group.add(pillarLight);
      }
    }
  }

  function buildUnexcavatedCell(row) {
    const group = new THREE.Group();
    const isDeep = row >= 2;
    const rockW = CELL_W - 0.22;
    const rockH = CELL_H - 0.14;
    const rockD = CELL_D - 0.26;
    const rockGeo = new THREE.BoxGeometry(rockW, rockH, rockD, 8, 6, 4);
    const rp = rockGeo.attributes.position;
    const halfRW = rockW * 0.5;
    const halfRH = rockH * 0.5;
    for (let i = 0; i < rp.count; i++) {
      let x = rp.getX(i);
      let y = rp.getY(i);
      let z = rp.getZ(i);
      if (z > rockD * 0.35) {
        const edgeX = clamp(1 - Math.abs(x) / halfRW, 0, 1);
        const edgeY = clamp(1 - Math.abs(y) / halfRH, 0, 1);
        const insetMask = Math.sqrt(edgeX * edgeY);
        z += pseudoNoise(x * 1.4 + row * 3, y * 1.4, row) * 0.15 * insetMask;
      }
      rp.setXYZ(i, x, y, z);
    }
    rockGeo.computeVertexNormals();
    const rockMesh = new THREE.Mesh(rockGeo, isDeep ? mats.deepRock : mats.unexcavatedRock);
    rockMesh.position.z = -0.08;
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;
    group.add(rockMesh);

    // Timber / steel shoring beams framing the inset rock face
    for (const sx of [-CELL_W / 2 + 0.12, CELL_W / 2 - 0.12]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.1, CELL_H - 0.08, 0.12), mats.darkSteel);
      beam.position.set(sx, 0, CELL_D / 2 - 0.12);
      group.add(beam);
    }

    return { group, lightColor: isDeep ? 0xff6b24 : 0x6b7c96, lightIntensity: isDeep ? 0.55 : 0.0, animate: null };
  }

  function buildEmptyCell() {
    const group = new THREE.Group();
    const shell = buildRoomShell(0xffc966);
    group.add(shell);

    // Construction alloy crates + caution stripe floor border
    const crate1 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.48), mats.darkSteel);
    crate1.position.set(-0.75, -0.82, -0.35);
    crate1.castShadow = true;
    group.add(crate1);

    const crate2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.42), mats.brushedSteel);
    crate2.position.set(-0.22, -0.85, -0.42);
    group.add(crate2);

    const floorHazard = new THREE.Mesh(new THREE.BoxGeometry(CELL_W - 0.3, 0.02, 0.16), mats.hazard);
    floorHazard.position.set(0, -CELL_H / 2 + 0.09, CELL_D / 2 - 0.22);
    group.add(floorHazard);

    // Tripod work lamp
    const lampPost = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.9, 6), mats.brass);
    lampPost.position.set(0.8, -0.6, -0.2);
    group.add(lampPost);
    const lampHead = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.14, 0.1),
      new THREE.MeshStandardMaterial({ color: 0xffe4a0, emissive: 0xffc857, emissiveIntensity: 1.8 })
    );
    lampHead.position.set(0.8, -0.14, -0.16);
    group.add(lampHead);

    return { group, lightColor: 0xffc864, lightIntensity: 1.1, animate: null };
  }

  function buildBuiltRoom(roomType, tier) {
    const group = new THREE.Group();
    let lightColor = 0x99d6ff;
    let lightIntensity = 2.0;
    let animate = null;

    if (roomType === "airlock") {
      lightColor = 0x5ee0ff;
      lightIntensity = 2.2;
      group.add(buildRoomShell(0x5ee0ff));

      // Circular ribbed iris blast door on back-left wall
      const doorFrame = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.1, 10, 20), mats.darkSteel);
      doorFrame.position.set(-0.55, -0.1, -1.04);
      group.add(doorFrame);

      const doorDisk = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.12, 18), mats.brushedSteel);
      doorDisk.rotation.x = Math.PI / 2;
      doorDisk.position.set(-0.55, -0.1, -1.08);
      group.add(doorDisk);

      const lockWheel = new THREE.Group();
      lockWheel.position.set(-0.55, -0.1, -0.97);
      const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 8, 16), mats.brass);
      lockWheel.add(wheelRing);
      for (let s = 0; s < 4; s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.035, 0.035), mats.brass);
        spoke.rotation.z = (s * Math.PI) / 4;
        lockWheel.add(spoke);
      }
      group.add(lockWheel);

      // Hazard stripe floor strip
      const haz = new THREE.Mesh(new THREE.BoxGeometry(CELL_W - 0.24, 0.02, 0.22), mats.hazard);
      haz.position.set(0, -CELL_H / 2 + 0.09, CELL_D / 2 - 0.24);
      group.add(haz);

      // Compact 6-wheel alpine rover parked on right side
      const rover = new THREE.Group();
      rover.position.set(0.62, -0.78, -0.05);
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.26, 0.52), mats.brushedSteel);
      chassis.position.y = 0.14;
      rover.add(chassis);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.44), mats.glass);
      cab.position.set(-0.1, 0.34, 0);
      rover.add(cab);
      for (const wx of [-0.3, 0, 0.3]) {
        for (const wz of [-0.28, 0.28]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), mats.darkSteel);
          wheel.rotation.x = Math.PI / 2;
          wheel.position.set(wx, 0, wz);
          rover.add(wheel);
        }
      }
      group.add(rover);

      // Pressure telemetry screen
      const screen = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.32, 0.04), mats.screenCyan);
      screen.position.set(0.75, 0.35, -1.08);
      group.add(screen);

      if (tier >= 2) {
        const gantry = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.09, 0.16), mats.hazard);
        gantry.position.set(0, 0.72, -0.1);
        group.add(gantry);
      }
      if (tier >= 3) {
        const forceArch = new THREE.Mesh(
          new THREE.TorusGeometry(0.76, 0.035, 8, 20),
          new THREE.MeshStandardMaterial({ color: 0x5be7ff, emissive: 0x38d9ff, emissiveIntensity: 2.2 })
        );
        forceArch.position.set(-0.55, -0.1, -0.88);
        group.add(forceArch);
      }

      animate = (_dt, elapsed) => {
        lockWheel.rotation.z = Math.sin(elapsed * 0.6) * 0.45;
      };
    } else if (roomType === "geothermal") {
      lightColor = 0xff8c2b;
      lightIntensity = 2.8;
      group.add(buildRoomShell(0xff9c3b));

      // Glowing amber heat-exchanger core
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0xffb347,
        emissive: 0xff6a14,
        emissiveIntensity: 2.4,
        roughness: 0.2
      });
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 1.55, 16), coreMat);
      core.position.set(0, -0.15, -0.25);
      group.add(core);

      // Containment cage rings
      for (const ry of [-0.62, -0.15, 0.32]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 8, 18), mats.darkSteel);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(0, ry, -0.25);
        group.add(ring);
      }

      // Spinning brass turbine rotors
      const turbines = [];
      for (const sx of [-0.88, 0.88]) {
        const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.52, 12), mats.darkSteel);
        housing.rotation.z = Math.PI / 2;
        housing.position.set(sx, -0.45, -0.35);
        group.add(housing);

        const rotor = new THREE.Group();
        rotor.position.set(sx, -0.45, -0.05);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.14, 10), mats.brass);
        hub.rotation.x = Math.PI / 2;
        rotor.add(hub);
        for (let b = 0; b < 6; b++) {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.04), mats.brass);
          fin.rotation.z = (b * Math.PI) / 3;
          fin.position.set(Math.sin((b * Math.PI) / 3) * 0.16, Math.cos((b * Math.PI) / 3) * 0.16, 0);
          rotor.add(fin);
        }
        group.add(rotor);
        turbines.push(rotor);

        // Copper steam pipe curving up
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.3, 10), mats.copper);
        pipe.position.set(sx, 0.25, -0.78);
        group.add(pipe);
      }

      let haloRing = null;
      if (tier >= 2) {
        for (const sx of [-0.55, 0.55]) {
          const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.1, 10), mats.copper);
          coil.position.set(sx, -0.25, -0.82);
          group.add(coil);
        }
      }
      if (tier >= 3) {
        haloRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.56, 0.035, 10, 24),
          new THREE.MeshStandardMaterial({ color: 0xffe082, emissive: 0xff8c1a, emissiveIntensity: 2.5 })
        );
        haloRing.position.set(0, -0.15, -0.25);
        group.add(haloRing);
      }

      animate = (dt, elapsed) => {
        coreMat.emissiveIntensity = 2.1 + Math.sin(elapsed * 3.2) * 0.45;
        turbines[0].rotation.z += dt * (2.6 + tier * 0.8);
        turbines[1].rotation.z -= dt * (2.6 + tier * 0.8);
        if (haloRing) {
          haloRing.rotation.x = elapsed * 1.4;
          haloRing.rotation.y = elapsed * 0.9;
        }
      };
    } else if (roomType === "conservatory") {
      lightColor = 0xe052d4;
      lightIntensity = 2.4;
      group.add(buildRoomShell(0xdf58d4));

      // Bioluminescent magenta & emerald aeroponic grow towers
      const podXs = tier >= 2 ? [-0.88, 0, 0.88] : [-0.72, 0.72];
      const glowMats = [];
      for (let i = 0; i < podXs.length; i++) {
        const px = podXs[i];
        const planter = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.26, 12), mats.darkSteel);
        planter.position.set(px, -0.86, -0.32);
        group.add(planter);

        const glassTube = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 1.28, 12), mats.glass);
        glassTube.position.set(px, -0.1, -0.32);
        group.add(glassTube);

        // Layered lush botanical foliage inside
        for (let f = 0; f < 4; f++) {
          const leaf = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.18 - f * 0.02, 0),
            f % 2 === 0 ? mats.foliage : mats.foliageBright
          );
          leaf.position.set(px + (f % 2 ? 0.05 : -0.05), -0.52 + f * 0.27, -0.32);
          group.add(leaf);
        }

        // Top magenta LED grow ring
        const growMat = new THREE.MeshStandardMaterial({
          color: i % 2 === 0 ? 0xff5ce6 : 0x3ef09b,
          emissive: i % 2 === 0 ? 0xe032c8 : 0x22d882,
          emissiveIntensity: 2.0
        });
        const growRing = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.03, 8, 16), growMat);
        growRing.rotation.x = Math.PI / 2;
        growRing.position.set(px, 0.56, -0.32);
        group.add(growRing);
        glowMats.push(growMat);
      }

      // Low lush herb bed along front-back
      const bed = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.2, 0.36), mats.warmWood);
      bed.position.set(0, -0.92, 0.45);
      group.add(bed);
      for (let k = -2; k <= 2; k++) {
        const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), mats.foliageBright);
        tuft.position.set(k * 0.26, -0.78, 0.45);
        group.add(tuft);
      }

      if (tier >= 3) {
        const canopy = new THREE.Mesh(
          new THREE.SphereGeometry(0.45, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
          mats.glass
        );
        canopy.position.set(0, 0.42, -0.32);
        group.add(canopy);
      }

      animate = (_dt, elapsed) => {
        for (let i = 0; i < glowMats.length; i++) {
          glowMats[i].emissiveIntensity = 1.7 + Math.sin(elapsed * 2.1 + i * 1.4) * 0.45;
        }
      };
    } else if (roomType === "aquifer") {
      lightColor = 0x22e3f0;
      lightIntensity = 2.5;
      group.add(buildRoomShell(0x28e2f0));

      // Illuminated turquoise water cisterns + bubbling filtration columns
      const bubbles = [];
      const tankXs = tier >= 2 ? [-0.82, 0.0, 0.82] : [-0.65, 0.65];
      for (const tx of tankXs) {
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.4, 0.22, 14), mats.darkSteel);
        base.position.set(tx, -0.9, -0.3);
        group.add(base);

        const waterCol = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.32, 14), mats.waterGlass);
        waterCol.position.set(tx, -0.14, -0.3);
        group.add(waterCol);

        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.16, 14), mats.brass);
        cap.position.set(tx, 0.58, -0.3);
        group.add(cap);

        // Rising bubbles inside each column
        for (let b = 0; b < 4; b++) {
          const bub = new THREE.Mesh(
            new THREE.SphereGeometry(0.045, 8, 8),
            new THREE.MeshStandardMaterial({ color: 0xb8ffff, emissive: 0x5cf5ff, emissiveIntensity: 1.8 })
          );
          bub.position.set(tx + (b % 2 ? 0.08 : -0.08), -0.7 + b * 0.34, -0.25);
          group.add(bub);
          bubbles.push({ mesh: bub, phase: b * 0.25 + tx });
        }
      }

      // Copper manifold pipe connecting cisterns overhead
      const manifold = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 2.2, 10), mats.copper);
      manifold.rotation.z = Math.PI / 2;
      manifold.position.set(0, 0.72, -0.3);
      group.add(manifold);

      if (tier >= 3) {
        const uvCore = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.08, 1.4, 10),
          new THREE.MeshStandardMaterial({ color: 0x9efaff, emissive: 0x3ef0ff, emissiveIntensity: 2.8 })
        );
        uvCore.position.set(0, -0.14, -0.3);
        group.add(uvCore);
      }

      animate = (_dt, elapsed) => {
        for (const b of bubbles) {
          const t = (elapsed * 0.55 + b.phase) % 1;
          b.mesh.position.y = -0.72 + t * 1.18;
        }
      };
    } else if (roomType === "foundry") {
      lightColor = 0xff7733;
      lightIntensity = 2.4;
      group.add(buildRoomShell(0xff8838));

      // Molten crucible pot on left
      const crucible = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.3, 0.58, 14), mats.darkSteel);
      crucible.position.set(-0.78, -0.72, -0.22);
      group.add(crucible);

      const moltenMat = new THREE.MeshStandardMaterial({
        color: 0xffaa33,
        emissive: 0xff5511,
        emissiveIntensity: 2.5
      });
      const moltenTop = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.06, 14), moltenMat);
      moltenTop.position.set(-0.78, -0.44, -0.22);
      group.add(moltenTop);

      // Worktable + partially assembled utility drone chassis
      const table = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.52, 0.68), mats.darkSteel);
      table.position.set(0.45, -0.76, -0.18);
      group.add(table);

      const droneChassis = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), mats.brushedSteel);
      droneChassis.scale.set(1.25, 0.65, 1.0);
      droneChassis.position.set(0.45, -0.38, -0.18);
      group.add(droneChassis);

      // Articulated robotic welding arm
      const armBase = new THREE.Group();
      armBase.position.set(0.15, -0.45, -0.72);
      const lowerArm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.72, 0.11), mats.hazard);
      lowerArm.position.y = 0.36;
      armBase.add(lowerArm);

      const elbow = new THREE.Group();
      elbow.position.y = 0.72;
      const upperArm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.58, 0.09), mats.brass);
      upperArm.rotation.x = Math.PI * 0.42;
      upperArm.position.set(0, -0.05, 0.26);
      elbow.add(upperArm);

      const weldTipMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x70d8ff,
        emissiveIntensity: 2.8
      });
      const weldTip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), weldTipMat);
      weldTip.position.set(0, -0.14, 0.52);
      elbow.add(weldTip);

      armBase.add(elbow);
      group.add(armBase);

      if (tier >= 2) {
        for (let i = 0; i < 3; i++) {
          const ingot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.14), mats.brass);
          ingot.position.set(-0.2 + i * 0.24, -0.96, 0.45);
          group.add(ingot);
        }
      }
      if (tier >= 3) {
        const gantry = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.09, 0.16), mats.copper);
        gantry.position.set(0, 0.75, -0.2);
        group.add(gantry);
      }

      animate = (_dt, elapsed) => {
        armBase.rotation.y = Math.sin(elapsed * 1.4) * 0.55;
        elbow.rotation.x = Math.sin(elapsed * 2.8) * 0.22;
        const spark = Math.sin(elapsed * 19) > 0.75 ? 3.8 : 0.4;
        weldTipMat.emissiveIntensity = spark;
        moltenMat.emissiveIntensity = 2.2 + Math.sin(elapsed * 3.5) * 0.4;
      };
    } else if (roomType === "observatory") {
      lightColor = 0x45c8ff;
      lightIntensity = 2.5;
      group.add(buildRoomShell(0x45c8ff));

      // Central holographic seismic globe pedestal
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 0.52, 12), mats.darkSteel);
      ped.position.set(0, -0.76, -0.12);
      group.add(ped);

      const holoGroup = new THREE.Group();
      holoGroup.position.set(0, 0.02, -0.12);

      const globe = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.42, 2),
        new THREE.MeshBasicMaterial({ color: 0x48e0ff, wireframe: true, transparent: true, opacity: 0.78 })
      );
      holoGroup.add(globe);

      const innerCore = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 12, 12),
        new THREE.MeshStandardMaterial({ color: 0x38d9ff, emissive: 0x22b8ff, emissiveIntensity: 1.8, transparent: true, opacity: 0.5 })
      );
      holoGroup.add(innerCore);

      const orbitRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.56, 0.018, 8, 28),
        new THREE.MeshStandardMaterial({ color: 0x8ef5ff, emissive: 0x48d8ff, emissiveIntensity: 2.0 })
      );
      orbitRing.rotation.x = Math.PI * 0.38;
      holoGroup.add(orbitRing);
      group.add(holoGroup);

      // Telemetry server racks on left & right
      for (const sx of [-1.02, 1.02]) {
        const rack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.48, 0.52), mats.darkSteel);
        rack.position.set(sx, -0.28, -0.62);
        group.add(rack);

        const screen = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.44, 0.04), mats.screenCyan);
        screen.position.set(sx, 0.02, -0.34);
        group.add(screen);
      }

      if (tier >= 2) {
        const backChart = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.58, 0.04), mats.screenCyan);
        backChart.position.set(0, 0.35, -1.06);
        group.add(backChart);
      }
      if (tier >= 3) {
        const ring2 = new THREE.Mesh(
          new THREE.TorusGeometry(0.66, 0.016, 8, 28),
          new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xffaa33, emissiveIntensity: 2.0 })
        );
        ring2.rotation.y = Math.PI * 0.3;
        holoGroup.add(ring2);
      }

      animate = (dt, elapsed) => {
        globe.rotation.y += dt * 0.65;
        orbitRing.rotation.z -= dt * 0.9;
        holoGroup.position.y = 0.02 + Math.sin(elapsed * 2.0) * 0.06;
      };
    } else if (roomType === "atrium") {
      lightColor = 0xffc278;
      lightIntensity = 2.4;
      group.add(buildRoomShell(0xffc982));

      // Curved modern sleeping pods on left
      for (let p = 0; p < (tier >= 2 ? 2 : 1); p++) {
        const py = -0.68 + p * 0.72;
        const pod = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.54, 0.72), mats.creamPod);
        pod.position.set(-0.78, py, -0.52);
        group.add(pod);

        const podGlow = new THREE.Mesh(
          new THREE.BoxGeometry(0.72, 0.32, 0.04),
          new THREE.MeshStandardMaterial({ color: 0xffe4b5, emissive: 0xffb35c, emissiveIntensity: 1.3 })
        );
        podGlow.position.set(-0.78, py, -0.15);
        group.add(podGlow);
      }

      // Glowing hearth lounge table on right
      const hearthBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.32, 12), mats.warmWood);
      hearthBase.position.set(0.55, -0.86, -0.15);
      group.add(hearthBase);

      const hearthFireMat = new THREE.MeshStandardMaterial({
        color: 0xffc864,
        emissive: 0xff7b24,
        emissiveIntensity: 2.3
      });
      const hearthFire = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.28, 8), hearthFireMat);
      hearthFire.position.set(0.55, -0.58, -0.15);
      group.add(hearthFire);

      // Warm tungsten pendant lamp
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.55, 6), mats.darkSteel);
      cord.position.set(0.55, 0.65, -0.15);
      group.add(cord);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.16, 12), mats.brass);
      shade.position.set(0.55, 0.36, -0.15);
      group.add(shade);

      // Potted lounge plant
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.24, 8), mats.copper);
      pot.position.set(1.06, -0.88, -0.68);
      group.add(pot);
      const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2, 0), mats.foliageBright);
      bush.position.set(1.06, -0.62, -0.68);
      group.add(bush);

      if (tier >= 3) {
        const mural = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.64, 0.04), mats.screenEmerald);
        mural.position.set(0.52, 0.28, -1.06);
        group.add(mural);
      }

      animate = (_dt, elapsed) => {
        hearthFireMat.emissiveIntensity = 2.0 + Math.sin(elapsed * 6.5) * 0.45;
        hearthFire.scale.y = 0.92 + Math.sin(elapsed * 8.2) * 0.12;
      };
    } else {
      // "storage"
      lightColor = 0xa8c2e0;
      lightIntensity = 2.0;
      group.add(buildRoomShell(0x9fc2eb));

      // Heavy alloy vault shelving & glowing inventory crates
      const rackRows = tier >= 2 ? 2 : 1;
      for (let r = 0; r < rackRows; r++) {
        const ry = -0.68 + r * 0.68;
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.06, 0.68), mats.darkSteel);
        shelf.position.set(-0.35, ry - 0.24, -0.58);
        group.add(shelf);

        for (let c = 0; c < 3; c++) {
          const crate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.48), mats.brushedSteel);
          crate.position.set(-0.9 + c * 0.55, ry, -0.56);
          group.add(crate);

          const led = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, 0.04, 0.03),
            new THREE.MeshStandardMaterial({
              color: c === 1 ? 0xffbb44 : 0x4ae8ff,
              emissive: c === 1 ? 0xffaa22 : 0x38d9ff,
              emissiveIntensity: 1.8
            })
          );
          led.position.set(-0.9 + c * 0.55, ry + 0.1, -0.31);
          group.add(led);
        }
      }

      // Compact forklift drone on right side
      const drone = new THREE.Group();
      drone.position.set(0.84, -0.78, 0.1);
      const dBody = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.36), mats.hazard);
      drone.add(dBody);
      const forkL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.38), mats.brushedSteel);
      forkL.position.set(-0.12, -0.1, 0.32);
      drone.add(forkL);
      const forkR = forkL.clone();
      forkR.position.x = 0.12;
      drone.add(forkR);
      group.add(drone);

      if (tier >= 3) {
        const safe = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.85, 0.56), mats.darkSteel);
        safe.position.set(0.92, -0.58, -0.62);
        group.add(safe);
      }

      animate = (_dt, elapsed) => {
        drone.position.x = 0.82 + Math.sin(elapsed * 1.1) * 0.18;
      };
    }

    buildTierBadges(group, tier, lightColor);
    return { group, lightColor, lightIntensity, animate };
  }

  // ---------------------------------------------------------------------------
  // 5. 16 CELL SLOTS, POINT LIGHT POOL, HARVEST BEACONS & CRISIS VFX
  // ---------------------------------------------------------------------------
  const cells = []; // 4x4 grid of slot controllers
  const pickableMeshes = [];
  const roomLightPool = [];
  for (let i = 0; i < 10; i++) {
    const pl = new THREE.PointLight(0xffffff, 0, 5.2, 1.8);
    pl.visible = false;
    dioramaRoot.add(pl);
    roomLightPool.push(pl);
  }

  function createHarvestMarker() {
    const g = new THREE.Group();
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.15, 0),
      new THREE.MeshStandardMaterial({
        color: 0xffe478,
        emissive: 0xffb82e,
        emissiveIntensity: 2.4,
        roughness: 0.2
      })
    );
    g.add(gem);
    g.position.set(0, 0.72, 1.02);
    g.visible = false;
    return { group: g, gem };
  }

  function createCrisisVfxGroup() {
    const g = new THREE.Group();
    g.visible = false;

    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff3b3b,
      emissive: 0xff2222,
      emissiveIntensity: 2.8
    });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), beaconMat);
    beacon.position.set(0.95, 0.78, 0.92);
    g.add(beacon);

    // Volumetric crisis particles (flames/sparks/spores)
    const count = 22;
    const pGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 2.0;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 1.4;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 1.4;
      seeds[i] = Math.random() * Math.PI * 2;
    }
    pGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      map: textures.softParticle,
      size: 0.32,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      color: 0xff6622
    });
    const points = new THREE.Points(pGeo, pMat);
    g.add(points);

    return { group: g, beacon, beaconMat, points, pMat, seeds };
  }

  for (let row = 0; row < 4; row++) {
    cells[row] = [];
    for (let col = 0; col < 4; col++) {
      const root = new THREE.Group();
      root.position.set(GRID_POS.cellX(col), GRID_POS.cellY(row), CELL_Z);
      dioramaRoot.add(root);

      // Invisible hit-box for crisp raycast selection
      const hitMesh = new THREE.Mesh(
        new THREE.BoxGeometry(CELL_W, CELL_H, CELL_D),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitMesh.userData = { kind: "cell", row, col };
      root.add(hitMesh);
      pickableMeshes.push(hitMesh);

      const contentHolder = new THREE.Group();
      root.add(contentHolder);

      const harvest = createHarvestMarker();
      root.add(harvest.group);

      const crisis = createCrisisVfxGroup();
      root.add(crisis.group);

      cells[row][col] = {
        row,
        col,
        root,
        contentHolder,
        harvest,
        crisis,
        signature: "",
        lightColor: 0xffffff,
        lightIntensity: 0,
        animate: null
      };
    }
  }

  function rebuildCellSlot(slot, cellData) {
    while (slot.contentHolder.children.length > 0) {
      slot.contentHolder.remove(slot.contentHolder.children[0]);
    }
    let built;
    if (cellData.status === "rock") {
      built = buildUnexcavatedCell(slot.row);
    } else if (cellData.status === "empty") {
      built = buildEmptyCell();
    } else {
      built = buildBuiltRoom(cellData.roomType || "atrium", cellData.tier || 1);
    }
    slot.contentHolder.add(built.group);
    slot.lightColor = built.lightColor;
    slot.lightIntensity = built.lightIntensity;
    slot.animate = built.animate;
  }

  // ---------------------------------------------------------------------------
  // 6. SYNERGY CONDUIT PIPES BETWEEN ADJACENT ROOMS
  // ---------------------------------------------------------------------------
  const synergyGroup = new THREE.Group();
  dioramaRoot.add(synergyGroup);
  let synergySignature = "";
  const synergyMats = [];

  function syncSynergies(synergies, elapsed) {
    const list = Array.isArray(synergies) ? synergies : [];
    const sig = list.map((s) => `${s.a?.[0]},${s.a?.[1]}-${s.b?.[0]},${s.b?.[1]}`).sort().join("|");
    if (sig !== synergySignature) {
      synergySignature = sig;
      while (synergyGroup.children.length > 0) {
        synergyGroup.remove(synergyGroup.children[0]);
      }
      synergyMats.length = 0;

      for (const s of list) {
        if (!s.a || !s.b) continue;
        const p1 = new THREE.Vector3(GRID_POS.cellX(s.a[1]), GRID_POS.cellY(s.a[0]), FRONT_Z - 0.14);
        const p2 = new THREE.Vector3(GRID_POS.cellX(s.b[1]), GRID_POS.cellY(s.b[0]), FRONT_Z - 0.14);
        const mid = p1.clone().add(p2).multiplyScalar(0.5);
        const dir = p2.clone().sub(p1);
        const len = dir.length();
        if (len < 0.1) continue;

        const mat = new THREE.MeshStandardMaterial({
          color: 0x62f5ff,
          emissive: 0x38d9ff,
          emissiveIntensity: 1.9,
          roughness: 0.2
        });
        synergyMats.push(mat);

        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, Math.min(len * 0.42, 1.3), 10), mat);
        tube.position.copy(mid);
        tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        synergyGroup.add(tube);

        // Brass flange couplers
        for (const t of [-0.24, 0.24]) {
          const flange = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.028, 8, 12), mats.brass);
          flange.position.copy(mid).addScaledVector(dir, t * len);
          flange.quaternion.copy(tube.quaternion);
          flange.rotateX(Math.PI / 2);
          synergyGroup.add(flange);
        }
      }
    }

    for (let i = 0; i < synergyMats.length; i++) {
      synergyMats[i].emissiveIntensity = 1.5 + Math.sin(elapsed * 3.4 + i) * 0.65;
    }
  }

  // ---------------------------------------------------------------------------
  // 7. ARTICULATED 3D EXOSUIT PIONEERS (COLONISTS)
  // ---------------------------------------------------------------------------
  const colonistRigs = new Map();
  const colonistGroup = new THREE.Group();
  dioramaRoot.add(colonistGroup);

  const FALLBACK_COLORS = [0x38bdf8, 0xf59e0b, 0x34d399, 0xf472b6, 0xa78bfa, 0xfb7185];

  function createColonistRig(colonist, index) {
    const root = new THREE.Group();
    const suitColor = colonist.color || FALLBACK_COLORS[index % FALLBACK_COLORS.length];

    const suitMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(suitColor),
      roughness: 0.45,
      metalness: 0.22
    });
    const limbMat = new THREE.MeshStandardMaterial({
      color: 0x2a323d,
      roughness: 0.6,
      metalness: 0.25
    });
    const helmetMat = new THREE.MeshStandardMaterial({
      color: 0xdce4ee,
      roughness: 0.28,
      metalness: 0.35
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x52e5ff,
      emissive: 0x38d9ff,
      emissiveIntensity: 1.5,
      roughness: 0.12,
      metalness: 0.85
    });

    // Legs (pivoting at hips, y = 0.26)
    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.065, 0.26, 0);
    const lShin = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.24, 0.085), limbMat);
    lShin.position.y = -0.12;
    leftLeg.add(lShin);
    const lBoot = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.07, 0.13), mats.darkSteel);
    lBoot.position.set(0, -0.23, 0.02);
    leftLeg.add(lBoot);
    root.add(leftLeg);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.065, 0.26, 0);
    const rShin = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.24, 0.085), limbMat);
    rShin.position.y = -0.12;
    rightLeg.add(rShin);
    const rBoot = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.07, 0.13), mats.darkSteel);
    rBoot.position.set(0, -0.23, 0.02);
    rightLeg.add(rBoot);
    root.add(rightLeg);

    // Torso exosuit parka
    const torso = new THREE.Group();
    torso.position.set(0, 0.42, 0);
    const jacket = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.14), suitMat);
    jacket.castShadow = true;
    torso.add(jacket);

    // Backpack life-support rig
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.1), mats.brushedSteel);
    pack.position.set(0, 0.02, -0.11);
    torso.add(pack);
    const packLed = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.03, 0.02),
      new THREE.MeshStandardMaterial({ color: 0x4dff9b, emissive: 0x22e87a, emissiveIntensity: 1.8 })
    );
    packLed.position.set(0, 0.08, -0.165);
    torso.add(packLed);

    // Articulated arms
    const leftArm = new THREE.Group();
    leftArm.position.set(-0.145, 0.09, 0);
    const lArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.23, 0.07), suitMat);
    lArmMesh.position.y = -0.1;
    leftArm.add(lArmMesh);
    torso.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.145, 0.09, 0);
    const rArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.23, 0.07), suitMat);
    rArmMesh.position.y = -0.1;
    rightArm.add(rArmMesh);
    torso.add(rightArm);

    // Helmeted head + glowing tinted visor
    const head = new THREE.Group();
    head.position.set(0, 0.23, 0);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), helmetMat);
    head.add(helmet);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.075, 0.08), visorMat);
    visor.position.set(0, 0.01, 0.08);
    head.add(visor);
    torso.add(head);

    root.add(torso);

    // Selection ring beneath feet
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.25, 20),
      new THREE.MeshBasicMaterial({ color: 0x5be7ff, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    ring.visible = false;
    root.add(ring);

    // Raycast hit cylinder
    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.78, 8),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitMesh.position.y = 0.38;
    hitMesh.userData = { kind: "colonist", id: colonist.id };
    root.add(hitMesh);
    pickableMeshes.push(hitMesh);

    colonistGroup.add(root);
    return {
      id: colonist.id,
      root,
      hitMesh,
      leftLeg,
      rightLeg,
      leftArm,
      rightArm,
      torso,
      head,
      ring,
      phase: index * 1.37,
      initialized: false
    };
  }

  function syncColonists(colonists, dt, elapsed) {
    const list = Array.isArray(colonists) ? colonists : [];
    const activeIds = new Set();

    // Count colonists per cell to spread them gracefully
    const cellCounts = new Map();
    const cellSeen = new Map();
    for (const c of list) {
      const key = `${c.row},${c.col}`;
      cellCounts.set(key, (cellCounts.get(key) || 0) + 1);
    }

    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      activeIds.add(c.id);
      let rig = colonistRigs.get(c.id);
      if (!rig) {
        rig = createColonistRig(c, i);
        colonistRigs.set(c.id, rig);
      }

      if (c.state === "expedition") {
        rig.root.visible = false;
        continue;
      }
      rig.root.visible = true;

      const key = `${c.row},${c.col}`;
      const idxInCell = cellSeen.get(key) || 0;
      cellSeen.set(key, idxInCell + 1);
      const totalInCell = cellCounts.get(key) || 1;

      const baseX = typeof c.x === "number" && Number.isFinite(c.x) ? c.x : GRID_POS.cellX(c.col ?? 0);
      const baseY = typeof c.y === "number" && Number.isFinite(c.y) ? c.y : GRID_POS.cellY(c.row ?? 0);

      const isWalking = c.state === "walking";
      const isElevator = c.state === "elevator";
      const spreadX = !isWalking && !isElevator && totalInCell > 1 ? (idxInCell === 0 ? -0.45 : 0.45) : 0;
      const targetX = baseX + spreadX;
      const targetY = baseY - CELL_H / 2 + 0.08;
      const targetZ = isElevator ? 0.25 : 0.46 + (idxInCell % 2) * 0.22;

      if (!rig.initialized) {
        rig.root.position.set(targetX, targetY, targetZ);
        rig.initialized = true;
      } else {
        const dx = targetX - rig.root.position.x;
        const speedLerp = clamp(dt * 7.5, 0.05, 0.5);
        rig.root.position.x = lerp(rig.root.position.x, targetX, speedLerp);
        rig.root.position.y = lerp(rig.root.position.y, targetY, speedLerp);
        rig.root.position.z = lerp(rig.root.position.z, targetZ, speedLerp);

        if (Math.abs(dx) > 0.04) {
          rig.root.rotation.y = lerp(rig.root.rotation.y, dx > 0 ? Math.PI * 0.42 : -Math.PI * 0.42, clamp(dt * 10, 0.1, 0.6));
        } else {
          rig.root.rotation.y = lerp(rig.root.rotation.y, 0.12 * Math.sin(elapsed + rig.phase), clamp(dt * 5, 0.05, 0.4));
        }
      }

      // Articulated pose animations
      const t = elapsed * 5.2 + rig.phase;
      if (isWalking) {
        rig.leftLeg.rotation.x = Math.sin(t * 1.4) * 0.55;
        rig.rightLeg.rotation.x = -Math.sin(t * 1.4) * 0.55;
        rig.leftArm.rotation.x = -Math.sin(t * 1.4) * 0.45;
        rig.rightArm.rotation.x = Math.sin(t * 1.4) * 0.45;
        rig.torso.position.y = 0.42 + Math.abs(Math.sin(t * 1.4)) * 0.03;
      } else if (c.state === "working") {
        rig.leftLeg.rotation.x = 0;
        rig.rightLeg.rotation.x = 0;
        rig.leftArm.rotation.x = -0.65 + Math.sin(t * 1.2) * 0.16;
        rig.rightArm.rotation.x = -0.75 + Math.cos(t * 1.5) * 0.2;
        rig.head.rotation.y = Math.sin(elapsed * 1.2 + rig.phase) * 0.25;
        rig.torso.position.y = 0.42;
      } else {
        // Resting or elevator
        rig.leftLeg.rotation.x = 0;
        rig.rightLeg.rotation.x = 0;
        rig.leftArm.rotation.x = Math.sin(elapsed * 1.6 + rig.phase) * 0.06;
        rig.rightArm.rotation.x = -Math.sin(elapsed * 1.6 + rig.phase) * 0.06;
        rig.head.rotation.y = Math.sin(elapsed * 0.9 + rig.phase) * 0.18;
        rig.torso.position.y = 0.42;
      }
    }

    // Cleanup removed colonists
    for (const [id, rig] of colonistRigs.entries()) {
      if (!activeIds.has(id)) {
        colonistGroup.remove(rig.root);
        const idx = pickableMeshes.indexOf(rig.hitMesh);
        if (idx >= 0) pickableMeshes.splice(idx, 1);
        colonistRigs.delete(id);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 8. SURFACE WEATHER PARTICLES & DYNAMIC LIGHTING
  // ---------------------------------------------------------------------------
  const weatherCount = 220;
  const weatherGeo = new THREE.BufferGeometry();
  const weatherPositions = new Float32Array(weatherCount * 3);
  const weatherSpeeds = new Float32Array(weatherCount);
  for (let i = 0; i < weatherCount; i++) {
    weatherPositions[i * 3] = (Math.random() - 0.5) * 18;
    weatherPositions[i * 3 + 1] = 4.0 + Math.random() * 8.5;
    weatherPositions[i * 3 + 2] = (Math.random() - 0.5) * 8.0;
    weatherSpeeds[i] = 0.6 + Math.random() * 1.2;
  }
  weatherGeo.setAttribute("position", new THREE.BufferAttribute(weatherPositions, 3));
  const weatherMat = new THREE.PointsMaterial({
    map: textures.softParticle,
    size: 0.16,
    transparent: true,
    opacity: 0.72,
    color: 0xe6f2ff,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const weatherParticles = new THREE.Points(weatherGeo, weatherMat);
  scene.add(weatherParticles);

  const weatherColors = {
    clear: { sun: new THREE.Color(0xffeed9), sunInt: 1.85, rim: new THREE.Color(0x5288d4), pCol: new THREE.Color(0xdbe8f8), pOpacity: 0.6, bg: new THREE.Color(0x080b12) },
    dawn: { sun: new THREE.Color(0xffb578), sunInt: 1.95, rim: new THREE.Color(0x7c6bd4), pCol: new THREE.Color(0xffdfbf), pOpacity: 0.52, bg: new THREE.Color(0x100c16) },
    ash_storm: { sun: new THREE.Color(0xff8c52), sunInt: 1.4, rim: new THREE.Color(0x9e543a), pCol: new THREE.Color(0xff9248), pOpacity: 0.88, bg: new THREE.Color(0x130d0c) },
    aurora: { sun: new THREE.Color(0x9ce8ff), sunInt: 1.5, rim: new THREE.Color(0x38f0b8), pCol: new THREE.Color(0x7af5d8), pOpacity: 0.72, bg: new THREE.Color(0x060e16) }
  };

  function updateWeather(weatherName, dt, elapsed) {
    const preset = weatherColors[weatherName] || weatherColors.clear;
    const t = clamp(dt * 1.8, 0.01, 0.15);
    sunLight.color.lerp(preset.sun, t);
    sunLight.intensity = lerp(sunLight.intensity, preset.sunInt, t);
    rimLight.color.lerp(preset.rim, t);
    weatherMat.color.lerp(preset.pCol, t);
    weatherMat.opacity = lerp(weatherMat.opacity, preset.pOpacity, t);
    scene.background.lerp(preset.bg, t);
    scene.fog.color.copy(scene.background);

    const isStorm = weatherName === "ash_storm";
    const isAurora = weatherName === "aurora";
    const pos = weatherGeo.attributes.position;
    for (let i = 0; i < weatherCount; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      const sp = weatherSpeeds[i];
      if (isStorm) {
        x += dt * (2.6 + sp * 1.8);
        y -= dt * (0.9 + sp * 0.7);
      } else if (isAurora) {
        x += Math.sin(elapsed * 0.7 + i) * dt * 0.35;
        y += dt * (0.25 + sp * 0.25);
      } else {
        x += Math.sin(elapsed * 0.9 + i) * dt * 0.35;
        y -= dt * (0.55 + sp * 0.45);
      }
      if (y < 3.8) y = 12.2;
      if (y > 12.4) y = 4.0;
      if (x > 9.2) x = -9.2;
      if (x < -9.2) x = 9.2;
      pos.setX(i, x);
      pos.setY(i, y);
    }
    pos.needsUpdate = true;

    for (const c of surfaceAnimated.auroraCurtains) {
      const targetOp = isAurora ? 0.22 + Math.sin(elapsed * 1.3 + c.phase) * 0.08 : 0.0;
      c.mat.opacity = lerp(c.mat.opacity, targetOp, clamp(dt * 2.5, 0.02, 0.2));
      c.mesh.visible = c.mat.opacity > 0.005;
      if (c.mesh.visible) {
        c.mesh.position.x = Math.sin(elapsed * 0.45 + c.phase) * 1.4;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 9. TRANSIENT BURST EFFECTS (triggerEffect)
  // ---------------------------------------------------------------------------
  const activeBursts = [];

  function triggerEffect(type, col, row) {
    const cx = GRID_POS.cellX(col ?? 0);
    const cy = GRID_POS.cellY(row ?? 0);
    const cz = 0.85;
    const burstGroup = new THREE.Group();
    burstGroup.position.set(cx, cy, cz);
    dioramaRoot.add(burstGroup);

    const items = [];
    const isExcavate = type === "excavate";
    const colorMap = {
      excavate: 0x7b8696,
      build: 0xffb833,
      upgrade: 0x48e5ff,
      harvest: 0x4dff9b,
      crisis_fixed: 0x5be7ff
    };
    const colHex = colorMap[type] ?? 0xffc857;
    const count = isExcavate ? 18 : 16;

    const geo = isExcavate ? new THREE.DodecahedronGeometry(0.11, 0) : new THREE.OctahedronGeometry(0.08, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: colHex,
      emissive: isExcavate ? 0x221a14 : colHex,
      emissiveIntensity: isExcavate ? 0.35 : 2.1,
      roughness: isExcavate ? 0.88 : 0.2,
      transparent: true,
      opacity: 1
    });

    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 1.2 + Math.random() * 2.2;
      m.position.set((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.3);
      burstGroup.add(m);
      items.push({
        mesh: m,
        vx: Math.cos(angle) * spd,
        vy: (type === "harvest" || type === "upgrade" ? 1.6 : 0.9) + Math.random() * 1.8,
        vz: 0.4 + Math.random() * 1.2,
        rot: (Math.random() - 0.5) * 8
      });
    }

    activeBursts.push({
      group: burstGroup,
      mat,
      geo,
      items,
      gravity: isExcavate ? -6.5 : type === "harvest" ? -0.8 : -3.2,
      age: 0,
      life: 1.05
    });
  }

  function updateBursts(dt) {
    for (let i = activeBursts.length - 1; i >= 0; i--) {
      const b = activeBursts[i];
      b.age += dt;
      const t = b.age / b.life;
      if (t >= 1) {
        dioramaRoot.remove(b.group);
        b.geo.dispose();
        b.mat.dispose();
        activeBursts.splice(i, 1);
        continue;
      }
      b.mat.opacity = 1 - t * t;
      for (const it of b.items) {
        it.vy += b.gravity * dt;
        it.mesh.position.x += it.vx * dt;
        it.mesh.position.y += it.vy * dt;
        it.mesh.position.z += it.vz * dt;
        it.mesh.rotation.x += it.rot * dt;
        it.mesh.rotation.y += it.rot * 0.7 * dt;
        it.mesh.scale.setScalar(1 - t * 0.55);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 10. SELECTION HIGHLIGHT BRACKETS
  // ---------------------------------------------------------------------------
  const selectionFrame = new THREE.Group();
  const selMat = new THREE.MeshStandardMaterial({
    color: 0x62f0ff,
    emissive: 0x38d9ff,
    emissiveIntensity: 2.2
  });
  const halfW = CELL_W / 2 - 0.04;
  const halfH = CELL_H / 2 - 0.04;
  const barLen = 0.48;
  const barThick = 0.055;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(barLen, barThick, barThick), selMat);
      hBar.position.set(sx * (halfW - barLen / 2), sy * halfH, FRONT_Z - CELL_Z + 0.04);
      selectionFrame.add(hBar);

      const vBar = new THREE.Mesh(new THREE.BoxGeometry(barThick, barLen, barThick), selMat);
      vBar.position.set(sx * halfW, sy * (halfH - barLen / 2), FRONT_Z - CELL_Z + 0.04);
      selectionFrame.add(vBar);
    }
  }
  selectionFrame.visible = false;
  dioramaRoot.add(selectionFrame);

  let highlightedColonistId = null;

  function setHighlight(selectedCell, selectedColonistId) {
    if (selectedCell && typeof selectedCell.row === "number" && typeof selectedCell.col === "number") {
      selectionFrame.visible = true;
      selectionFrame.position.set(GRID_POS.cellX(selectedCell.col), GRID_POS.cellY(selectedCell.row), CELL_Z);
    } else {
      selectionFrame.visible = false;
    }
    highlightedColonistId = selectedColonistId ?? null;
    for (const [id, rig] of colonistRigs.entries()) {
      rig.ring.visible = id === highlightedColonistId;
    }
  }

  // ---------------------------------------------------------------------------
  // 11. CAMERA CONTROLLER (SMOOTH DAMPED ORBIT / PAN / ZOOM / PRESETS)
  // ---------------------------------------------------------------------------
  const camState = {
    az: CAMERA_PRESETS.diorama.az,
    el: CAMERA_PRESETS.diorama.el,
    dist: CAMERA_PRESETS.diorama.dist,
    target: CAMERA_PRESETS.diorama.target.clone(),
    goalAz: CAMERA_PRESETS.diorama.az,
    goalEl: CAMERA_PRESETS.diorama.el,
    goalDist: CAMERA_PRESETS.diorama.dist,
    goalTarget: CAMERA_PRESETS.diorama.target.clone()
  };

  function applyCameraImmediate() {
    const cosEl = Math.cos(camState.el);
    camera.position.set(
      camState.target.x + Math.sin(camState.az) * cosEl * camState.dist,
      camState.target.y + Math.sin(camState.el) * camState.dist,
      camState.target.z + Math.cos(camState.az) * cosEl * camState.dist
    );
    camera.lookAt(camState.target);
  }

  function updateCamera(dt) {
    const k = clamp(dt * 7.5, 0.04, 0.35);
    camState.az = lerp(camState.az, camState.goalAz, k);
    camState.el = lerp(camState.el, camState.goalEl, k);
    camState.dist = lerp(camState.dist, camState.goalDist, k);
    camState.target.lerp(camState.goalTarget, k);
    applyCameraImmediate();
  }

  function setCameraPreset(presetName) {
    const p = CAMERA_PRESETS[presetName] || CAMERA_PRESETS.diorama;
    camState.goalAz = p.az;
    camState.goalEl = p.el;
    camState.goalDist = p.dist;
    camState.goalTarget.copy(p.target);
  }

  function orbitCamera(dAz, dEl) {
    camState.goalAz = clamp(camState.goalAz + dAz, -1.25, 1.25);
    camState.goalEl = clamp(camState.goalEl + dEl, -0.22, 0.85);
  }

  function zoomCamera(delta) {
    camState.goalDist = clamp(camState.goalDist + delta, 7.5, 42.0);
  }

  function panCamera(dx, dy) {
    const scale = camState.dist * 0.04;
    camState.goalTarget.x = clamp(camState.goalTarget.x + dx * scale, -7.0, 7.0);
    camState.goalTarget.y = clamp(camState.goalTarget.y + dy * scale, -5.5, 7.0);
  }

  function focusCell(row, col) {
    camState.goalTarget.set(GRID_POS.cellX(col), GRID_POS.cellY(row), 0.15);
    camState.goalDist = clamp(camState.goalDist, 9.5, 13.5);
  }

  // ---------------------------------------------------------------------------
  // 12. RAYCASTING PICKER
  // ---------------------------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function pickTarget(ndcX, ndcY) {
    pointerNdc.set(ndcX, ndcY);
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(pickableMeshes, false);
    if (hits.length === 0) return null;

    // Prioritize colonists if clicked directly
    for (const h of hits) {
      if (h.object.userData?.kind === "colonist" && h.object.parent?.visible) {
        return { kind: "colonist", id: h.object.userData.id };
      }
    }
    const firstCell = hits.find((h) => h.object.userData?.kind === "cell");
    if (firstCell) {
      return { kind: "cell", row: firstCell.object.userData.row, col: firstCell.object.userData.col };
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // 13. INITIALIZE STATIC ARCHITECTURE
  // ---------------------------------------------------------------------------
  buildGeologicalBlock();
  buildAlpineSurface();
  buildElevatorShaft();
  applyCameraImmediate();

  // ---------------------------------------------------------------------------
  // 14. MAIN STATE SYNC & RENDER LOOP
  // ---------------------------------------------------------------------------
  function syncState(simState, dt = 0.016, elapsed = 0) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.1);
    const safeElapsed = elapsed || 0;

    updateCamera(safeDt);

    // Surface animated props
    if (surfaceAnimated.radarDish) {
      surfaceAnimated.radarDish.rotation.y = safeElapsed * 0.85;
    }
    if (surfaceAnimated.turbineBlades) {
      const windSpeed = simState?.weather === "ash_storm" ? 5.2 : 2.2;
      surfaceAnimated.turbineBlades.rotation.z -= safeDt * windSpeed;
    }
    if (surfaceAnimated.beaconLight && surfaceAnimated.beaconBulbMat) {
      const won = Boolean(simState?.milestoneWon);
      const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * (won ? 4.5 : 2.2));
      surfaceAnimated.beaconLight.intensity = won ? 5.5 + pulse * 3.5 : 1.2 + pulse * 0.8;
      surfaceAnimated.beaconBulbMat.emissiveIntensity = won ? 3.2 + pulse * 1.5 : 1.5 + pulse * 0.6;
    }

    // Subtle magma underglow pulse
    magmaUnderLight.intensity = 4.2 + Math.sin(safeElapsed * 2.1) * 0.8;

    // Sync 4x4 grid cells, room animations, harvest markers, crisis VFX, and light pool
    let lightIdx = 0;
    let hasTremor = false;

    if (simState?.grid) {
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 4; col++) {
          const cellData = simState.grid[row]?.[col];
          const slot = cells[row][col];
          if (!cellData || !slot) continue;

          const sig = `${cellData.status}|${cellData.roomType || ""}|${cellData.tier || 1}`;
          if (sig !== slot.signature) {
            slot.signature = sig;
            rebuildCellSlot(slot, cellData);
          }

          if (slot.animate) {
            slot.animate(safeDt, safeElapsed);
          }

          // Harvest beacon
          const showHarvest = Boolean(cellData.readyHarvest);
          slot.harvest.group.visible = showHarvest;
          if (showHarvest) {
            slot.harvest.gem.rotation.y = safeElapsed * 2.4;
            slot.harvest.group.position.y = 0.72 + Math.sin(safeElapsed * 4.0) * 0.08;
          }

          // Crisis VFX
          const crisis = cellData.crisis;
          slot.crisis.group.visible = Boolean(crisis);
          if (crisis) {
            const cType = crisis.type;
            if (cType === "tremor") hasTremor = true;
            const blink = 0.5 + 0.5 * Math.sin(safeElapsed * 10);
            if (cType === "spores") {
              slot.crisis.beaconMat.color.setHex(0x2eff88);
              slot.crisis.beaconMat.emissive.setHex(0x1ce868);
              slot.crisis.pMat.color.setHex(0x38ff88);
            } else if (cType === "overpressure") {
              slot.crisis.beaconMat.color.setHex(0xff7722);
              slot.crisis.beaconMat.emissive.setHex(0xff4400);
              slot.crisis.pMat.color.setHex(0xff8822);
            } else {
              slot.crisis.beaconMat.color.setHex(0xff2e3b);
              slot.crisis.beaconMat.emissive.setHex(0xff1122);
              slot.crisis.pMat.color.setHex(0xff4444);
            }
            slot.crisis.beaconMat.emissiveIntensity = 1.2 + blink * 2.6;

            const pAttr = slot.crisis.points.geometry.attributes.position;
            for (let k = 0; k < pAttr.count; k++) {
              const s = slot.crisis.seeds[k];
              const y = ((safeElapsed * (cType === "spores" ? 0.55 : 1.35) + s) % 1.6) - 0.8;
              const x = Math.sin(safeElapsed * 2.2 + s * 3) * 0.95;
              pAttr.setXYZ(k, x, y, Math.cos(safeElapsed * 1.7 + s) * 0.55);
            }
            pAttr.needsUpdate = true;
          }

          // Assign local bounce PointLight from pool for built rooms & active crises
          if ((cellData.status === "built" || crisis) && lightIdx < roomLightPool.length) {
            const pl = roomLightPool[lightIdx++];
            pl.visible = true;
            pl.position.set(GRID_POS.cellX(col), GRID_POS.cellY(row) + 0.2, 0.55);
            if (crisis) {
              pl.color.setHex(crisis.type === "spores" ? 0x2eff88 : 0xff4422);
              pl.intensity = 2.6 + Math.sin(safeElapsed * 10) * 0.9;
            } else {
              pl.color.setHex(slot.lightColor);
              pl.intensity = slot.lightIntensity;
            }
          }
        }
      }
    }

    for (let i = lightIdx; i < roomLightPool.length; i++) {
      roomLightPool[i].visible = false;
    }

    // Subtle tremor shake on dioramaRoot when tremor crisis is active
    if (hasTremor) {
      dioramaRoot.position.x = Math.sin(safeElapsed * 42) * 0.045;
      dioramaRoot.position.y = Math.cos(safeElapsed * 37) * 0.03;
    } else {
      dioramaRoot.position.x = lerp(dioramaRoot.position.x, 0, clamp(safeDt * 8, 0.1, 0.5));
      dioramaRoot.position.y = lerp(dioramaRoot.position.y, 0, clamp(safeDt * 8, 0.1, 0.5));
    }

    // Sync Mag-Rail elevator car
    if (simState?.elevator && elevatorRig.car) {
      const targetEy = typeof simState.elevator.y === "number" ? simState.elevator.y : ROW_Y[0];
      const prevY = elevatorRig.currentY;
      elevatorRig.currentY = lerp(elevatorRig.currentY, targetEy, clamp(safeDt * 8, 0.08, 0.5));
      elevatorRig.car.position.y = elevatorRig.currentY;
      if (elevatorRig.pulley) {
        elevatorRig.pulley.rotation.z += (elevatorRig.currentY - prevY) * 2.2;
      }
      for (let r = 0; r < 4; r++) {
        const dist = Math.abs(elevatorRig.currentY - ROW_Y[r]);
        elevatorRig.levelLeds[r].emissiveIntensity = dist < 0.65 ? 2.4 : 0.35;
      }
    }

    // Sync synergy conduits, colonists, weather, bursts, selection pulse
    syncSynergies(simState?.synergies, safeElapsed);
    syncColonists(simState?.colonists, safeDt, safeElapsed);
    updateWeather(simState?.weather || "clear", safeDt, safeElapsed);
    updateBursts(safeDt);

    if (selectionFrame.visible) {
      selMat.emissiveIntensity = 1.8 + Math.sin(safeElapsed * 5.0) * 0.6;
    }
    if (highlightedColonistId !== null) {
      const rig = colonistRigs.get(highlightedColonistId);
      if (rig) {
        rig.ring.visible = true;
        rig.ring.rotation.z = safeElapsed * 1.8;
      }
    }
  }

  function resize(width, height) {
    const w = Math.max(1, width | 0);
    const h = Math.max(1, height | 0);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
  }

  function render() {
    composer.render();
  }

  return {
    scene,
    camera,
    renderer,
    composer,
    resize,
    syncState,
    triggerEffect,
    pickTarget,
    setHighlight,
    setCameraPreset,
    orbitCamera,
    zoomCamera,
    panCamera,
    focusCell,
    render
  };
}
