import { afterEach, describe, expect, it, vi } from 'vitest';
import { activeMap, activatePlayMap, resetMapRotation } from '../../src/config/play-map';
import {
  createExploredMap,
  isExplored,
  revealExploredArea,
  clearExploredMap,
  drawCampusOverview,
  overviewPoint,
  overviewTransform,
} from '../../src/modules/world/campus-overview';

afterEach(() => resetMapRotation());
describe('map rendering and picking share their projection', () => {
  for (const id of ['campus', 'east-campus'] as const) {
    for (const size of [
      { width: 600, height: 460 },
      { width: 360, height: 700 },
    ]) {
      it(`round-trips full ${id} coordinates on ${size.width}×${size.height}`, () => {
        const map = activatePlayMap(id),
          p = map.spawn;
        const t = overviewTransform(size, p);
        const picked = overviewPoint(
          size,
          { x: t.offsetX + p.x * t.scale, y: t.offsetY + p.y * t.scale },
          p,
        );
        expect(picked!.x).toBeCloseTo(p.x);
        expect(picked!.y).toBeCloseTo(p.y);
      });
    }
  }
  it('uses the radar crop and its clamped centre near campus edges', () => {
    const size = { width: 180, height: 180 },
      p = { x: 100, y: 3300 };
    const t = overviewTransform(size, p, { followPlayer: true });
    const point = overviewPoint(
      size,
      { x: t.offsetX + p.x * t.scale, y: t.offsetY + p.y * t.scale },
      p,
      { followPlayer: true },
    );
    expect(point!.x).toBeCloseTo(p.x);
    expect(point!.y).toBeCloseTo(p.y);
  });
  it('uses the same revealed cells as the visible fog, including raid reset', () => {
    const explored = createExploredMap(),
      p = activeMap().spawn;
    expect(isExplored(explored, p.x, p.y)).toBe(false);
    revealExploredArea(explored, p);
    expect(isExplored(explored, p.x, p.y)).toBe(true);
    expect(isExplored(explored, p.x + 150, p.y)).toBe(false);
    expect(isExplored(explored, -1, p.y)).toBe(false);
    clearExploredMap(explored);
    expect(isExplored(explored, p.x, p.y)).toBe(false);
  });
  it('ignores letterbox clicks outside the campus image', () => {
    expect(
      overviewPoint({ width: 900, height: 200 }, { x: 0, y: 100 }, activeMap().spawn),
    ).toBeNull();
  });
  it('draws the route over fog and keeps diagonal offscreen arrows inside the circular radar', () => {
    const ctx = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      drawImage: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      arc: vi.fn(),
      fillText: vi.fn(),
    };
    const canvas = {
      width: 180,
      height: 180,
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement;
    const p = activeMap().spawn;
    drawCampusOverview(canvas, p, {} as CanvasImageSource, createExploredMap(), {
      followPlayer: true,
      storyMarkers: [],
      navigation: {
        target: { x: 3000, y: 500 },
        points: [p, { x: 3000, y: 500 }],
        status: 'guiding',
        adjusted: false,
        distance: 3000,
      },
    });
    expect(ctx.setLineDash).toHaveBeenCalledWith([7, 5]);
    const [x, y] = ctx.translate.mock.calls[0]! as unknown as [number, number];
    expect(Math.hypot(x - 90, y - 90)).toBeCloseTo(74);
    expect(ctx.rotate).toHaveBeenCalled();
    expect(ctx.fillRect.mock.invocationCallOrder.at(-1)!).toBeLessThan(
      ctx.setLineDash.mock.invocationCallOrder[0]!,
    );
  });
});
