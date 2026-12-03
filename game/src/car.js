// car.js — Dusk Velocity GP: a race car built from primitives, with steering
// front wheels, spinning wheels, brake lights and body lean.
import * as THREE from 'three';

const BODY_COLORS = {
  player: 0xf5a623, // sunset orange — the hero car
  ai1: 0x2e6db4,
  ai2: 0xd23b2e,
  ai3: 0x7a4a9e,
};

export function createCar(kind = 'player') {
  const color = BODY_COLORS[kind] ?? 0xcccccc;
  const car = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({
    color, roughness: 0.35, metalness: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.6, metalness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x1c2b3a, roughness: 0.12, metalness: 0.8 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.5 });

  // Main body: low, wide, wedge-nosed.
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.55, 4.4), paint);
  body.position.y = 0.55;
  car.add(body);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.32, 0.9), paint);
  nose.position.set(0, 0.42, 2.15);
  car.add(nose);
  // Cabin / canopy.
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 1.9), glass);
  cabin.position.set(0, 1.02, -0.25);
  car.add(cabin);
  const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 1.9), trim);
  roofStripe.position.set(0, 1.3, -0.25);
  car.add(roofStripe);
  // Rear wing on two struts.
  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.09, 0.55), dark);
  wing.position.set(0, 1.18, -2.05);
  car.add(wing);
  for (const sx of [-0.7, 0.7]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.3), dark);
    strut.position.set(sx, 0.95, -2.05);
    car.add(strut);
  }
  // Front splitter + side skirts.
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.12, 0.5), dark);
  splitter.position.set(0, 0.22, 2.5);
  car.add(splitter);
  // Headlights (emissive) and brake-light bar (emissive red, dim until braking).
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff2c0, emissive: 0xffe9a0, emissiveIntensity: 1.6 });
  for (const sx of [-0.65, 0.65]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.08), headMat);
    hl.position.set(sx, 0.52, 2.62);
    car.add(hl);
  }
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x881111, emissive: 0xff2211, emissiveIntensity: 0.35 });
  const brake = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.13, 0.08), brakeMat);
  brake.position.set(0, 0.62, -2.24);
  car.add(brake);
  // Racing number roundel on the nose.
  const num = new THREE.Mesh(new THREE.CircleGeometry(0.3, 20),
    new THREE.MeshStandardMaterial({ color: 0xf5f2ea, roughness: 0.5 }));
  num.rotation.x = -Math.PI / 2;
  num.position.set(0, 0.84, 1.35);
  car.add(num);

  // Wheels: dark cylinders with a pale hubcap disc; fronts steer, all spin.
  const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.32, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.34, 12);
  hubGeo.rotateZ(Math.PI / 2);
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.9 });
  const hubMat = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.35, metalness: 0.7 });
  const wheels = [];
  const steer = [];
  for (const [wx, wz, front] of [[-0.95, 1.45, true], [0.95, 1.45, true],
                                 [-0.95, -1.45, false], [0.95, -1.45, false]]) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, 0.38, wz);
    const tyre = new THREE.Mesh(wheelGeo, tyreMat);
    const hub = new THREE.Mesh(hubGeo, hubMat);
    pivot.add(tyre, hub);
    car.add(pivot);
    wheels.push(pivot);
    if (front) steer.push(pivot);
  }

  car.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });

  return {
    group: car,
    wheels, steer, brakeMat,
    // Pose the car: position, heading (radians, 0 = +Z), steer angle,
    // wheel spin, body roll (lean into corners) and pitch (dive/squat).
    pose(x, z, heading, steerAngle, spin, roll, pitch, braking) {
      car.position.set(x, 0, z);
      car.rotation.set(0, heading, 0);
      // Body lean is applied to an inner tilt: rotate the whole group
      // around its local axes after the heading yaw.
      car.rotation.z = roll;
      car.rotation.x = pitch;
      for (const w of steer) w.rotation.y = steerAngle;
      for (const w of wheels) w.children[0].rotation.x = spin;
      for (const w of wheels) w.children[1].rotation.x = spin;
      brakeMat.emissiveIntensity = braking ? 2.6 : 0.35;
    },
  };
}
