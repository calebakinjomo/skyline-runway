// terrain.js — the valley of Alder. Seeded procedural terrain: rolling hills,
// a river carving a valley, a road, a small town, two grass runways and the
// six valley rings. Every height comes from one deterministic function so the
// physics, the mesh and the screenshots always agree.

import * as THREE from 'three';

// A small deterministic PRNG (mulberry32) so the valley is identical every run.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Integer lattice hash -> [0, 1). The seed keeps the valley fixed across runs.
function latticeHash(ix, iz, seed) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) / 4294967296);
}

function smoothNoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = latticeHash(ix, iz, seed);
  const b = latticeHash(ix + 1, iz, seed);
  const c = latticeHash(ix, iz + 1, seed);
  const d = latticeHash(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

function fbmNoise(x, z, seed) {
  let value = 0, amp = 1, freq = 1, total = 0;
  for (let octave = 0; octave < 4; octave++) {
    value += smoothNoise(x * freq, z * freq, seed + octave * 101) * amp;
    total += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return value / total;
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function smoothstep(a, b, v) {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

// The river is a gentle S-curve down the valley, as a polyline of points.
export const RIVER_POINTS = [
  [-2100, 2900], [-1500, 2200], [-900, 1500], [-350, 800],
  [0, 0], [350, -800], [800, -1500], [1300, -2200], [1900, -2900],
];

export function distanceToRiver(x, z) {
  let best = Infinity;
  for (let i = 0; i < RIVER_POINTS.length - 1; i++) {
    const [ax, az] = RIVER_POINTS[i];
    const [bx, bz] = RIVER_POINTS[i + 1];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    let t = ((x - ax) * dx + (z - az) * dz) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + dx * t, pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

// Runway and town anchors. Both strips run north-south (along -Z).
export const HOME_STRIP = { x: 0, z: 300, heading: 0, length: 420, width: 26 };
export const FAR_STRIP = { x: 750, z: -2250, heading: 0, length: 460, width: 28 };
export const TOWN_CENTER = { x: 980, z: -1980 };

// Flatten targets are sampled from the raw hill function once, at build time.
let homeBase = 0, farBase = 0, townBase = 0;

function rawHillHeight(x, z, seed) {
  const n = fbmNoise(x / 520, z / 520, seed);
  const ridge = fbmNoise(x / 1500 + 7.3, z / 1500 - 2.1, seed + 55);
  // Hills rise toward the map edges, leaving a flatter valley floor mid-map.
  const edge = Math.max(Math.abs(x), Math.abs(z)) / 3000;
  return (n - 0.5) * 95 + (ridge - 0.5) * 70 + edge * edge * 85;
}

export function heightAt(x, z, seed = 1337) {
  let h = rawHillHeight(x, z, seed);
  // River valley: carve the ground down toward the water.
  const riverDist = distanceToRiver(x, z);
  const riverBlend = 1 - smoothstep(50, 220, riverDist);
  h = h * (1 - riverBlend) + 3 * riverBlend;
  // Flatten the two strips and the town so runways sit on level ground.
  const homeDist = Math.hypot(x - HOME_STRIP.x, z - HOME_STRIP.z);
  const homeBlend = 1 - smoothstep(120, 260, homeDist);
  h = h * (1 - homeBlend) + homeBase * homeBlend;
  const farDist = Math.hypot(x - FAR_STRIP.x, z - FAR_STRIP.z);
  const farBlend = 1 - smoothstep(130, 280, farDist);
  h = h * (1 - farBlend) + farBase * farBlend;
  const townDist = Math.hypot(x - TOWN_CENTER.x, z - TOWN_CENTER.z);
  const townBlend = 1 - smoothstep(150, 320, townDist);
  h = h * (1 - townBlend) + townBase * townBlend;
  return h;
}

function buildGroundMesh(seed, rng) {
  const size = 6400, segments = 170;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const grass = new THREE.Color(0x5d8a3c);
  const dryGrass = new THREE.Color(0x8a9a4a);
  const sand = new THREE.Color(0xc9b078);
  const rock = new THREE.Color(0x7a6a58);
  const paleRock = new THREE.Color(0x9a938a);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = heightAt(x, z, seed);
    pos.setY(i, h);
    // Colour by height, slope and a patch of noise: meadow, dry field, sand
    // by the river, rock on the steep/high ground.
    const n = fbmNoise(x / 260 + 3.1, z / 260 - 1.7, seed + 9);
    tmp.copy(grass).lerp(dryGrass, clamp01(n * 1.4 - 0.35));
    const riverDist = distanceToRiver(x, z);
    if (riverDist < 26) tmp.lerp(sand, 1 - smoothstep(10, 26, riverDist));
    if (h > 95) tmp.lerp(rock, smoothstep(95, 150, h));
    if (h > 150) tmp.lerp(paleRock, smoothstep(150, 190, h));
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function buildRiverMesh(seed) {
  const pts = RIVER_POINTS.map(([x, z]) => new THREE.Vector3(x, 4.2, z));
  const curve = new THREE.CatmullRomCurve3(pts);
  const length = curve.getLength();
  const segs = 120, width = 46;
  const positions = [], indices = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const nx = -tan.z, nz = tan.x;
    positions.push(p.x - nx * width / 2, 4.2, p.z - nz * width / 2);
    positions.push(p.x + nx * width / 2, 4.2, p.z + nz * width / 2);
    if (i < segs) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ color: 0x3f7fb5, transparent: true, opacity: 0.92 });
  return new THREE.Mesh(geo, mat);
}

function buildRoadMesh(seed) {
  // One road: home strip -> river bridge -> town -> far strip.
  const pts = [
    new THREE.Vector3(HOME_STRIP.x, 0, HOME_STRIP.z + 260),
    new THREE.Vector3(120, 0, -300),
    new THREE.Vector3(420, 0, -1100),
    new THREE.Vector3(TOWN_CENTER.x, 0, TOWN_CENTER.z + 160),
    new THREE.Vector3(FAR_STRIP.x, 0, FAR_STRIP.z + 320),
  ];
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = 90, width = 9;
  const positions = [], indices = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const nx = -tan.z, nz = tan.x;
    const y = heightAt(p.x, p.z, seed) + 0.6;
    positions.push(p.x - nx * width / 2, y, p.z - nz * width / 2);
    positions.push(p.x + nx * width / 2, y, p.z + nz * width / 2);
    if (i < segs) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x4a4038 }));
}

function buildRunway(strip, seed) {
  const group = new THREE.Group();
  const y = heightAt(strip.x, strip.z, seed) + 0.4;
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(strip.width, strip.length),
    new THREE.MeshLambertMaterial({ color: 0x3d3a36 })
  );
  surface.rotation.x = -Math.PI / 2;
  surface.position.set(strip.x, y, strip.z);
  surface.receiveShadow = true;
  group.add(surface);
  // Centreline dashes and threshold bars, painted as thin white boxes.
  const paint = new THREE.MeshLambertMaterial({ color: 0xf2ead8 });
  for (let d = -strip.length / 2 + 30; d < strip.length / 2 - 20; d += 34) {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.2, 14), paint);
    dash.position.set(strip.x, y + 0.15, strip.z + d);
    group.add(dash);
  }
  for (const end of [-1, 1]) {
    for (let k = -2; k <= 2; k++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.2, 10), paint);
      bar.position.set(strip.x + k * 4.6, y + 0.15, strip.z + end * (strip.length / 2 - 14));
      group.add(bar);
    }
  }
  // Windsock poles at the strip corners.
  const sockMat = new THREE.MeshLambertMaterial({ color: 0xff7a2f });
  for (const [ox, oz] of [[-strip.width / 2 - 8, -strip.length / 2 + 20], [strip.width / 2 + 8, strip.length / 2 - 20]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 7, 6), new THREE.MeshLambertMaterial({ color: 0xd8d2c4 }));
    pole.position.set(strip.x + ox, y + 3.5, strip.z + oz);
    group.add(pole);
    const sock = new THREE.Mesh(new THREE.ConeGeometry(1.1, 4.5, 8), sockMat);
    sock.rotation.z = Math.PI / 2;
    sock.position.set(strip.x + ox + 2.4, y + 6.6, strip.z + oz);
    group.add(sock);
  }
  return group;
}

function buildTown(seed, rng) {
  const group = new THREE.Group();
  const palette = [0xd8c49a, 0xc9a06a, 0xb98d5f, 0xe0d6c0, 0xa87f56, 0xcf9f7a];
  const roofPalette = [0x8a4a38, 0x5f6a72, 0x7a3a30, 0x4a5a6a];
  for (let i = 0; i < 26; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 40 + rng() * 150;
    const x = TOWN_CENTER.x + Math.cos(angle) * radius;
    const z = TOWN_CENTER.z + Math.sin(angle) * radius * 0.8;
    const w = 10 + rng() * 14, d = 10 + rng() * 14, h = 8 + rng() * 16;
    const y = heightAt(x, z, seed);
    const house = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshLambertMaterial({ color: palette[Math.floor(rng() * palette.length)] })
    );
    house.position.set(x, y + h / 2, z);
    house.rotation.y = rng() * Math.PI;
    house.castShadow = true;
    group.add(house);
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(Math.max(w, d) * 0.72, 4 + rng() * 3, 4),
      new THREE.MeshLambertMaterial({ color: roofPalette[Math.floor(rng() * roofPalette.length)] })
    );
    roof.position.set(x, y + h + 2, z);
    roof.rotation.y = Math.PI / 4 + house.rotation.y;
    group.add(roof);
    // Lit windows: tiny warm emissive planes on the walls.
    const winMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
    for (let k = 0; k < 3; k++) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.2), winMat);
      win.position.set(x + (rng() - 0.5) * (w - 3), y + 3 + rng() * (h - 5), z + d / 2 + 0.06);
      win.rotation.y = house.rotation.y;
      group.add(win);
    }
  }
  // The church tower, the town's landmark.
  const tower = new THREE.Mesh(
    new THREE.BoxGeometry(12, 34, 12),
    new THREE.MeshLambertMaterial({ color: 0xe8ddc2 })
  );
  tower.position.set(TOWN_CENTER.x - 20, heightAt(TOWN_CENTER.x - 20, TOWN_CENTER.z + 30, seed) + 17, TOWN_CENTER.z + 30);
  tower.castShadow = true;
  group.add(tower);
  const spire = new THREE.Mesh(
    new THREE.ConeGeometry(9, 12, 4),
    new THREE.MeshLambertMaterial({ color: 0x5f6a72 })
  );
  spire.position.set(tower.position.x, tower.position.y + 23, tower.position.z);
  spire.rotation.y = Math.PI / 4;
  group.add(spire);
  return group;
}

function buildTrees(seed, rng) {
  const trunkGeo = new THREE.CylinderGeometry(0.5, 0.8, 5, 5);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5a4632 });
  const crownGeo = new THREE.ConeGeometry(4.2, 13, 7);
  const crownMat = new THREE.MeshLambertMaterial({ color: 0x3f6b2a });
  const count = 700;
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, count);
  const dummy = new THREE.Object3D();
  let placed = 0, tries = 0;
  while (placed < count && tries < 6000) {
    tries++;
    const x = (rng() - 0.5) * 5800;
    const z = (rng() - 0.5) * 5800;
    if (distanceToRiver(x, z) < 40) continue;
    if (Math.hypot(x - HOME_STRIP.x, z - HOME_STRIP.z) < 220) continue;
    if (Math.hypot(x - FAR_STRIP.x, z - FAR_STRIP.z) < 240) continue;
    if (Math.hypot(x - TOWN_CENTER.x, z - TOWN_CENTER.z) < 220) continue;
    const h = heightAt(x, z, seed);
    if (h > 130) continue;
    const s = 0.7 + rng() * 0.9;
    dummy.position.set(x, h + 2.2 * s, z);
    dummy.scale.setScalar(s);
    dummy.rotation.y = rng() * Math.PI * 2;
    dummy.updateMatrix();
    trunks.setMatrixAt(placed, dummy.matrix);
    dummy.position.y = h + (5 + 6.5) * s;
    dummy.updateMatrix();
    crowns.setMatrixAt(placed, dummy.matrix);
    placed++;
  }
  trunks.count = placed;
  crowns.count = placed;
  trunks.castShadow = true;
  crowns.castShadow = true;
  const group = new THREE.Group();
  group.add(trunks, crowns);
  return group;
}

function buildClouds(rng) {
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.82 });
  for (let i = 0; i < 14; i++) {
    const cloud = new THREE.Group();
    const puffs = 3 + Math.floor(rng() * 3);
    for (let k = 0; k < puffs; k++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(18 + rng() * 22, 10, 8), mat);
      s.position.set((rng() - 0.5) * 70, (rng() - 0.5) * 8, (rng() - 0.5) * 30);
      s.scale.y = 0.45;
      cloud.add(s);
    }
    cloud.position.set((rng() - 0.5) * 5600, 340 + rng() * 180, (rng() - 0.5) * 5600);
    group.add(cloud);
  }
  return group;
}

// The six rings hang over the valley between the strips, in flying order.
export function ringPositions(seed) {
  const pts = [];
  const path = [
    [60, 60, -260], [180, 80, -700], [260, 110, -1150],
    [420, 90, -1500], [560, 120, -1850], [700, 80, -2150],
  ];
  for (const [x, alt, z] of path) {
    pts.push(new THREE.Vector3(x, heightAt(x, z, seed) + alt, z));
  }
  return pts;
}

export function buildRingMesh(position, index) {
  const group = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(17, 1.6, 10, 40),
    new THREE.MeshStandardMaterial({ color: 0xff7a2f, emissive: 0xcc4400, emissiveIntensity: 0.7, roughness: 0.4 })
  );
  group.add(ring);
  group.position.copy(position);
  group.userData.index = index;
  return group;
}

// A gradient sky dome: warm horizon, deeper blue above. Colours are set per
// time of day by the caller (main.js) through buildSky.
export function buildSky(topColor, horizonColor) {
  const geo = new THREE.SphereGeometry(9000, 24, 14);
  const colors = new Float32Array(geo.attributes.position.count * 3);
  const top = new THREE.Color(topColor);
  const horizon = new THREE.Color(horizonColor);
  const tmp = new THREE.Color();
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 9000;
    tmp.copy(horizon).lerp(top, Math.max(0, Math.min(1, y * 1.6 + 0.08)));
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false });
  const dome = new THREE.Mesh(geo, mat);
  dome.position.y = -200;
  return dome;
}

export function buildTerrain(seed = 1337) {
  const rng = mulberry32(seed);
  homeBase = rawHillHeight(HOME_STRIP.x, HOME_STRIP.z, seed);
  farBase = rawHillHeight(FAR_STRIP.x, FAR_STRIP.z, seed);
  townBase = rawHillHeight(TOWN_CENTER.x, TOWN_CENTER.z, seed);
  const group = new THREE.Group();
  group.add(buildGroundMesh(seed, rng));
  group.add(buildRiverMesh(seed));
  group.add(buildRoadMesh(seed));
  group.add(buildRunway(HOME_STRIP, seed));
  group.add(buildRunway(FAR_STRIP, seed));
  group.add(buildTown(seed, rng));
  group.add(buildTrees(seed, rng));
  group.add(buildClouds(rng));
  return group;
}
