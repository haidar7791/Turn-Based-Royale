import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export interface WorldMapPoint {
  x: number;
  z: number;
}

export interface WorldMapPath {
  id: string;
  points: WorldMapPoint[];
}

export interface WorldMapSnapshot {
  player: WorldMapPoint & { heading: number };
  food: WorldMapPoint | null;
  water: WorldMapPoint | null;
  mate: WorldMapPoint | null;
  home: WorldMapPoint | null;
}

interface WorldMapProps {
  snapshot: WorldMapSnapshot;
  roads: WorldMapPath[];
  bridges: WorldMapPath[];
  piers: WorldMapPath[];
  harbor: WorldMapPoint;
  worldSize: number;
  waterLevel: number;
  terrainHeight(x: number, z: number): number;
  expanded: boolean;
  placementActive?: boolean;
  onOpen(): void;
  onClose(): void;
}

interface MapSurfaceProps {
  snapshot: WorldMapSnapshot;
  roads: WorldMapPath[];
  bridges: WorldMapPath[];
  piers: WorldMapPath[];
  harbor: WorldMapPoint;
  worldSize: number;
  waterLevel: number;
  terrainHeight(x: number, z: number): number;
  detail: 'mini' | 'large';
}

function mapPosition(point: WorldMapPoint, worldSize: number) {
  const percent = (value: number) => Math.max(2, Math.min(98, (value / worldSize + 0.5) * 100));
  return { left: `${percent(point.x)}%`, top: `${percent(point.z)}%` };
}

function mapSvgPoint(point: WorldMapPoint, worldSize: number, padding = 2): string {
  const x = Math.max(padding, Math.min(100 - padding, (point.x / worldSize + 0.5) * 100));
  const y = Math.max(padding, Math.min(100 - padding, (point.z / worldSize + 0.5) * 100));
  return `${x},${y}`;
}

function MapSurface({
  snapshot,
  roads,
  bridges,
  piers,
  harbor,
  worldSize,
  waterLevel,
  terrainHeight,
  detail,
}: MapSurfaceProps) {
  const terrainCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = terrainCanvasRef.current;
    const context = canvas?.getContext('2d', { alpha: false });
    if (!canvas || !context) return;

    const resolution = detail === 'large' ? 384 : 160;
    canvas.width = resolution;
    canvas.height = resolution;
    const image = context.createImageData(resolution, resolution);
    const pixels = image.data;

    for (let row = 0; row < resolution; row++) {
      const worldZ = (row / (resolution - 1) - 0.5) * worldSize;
      for (let column = 0; column < resolution; column++) {
        const worldX = (column / (resolution - 1) - 0.5) * worldSize;
        const height = terrainHeight(worldX, worldZ);
        const offset = (row * resolution + column) * 4;
        let color: [number, number, number];

        if (height < waterLevel) {
          color = [28, 105, 143];
        } else if (height < waterLevel + 0.5) {
          color = [193, 174, 126];
        } else if (height < waterLevel + 1.6) {
          color = [104, 146, 78];
        } else {
          color = [77, 122, 68];
        }

        pixels[offset] = color[0];
        pixels[offset + 1] = color[1];
        pixels[offset + 2] = color[2];
        pixels[offset + 3] = 255;
      }
    }

    context.putImageData(image, 0, 0);
  }, [detail, terrainHeight, waterLevel, worldSize]);

  const playerRotation = `${((Math.PI - snapshot.player.heading) * 180) / Math.PI}deg`;
  const mapFeatureScale = 400 / worldSize;
  const routeStyles = {
    roadEdge: { strokeWidth: Math.max(0.95, 2.6 * mapFeatureScale) },
    roadLine: { strokeWidth: Math.max(0.6, 1.4 * mapFeatureScale) },
    bridge: { strokeWidth: Math.max(1.15, 3.4 * mapFeatureScale) },
    pier: { strokeWidth: Math.max(0.75, 1.7 * mapFeatureScale) },
  };

  return (
    <div className={`world-map-surface world-map-surface--${detail}`}>
      <canvas ref={terrainCanvasRef} className="world-map-terrain" aria-hidden="true" />
      <svg className="world-map-routes" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {roads.map(road => {
          const points = road.points.map(point => mapSvgPoint(point, worldSize)).join(' ');
          return (
            <g key={road.id}>
              <polyline className="world-map-road-edge" style={routeStyles.roadEdge} points={points} />
              <polyline className="world-map-road-line" style={routeStyles.roadLine} points={points} />
            </g>
          );
        })}
        {bridges.map(bridge => (
          <polyline
            key={bridge.id}
            className="world-map-bridge-line"
            style={routeStyles.bridge}
            points={bridge.points.map(point => mapSvgPoint(point, worldSize)).join(' ')}
          />
        ))}
        {piers.map(pier => (
          <polyline
            key={pier.id}
            className="world-map-pier-line"
            style={routeStyles.pier}
            points={pier.points.map(point => mapSvgPoint(point, worldSize)).join(' ')}
          />
        ))}
        <g
          className="world-map-harbor"
          transform={`translate(${mapSvgPoint(harbor, worldSize, 6)})`}
        >
          <circle r="3.3" />
          <text y="1.8">⚓</text>
        </g>
      </svg>
      <span className="world-map-north" aria-hidden="true">N</span>
      {snapshot.home && (
        <span
          className="world-map-marker world-map-marker--home"
          style={mapPosition(snapshot.home, worldSize)}
          title="المنزل"
          aria-label="موقع المنزل"
        >⌂</span>
      )}
      {snapshot.food && (
        <span
          className="world-map-marker world-map-marker--food"
          style={mapPosition(snapshot.food, worldSize)}
          title="طعام قريب"
          aria-label="طعام قريب"
        >🌿</span>
      )}
      {snapshot.water && (
        <span
          className="world-map-marker world-map-marker--water"
          style={mapPosition(snapshot.water, worldSize)}
          title="ماء قريب"
          aria-label="ماء قريب"
        >💧</span>
      )}
      {snapshot.mate && (
        <span
          className="world-map-marker world-map-marker--mate"
          style={mapPosition(snapshot.mate, worldSize)}
          title="الشريك"
          aria-label="موقع الشريك"
        >💛</span>
      )}
      <span
        className="world-map-player"
        style={{
          ...mapPosition(snapshot.player, worldSize),
          transform: `translate(-50%, -50%) rotate(${playerRotation})`,
        }}
        aria-label="موقعك واتجاهك"
      >
        <span />
      </span>
    </div>
  );
}

export default function WorldMap({
  snapshot,
  roads,
  bridges,
  piers,
  harbor,
  worldSize,
  waterLevel,
  terrainHeight,
  expanded,
  placementActive = false,
  onOpen,
  onClose,
}: WorldMapProps) {
  return (
    <>
      <button
        type="button"
        className={`world-map-control${placementActive ? ' farm-placement-active' : ''}`}
        onClick={onOpen}
        aria-label="فتح خريطة العالم"
        title="فتح خريطة العالم"
      >
        <MapSurface
          snapshot={snapshot}
          roads={roads}
          bridges={bridges}
          piers={piers}
          harbor={harbor}
          worldSize={worldSize}
          waterLevel={waterLevel}
          terrainHeight={terrainHeight}
          detail="mini"
        />
        <span className="world-map-caption">الخريطة</span>
      </button>

      {expanded && (
        <div
          className="world-map-overlay"
          role="presentation"
          onClick={onClose}
        >
          <section
            className="world-map-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="world-map-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="world-map-dialog__header">
              <div>
                <span className="world-map-dialog__eyebrow">استكشف العالم</span>
                <h2 id="world-map-title">خريطة العالم</h2>
              </div>
              <button type="button" onClick={onClose} aria-label="إغلاق الخريطة">
                <X size={20} />
              </button>
            </header>
            <MapSurface
              snapshot={snapshot}
              roads={roads}
              bridges={bridges}
              piers={piers}
              harbor={harbor}
              worldSize={worldSize}
              waterLevel={waterLevel}
              terrainHeight={terrainHeight}
              detail="large"
            />
            <footer className="world-map-legend" aria-label="مفتاح الخريطة">
              <span><i className="world-map-legend__player" /> موقعك واتجاهك</span>
              <span><i className="world-map-legend__home">⌂</i> المنزل</span>
              <span><i className="world-map-legend__water">●</i> الماء</span>
              <span><i className="world-map-legend__food">●</i> الطعام</span>
              <span><i className="world-map-legend__mate">●</i> الشريك</span>
              <span><i className="world-map-legend__road" /> طريق</span>
              <span><i className="world-map-legend__bridge" /> جسر</span>
              <span><i className="world-map-legend__harbor">⚓</i> ميناء</span>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}
