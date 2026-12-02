import { describe, expect, it } from 'vitest';
import { MapNavigation, type MapRoute } from '../../src/modules/world/map-navigation';
import { activeMap, EAST_CAMPUS_MAP } from '../../src/config/play-map';
import type { Point } from '../../src/shared/types/game';

const start = { x: 80, y: 180 },
  target = { x: 420, y: 180 };
const base = { width: 512, height: 448, playerRadius: 8, obstacles: [] };
function assertClear(nav: MapNavigation, route: MapRoute) {
  expect(route.status).toBe('guiding');
  for (let i = 1; i < route.points.length; i++)
    expect(nav.clearSegment(route.points[i - 1]!, route.points[i]!)).toBe(true);
}
describe('local map navigation', () => {
  it('routes directly across clear ground and keeps exact endpoints', () => {
    const nav = new MapNavigation(base),
      route = nav.setTarget(start, target);
    expect(route.points).toEqual([start, target]);
    expect(route.distance).toBe(340);
    expect(route.adjusted).toBe(false);
  });
  it('routes around a building with player clearance at every smoothed bend', () => {
    const nav = new MapNavigation({
      ...base,
      obstacles: [{ x: 220, y: 90, width: 80, height: 200 }],
    });
    const route = nav.setTarget(start, target);
    assertClear(nav, route);
    expect(route.points.length).toBeGreaterThan(2);
    expect(route.distance).toBeGreaterThan(340);
  });
  it('does not tunnel through a thin fence between grid centres', () => {
    const nav = new MapNavigation({
      ...base,
      obstacles: [{ x: 240, y: 35, width: 1, height: 378 }],
    });
    expect(nav.setTarget(start, target).status).toBe('unreachable');
    expect(nav.snapshot().points).toEqual([]);
  });
  it('adjusts a building pin to nearby walkable ground', () => {
    const nav = new MapNavigation({
      ...base,
      obstacles: [{ x: 220, y: 90, width: 80, height: 200 }],
    });
    const route = nav.setTarget(start, { x: 260, y: 180 });
    expect(route.adjusted).toBe(true);
    expect(nav.clearSegment(route.target!, route.target!)).toBe(true);
    assertClear(nav, route);
  });
  it('reports a separated destination without drawing a misleading line', () => {
    const nav = new MapNavigation({
      ...base,
      obstacles: [{ x: 210, y: 35, width: 90, height: 378 }],
    });
    const route = nav.setTarget(start, target);
    expect(route.target).toEqual(target);
    expect(route.status).toBe('unreachable');
    expect(route.points).toEqual([]);
  });
  it('replans after moving away, marks arrival, and resumes if the player leaves', () => {
    const nav = new MapNavigation(base);
    nav.setTarget(start, target);
    const moved = { x: 140, y: 280 };
    expect(nav.update(moved, 1000).points[0]).toEqual(moved);
    expect(nav.update(target, 1100).status).toBe('arrived');
    expect(nav.update(start, 1800).status).toBe('guiding');
  });
  it('does not mistake a target behind a wall for arrival', () => {
    const nav = new MapNavigation({
      ...base,
      obstacles: [{ x: 220, y: 80, width: 1, height: 220 }],
    });
    nav.setTarget({ x: 210, y: 180 }, { x: 231, y: 180 });
    expect(nav.update({ x: 210, y: 180 }, 1000).status).toBe('guiding');
  });
  it('throttles replanning, replaces a pin and clears all per-raid state', () => {
    const nav = new MapNavigation(base);
    nav.setTarget(start, target);
    nav.update({ x: 120, y: 180 }, 1000);
    const previous = nav.snapshot();
    expect(nav.update({ x: 180, y: 180 }, 1100)).toBe(previous);
    nav.setTarget(start, { x: 100, y: 100 });
    expect(nav.snapshot().target).toEqual({ x: 100, y: 100 });
    nav.clear();
    expect(nav.update(start, 3000)).toMatchObject({ target: null, points: [], status: 'idle' });
  });
  it('rejects nonfinite coordinates and handles a map without walkable ground', () => {
    const nav = new MapNavigation(base);
    expect(nav.setTarget(start, { x: NaN, y: 50 }).status).toBe('idle');
    const blocked = new MapNavigation({
      ...base,
      obstacles: [{ x: 0, y: 0, width: 512, height: 448 }],
    });
    expect(blocked.setTarget(start, target).status).toBe('unreachable');
  });
  it('refuses a fog-covered requested pin and preserves the existing target', () => {
    const nav = new MapNavigation(base);
    const previous = nav.setTarget(start, { x: 100, y: 100 });
    expect(nav.setTarget(start, target, (p) => p.x < 200)).toBe(previous);
    expect(nav.snapshot().target).toEqual({ x: 100, y: 100 });
  });
  it('refuses an adjusted building pin if its nearby clear ground is still fogged', () => {
    const nav = new MapNavigation({
      ...base,
      obstacles: [{ x: 220, y: 90, width: 80, height: 200 }],
    });
    const previous = nav.setTarget(start, { x: 100, y: 100 });
    const requested = { x: 260, y: 180 };
    expect(nav.setTarget(start, requested, (p) => p.x === requested.x && p.y === requested.y)).toBe(
      previous,
    );
    expect(nav.snapshot().target).toEqual({ x: 100, y: 100 });
  });
  it('accepts a pin after its requested and adjusted positions have both been explored', () => {
    const nav = new MapNavigation(base);
    expect(nav.setTarget(start, target, () => false).target).toBeNull();
    expect(nav.setTarget(start, target, () => true).target).toEqual(target);
  });
  for (const map of [activeMap(), EAST_CAMPUS_MAP]) {
    it(`routes from the actual ${map.id} spawn to accessible campus landmarks`, () => {
      const nav = new MapNavigation(map);
      const goals: Point[] =
        map.id === 'campus'
          ? [map.stone!, map.questChest!, map.chapterTwoPoints!.siyuanKey]
          : [{ x: 2100, y: 3000 }, ...map.gates.filter((g) => g.role === 'extraction')];
      for (const goal of goals) assertClear(nav, nav.setTarget(map.spawn, goal));
    });
  }
});
