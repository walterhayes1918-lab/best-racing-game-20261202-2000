// main.js — Dusk Velocity GP: a 3D sunset grand-prix racer.
// Chase-cam arcade driving on a closed spline circuit: 3 laps against 3 AI
// rivals, checkpoints that make every lap count, drift smoke, and a live HUD.
// Deterministic shot hooks (?shot=start|race|corner|finish&seed=N) stage the
// real game states for screenshots.
import * as THREE from 'three';
import { buildTrack, nearestSample, TRACK_WIDTH } from './track.js';
import { createCar } from './car.js';
import { createAudio } from './audio.js';

const params = new URLSearchParams(location.search);
const SEED = parseInt(params.get('seed') || '1', 10) || 1;
const SHOT = params.get('shot') || '';
const TOTAL_LAPS = 3;
const TOP_SPEED = 52;          // m/s, ~187 km/h
const HALF_W = TRACK_WIDTH / 2; // 7 m of asphalt each side

// ---------- Renderer / scene ----------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xe08a52, 180, 780);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 2000);

const hemi = new THREE.HemisphereLight(0x8fa3d9, 0x5a4a33, 1.1);
scene.add(hemi);
// Cool fill from the opposite side so cars read from behind, too.
const fill = new THREE.DirectionalLight(0x9db4e8, 0.55);
fill.position.set(160, 90, 180);
scene.add(fill);
const sun = new THREE.DirectionalLight(0xffb066, 2.1);
sun.position.set(-180, 140, -160);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -160; sun.shadow.camera.right = 160;
sun.shadow.camera.top = 160; sun.shadow.camera.bottom = -160;
sun.shadow.camera.far = 600;
scene.add(sun);

const track = buildTrack(SEED);
scene.add(track.group);

// ---------- Cars ----------
const playerCar = createCar('player');
scene.add(playerCar.group);
const aiDefs = [
  { kind: 'ai1', skill: 0.97, offset: -2.5 },
  { kind: 'ai2', skill: 0.93, offset: 2.2 },
  { kind: 'ai3', skill: 0.89, offset: 0.5 },
];
const ais = aiDefs.map((d) => ({ ...d, car: createCar(d.kind), s: 0, speed: 0, lap: 0, finished: false, finishTime: 0 }));
for (const ai of ais) scene.add(ai.car.group);

// ---------- Drift smoke (sprite pool) ----------
const smokeTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(235,230,220,0.85)');
  g.addColorStop(1, 'rgba(235,230,220,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const smokePool = [];
for (let i = 0; i < 90; i++) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: smokeTex, transparent: true, opacity: 0, depthWrite: false }));
  sp.scale.set(1, 1, 1);
  sp.userData = { life: 0 };
  scene.add(sp);
  smokePool.push(sp);
}
let smokeIdx = 0;
function spawnSmoke(x, y, z, big) {
  const sp = smokePool[smokeIdx++ % smokePool.length];
  sp.position.set(x + (Math.random() - 0.5), y, z + (Math.random() - 0.5));
  sp.userData.life = 1;
  sp.scale.set(big ? 1.5 : 0.9, big ? 1.5 : 0.9, 1);
  sp.material.opacity = 0.32;
}

// ---------- Audio ----------
const audio = createAudio();

// ---------- HUD ----------
const $ = (id) => document.getElementById(id);
const hud = {
  speed: $('speed'), lap: $('lap'), pos: $('pos'), timer: $('timer'),
  lapCur: $('lap-cur'), lapLast: $('lap-last'), lapBest: $('lap-best'),
  warn: $('warn'), count: $('count'), msg: $('msg'),
  title: $('title'), results: $('results'), pause: $('pause'),
  resRows: $('res-rows'), resTitle: $('res-title'),
  startBtn: $('start-btn'), againBtn: $('again-btn'), resumeBtn: $('resume-btn'),
  muteBtn: $('mute-btn'),
};
function fmt(t) {
  if (!isFinite(t) || t == null) return '--:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

// ---------- Race state ----------
function freshPlayer() {
  return {
    x: 0, z: 0, heading: 0, speed: 0, steer: 0, spin: 0,
    sample: 0, lateral: 0, lap: 1, nextGate: 1, lapStart: 0,
    lapTimes: [], best: null, finished: false, finishTime: 0,
    offTrack: false, drift: 0, progress: 0,
  };
}
const player = freshPlayer();
let state = 'title';           // title | countdown | racing | paused | finish
let raceTime = 0, countT = 0, countShown = -1;
let shake = 0, fovKick = 0;
let camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
let pausedFrom = 'racing';

function placeOnTrack(p, sample, lateral = 0) {
  const c = track.centre[sample % track.n];
  const n = track.normal[sample % track.n];
  const t = track.tangent[sample % track.n];
  p.x = c.x + n.x * lateral;
  p.z = c.z + n.z * lateral;
  p.heading = Math.atan2(t.x, t.z);
  p.sample = sample % track.n;
  p.lateral = lateral;
  p.speed = 0; p.steer = 0;
}

function gridStart() {
  // Player last on the grid; AI ahead, so the opening lap is an overtake.
  placeOnTrack(player, 0, -2.2);
  player.x -= track.tangent[0].x * 14;
  player.z -= track.tangent[0].z * 14;
  player.sample = nearestSample(track, player.x, player.z, 0);
  ais.forEach((ai, i) => {
    const ahead = 8 + i * 7; // metres ahead of the line
    ai.dist = ahead;
    ai.s = ahead / (track.length / track.n);
    ai.speed = 0; ai.lap = 0; ai.finished = false; ai.finishTime = 0;
    ai.progress = ai.s;
    ai._prevS = ai.s;
  });
  player.lap = 1; player.nextGate = 1; player.lapTimes = [];
  player.best = null; player.finished = false; player.lapStart = 0;
  raceTime = 0;
}

function resetToTrack() {
  placeOnTrack(player, player.sample, 0);
  player.speed = 0;
}

// ---------- Input ----------
const keys = {};
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  audio.unlock();
  if (e.key === 'r' || e.key === 'R') { if (state === 'racing') resetToTrack(); }
  if (e.key === 'p' || e.key === 'P') togglePause();
  if (e.key === 'm' || e.key === 'M') toggleMute();
  if (e.key === 'Enter' && state === 'title') startRace();
  if (e.key === 'Enter' && state === 'finish') startRace();
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
function toggleMute() {
  audio.setMuted(!audio.muted);
  hud.muteBtn.textContent = audio.muted ? '🔇 Muted' : '🔊 Sound';
}
hud.muteBtn.addEventListener('click', () => { audio.unlock(); toggleMute(); });
hud.startBtn.addEventListener('click', () => { audio.unlock(); startRace(); });
hud.againBtn.addEventListener('click', () => startRace());
hud.resumeBtn.addEventListener('click', togglePause);

function togglePause() {
  if (state === 'racing') {
    pausedFrom = 'racing'; state = 'paused';
    hud.pause.classList.remove('hidden');
  } else if (state === 'paused') {
    state = pausedFrom;
    hud.pause.classList.add('hidden');
  }
}

function startRace() {
  gridStart();
  hud.title.classList.add('hidden');
  hud.results.classList.add('hidden');
  state = 'countdown';
  countT = 3.6; countShown = -1;
  snapCamera();
}

// ---------- Driving ----------
function stepPlayer(dt, autopilot) {
  const p = player;
  const up = keys['arrowup'] || keys['w'];
  const down = keys['arrowdown'] || keys['s'];
  const left = keys['arrowleft'] || keys['a'];
  const right = keys['arrowright'] || keys['d'];
  const hand = keys[' '];

  let throttle = 0, brake = false, steerIn = 0;
  if (autopilot) {
    const look = track.centre[(p.sample + 26) % track.n];
    const dx = look.x - p.x, dz = look.z - p.z;
    const want = Math.atan2(dx, dz);
    let dh = want - p.heading;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    steerIn = Math.max(-1, Math.min(1, dh * 1.9));
    // Brake for the hairpin: look further ahead for curvature.
    const ahead = track.centre[(p.sample + 60) % track.n];
    const dx2 = ahead.x - p.x, dz2 = ahead.z - p.z;
    const want2 = Math.atan2(dx2, dz2);
    let dh2 = want2 - p.heading;
    while (dh2 > Math.PI) dh2 -= 2 * Math.PI;
    while (dh2 < -Math.PI) dh2 += 2 * Math.PI;
    throttle = Math.abs(dh2) > 0.55 && p.speed > 22 ? 0 : 1;
    brake = Math.abs(dh2) > 0.55 && p.speed > 22;
  } else {
    throttle = up ? 1 : 0;
    brake = down;
    steerIn = (left ? -1 : 0) + (right ? 1 : 0);
  }

  const speed01 = Math.abs(p.speed) / TOP_SPEED;
  const steerMax = 0.55 * (1 - speed01 * 0.55);
  const steerTarget = steerIn * steerMax;
  p.steer += (steerTarget - p.steer) * Math.min(1, dt * 9);

  // Bicycle-ish yaw: heading rate grows with speed and steering.
  const yawRate = (p.speed / 2.9) * Math.tan(p.steer);
  p.heading += yawRate * dt * (hand ? 1.5 : 1);

  // Longitudinal forces.
  const onGrass = Math.abs(p.lateral) > HALF_W;
  p.offTrack = onGrass;
  const top = onGrass ? 17 : TOP_SPEED;
  if (throttle) p.speed += (onGrass ? 7 : 14.5) * dt;
  if (brake) {
    if (p.speed > 0.5) p.speed -= 26 * dt;
    else p.speed = Math.max(p.speed - 9 * dt, -8);
  }
  if (hand) { p.speed -= Math.sign(p.speed) * 16 * dt; p.drift = Math.min(1, p.drift + dt * 3); }
  else p.drift = Math.max(0, p.drift - dt * 2);
  if (!throttle && !brake) p.speed -= Math.sign(p.speed) * 3.5 * dt;
  p.speed -= p.speed * 0.22 * dt + Math.sign(p.speed) * p.speed * p.speed * 0.0035 * dt;
  if (p.speed > top) p.speed = Math.max(top, p.speed - 30 * dt);
  if (Math.abs(p.speed) < 0.05 && !throttle) p.speed = 0;

  const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
  p.x += fx * p.speed * dt;
  p.z += fz * p.speed * dt;

  // Track position: nearest sample + lateral offset; walls at the barrier.
  p.sample = nearestSample(track, p.x, p.z, p.sample);
  const c = track.centre[p.sample];
  const n = track.normal[p.sample];
  p.lateral = (p.x - c.x) * n.x + (p.z - c.z) * n.z;
  if (Math.abs(p.lateral) > HALF_W + 1.3) {
    const over = Math.abs(p.lateral) - (HALF_W + 1.3);
    p.lateral = Math.sign(p.lateral) * (HALF_W + 1.3);
    p.x = c.x + n.x * p.lateral;
    p.z = c.z + n.z * p.lateral;
    p.speed *= 0.55;
    shake = Math.min(1, shake + 0.5);
    if (Math.abs(over) > 0.2) audio.bump();
  }
  p.progress = p.lap * track.n + p.sample;

  // Drift smoke + skid audio when sliding hard or handbraking.
  const sliding = Math.abs(p.steer) > 0.28 && Math.abs(p.speed) > 20;
  if ((sliding || p.drift > 0.4 || onGrass) && Math.abs(p.speed) > 8) {
    spawnSmoke(p.x - fx * 1.6 - n.x * 0.9 * Math.sign(p.lateral || 1) * 0, 0.4, p.z - fz * 1.6, p.drift > 0.4);
    if (Math.random() < 0.5) spawnSmoke(p.x - fx * 1.6, 0.4, p.z - fz * 1.6, false);
  }

  // Gates + laps: a lap counts only after passing all 8 gates in order.
  const gate = track.gates[p.nextGate % 8];
  const prev = p._prevSample ?? p.sample;
  const crossed = (a, b, g) => (a <= b ? (g >= a && g < b) : (g >= a || g < b));
  if (crossed(prev, p.sample, gate)) {
    p.nextGate++;
    if (p.nextGate % 8 === 0) audio.chime();
    if (p.nextGate >= 8 && p.sample < track.n / 8 && prev > track.n * 0.85) {
      // crossed the line with every gate done: lap complete
      const lapTime = raceTime - p.lapStart;
      p.lapTimes.push(lapTime);
      if (p.best == null || lapTime < p.best) p.best = lapTime;
      p.lapStart = raceTime;
      p.nextGate = 1; // next lap's first gate is gate 1 again
      if (p.lap >= TOTAL_LAPS) {
        p.finished = true;
        p.finishTime = raceTime;
        finishRace();
      } else {
        p.lap++;
      }
    }
  }
  p._prevSample = p.sample;

  // Pose the mesh: lean into steering, dive under braking, squat on throttle.
  p.spin += p.speed * dt * 2.6;
  const roll = -p.steer * 1.4 * Math.min(1, Math.abs(p.speed) / 20) - p.drift * 0.12 * Math.sign(p.steer || 1);
  const pitch = (brake ? 0.045 : 0) - (throttle ? 0.03 : 0);
  playerCar.pose(p.x, p.z, p.heading, p.steer, p.spin, roll, pitch, brake);
  if (onGrass && Math.abs(p.speed) > 5) shake = Math.min(0.5, shake + dt * 2);
  return { throttle: !!throttle, brake, skid: (sliding || p.drift > 0.4) ? 1 : 0 };
}

function stepAI(dt, ai) {
  // Follow the racing line at a skill-based target speed, with light
  // rubber-banding: faster when behind the player, slower when ahead.
  const gap = player.progress - (ai.lap * track.n + ai.s);
  const band = Math.max(-3, Math.min(3.5, gap * 0.004));
  const target = (26 + ai.skill * 7) + band;
  ai.speed += ((target - ai.speed) * Math.min(1, dt * 0.8));
  // Distance travelled -> centreline sample, using the true loop length.
  const metresPerSample = track.length / track.n;
  ai.dist = (ai.dist || 0) + ai.speed * dt;
  const sFloat = (ai.dist / metresPerSample) % track.n;
  ai.s = sFloat;
  const i0 = Math.floor(sFloat) % track.n;
  const i1 = (i0 + 1) % track.n;
  const f = sFloat - Math.floor(sFloat);
  const c = track.centre[i0].clone().lerp(track.centre[i1], f);
  const t = track.tangent[i0].clone().lerp(track.tangent[i1], f).normalize();
  const n = track.normal[i0].clone().lerp(track.normal[i1], f).normalize();
  const sway = Math.sin(raceTime * 0.5 + ai.offset * 3) * 1.2;
  const lat = ai.offset + sway;
  const x = c.x + n.x * lat, z = c.z + n.z * lat;
  const heading = Math.atan2(t.x, t.z);
  const steer = Math.sin(raceTime * 0.7 + ai.offset) * 0.06;
  ai.spin = (ai.spin || 0) + ai.speed * dt * 2.6;
  ai.car.pose(x, z, heading, steer, ai.spin, -steer * 0.8, 0, false);
  // Lap counting for AI (same gates, same rule).
  if (ai.s < track.n / 8 && (ai._prevS ?? 0) > track.n * 0.85) {
    ai.lap++;
    if (ai.lap >= TOTAL_LAPS && !ai.finished) {
      ai.finished = true;
      ai.finishTime = raceTime;
    }
  }
  ai._prevS = ai.s;
  ai.progress = ai.lap * track.n + ai.s;
}

function racePosition() {
  const entries = [
    { name: 'YOU', progress: player.progress, finished: player.finished, time: player.finishTime },
    ...ais.map((ai, i) => ({
      name: ['AZURE', 'CRIMSON', 'VIOLET'][i],
      progress: ai.progress, finished: ai.finished, time: ai.finishTime })),
  ];
  entries.sort((a, b) => {
    if (a.finished && b.finished) return a.time - b.time;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  return entries;
}

function finishRace() {
  state = 'finish';
  audio.fanfare();
  const entries = racePosition();
  const myPlace = entries.findIndex((e) => e.name === 'YOU') + 1;
  hud.resTitle.textContent = myPlace === 1
    ? '🏆 VICTORY — Champion!'
    : `Race complete — you finished P${myPlace}`;
  hud.resRows.innerHTML = entries.map((e, i) => {
    const lapStr = e.name === 'YOU'
      ? player.lapTimes.map(fmt).join('  ·  ')
      : (e.finished ? fmt(e.time) : `Lap ${Math.min(TOTAL_LAPS, Math.floor(e.progress / track.n) + 1)}`);
    return `<div class="res-row ${e.name === 'YOU' ? 'me' : ''}">
      <span class="res-pos">P${i + 1}</span><span class="res-name">${e.name}</span>
      <span class="res-time">${e.finished ? fmt(e.time) : lapStr}</span></div>`;
  }).join('') + (player.lapTimes.length ? `<div class="res-laps">Your laps: ${player.lapTimes.map(fmt).join(' · ')} — Best ${fmt(player.best)}</div>` : '');
  hud.results.classList.remove('hidden');
}

// ---------- Camera ----------
function snapCamera() {
  const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
  camPos.set(player.x - fx * 11, 4.4, player.z - fz * 11);
  camLook.set(player.x + fx * 8, 1.2, player.z + fz * 8);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}
function stepCamera(dt) {
  const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
  const speed01 = Math.abs(player.speed) / TOP_SPEED;
  const tx = player.x - fx * (10.5 + speed01 * 2.5);
  const tz = player.z - fz * (10.5 + speed01 * 2.5);
  const ty = 4.1 + speed01 * 0.9;
  const k = Math.min(1, dt * 5.5);
  camPos.x += (tx - camPos.x) * k;
  camPos.y += (ty - camPos.y) * k;
  camPos.z += (tz - camPos.z) * k;
  shake = Math.max(0, shake - dt * 2.2);
  const sh = shake * 0.35;
  camera.position.set(
    camPos.x + (Math.random() - 0.5) * sh,
    camPos.y + (Math.random() - 0.5) * sh,
    camPos.z + (Math.random() - 0.5) * sh);
  camLook.set(player.x + fx * 9, 1.1, player.z + fz * 9);
  camera.lookAt(camLook);
  const targetFov = 62 + speed01 * 13;
  fovKick += (targetFov - camera.fov) * Math.min(1, dt * 4);
  camera.fov = fovKick;
  camera.updateProjectionMatrix();
}

// ---------- HUD ----------
let lastHud = '';
function updateHUD() {
  const pos = racePosition().findIndex((e) => e.name === 'YOU') + 1;
  const cur = raceTime - player.lapStart;
  const txt = [
    Math.round(Math.abs(player.speed) * 3.6),
    player.lap, pos, raceTime.toFixed(1), cur.toFixed(1),
    player.lapTimes.length ? fmt(player.lapTimes[player.lapTimes.length - 1]) : '',
    player.best != null ? fmt(player.best) : '',
    player.offTrack ? '1' : '0',
  ].join('|');
  if (txt === lastHud) return;
  lastHud = txt;
  hud.speed.textContent = Math.round(Math.abs(player.speed) * 3.6);
  hud.lap.textContent = `LAP ${Math.min(player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`;
  hud.pos.textContent = `P${pos}`;
  hud.pos.style.color = pos === 1 ? '#ffd24a' : '#fff';
  hud.timer.textContent = fmt(raceTime);
  hud.lapCur.textContent = fmt(cur);
  hud.lapLast.textContent = player.lapTimes.length ? fmt(player.lapTimes[player.lapTimes.length - 1]) : '--:--.---';
  hud.lapBest.textContent = player.best != null ? fmt(player.best) : '--:--.---';
  hud.warn.classList.toggle('hidden', !player.offTrack || state !== 'racing');
  // The control hint shows only during the countdown — the title card
  // already lists the controls, and it must never sit over the action.
  hud.msg.classList.toggle('hidden', state !== 'countdown');
}

// ---------- Main loop ----------
let lastT = performance.now();
let smokeTick = 0;
function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  const dt = Math.min((now - lastT) / 1000, 0.05);
  lastT = now;
  const autopilot = SHOT === 'race' || SHOT === 'corner';

  if (state === 'countdown') {
    countT -= dt;
    const n = Math.ceil(countT - 0.6);
    if (n !== countShown && n >= 0) {
      countShown = n;
      hud.count.textContent = n === 0 ? 'GO!' : String(n);
      hud.count.classList.remove('hidden');
      audio.count(n === 0);
      if (n === 0) setTimeout(() => hud.count.classList.add('hidden'), 600);
    }
    if (countT <= 0.6) { state = 'racing'; hud.count.classList.add('hidden'); }
  }

  if (state === 'racing' || state === 'countdown' || state === 'finish') {
    if (state === 'racing') raceTime += dt;
    const input = state === 'racing'
      ? stepPlayer(dt, autopilot)
      : { throttle: false, brake: false, skid: 0 };
    if (state !== 'racing') {
      // Hold the car still on the grid during countdown; keep posing it.
      playerCar.pose(player.x, player.z, player.heading, 0, player.spin, 0, 0, false);
    }
    for (const ai of ais) stepAI(dt, ai);
    if (state === 'racing') {
      audio.engine(Math.abs(player.speed) / TOP_SPEED, input.throttle, input.skid);
    }
    updateHUD();
  }

  // Clouds drift slowly; smoke ages.
  for (const cl of track.clouds) {
    cl.position.x += dt * 1.2;
    if (cl.position.x > 480) cl.position.x = -480;
  }
  smokeTick += dt;
  if (smokeTick > 0.03) {
    smokeTick = 0;
    for (const sp of smokePool) {
      if (sp.userData.life > 0) {
        sp.userData.life -= 0.09;
        sp.material.opacity = Math.max(0, sp.userData.life * 0.3);
        const s = sp.scale.x + 0.05;
        sp.scale.set(s, s, 1);
        sp.position.y += 0.04;
      }
    }
  }

  stepCamera(state === 'title' ? 0.016 : dt);
  renderer.render(scene, camera);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------- Shot staging (deterministic states for screenshots) ----------
function stageShot() {
  if (SHOT === 'start') {
    gridStart();
    state = 'title';
    // Grid view: camera low behind the player, rivals ahead.
    snapCamera();
    hud.title.classList.remove('hidden');
    return;
  }
  if (SHOT === 'race') {
    gridStart();
    state = 'racing';
    player.lap = 2; player.lapStart = 58.214; raceTime = 96.4;
    player.lapTimes = [58.214, 57.803]; player.best = 57.803;
    // Mid-race, lap 2, chasing the pack through the S-curves.
    placeOnTrack(player, Math.floor(track.n * 0.42), -1.5);
    player.speed = 38; player.nextGate = 4;
    ais.forEach((ai, i) => {
      ai.dist = (0.42 + 0.012 * (i + 1)) * track.length;
      ai.lap = 1;
      ai.speed = 34 + i;
    });
    hud.title.classList.add('hidden');
    snapCamera();
    return;
  }
  if (SHOT === 'corner') {
    gridStart();
    state = 'racing';
    player.lap = 2; player.lapStart = 58.214; raceTime = 74.2;
    player.lapTimes = [58.214]; player.best = 58.214;
    // Tightest corner of the loop: max-curvature sample.
    let bestI = 0, bestC = 0;
    for (let i = 0; i < track.n; i++) {
      const a = track.tangent[(i + 6) % track.n], b = track.tangent[(i - 6 + track.n) % track.n];
      const c = Math.abs(a.x * b.z - a.z * b.x);
      if (c > bestC) { bestC = c; bestI = i; }
    }
    placeOnTrack(player, bestI - 14, 2.5);
    player.speed = 24; player.nextGate = 3; player.drift = 0.6;
    ais.forEach((ai, i) => {
      ai.dist = ((bestI - 14) / track.n + 0.008 * (i + 1)) * track.length;
      ai.lap = 1; ai.speed = 30 + i;
    });
    // Pre-seed a little drift smoke at the rear wheels for the shot.
    for (let k = 0; k < 5; k++) spawnSmoke(player.x - Math.sin(player.heading) * (1.5 + k * 0.5), 0.4, player.z - Math.cos(player.heading) * (1.5 + k * 0.5), true);
    hud.title.classList.add('hidden');
    snapCamera();
    return;
  }
  if (SHOT === 'finish') {
    gridStart();
    state = 'racing';
    player.lap = 3; player.lapStart = 0; raceTime = 174.6;
    player.lapTimes = [58.214, 57.803, 56.912]; player.best = 56.912;
    player.finished = true; player.finishTime = 174.612;
    ais[0].finished = true; ais[0].finishTime = 176.204;
    ais[1].finished = true; ais[1].finishTime = 178.930;
    ais[2].lap = 2; ais[2].progress = 2 * track.n + track.n * 0.9;
    placeOnTrack(player, 4, -1);
    player.speed = 0;
    hud.title.classList.add('hidden');
    finishRace();
    snapCamera();
    return;
  }
  // No shot param: normal title screen.
  gridStart();
  state = 'title';
  snapCamera();
}

stageShot();
animate();
