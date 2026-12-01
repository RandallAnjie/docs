import { MapPinned, Minus, Plus } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';

export interface MapPoint {
  id: string;
  title: string;
  subtitle: string;
  latitude: number;
  longitude: number;
}

const TILE = 256;
const MAX_ZOOM = 17;

/** Web Mercator: world pixel position of a coordinate at a zoom level. */
export function project(
  latitude: number,
  longitude: number,
  zoom: number,
): { x: number; y: number } {
  const size = TILE * 2 ** zoom;
  const clamped = Math.max(-85.0511, Math.min(85.0511, latitude));
  const sin = Math.sin((clamped * Math.PI) / 180);
  return {
    x: ((longitude + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  };
}

/** Highest zoom at which every point fits inside the box (with padding). */
export function fitZoom(points: readonly MapPoint[], width: number, height: number): number {
  if (points.length <= 1) return 13;
  for (let zoom = MAX_ZOOM; zoom > 1; zoom -= 1) {
    const projected = points.map((point) => project(point.latitude, point.longitude, zoom));
    const xs = projected.map((p) => p.x);
    const ys = projected.map((p) => p.y);
    if (
      Math.max(...xs) - Math.min(...xs) <= width - 80 &&
      Math.max(...ys) - Math.min(...ys) <= height - 80
    ) {
      return zoom;
    }
  }
  return 1;
}

/**
 * The map view's canvas: OpenStreetMap tiles fitted to the records'
 * places, a pin per record (click opens it), drag to pan, +/- to zoom.
 */
export function DatabaseMap({
  points,
  onOpen,
}: {
  points: readonly MapPoint[];
  onOpen: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 460 });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const baseZoom = useMemo(() => fitZoom(points, size.width, size.height), [points, size]);
  const [zoomDelta, setZoomDelta] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const zoom = Math.max(1, Math.min(MAX_ZOOM, baseZoom + zoomDelta));
  const projected = points.map((point) => ({
    ...point,
    ...project(point.latitude, point.longitude, zoom),
  }));
  const xs = projected.map((p) => p.x);
  const ys = projected.map((p) => p.y);
  const center = {
    x: (Math.min(...xs) + Math.max(...xs)) / 2 - pan.x,
    y: (Math.min(...ys) + Math.max(...ys)) / 2 - pan.y,
  };
  const left = center.x - size.width / 2;
  const top = center.y - size.height / 2;
  const tiles: { key: string; x: number; y: number; url: string }[] = [];
  const count = 2 ** zoom;
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + size.width) / TILE); tx += 1) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + size.height) / TILE); ty += 1) {
      if (ty < 0 || ty >= count) continue;
      const wrapped = ((tx % count) + count) % count;
      tiles.push({
        key: `${zoom}/${tx}/${ty}`,
        x: tx * TILE - left,
        y: ty * TILE - top,
        url: `https://tile.openstreetmap.org/${zoom}/${wrapped}/${ty}.png`,
      });
    }
  }
  const drag = useRef<{ x: number; y: number; pan: { x: number; y: number } } | null>(null);
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as Element).closest('button, a')) return;
    drag.current = { x: event.clientX, y: event.clientY, pan };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;
    setPan({ x: start.pan.x + event.clientX - start.x, y: start.pan.y + event.clientY - start.y });
  };
  const zoomBy = (delta: number) => {
    setPan((current) => ({ x: current.x * 2 ** delta, y: current.y * 2 ** delta }));
    setZoomDelta((current) => current + delta);
  };
  return (
    <div
      ref={box}
      className="database-map-canvas is-live"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      {tiles.map((tile) => (
        <img
          key={tile.key}
          className="database-map-tile"
          src={tile.url}
          alt=""
          draggable={false}
          style={{ left: tile.x, top: tile.y }}
        />
      ))}
      {projected.map((point) => (
        <button
          key={point.id}
          type="button"
          className="database-map-pin"
          style={{ left: point.x - left, top: point.y - top }}
          title={point.subtitle ? `${point.title} · ${point.subtitle}` : point.title}
          onClick={() => onOpen(point.id)}
        >
          <MapPinned size={22} />
          <span>{point.title}</span>
        </button>
      ))}
      <div className="database-map-zoom">
        <button
          type="button"
          aria-label="放大"
          disabled={zoom >= MAX_ZOOM}
          onClick={() => zoomBy(1)}
        >
          <Plus size={14} />
        </button>
        <button type="button" aria-label="缩小" disabled={zoom <= 1} onClick={() => zoomBy(-1)}>
          <Minus size={14} />
        </button>
      </div>
      <a
        className="database-map-attribution"
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
      >
        © OpenStreetMap 贡献者
      </a>
    </div>
  );
}
