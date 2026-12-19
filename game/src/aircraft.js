// aircraft.js — the bush plane "Kite", built from primitives in one coherent
// style: cream fuselage, burnt-orange wings and tail, a spinning prop, fixed
// landing gear and lit instruments in the cockpit. No external models.

import * as THREE from 'three';

export function buildAircraft() {
  const plane = new THREE.Group();
  const cream = new THREE.MeshStandardMaterial({ color: 0xf2e3c2, roughness: 0.55, metalness: 0.08 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xe86a1e, roughness: 0.5, metalness: 0.1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2e2a26, roughness: 0.6, metalness: 0.2 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fc8e8, roughness: 0.15, metalness: 0.35 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.35, metalness: 0.7 });

  // Fuselage: a tapered body along +Z (nose points -Z in flight, so the body
  // is built nose-forward and the group is rotated to face -Z at runtime).
  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.55, 5.6, 12), cream);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.position.set(0, 0, 0.4);
  fuselage.castShadow = true;
  plane.add(fuselage);

  // Nose cone and engine cowling.
  const cowling = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.85, 1.1, 12), orange);
  cowling.rotation.x = Math.PI / 2;
  cowling.position.set(0, 0, -2.75);
  cowling.castShadow = true;
  plane.add(cowling);
  const noseCap = new THREE.Mesh(new THREE.SphereGeometry(0.88, 12, 8), dark);
  noseCap.scale.set(1, 1, 0.5);
  noseCap.position.set(0, 0, -3.3);
  plane.add(noseCap);

  // Tail cone.
  const tailCone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.8, 10), cream);
  tailCone.rotation.x = -Math.PI / 2;
  tailCone.position.set(0, 0.1, 3.9);
  plane.add(tailCone);

  // Main wing: one long low wing with a slight dihedral, plus orange tips.
  const wing = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.22, 1.9), orange);
  wing.position.set(0, -0.25, -0.4);
  wing.castShadow = true;
  plane.add(wing);
  for (const side of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.24, 1.9), cream);
    tip.position.set(side * 5.7, -0.25, -0.4);
    plane.add(tip);
    // Navigation lights: red port, green starboard, glowing.
    const navLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 8, 6),
      new THREE.MeshBasicMaterial({ color: side < 0 ? 0xff2a2a : 0x2aff5a })
    );
    navLight.position.set(side * 6.05, -0.25, -0.4);
    plane.add(navLight);
  }

  // Tailplane and fin.
  const tailplane = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.16, 1.1), orange);
  tailplane.position.set(0, 0.25, 4.3);
  plane.add(tailplane);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.9, 1.5), orange);
  fin.position.set(0, 1.0, 4.4);
  fin.rotation.x = -0.25;
  plane.add(fin);

  // Cockpit canopy and the lit instrument panel inside it.
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.95, 14, 10), glass);
  canopy.scale.set(0.92, 0.75, 1.5);
  canopy.position.set(0, 0.62, -1.1);
  plane.add(canopy);
  const panel = new THREE.Mesh(
    new THREE.BoxGeometry(1.3, 0.5, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x1c222c, emissive: 0x2a4a6a, emissiveIntensity: 0.9 })
  );
  panel.position.set(0, 0.35, -1.95);
  plane.add(panel);
  // Six tiny glowing dials on the panel.
  const dialMat = new THREE.MeshBasicMaterial({ color: 0x9fe8c0 });
  const dialMatWarm = new THREE.MeshBasicMaterial({ color: 0xffc46a });
  for (let i = 0; i < 6; i++) {
    const dial = new THREE.Mesh(new THREE.CircleGeometry(0.11, 12), i % 2 ? dialMatWarm : dialMat);
    dial.position.set(-0.5 + (i % 3) * 0.5, i < 3 ? 0.42 : 0.22, -2.02);
    plane.add(dial);
  }

  // Propeller: hub + two blades, spun by the game loop.
  const prop = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.5, 10), steel);
  hub.rotation.x = Math.PI / 2;
  prop.add(hub);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x3a2e22, roughness: 0.45 });
  for (const side of [-1, 1]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.34, 2.5, 0.09), bladeMat);
    blade.position.y = side * 1.35;
    prop.add(blade);
  }
  // A translucent disc that fades in with RPM, so the prop reads at speed.
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(2.6, 28),
    new THREE.MeshBasicMaterial({ color: 0xcccccc, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
  );
  prop.add(disc);
  prop.position.set(0, 0, -3.55);
  plane.add(prop);

  // Fixed landing gear: two struts, two wheels, a tail wheel.
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.5, 6), steel);
    strut.position.set(side * 0.85, -0.95, -0.9);
    strut.rotation.z = side * 0.35;
    plane.add(strut);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.3, 14), dark);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(side * 1.15, -1.65, -0.9);
    wheel.castShadow = true;
    plane.add(wheel);
  }
  const tailWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.16, 10), dark);
  tailWheel.rotation.z = Math.PI / 2;
  tailWheel.position.set(0, -0.55, 4.6);
  plane.add(tailWheel);

  // A belly stripe and the name on the tail, in the same orange.
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 5.4), orange);
  stripe.position.set(0.86, -0.1, 0.4);
  plane.add(stripe);

  plane.userData.propeller = prop;
  plane.userData.propDisc = disc;
  return plane;
}

// Spin the prop to match RPM (0..1); the blur disc fades in as it spins up.
export function updatePropeller(plane, rpm, dt) {
  const prop = plane.userData.propeller;
  prop.rotation.z += rpm * 42 * dt;
  plane.userData.propDisc.material.opacity = Math.max(0, (rpm - 0.25) * 0.22);
}
