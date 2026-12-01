import { describe, expect, it } from 'vitest';

import { fitZoom, project } from './DatabaseMap';

describe('map projection', () => {
  it('projects like Web Mercator', () => {
    expect(project(0, 0, 0)).toEqual({ x: 128, y: 128 });
    const beijing = project(39.9087, 116.3975, 4);
    expect(Math.round(beijing.x)).toBe(3372);
    expect(Math.round(beijing.y)).toBe(1552);
  });

  it('fits points into the box', () => {
    const points = [
      { id: 'a', title: 'a', subtitle: '', latitude: 39.9, longitude: 116.4 },
      { id: 'b', title: 'b', subtitle: '', latitude: 22.5, longitude: 114.1 },
    ];
    const zoom = fitZoom(points, 1000, 460);
    const [p, q] = points.map((point) => project(point.latitude, point.longitude, zoom));
    expect(Math.abs(p!.y - q!.y)).toBeLessThanOrEqual(380);
    const [r, t] = points.map((point) => project(point.latitude, point.longitude, zoom + 1));
    expect(Math.abs(r!.y - t!.y)).toBeGreaterThan(380);
    expect(fitZoom(points.slice(0, 1), 1000, 460)).toBe(13);
  });
});
