import * as THREE from 'three';
import type { WorldMapPath, WorldMapPoint } from './WorldMap';

const ROAD_WIDTH = 3.8;
const ROAD_LIFT = 0.075;
const BRIDGE_CLEARANCE = 0.55;
const BRIDGE_SAMPLE_SPACING = 2.2;

export interface WorldWalkableSurface {
  points: Array<WorldMapPoint & { y: number }>;
  width: number;
}

export interface WorldInfrastructureLayout {
  group: THREE.Group;
  roads: WorldMapPath[];
  bridges: WorldMapPath[];
  piers: WorldMapPath[];
  harbor: WorldMapPoint;
  saleKiosk: WorldMapPoint;
  walkableSurfaces: WorldWalkableSurface[];
}

export const HARBOR_SAFE_ZONE_RADIUS = 25;

export function isInsideHarborSafeZone(
  layout: Pick<WorldInfrastructureLayout, 'saleKiosk'>,
  x: number,
  z: number,
): boolean {
  return Math.hypot(x - layout.saleKiosk.x, z - layout.saleKiosk.z) < HARBOR_SAFE_ZONE_RADIUS;
}

interface TerrainSample extends WorldMapPoint {
  height: number;
}

interface ElevatedSample extends WorldMapPoint {
  y: number;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = THREE.MathUtils.clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Adds a winding river and a narrow sea along the world boundary to the shared
 * terrain height. Both the rendered terrain and the map use this same result.
 */
export function addWaterwaysToTerrain(
  baseHeight: number,
  x: number,
  z: number,
  worldSize: number,
): number {
  const halfSize = worldSize / 2;
  const distanceToEdge = halfSize - Math.max(Math.abs(x), Math.abs(z));
  const seaDepth = 3.4 * (1 - smoothstep(5, 20, distanceToEdge));
  const riverCenterX = 28 * Math.sin(z / 60) + 8 * Math.sin(z / 23);
  const distanceToRiver = Math.abs(x - riverCenterX);
  const riverDepth = 2.8 * (1 - smoothstep(5, 11, distanceToRiver));
  return baseHeight - seaDepth - riverDepth;
}

function createRibbonQuad(
  vertices: number[],
  indices: number[],
  start: ElevatedSample,
  end: ElevatedSample,
  halfWidth: number,
): void {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const length = Math.hypot(dx, dz);
  if (length < 0.001) return;

  const sideX = (-dz / length) * halfWidth;
  const sideZ = (dx / length) * halfWidth;
  const base = vertices.length / 3;
  vertices.push(
    start.x + sideX, start.y, start.z + sideZ,
    start.x - sideX, start.y, start.z - sideZ,
    end.x + sideX, end.y, end.z + sideZ,
    end.x - sideX, end.y, end.z - sideZ,
  );
  indices.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
}

function makeSurfaceMesh(
  name: string,
  group: THREE.Group,
  vertices: number[],
  indices: number[],
  material: THREE.Material,
): void {
  if (indices.length === 0) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  group.add(mesh);
}

function addBox(
  group: THREE.Group,
  size: [number, number, number],
  position: [number, number, number],
  material: THREE.Material,
  rotationY = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position);
  mesh.rotation.y = rotationY;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function addBridgeRails(
  group: THREE.Group,
  samples: ElevatedSample[],
  width: number,
  waterLevel: number,
  terrainHeight: (x: number, z: number) => number,
  railMaterial: THREE.Material,
  postMaterial: THREE.Material,
): void {
  if (samples.length < 2) return;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const dx = last.x - first.x;
  const dz = last.z - first.z;
  const length = Math.hypot(dx, dz);
  if (length < 1) return;
  const normalX = -dz / length;
  const normalZ = dx / length;
  const yaw = -Math.atan2(dz, dx);

  for (const side of [-1, 1]) {
    const offsetX = normalX * width * 0.46 * side;
    const offsetZ = normalZ * width * 0.46 * side;
    addBox(
      group,
      [length, 0.14, 0.13],
      [(first.x + last.x) / 2 + offsetX, (first.y + last.y) / 2 + 0.58, (first.z + last.z) / 2 + offsetZ],
      railMaterial,
      yaw,
    );
  }

  let nextPierAt = 4;
  let distanceAlong = 0;
  for (let i = 1; i < samples.length; i++) {
    const previous = samples[i - 1];
    const current = samples[i];
    const segmentLength = Math.hypot(current.x - previous.x, current.z - previous.z);
    distanceAlong += segmentLength;
    if (distanceAlong < nextPierAt || i === samples.length - 1) continue;
    nextPierAt += 6;

    const groundY = Math.min(terrainHeight(current.x, current.z), waterLevel - 0.15);
    const postHeight = Math.max(0.2, current.y - groundY);
    for (const side of [-1, 1]) {
      const x = current.x + normalX * width * 0.4 * side;
      const z = current.z + normalZ * width * 0.4 * side;
      addBox(
        group,
        [0.3, postHeight, 0.3],
        [x, groundY + postHeight / 2, z],
        postMaterial,
      );
    }
  }
}

function samplePolyline(
  points: WorldMapPoint[],
  terrainHeight: (x: number, z: number) => number,
): TerrainSample[] {
  const result: TerrainSample[] = [];
  for (let segment = 0; segment < points.length - 1; segment++) {
    const start = points[segment];
    const end = points[segment + 1];
    const length = Math.hypot(end.x - start.x, end.z - start.z);
    const steps = Math.max(1, Math.ceil(length / BRIDGE_SAMPLE_SPACING));
    for (let step = segment === 0 ? 0 : 1; step <= steps; step++) {
      const progress = step / steps;
      const x = THREE.MathUtils.lerp(start.x, end.x, progress);
      const z = THREE.MathUtils.lerp(start.z, end.z, progress);
      result.push({ x, z, height: terrainHeight(x, z) });
    }
  }
  return result;
}

function pointToSegmentDistance(
  point: WorldMapPoint,
  start: WorldMapPoint,
  end: WorldMapPoint,
): number {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  const progress = lengthSquared === 0
    ? 0
    : THREE.MathUtils.clamp(((point.x - start.x) * dx + (point.z - start.z) * dz) / lengthSquared, 0, 1);
  return Math.hypot(point.x - (start.x + dx * progress), point.z - (start.z + dz * progress));
}

export function isNearWorldRoad(
  roads: WorldMapPath[],
  x: number,
  z: number,
  clearance: number,
): boolean {
  const point = { x, z };
  return roads.some(road => road.points.slice(0, -1).some((start, index) =>
    pointToSegmentDistance(point, start, road.points[index + 1]) < clearance,
  ));
}

export function getWorldSurfaceHeightAt(
  surfaces: WorldWalkableSurface[],
  x: number,
  z: number,
): number | null {
  let highestSurface: number | null = null;
  const point = { x, z };

  for (const surface of surfaces) {
    for (let index = 0; index < surface.points.length - 1; index++) {
      const start = surface.points[index];
      const end = surface.points[index + 1];
      const dx = end.x - start.x;
      const dz = end.z - start.z;
      const lengthSquared = dx * dx + dz * dz;
      const progress = lengthSquared === 0
        ? 0
        : THREE.MathUtils.clamp(((point.x - start.x) * dx + (point.z - start.z) * dz) / lengthSquared, 0, 1);
      const closestX = start.x + dx * progress;
      const closestZ = start.z + dz * progress;
      if (Math.hypot(point.x - closestX, point.z - closestZ) > surface.width / 2) continue;
      const surfaceY = THREE.MathUtils.lerp(start.y, end.y, progress);
      highestSurface = highestSurface === null ? surfaceY : Math.max(highestSurface, surfaceY);
    }
  }

  return highestSurface;
}

function findEasternShore(
  worldSize: number,
  harborZ: number,
  waterLevel: number,
  terrainHeight: (x: number, z: number) => number,
): { landX: number; waterX: number } {
  const halfSize = worldSize / 2;
  let landX = halfSize - 42;
  let waterX = halfSize - 1;
  for (let x = halfSize - 42; x <= halfSize - 1; x += 0.5) {
    if (terrainHeight(x, harborZ) < waterLevel) {
      waterX = x;
      break;
    }
    landX = x;
  }
  return { landX, waterX };
}

export function buildWorldInfrastructure(
  worldSize: number,
  waterLevel: number,
  terrainHeight: (x: number, z: number) => number,
): WorldInfrastructureLayout {
  const group = new THREE.Group();
  group.name = 'world-infrastructure';

  const roadMaterial = new THREE.MeshStandardMaterial({
    color: 0x484945,
    roughness: 0.94,
    side: THREE.DoubleSide,
  });
  const roadMarkMaterial = new THREE.MeshStandardMaterial({
    color: 0xe8d59b,
    roughness: 0.75,
    side: THREE.DoubleSide,
  });
  const bridgeMaterial = new THREE.MeshStandardMaterial({
    color: 0x80613a,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const railMaterial = new THREE.MeshStandardMaterial({ color: 0x4b3626, roughness: 0.84 });
  const pierMaterial = new THREE.MeshStandardMaterial({ color: 0x604328, roughness: 0.93 });
  const dockMaterial = new THREE.MeshStandardMaterial({
    color: 0x8b6940,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const shedMaterial = new THREE.MeshStandardMaterial({ color: 0x715132, roughness: 0.9 });
  const roofMaterial = new THREE.MeshStandardMaterial({ color: 0x4a382b, roughness: 0.88 });
  const signMaterial = new THREE.MeshStandardMaterial({ color: 0x4886a4, roughness: 0.72 });
  const marketWoodMaterial = new THREE.MeshStandardMaterial({ color: 0x795333, roughness: 0.9 });
  const marketTrimMaterial = new THREE.MeshStandardMaterial({ color: 0xc49a58, roughness: 0.86 });
  const marketAwningMaterial = new THREE.MeshStandardMaterial({ color: 0x63834a, roughness: 0.82 });
  const marketAwningAccent = new THREE.MeshStandardMaterial({ color: 0xd9c176, roughness: 0.82 });

  const halfSize = worldSize / 2;
  const roadEnd = halfSize - 28;
  const crossRoadOffset = worldSize * 0.28;
  const westRoadX = -worldSize * 0.18;
  const eastRoadX = worldSize * 0.22;
  const harborZ = 0;
  const shore = findEasternShore(worldSize, harborZ, waterLevel, terrainHeight);
  const dockStartX = shore.landX - 2;
  const dockEndX = Math.min(worldSize / 2 - 2, shore.waterX + 12);
  const roads: WorldMapPath[] = [
    { id: 'north-road', points: [{ x: -roadEnd, z: -crossRoadOffset }, { x: roadEnd, z: -crossRoadOffset }] },
    { id: 'coast-road', points: [{ x: -roadEnd, z: harborZ }, { x: dockStartX, z: harborZ }] },
    { id: 'south-road', points: [{ x: -roadEnd, z: crossRoadOffset }, { x: roadEnd, z: crossRoadOffset }] },
    { id: 'west-road', points: [{ x: westRoadX, z: -roadEnd }, { x: westRoadX, z: roadEnd }] },
    { id: 'east-road', points: [{ x: eastRoadX, z: -roadEnd }, { x: eastRoadX, z: roadEnd }] },
  ];

  const roadVertices: number[] = [];
  const roadIndices: number[] = [];
  const markingVertices: number[] = [];
  const markingIndices: number[] = [];
  const bridgeVertices: number[] = [];
  const bridgeIndices: number[] = [];
  const bridges: WorldMapPath[] = [];
  const walkableSurfaces: WorldWalkableSurface[] = [];

  roads.forEach(road => {
    const samples = samplePolyline(road.points, terrainHeight);
    if (samples.length < 2) return;
    const bridgeRuns: Array<{ start: number; end: number }> = [];
    let index = 0;
    while (index < samples.length) {
      if (samples[index].height >= waterLevel) {
        index++;
        continue;
      }
      const waterStart = index;
      while (index + 1 < samples.length && samples[index + 1].height < waterLevel) index++;
      bridgeRuns.push({
        start: Math.max(0, waterStart - 1),
        end: Math.min(samples.length - 1, index + 1),
      });
      index++;
    }

    const elevatedSamples: ElevatedSample[] = samples.map(sample => ({
      x: sample.x,
      z: sample.z,
      y: sample.height + ROAD_LIFT,
    }));
    bridgeRuns.forEach((run, runIndex) => {
      const startHeight = Math.max(waterLevel + BRIDGE_CLEARANCE, samples[run.start].height + ROAD_LIFT);
      const endHeight = Math.max(waterLevel + BRIDGE_CLEARANCE, samples[run.end].height + ROAD_LIFT);
      const span = Math.max(1, run.end - run.start);
      for (let pointIndex = run.start; pointIndex <= run.end; pointIndex++) {
        const progress = (pointIndex - run.start) / span;
        elevatedSamples[pointIndex].y = THREE.MathUtils.lerp(startHeight, endHeight, progress);
      }

      const bridgePoints = elevatedSamples.slice(run.start, run.end + 1);
      bridges.push({ id: `${road.id}-bridge-${runIndex + 1}`, points: bridgePoints.map(({ x, z }) => ({ x, z })) });
      walkableSurfaces.push({ points: bridgePoints, width: ROAD_WIDTH });
      addBridgeRails(group, bridgePoints, ROAD_WIDTH, waterLevel, terrainHeight, railMaterial, pierMaterial);
    });

    let nextDashAt = 0;
    let distanceAlong = 0;
    for (let sampleIndex = 0; sampleIndex < elevatedSamples.length - 1; sampleIndex++) {
      const start = elevatedSamples[sampleIndex];
      const end = elevatedSamples[sampleIndex + 1];
      const segmentLength = Math.hypot(end.x - start.x, end.z - start.z);
      const middleHeight = (samples[sampleIndex].height + samples[sampleIndex + 1].height) / 2;
      const isBridge = middleHeight < waterLevel || bridgeRuns.some(run =>
        sampleIndex >= run.start && sampleIndex < run.end,
      );
      createRibbonQuad(
        isBridge ? bridgeVertices : roadVertices,
        isBridge ? bridgeIndices : roadIndices,
        start,
        end,
        ROAD_WIDTH / 2,
      );

      if (!isBridge && distanceAlong + segmentLength >= nextDashAt) {
        const progress = THREE.MathUtils.clamp((nextDashAt - distanceAlong) / segmentLength, 0.05, 0.95);
        const dashCenter: ElevatedSample = {
          x: THREE.MathUtils.lerp(start.x, end.x, progress),
          z: THREE.MathUtils.lerp(start.z, end.z, progress),
          y: THREE.MathUtils.lerp(start.y, end.y, progress) + 0.016,
        };
        const dashHalfLength = 1.45;
        const dx = end.x - start.x;
        const dz = end.z - start.z;
        const length = Math.hypot(dx, dz);
        const dashStart = {
          x: dashCenter.x - dx / length * dashHalfLength,
          z: dashCenter.z - dz / length * dashHalfLength,
          y: dashCenter.y,
        };
        const dashEnd = {
          x: dashCenter.x + dx / length * dashHalfLength,
          z: dashCenter.z + dz / length * dashHalfLength,
          y: dashCenter.y,
        };
        createRibbonQuad(markingVertices, markingIndices, dashStart, dashEnd, 0.065);
        nextDashAt += 12;
      }
      distanceAlong += segmentLength;
    }
  });

  makeSurfaceMesh('paved-roads', group, roadVertices, roadIndices, roadMaterial);
  makeSurfaceMesh('road-center-markings', group, markingVertices, markingIndices, roadMarkMaterial);
  makeSurfaceMesh('bridge-decks', group, bridgeVertices, bridgeIndices, bridgeMaterial);

  const pierLength = dockEndX - dockStartX;
  const dockTopStart = Math.max(
    terrainHeight(dockStartX, harborZ) + ROAD_LIFT,
    waterLevel + 0.26,
  );
  const dockTopEnd = waterLevel + BRIDGE_CLEARANCE;
  const dockStart: ElevatedSample = { x: dockStartX, z: harborZ, y: dockTopStart };
  const dockEnd: ElevatedSample = { x: dockEndX, z: harborZ, y: dockTopEnd };
  const dockVertices: number[] = [];
  const dockIndices: number[] = [];
  createRibbonQuad(dockVertices, dockIndices, dockStart, dockEnd, 4.1);
  makeSurfaceMesh('harbor-pier-deck', group, dockVertices, dockIndices, dockMaterial);
  walkableSurfaces.push({ points: [dockStart, dockEnd], width: 8.2 });

  const plankCount = Math.max(4, Math.floor(pierLength / 1.7));
  for (let plank = 0; plank <= plankCount; plank++) {
    const progress = plank / plankCount;
    const x = THREE.MathUtils.lerp(dockStartX, dockEndX, progress);
    const y = THREE.MathUtils.lerp(dockTopStart, dockTopEnd, progress);
    addBox(group, [0.12, 0.08, 8.2], [x, y - 0.015, harborZ], pierMaterial);
  }

  const pierPostCount = Math.max(2, Math.floor(pierLength / 6));
  for (let post = 0; post <= pierPostCount; post++) {
    const progress = post / pierPostCount;
    const x = THREE.MathUtils.lerp(dockStartX, dockEndX, progress);
    const deckY = THREE.MathUtils.lerp(dockTopStart, dockTopEnd, progress);
    const groundY = Math.min(terrainHeight(x, harborZ), waterLevel - 0.15);
    const postHeight = Math.max(0.24, deckY - groundY + 0.2);
    for (const side of [-1, 1]) {
      addBox(
        group,
        [0.34, postHeight, 0.34],
        [x, deckY - postHeight / 2 + 0.05, harborZ + side * 3.7],
        pierMaterial,
      );
    }
  }

  const shedX = dockStartX - 7;
  const shedZ = harborZ + 10;
  const shedGroundY = terrainHeight(shedX, shedZ);
  addBox(group, [5, 3, 4], [shedX, shedGroundY + 1.5, shedZ], shedMaterial);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.7, 1.6, 4), roofMaterial);
  roof.position.set(shedX, shedGroundY + 3.8, shedZ);
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);
  addBox(group, [1.35, 0.8, 0.12], [shedX, shedGroundY + 2.1, shedZ - 2.06], signMaterial);

  const saleKiosk = { x: shedX - 4.8, z: shedZ + 3.6 };
  const kioskGroundY = terrainHeight(saleKiosk.x, saleKiosk.z);
  const kiosk = new THREE.Group();
  kiosk.name = 'harbor-sale-kiosk';
  addBox(kiosk, [2.8, 1.05, 1.45], [0, kioskGroundY + 0.58, 0], marketWoodMaterial);
  addBox(kiosk, [2.95, 0.14, 1.6], [0, kioskGroundY + 1.13, 0], marketTrimMaterial);
  addBox(kiosk, [3.5, 0.18, 2.1], [0, kioskGroundY + 2.2, 0], marketAwningMaterial);
  addBox(kiosk, [3.5, 0.18, 0.54], [0, kioskGroundY + 2.2, -0.78], marketAwningAccent);
  addBox(kiosk, [3.5, 0.18, 0.54], [0, kioskGroundY + 2.2, 0.78], marketAwningAccent);
  for (const side of [-1, 1]) {
    addBox(kiosk, [0.12, 1.5, 0.12], [side * 1.5, kioskGroundY + 1.35, -0.84], marketTrimMaterial);
    addBox(kiosk, [0.12, 1.5, 0.12], [side * 1.5, kioskGroundY + 1.35, 0.84], marketTrimMaterial);
  }
  const marketSignCanvas = document.createElement('canvas');
  marketSignCanvas.width = 512;
  marketSignCanvas.height = 150;
  const marketSignContext = marketSignCanvas.getContext('2d');
  if (marketSignContext) {
    marketSignContext.fillStyle = '#405b36';
    marketSignContext.fillRect(0, 0, marketSignCanvas.width, marketSignCanvas.height);
    marketSignContext.strokeStyle = '#e3ca88';
    marketSignContext.lineWidth = 9;
    marketSignContext.strokeRect(7, 7, marketSignCanvas.width - 14, marketSignCanvas.height - 14);
    marketSignContext.direction = 'rtl';
    marketSignContext.textAlign = 'center';
    marketSignContext.textBaseline = 'middle';
    marketSignContext.fillStyle = '#fff0cd';
    marketSignContext.font = 'bold 64px Tahoma, Arial, sans-serif';
    marketSignContext.fillText('بيع الميناء', 256, 76);
  }
  const marketSignTexture = new THREE.CanvasTexture(marketSignCanvas);
  marketSignTexture.colorSpace = THREE.SRGBColorSpace;
  const marketSign = new THREE.Mesh(
    new THREE.PlaneGeometry(2.75, 0.8),
    new THREE.MeshBasicMaterial({ map: marketSignTexture, side: THREE.DoubleSide }),
  );
  marketSign.position.set(0, kioskGroundY + 2.92, -0.92);
  kiosk.add(marketSign);
  const fruitColors = [0xe25d43, 0xe6a82b, 0x91b84b];
  fruitColors.forEach((color, index) => {
    const fruit = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 10, 8),
      new THREE.MeshStandardMaterial({ color, roughness: 0.8 }),
    );
    fruit.position.set((index - 1) * 0.46, kioskGroundY + 1.42, -0.12);
    fruit.castShadow = true;
    kiosk.add(fruit);
  });
  kiosk.position.set(saleKiosk.x, 0, saleKiosk.z);
  group.add(kiosk);

  const harbor = { x: THREE.MathUtils.clamp(shore.waterX + 5, -worldSize / 2 + 2, worldSize / 2 - 2), z: harborZ };
  const piers: WorldMapPath[] = [{
    id: 'harbor-pier',
    points: [{ x: dockStartX, z: harborZ }, { x: dockEndX, z: harborZ }],
  }];

  return { group, roads, bridges, piers, harbor, saleKiosk, walkableSurfaces };
}

export function disposeWorldInfrastructure(layout: WorldInfrastructureLayout): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  layout.group.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    const meshMaterials = Array.isArray(object.material) ? object.material : [object.material];
    meshMaterials.forEach(material => {
      if ('map' in material && material.map instanceof THREE.Texture) material.map.dispose();
      materials.add(material);
    });
  });
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
  layout.group.clear();
}
