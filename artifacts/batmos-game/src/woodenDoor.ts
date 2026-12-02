import * as THREE from 'three';

export const WOODEN_DOOR_COST = 6;
export const WOODEN_DOOR_WIDTH = 2;
export const WOODEN_DOOR_DEPTH = 0.14;
export const WOODEN_DOOR_HEIGHT = 2;
const WOODEN_DOOR_PANEL_WIDTH = WOODEN_DOOR_WIDTH - 0.24;

export interface WoodenDoor {
  id: number;
  x: number;
  z: number;
  groundY: number;
  yaw: number;
  pin: string;
  ownerId: string;
  root: THREE.Group;
  hinge: THREE.Group;
  isOpen: boolean;
  angle: number;
}

function woodMaterial(color: number, roughness = 0.88): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness });
}

function addBox(
  parent: THREE.Object3D,
  size: [number, number, number],
  position: [number, number, number],
  color: number,
  options: { metalness?: number; roughness?: number } = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(...size),
    new THREE.MeshStandardMaterial({
      color,
      roughness: options.roughness ?? 0.88,
      metalness: options.metalness ?? 0,
    }),
  );
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function createWoodenDoor(
  id: number,
  x: number,
  groundY: number,
  z: number,
  yaw: number,
  pin: string,
  ownerId = 'local-player',
): WoodenDoor {
  const root = new THREE.Group();
  root.position.set(x, groundY, z);
  root.rotation.y = yaw;

  const frameColor = 0x59371f;
  const frameHighlight = 0x80552e;
  const frameHalfWidth = WOODEN_DOOR_WIDTH / 2 - 0.06;
  const braceWidth = WOODEN_DOOR_PANEL_WIDTH * 0.82;
  addBox(root, [0.12, WOODEN_DOOR_HEIGHT, 0.2], [-frameHalfWidth, WOODEN_DOOR_HEIGHT / 2, 0], frameColor);
  addBox(root, [0.12, WOODEN_DOOR_HEIGHT, 0.2], [frameHalfWidth, WOODEN_DOOR_HEIGHT / 2, 0], frameColor);
  addBox(root, [WOODEN_DOOR_WIDTH, 0.15, 0.22], [0, WOODEN_DOOR_HEIGHT - 0.075, 0], frameHighlight);
  addBox(root, [WOODEN_DOOR_WIDTH, 0.07, 0.18], [0, 0.035, 0], frameColor);

  const hinge = new THREE.Group();
  hinge.position.set(-WOODEN_DOOR_PANEL_WIDTH / 2, 0.1, 0);
  root.add(hinge);

  const doorPanel = new THREE.Group();
  doorPanel.position.x = WOODEN_DOOR_PANEL_WIDTH / 2;
  hinge.add(doorPanel);
  addBox(doorPanel, [WOODEN_DOOR_PANEL_WIDTH, WOODEN_DOOR_HEIGHT - 0.16, 0.1], [0, (WOODEN_DOOR_HEIGHT - 0.16) / 2, 0], 0x80502b);

  // Narrow, slightly varied boards keep the slab readable as a plank-built door.
  const plankWidth = (WOODEN_DOOR_PANEL_WIDTH - 0.1) / 5;
  for (let plank = 0; plank < 5; plank++) {
    const plankX = -WOODEN_DOOR_PANEL_WIDTH / 2 + 0.05 + plankWidth * (plank + 0.5);
    addBox(
      doorPanel,
      [plankWidth - 0.018, WOODEN_DOOR_HEIGHT - 0.25, 0.025],
      [plankX, (WOODEN_DOOR_HEIGHT - 0.16) / 2, 0.064],
      [0x986337, 0x89572e, 0x9c6835, 0x87532b, 0x9a6332][plank],
    );
  }

  const braceColor = 0x57381f;
  addBox(doorPanel, [braceWidth, 0.09, 0.035], [0, 0.36, 0.087], braceColor);
  addBox(doorPanel, [braceWidth, 0.09, 0.035], [0, 1.62, 0.087], braceColor);
  const diagonal = addBox(doorPanel, [WOODEN_DOOR_PANEL_WIDTH * 0.88, 0.075, 0.035], [0.03, 1, 0.089], frameHighlight);
  diagonal.rotation.z = -0.48;

  const iron = woodMaterial(0x343b39, 0.4);
  for (const y of [0.38, 1.78]) {
    const hingePlate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.035), iron);
    hingePlate.position.set(-WOODEN_DOOR_PANEL_WIDTH / 2 + 0.08, y, 0.09);
    hingePlate.castShadow = true;
    doorPanel.add(hingePlate);
  }

  const knob = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xd4b560, roughness: 0.35, metalness: 0.7 }),
  );
  knob.position.set(WOODEN_DOOR_PANEL_WIDTH / 2 - 0.12, 1.05, 0.13);
  knob.castShadow = true;
  doorPanel.add(knob);

  const door: WoodenDoor = {
    id,
    x,
    z,
    groundY,
    yaw,
    pin,
    ownerId,
    root,
    hinge,
    isOpen: false,
    angle: 0,
  };
  return door;
}

export function animateWoodenDoor(door: WoodenDoor, deltaSeconds: number): void {
  const target = door.isOpen ? Math.PI / 2 : 0;
  const difference = target - door.angle;
  const step = Math.sign(difference) * Math.min(Math.abs(difference), deltaSeconds * 5.5);
  door.angle += step;
  door.hinge.rotation.y = door.angle;
}

export function isBlockedByWoodenDoor(
  door: WoodenDoor,
  x: number,
  z: number,
  feetY: number,
  playerTop: number,
  playerRadius: number,
): boolean {
  if (door.isOpen || playerTop <= door.groundY || feetY >= door.groundY + WOODEN_DOOR_HEIGHT) return false;

  const dx = x - door.x;
  const dz = z - door.z;
  const localX = dx * Math.cos(door.yaw) - dz * Math.sin(door.yaw);
  const localZ = dx * Math.sin(door.yaw) + dz * Math.cos(door.yaw);
  return Math.abs(localX) < WOODEN_DOOR_WIDTH / 2 + playerRadius
    && Math.abs(localZ) < WOODEN_DOOR_DEPTH / 2 + playerRadius;
}

export function disposeWoodenDoor(door: WoodenDoor): void {
  door.root.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    child.geometry.dispose();
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach(material => material.dispose());
  });
  door.root.clear();
}
