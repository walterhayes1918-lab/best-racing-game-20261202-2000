// track.js — Dusk Velocity GP: closed-loop circuit, scenery and lap gates.
// All geometry is procedural; placement uses a seeded RNG so every load
// with the same seed builds the same world.
import * as THREE from 'three';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Hand-placed control points: a long start straight, a fast right sweeper,
// a tight left hairpin, an S-curve section and a downhill-style kink back
// onto the straight. Y stays 0 — the drama comes from the plan shape.
const CONTROL = [
  [0, -170], [70, -168], [130, -150], [168, -108], [178, -58],
  [150, -12], [96, 8], [40, 26], [-18, 52], [-84, 62],
  [-140, 40], [-168, -8], [-150, -62], [-108, -108], [-52, -148],
];

export const TRACK_WIDTH = 14;      // asphalt half-width is 7
export const SAMPLES = 720;         // centreline samples around the loop

export function buildTrack(seed = 1) {
  const rng = mulberry32(seed);
  const pts = CONTROL.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.6);
  const centre = curve.getSpacedPoints(SAMPLES); // SAMPLES+1 points, last == first
  centre.pop();
  const n = centre.length;

  // Per-sample tangent and left normal (XZ plane).
  const tangent = [];
  const normal = [];
  for (let i = 0; i < n; i++) {
    const a = centre[(i + 1) % n], b = centre[(i - 1 + n) % n];
    const t = new THREE.Vector3().subVectors(a, b).setY(0).normalize();
    tangent.push(t);
    normal.push(new THREE.Vector3(-t.z, 0, t.x));
  }

  const group = new THREE.Group();
  const mat = (c, rough = 0.9, metal = 0) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });

  // ---- Grass: one big disc of ground with a subtle two-tone mottle. ----
  const grassGeo = new THREE.CircleGeometry(420, 48);
  grassGeo.rotateX(-Math.PI / 2);
  const grass = new THREE.Mesh(grassGeo, mat(0x4d7a35));
  grass.position.y = -0.08;
  grass.receiveShadow = true;
  group.add(grass);
  // A few darker grass patches for depth.
  for (let i = 0; i < 26; i++) {
    const r = 18 + rng() * 42;
    const p = new THREE.Mesh(
      new THREE.CircleGeometry(r, 20),
      mat(rng() > 0.5 ? 0x43702e : 0x558540));
    p.geometry.rotateX(-Math.PI / 2);
    p.position.set((rng() - 0.5) * 640, -0.05, (rng() - 0.5) * 560);
    p.receiveShadow = true;
    group.add(p);
  }

  // ---- Asphalt ribbon, built as a triangle strip along the centreline. ----
  function ribbon(offsetA, offsetB, y, colorFn) {
    const pos = [], col = [], idx = [];
    const c = new THREE.Color();
    for (let i = 0; i <= n; i++) {
      const s = i % n;
      for (const off of [offsetA, offsetB]) {
        const p = centre[s].clone().addScaledVector(normal[s], off);
        pos.push(p.x, y, p.z);
        c.set(colorFn(i, off));
        col.push(c.r, c.g, c.b);
      }
      if (i > 0) {
        const k = (i - 1) * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.95, metalness: 0 }));
    m.receiveShadow = true;
    return m;
  }
  // Asphalt: mid grey with a faint warm tint near the sunset side.
  group.add(ribbon(-7, 7, 0, (i) => (i % 48 < 24 ? 0x46494f : 0x43464d)));
  // Red/white curbs on both edges, alternating every ~4 samples.
  group.add(ribbon(-7.9, -7, 0.02, (i) => (Math.floor(i / 5) % 2 ? 0xd23b2e : 0xf2ede2)));
  group.add(ribbon(7, 7.9, 0.02, (i) => (Math.floor(i / 5) % 2 ? 0xd23b2e : 0xf2ede2)));
  // Centre dashes: short white quads floating just above the asphalt.
  const dashPos = [];
  for (let i = 0; i < n; i += 12) {
    const p = centre[i], t = tangent[i];
    const a = p.clone().addScaledVector(t, -2.2);
    const b = p.clone().addScaledVector(t, 2.2);
    dashPos.push(a.x, 0.03, a.z, b.x, 0.03, b.z);
  }
  const dashGeo = new THREE.BufferGeometry();
  dashGeo.setAttribute('position', new THREE.Float32BufferAttribute(dashPos, 3));
  group.add(new THREE.LineSegments(dashGeo,
    new THREE.LineBasicMaterial({ color: 0xe8e4d8, transparent: true, opacity: 0.85 })));

  // ---- Barriers: low white/red blocks hugging both edges. ----
  const barrierGeo = new THREE.BoxGeometry(2.6, 0.55, 0.45);
  const barrierMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.6 });
  const barrierMat2 = new THREE.MeshStandardMaterial({ color: 0xc23b2e, roughness: 0.6 });
  const barriers = new THREE.InstancedMesh(barrierGeo, barrierMat, n);
  const barriers2 = new THREE.InstancedMesh(barrierGeo, barrierMat2, n);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  let bi = 0, bi2 = 0;
  for (let i = 0; i < n; i += 3) {
    const t = tangent[i];
    q.setFromAxisAngle(up, Math.atan2(t.x, t.z));
    for (const [side, mesh, slot] of [[-8.6, barriers, 'a'], [8.6, barriers2, 'b']]) {
      const p = centre[i].clone().addScaledVector(normal[i], side);
      m4.compose(new THREE.Vector3(p.x, 0.28, p.z), q, new THREE.Vector3(1, 1, 1));
      if (side < 0) mesh.setMatrixAt(bi++, m4); else mesh.setMatrixAt(bi2++, m4);
    }
  }
  barriers.count = bi; barriers2.count = bi2;
  barriers.castShadow = true; barriers2.castShadow = true;
  group.add(barriers, barriers2);

  // ---- Trees: seeded cones on trunks, kept clear of the asphalt. ----
  function distToTrack(x, z) {
    let best = 1e9;
    for (let i = 0; i < n; i += 4) {
      const dx = centre[i].x - x, dz = centre[i].z - z;
      const d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }
  const trunkGeo = new THREE.CylinderGeometry(0.35, 0.5, 2.4, 6);
  const crownGeo = new THREE.ConeGeometry(2.6, 6.5, 8);
  const trunkMat = mat(0x6b4a2f), crownMat = mat(0x2e5d23), crownMat2 = mat(0x3a6e2a);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, 120);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, 120);
  const crowns2 = new THREE.InstancedMesh(crownGeo, crownMat2, 120);
  let ti = 0;
  for (let k = 0; k < 400 && ti < 120; k++) {
    const x = (rng() - 0.5) * 640, z = (rng() - 0.5) * 560;
    if (distToTrack(x, z) < 16) continue;
    const s = 0.8 + rng() * 0.9;
    const sc = new THREE.Vector3(s, s, s);
    m4.compose(new THREE.Vector3(x, 1.2 * s, z), q.identity(), sc);
    trunks.setMatrixAt(ti, m4);
    m4.compose(new THREE.Vector3(x, (2.4 + 3.1) * s, z), q.identity(), sc);
    (rng() > 0.5 ? crowns : crowns2).setMatrixAt(ti, m4);
    ti++;
  }
  trunks.count = ti; crowns.count = ti; crowns2.count = ti;
  trunks.castShadow = true; crowns.castShadow = true; crowns2.castShadow = true;
  group.add(trunks, crowns, crowns2);

  // ---- Start/finish gantry + checkered line at sample 0. ----
  const start = centre[0], sn = normal[0], st = tangent[0];
  const gantryMat = mat(0x22242c, 0.5, 0.4);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7.5, 0.7), gantryMat);
    post.position.copy(start).addScaledVector(sn, side * 8.6);
    post.position.y = 3.75;
    post.castShadow = true;
    group.add(post);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(18.4, 1.5, 0.9), gantryMat);
  beam.position.copy(start); beam.position.y = 7.4;
  beam.quaternion.setFromAxisAngle(up, Math.atan2(st.x, st.z));
  beam.castShadow = true;
  group.add(beam);
  // Checkered start line (canvas texture, generated at runtime).
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 16;
  const cx = cv.getContext('2d');
  for (let r = 0; r < 2; r++) for (let c2 = 0; c2 < 16; c2++) {
    cx.fillStyle = (r + c2) % 2 ? '#111' : '#f5f2ea';
    cx.fillRect(c2 * 8, r * 8, 8, 8);
  }
  const lineTex = new THREE.CanvasTexture(cv);
  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 1.8),
    new THREE.MeshStandardMaterial({ map: lineTex, roughness: 0.8 }));
  line.geometry.rotateX(-Math.PI / 2);
  line.position.copy(start); line.position.y = 0.04;
  line.quaternion.setFromAxisAngle(up, Math.atan2(st.x, st.z));
  group.add(line);
  // Banner text on the beam: "DUSK VELOCITY GP" as a canvas texture.
  const bc = document.createElement('canvas');
  bc.width = 1024; bc.height = 96;
  const bx = bc.getContext('2d');
  bx.fillStyle = '#f5a623'; bx.fillRect(0, 0, 1024, 96);
  bx.fillStyle = '#191b22'; bx.font = 'bold 58px Arial, sans-serif';
  bx.textAlign = 'center'; bx.textBaseline = 'middle';
  bx.fillText('DUSK VELOCITY GP', 512, 50);
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(17.6, 1.4),
    new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(bc), roughness: 0.7 }));
  banner.position.copy(start); banner.position.y = 7.4;
  banner.position.addScaledVector(st, 0.48);
  banner.quaternion.setFromAxisAngle(up, Math.atan2(st.x, st.z));
  group.add(banner);

  // ---- Grandstand near the start straight. ----
  const stand = new THREE.Group();
  const standBase = new THREE.Mesh(new THREE.BoxGeometry(34, 2.2, 10), mat(0x8a8f98));
  standBase.position.y = 1.1;
  stand.add(standBase);
  for (let r = 0; r < 4; r++) {
    const row = new THREE.Mesh(new THREE.BoxGeometry(34, 1.1, 1.8),
      mat(r % 2 ? 0x2e6db4 : 0xe8e2d4));
    row.position.set(0, 2.2 + r * 1.1, -3.6 + r * 1.8);
    stand.add(row);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(36, 0.5, 12), mat(0xf5a623, 0.6));
  roof.position.set(0, 8.4, 0);
  stand.add(roof);
  for (const px of [-16, 16]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 6.2, 8), gantryMat);
    pole.position.set(px, 5.3, -4);
    stand.add(pole);
  }
  // Tiny crowd dots on the rows.
  const crowdGeo = new THREE.SphereGeometry(0.32, 6, 5);
  const crowd = new THREE.InstancedMesh(crowdGeo,
    new THREE.MeshStandardMaterial({ roughness: 0.8 }), 120);
  const palette = [0xd23b2e, 0x2e6db4, 0xf2ede2, 0xf5a623, 0x7a4a9e];
  let ci = 0;
  for (let r = 0; r < 4; r++) for (let k = 0; k < 30; k++) {
    m4.compose(new THREE.Vector3(-16 + k * 1.1, 3.1 + r * 1.1, -3.6 + r * 1.8),
      q.identity(), new THREE.Vector3(1, 1, 1));
    crowd.setMatrixAt(ci, m4);
    crowd.setColorAt(ci, new THREE.Color(palette[(r * 30 + k) % palette.length]));
    ci++;
  }
  crowd.count = ci;
  stand.add(crowd);
  const sp = start.clone().addScaledVector(sn, -26).addScaledVector(st, -6);
  stand.position.copy(sp);
  stand.quaternion.setFromAxisAngle(up, Math.atan2(st.x, st.z));
  stand.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  group.add(stand);

  // ---- Sunset sky: gradient dome, low sun disc, drifting clouds. ----
  const skyGeo = new THREE.SphereGeometry(900, 24, 12);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x2b3a6b) },
      mid: { value: new THREE.Color(0xe8734a) },
      low: { value: new THREE.Color(0xffc46b) },
    },
    vertexShader: `varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vP; uniform vec3 top,mid,low;
      void main(){ float h=normalize(vP).y;
        vec3 c = h>0.12 ? mix(mid,top,smoothstep(0.12,0.65,h)) : mix(low,mid,smoothstep(-0.05,0.12,h));
        gl_FragColor=vec4(c,1.0); }`,
  });
  group.add(new THREE.Mesh(skyGeo, skyMat));
  const sun = new THREE.Mesh(new THREE.CircleGeometry(46, 32),
    new THREE.MeshBasicMaterial({ color: 0xffd27a, fog: false }));
  sun.position.set(-620, 95, -620);
  sun.lookAt(0, 40, 0);
  group.add(sun);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffe3c2, roughness: 1, transparent: true, opacity: 0.85, emissive: 0xcc6644, emissiveIntensity: 0.25 });
  const clouds = [];
  for (let i = 0; i < 12; i++) {
    const cl = new THREE.Group();
    const puffs = 3 + Math.floor(rng() * 3);
    for (let j = 0; j < puffs; j++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(12 + rng() * 12, 10, 8), cloudMat);
      s.position.set(j * 16 - puffs * 8 + rng() * 4, rng() * 3, rng() * 6 - 3);
      s.scale.y = 0.45;
      cl.add(s);
    }
    cl.position.set((rng() - 0.5) * 900, 95 + rng() * 55, (rng() - 0.5) * 900);
    clouds.push(cl);
    group.add(cl);
  }

  // ---- Distant hills: hazy silhouettes ringing the horizon for depth. ----
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x44523c, roughness: 1 });
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + rng() * 0.4;
    const r = 430 + rng() * 90;
    const hill = new THREE.Mesh(new THREE.SphereGeometry(90 + rng() * 90, 16, 12), hillMat);
    hill.scale.y = 0.22 + rng() * 0.12;
    hill.position.set(Math.cos(a) * r, -6, Math.sin(a) * r);
    group.add(hill);
  }

  // Lap gates: 8 checkpoints spaced around the loop (indices into centre).
  const gates = [];
  for (let g = 0; g < 8; g++) gates.push(Math.floor((g * n) / 8));

  // True loop length in metres, for distance <-> sample mapping.
  let length = 0;
  for (let i = 0; i < n; i++) {
    length += centre[i].distanceTo(centre[(i + 1) % n]);
  }

  return {
    group, centre, tangent, normal, n, gates, clouds, length,
    startPose: { pos: start.clone(), heading: Math.atan2(st.x, st.z) },
  };
}

// Nearest centreline sample to (x, z), searching a window around a hint.
export function nearestSample(track, x, z, hint = 0) {
  const { centre, n } = track;
  let best = hint, bestD = Infinity;
  for (let k = -40; k <= 40; k++) {
    const i = (hint + k + n) % n;
    const dx = centre[i].x - x, dz = centre[i].z - z;
    const d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; best = i; }
  }
  // If the window found nothing close (teleport/reset), scan the whole loop.
  if (bestD > 900) {
    for (let i = 0; i < n; i++) {
      const dx = centre[i].x - x, dz = centre[i].z - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  return best;
}
