import { readFileSync } from 'node:fs';
import { Box3, Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it, vi, afterEach } from 'vitest';
import layout from '../../assets-source/campus-3d/east-campus/layout.json';
import { EAST_MAP } from '../../src/campus-3d/map';
import { TrialSession, unobstructed } from '../../src/campus-3d/session';
import { contains } from '../../src/modules/world/movement';
import type { Point, Rect } from '../../src/shared/types/game';

function diningBuilding() {
  const building = layout.buildings.find((b) => b.id === 'Dining')!;
  if (!building.modelTransform || !building.front?.normal)
    throw new Error('Dining transform missing');
  const blocks = building.blocks.map((b) => {
    if (!('footprint' in b)) throw new Error('Dining polygon missing');
    return b;
  });
  return {
    ...building,
    blocks,
    modelTransform: building.modelTransform,
    front: { ...building.front, normal: building.front.normal },
  };
}

function rectPolygon(r: Rect, pad = 0): Point[] {
  return [
    { x: r.x - pad, y: r.y - pad },
    { x: r.x + r.width + pad, y: r.y - pad },
    { x: r.x + r.width + pad, y: r.y + r.height + pad },
    { x: r.x - pad, y: r.y + r.height + pad },
  ];
}

function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (a: Point, b: Point, c: Point) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const chain = (input: readonly Point[]) => {
    const result: Point[] = [];
    for (const p of input) {
      while (
        result.length >= 2 &&
        cross(result[result.length - 2]!, result[result.length - 1]!, p) <= 0
      )
        result.pop();
      result.push(p);
    }
    result.pop();
    return result;
  };
  return [...chain(sorted), ...chain([...sorted].reverse())];
}

function separated(a: readonly Point[], b: readonly Point[]): boolean {
  return [a, b].some((poly) =>
    poly.some((p, i) => {
      const q = poly[(i + 1) % poly.length]!,
        nx = q.y - p.y,
        ny = p.x - q.x;
      const pa = a.map((v) => v.x * nx + v.y * ny),
        pb = b.map((v) => v.x * nx + v.y * ny);
      return Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa);
    }),
  );
}

function paddedHull(poly: readonly Point[], distance: number): Point[] {
  const normal = (a: Point, b: Point) => {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: (b.y - a.y) / d, y: (a.x - b.x) / d };
  };
  return poly.map((p, i) => {
    const a = normal(poly[(i + poly.length - 1) % poly.length]!, p),
      b = normal(p, poly[(i + 1) % poly.length]!);
    const scale = distance / (1 + a.x * b.x + a.y * b.y);
    return { x: p.x + (a.x + b.x) * scale, y: p.y + (a.y + b.y) * scale };
  });
}

/** Use actual collision + movement radius, not a second handwritten road graph. */
function pathTo(from: Point, to: Point) {
  const step = 16;
  const cols = Math.ceil(layout.width / step);
  const rows = Math.ceil(layout.height / step);
  const clear = (p: Point) =>
    p.x >= EAST_MAP.bounds.x + 8 &&
    p.y >= EAST_MAP.bounds.y + 8 &&
    p.x <= EAST_MAP.bounds.x + EAST_MAP.bounds.width - 8 &&
    p.y <= EAST_MAP.bounds.y + EAST_MAP.bounds.height - 8 &&
    !EAST_MAP.obstacles.some(
      (r) => p.x + 8 > r.x && p.x - 8 < r.x + r.width && p.y + 8 > r.y && p.y - 8 < r.y + r.height,
    );
  const point = (i: number) => ({ x: (i % cols) * step, y: Math.floor(i / cols) * step });
  const nearest = (p: Point) => {
    let result = -1,
      best = Infinity;
    for (let i = 0; i < cols * rows; i++) {
      const q = point(i),
        distance = Math.hypot(q.x - p.x, q.y - p.y);
      if (distance < best && clear(q) && unobstructed(p, q, EAST_MAP.obstacles)) {
        best = distance;
        result = i;
      }
    }
    return result;
  };
  const start = nearest(from),
    goal = nearest(to);
  if (start < 0 || goal < 0) throw new Error('Endpoint has no walkable connection');
  const previous = new Int32Array(cols * rows).fill(-1);
  const queue = [start];
  previous[start] = start;
  for (let head = 0; head < queue.length && previous[goal] === -1; head++) {
    const i = queue[head]!,
      col = i % cols,
      row = Math.floor(i / cols);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const x = col + dx!,
        y = row + dy!,
        next = y * cols + x;
      if (x < 0 || y < 0 || x >= cols || y >= rows || previous[next] !== -1) continue;
      const q = point(next);
      if (!clear(q) || !unobstructed(point(i), q, EAST_MAP.obstacles)) continue;
      previous[next] = i;
      queue.push(next);
    }
  }
  if (previous[goal] === -1) throw new Error(`Unreachable ${JSON.stringify(to)}`);
  const route: Point[] = [to];
  let i = goal;
  while (i !== start) {
    route.push(point(i));
    i = previous[i]!;
  }
  route.push(point(start));
  return route.reverse();
}

afterEach(() => vi.unstubAllGlobals());

// Full-campus collision searches exceed Vitest's default five-second timeout.
vi.setConfig({ testTimeout: 30_000 });

describe('East Campus second 3D map', () => {
  it('covers every reference district with separate named buildings and a full sports field', () => {
    const names = layout.buildings.map((b) => b.title);
    for (const name of [
      '东区学生餐厅',
      '东区体育馆',
      '东区体育馆配套用房',
      '东校区图书馆',
      '东校区第一教学楼',
      '东校区第二教学楼',
      '东校区北楼',
      '东校区中楼',
      '东校区南楼',
      '科教大厦',
      '东校区9号塔楼',
      '东校区5号塔楼',
      '1号宿舍楼',
      '6号宿舍楼',
    ])
      expect(names).toContain(name);
    expect(layout.courts).toHaveLength(6);
    expect(layout.track.lanes).toBe(6);
    expect(layout.buildings.length).toBeGreaterThanOrEqual(30);
    const portal = layout.buildings.find((b) => b.id === 'Science')!;
    expect(portal.blocks.some((b) => 'collision' in b && b.collision === false)).toBe(true);
  });

  it('encloses the basketball courts while allowing entry and exit through the open west gate', async () => {
    const fence = layout.courtFence;
    const gate = fence.entrance;
    const outside = { x: gate.x - 12 * 6, y: gate.y };
    const inside = { x: gate.x + 10 * 6, y: gate.y };
    expect(gate.open).toBe(true);
    expect(gate.width).toBeGreaterThan(EAST_MAP.playerRadius * 4);
    for (const r of fence.collisionRects) expect(EAST_MAP.obstacles).toContainEqual(r);
    // Wall sections block crossing on every side, while the centre gate is open.
    for (const [a, b] of [
      [
        { x: gate.x - 30, y: gate.y - 70 },
        { x: gate.x + 30, y: gate.y - 70 },
      ],
      [
        { x: fence.x + fence.width - 30, y: gate.y },
        { x: fence.x + fence.width + 30, y: gate.y },
      ],
      [
        { x: fence.x + 200, y: fence.y - 30 },
        { x: fence.x + 200, y: fence.y + 30 },
      ],
      [
        { x: fence.x + 200, y: fence.y + fence.height - 30 },
        { x: fence.x + 200, y: fence.y + fence.height + 30 },
      ],
    ])
      expect(unobstructed(a!, b!, EAST_MAP.obstacles)).toBe(false);
    expect(unobstructed(outside, inside, EAST_MAP.obstacles)).toBe(true);
    expect(pathTo(EAST_MAP.spawn, outside).length).toBeGreaterThan(1);
    for (const court of layout.courts) {
      expect(
        pathTo(inside, { x: court.x + court.width / 2, y: court.y + court.height / 2 }).length,
      ).toBeGreaterThan(1);
    }
    // Exercise the real radius-aware movement through the gap in both directions.
    let now = 0;
    const storage = { getItem: () => null, setItem: () => {} };
    const session = new TrialSession(
      storage,
      () => now,
      () => 'fence-entry',
      undefined,
      { ...EAST_MAP, spawn: outside },
      false,
    );
    expect((await session.start()).ok).toBe(true);
    for (const target of [inside, outside]) {
      for (let step = 0; step < 200; step++) {
        const here = session.frame().position;
        if (Math.hypot(target.x - here.x, target.y - here.y) < 3) break;
        now += 20;
        session.update(20, {
          move: { x: target.x - here.x, y: target.y - here.y },
          interact: false,
        });
      }
      expect(
        Math.hypot(target.x - session.frame().position.x, target.y - session.frame().position.y),
      ).toBeLessThan(3);
    }
    session.dispose();
  }, 30000);

  it('models Teaching 2 as two tall end pavilions and a low gallery without blocking surrounding lanes', () => {
    const building = layout.buildings.find((b) => b.id === 'Teaching2')!;
    const [west, gallery, east] = building.blocks;
    expect(building.blocks).toHaveLength(3);
    expect(west!.elevation).toBeGreaterThan(gallery!.elevation * 2);
    expect(east!.elevation).toBe(west!.elevation);
    expect(west!.x + west!.width).toBe(gallery!.x);
    expect(gallery!.x + gallery!.width).toBe(east!.x);
    expect(gallery!.height).toBeLessThan(west!.height);
    for (const block of building.blocks) {
      expect(EAST_MAP.obstacles).toContainEqual({
        x: block.x,
        y: block.y,
        width: block.width,
        height: block.height,
      });
    }
    for (const y of [507, 547]) {
      expect(
        unobstructed({ x: 180 * 6, y: y * 6 }, { x: 410 * 6, y: y * 6 }, EAST_MAP.obstacles),
      ).toBe(true);
    }
  });

  it('keeps the Youth Building separate from Dorm 3 with an open lane between them', () => {
    const youth = layout.buildings.find((b) => b.id === 'Youth')!;
    const dorm = layout.buildings.find((b) => b.id === 'Dorm3')!;
    const youthEast = Math.max(...youth.blocks.map((b) => b.x + b.width));
    const dormWest = Math.min(...dorm.blocks.map((b) => b.x));
    expect(dormWest - youthEast).toBeGreaterThanOrEqual(14 * 6);
    for (const a of youth.blocks) {
      for (const b of dorm.blocks) {
        expect(
          a.x < b.x + b.width &&
            a.x + a.width > b.x &&
            a.y < b.y + b.height &&
            a.y + a.height > b.y,
        ).toBe(false);
      }
    }
    // Traverse the gap with the actual collision shapes and player radius.
    const laneX = (youthEast + dormWest) / 2;
    const lane = [
      { x: laneX, y: 380 * 6 },
      { x: laneX, y: 434 * 6 },
    ];
    expect(unobstructed(lane[0]!, lane[1]!, EAST_MAP.obstacles)).toBe(true);
    expect(pathTo(lane[0]!, lane[1]!).length).toBeGreaterThan(1);
  });

  it('keeps Dining freestanding with a walkable lane on every side', () => {
    const dining = diningBuilding();
    expect(dining.outline).toHaveLength(8);
    expect(dining.blocks.map((b) => ('role' in b ? b.role : ''))).toEqual(
      expect.arrayContaining([
        'octagonal-hall',
        'stair-tower',
        'west-wing',
        'entrance-podium',
        'outside-stair',
      ]),
    );
    const polygons = dining.blocks.map((b) => b.footprint);
    for (const other of layout.buildings.filter((b) => b.id !== 'Dining')) {
      for (const a of polygons)
        for (const block of other.blocks) {
          expect(separated(a, rectPolygon(block)), 'Dining touches ' + other.id).toBe(true);
        }
    }
    // Follow the angled outline rather than a rectangle that crosses the west service range.
    const corners = paddedHull(convexHull(polygons.flat()), 24);
    for (let i = 0; i < corners.length; i++) {
      const from = corners[i]!,
        to = corners[(i + 1) % corners.length]!;
      expect(unobstructed(from, to, EAST_MAP.obstacles)).toBe(true);
      expect(pathTo(from, to).length).toBeGreaterThan(1);
    }
    expect(pathTo(EAST_MAP.spawn, corners[2]!).length).toBeGreaterThan(1);
  });

  it('faces Dining southeast at 45 degrees with a clear diagonal approach and accurate corner collision', () => {
    const dining = diningBuilding();
    expect(dining.modelTransform.rotationDegrees).toBe(45);
    expect(dining.front!.direction).toBe('southeast');
    const n = dining.front!.normal;
    expect(n.x).toBeCloseTo(Math.SQRT1_2, 5);
    expect(n.y).toBeCloseTo(Math.SQRT1_2, 5);
    const approach = { x: dining.front!.x + n.x * 210, y: dining.front!.y + n.y * 210 };
    const entry = { x: dining.front!.x + n.x * 12, y: dining.front!.y + n.y * 12 };
    expect(unobstructed(approach, entry, EAST_MAP.obstacles)).toBe(true);
    expect(pathTo(EAST_MAP.spawn, approach).length).toBeGreaterThan(1);
    // This empty northeast corner is inside the new bounding box, but outside the building.
    const outside = { x: 151 * 6, y: 120 * 6 },
      outsideEnd = { x: 155 * 6, y: 135 * 6 };
    expect(contains(dining, outside)).toBe(true);
    expect(unobstructed(outside, outsideEnd, EAST_MAP.obstacles)).toBe(true);
    const inside = { x: 100 * 6, y: 166 * 6 };
    expect(EAST_MAP.obstacles.some((r) => contains(r, inside))).toBe(true);
    expect(unobstructed(approach, inside, EAST_MAP.obstacles)).toBe(false);
    for (const b of dining.blocks) {
      const centre = {
        x: b.footprint.reduce((v, p) => v + p.x, 0) / b.footprint.length,
        y: b.footprint.reduce((v, p) => v + p.y, 0) / b.footprint.length,
      };
      expect(EAST_MAP.obstacles.some((r) => contains(r, centre))).toBe(true);
    }
  });

  it('places Gym south of Dining and north of Dorm5 with service ranges west of the courtyard', () => {
    const dining = diningBuilding();
    const gym = layout.buildings.find((b) => b.id === 'Gym')!;
    const service = layout.buildings.find((b) => b.id === 'GymService')!;
    const dorm = layout.buildings.find((b) => b.id === 'Dorm5')!;
    expect(layout.buildings).toHaveLength(34);
    expect(gym.y - (dining.y + dining.height)).toBeGreaterThan(10 * 6);
    expect(gym.x).toBe(64 * 6);
    const dx = gym.x + gym.width / 2 - dining.front!.x,
      dy = gym.y + gym.height / 2 - dining.front!.y;
    expect(Math.abs(dx * dining.front!.normal.y - dy * dining.front!.normal.x)).toBeGreaterThan(
      40 * 6,
    );
    expect(dorm.y - (gym.y + gym.height)).toBeGreaterThanOrEqual(20 * 6);
    const west = service.blocks.find((b) => 'role' in b && b.role === 'west-range')!;
    expect(west.x + west.width).toBeLessThan(gym.x);
    expect(west.x + west.width).toBeLessThan(dining.x);
    expect(service.blocks.map((b) => ('role' in b ? b.role : ''))).toEqual([
      'north-range',
      'pitched-link',
      'west-range',
    ]);
    for (const building of [gym, service]) {
      expect(layout.landmarks.some((b) => b.id === building.id)).toBe(true);
      for (const { x, y, width, height } of building.blocks) {
        expect(EAST_MAP.obstacles).toContainEqual({ x, y, width, height });
      }
    }
    // Walk around the hall and into the courtyard between the low ranges and Dining.
    const corners = [
      [58, 232],
      [152, 232],
      [152, 271],
      [58, 271],
    ].map(([x, y]) => ({ x: x! * 6, y: y! * 6 }));
    for (let i = 0; i < corners.length; i++) {
      expect(
        unobstructed(corners[i]!, corners[(i + 1) % corners.length]!, EAST_MAP.obstacles),
      ).toBe(true);
    }
    const courtyard = { x: 45 * 6, y: 213 * 6 },
      exit = { x: 45 * 6, y: 270 * 6 };
    expect(unobstructed(courtyard, exit, EAST_MAP.obstacles)).toBe(true);
    for (const target of [courtyard, corners[0]!, corners[2]!]) {
      expect(pathTo(EAST_MAP.spawn, target).length).toBeGreaterThan(1);
    }
  });

  it('connects all eight chests, the sports field and the north towers to the south gate', () => {
    for (const target of [
      ...EAST_MAP.chests,
      { x: 280 * 6, y: 260 * 6 },
      { x: 495 * 6, y: 60 * 6 },
    ]) {
      expect(pathTo(EAST_MAP.spawn, target).length).toBeGreaterThan(1);
    }
  });

  it('faces the Science Building entrance toward the east road with a clear turning route', () => {
    const science = layout.buildings.find((b) => b.id === 'Science')!;
    expect(science.front!.direction).toBe('east');
    expect(science.front!.x).toBe(175 * 6);
    const approach = { x: 185 * 6, y: science.front!.y };
    const inside = { x: 147 * 6, y: science.front!.y };
    const northExit = { x: inside.x, y: 620 * 6 };
    for (const [from, to] of [
      [approach, inside],
      [inside, northExit],
    ]) {
      expect(unobstructed(from!, to!, EAST_MAP.obstacles)).toBe(true);
      expect(pathTo(from!, to!).length).toBeGreaterThan(1);
    }
    expect(pathTo(EAST_MAP.spawn, approach).length).toBeGreaterThan(1);
  });

  it('frames the east Science Building portal with two piers and three overhead bridges', () => {
    const science = layout.buildings.find((b) => b.id === 'Science')!;
    const north = science.blocks.find((b) => 'role' in b && b.role === 'north-pier')!;
    const south = science.blocks.find((b) => 'role' in b && b.role === 'south-pier')!;
    const crown = science.blocks.find((b) => 'role' in b && b.role === 'crown')!;
    expect(south.y - north.y - north.height).toBe(28 * 6);
    expect(crown.height).toBe(28 * 6);
    expect(crown.x + crown.width).toBe(science.front!.x);
    expect(science.bridges).toHaveLength(3);
    for (const bridge of science.bridges!) {
      expect(bridge.x + bridge.width).toBe(science.front!.x);
      expect(bridge.y).toBe(north.y + north.height);
      expect(bridge.y + bridge.height).toBe(south.y);
      expect(bridge.collision).toBe(false);
      expect(bridge.bottom).toBeGreaterThan(4);
      expect(bridge.elevation).toBeLessThan(15.8);
    }
  });

  it('keeps the relocated south gate driveway clear and its walls solid', () => {
    const gate = layout.southGate;
    expect(gate.x).toBeGreaterThan(265 * 6);
    expect(gate.x).toBeLessThan(450 * 6);
    expect(gate.y).toBeGreaterThan(730 * 6);
    expect(contains(EAST_MAP.extraction, EAST_MAP.spawn)).toBe(false);
    expect(contains(EAST_MAP.extraction, { x: 350 * 6, y: 815 * 6 })).toBe(true);
    expect(EAST_MAP.extraction.y).toBeGreaterThan(gate.y);
    expect(contains(EAST_MAP.extraction, { x: 495 * 6, y: 690 * 6 })).toBe(false);
    // Cross the entire approach in both walking lanes, including the south boundary opening.
    for (const x of [340 * 6, 360 * 6]) {
      expect(unobstructed({ x, y: 664 * 6 }, { x, y: 840 * 6 }, EAST_MAP.obstacles)).toBe(true);
    }
    for (const solid of gate.solids) {
      expect(EAST_MAP.obstacles).toContainEqual({
        x: solid.x,
        y: solid.y,
        width: solid.width,
        height: solid.height,
      });
      expect(
        unobstructed(
          { x: solid.x - 24, y: solid.y + solid.height / 2 },
          { x: solid.x + solid.width + 24, y: solid.y + solid.height / 2 },
          EAST_MAP.obstacles,
        ),
      ).toBe(false);
    }
  });

  it('models Continuing as two floors with a south-facing central glass vestibule and walkable apron', () => {
    const building = layout.buildings.find((b) => b.id === 'Continuing')!;
    expect(building.floors).toBe(2);
    expect(building.front!.direction).toBe('south');
    expect(building.blocks.map((b) => ('role' in b ? b.role : ''))).toEqual([
      'main',
      'glass-vestibule',
    ]);
    const main = building.blocks[0]!,
      entry = building.blocks[1]!;
    expect(main.floors).toBe(2);
    expect(entry.x + entry.width / 2).toBe(main.x + main.width / 2);
    expect(entry.y).toBe(main.y + main.height);
    expect(building.front!.y).toBe(entry.y + entry.height);
    for (const { x, y, width, height } of building.blocks) {
      expect(EAST_MAP.obstacles).toContainEqual({ x, y, width, height });
    }
    const apron = { x: building.front!.x, y: 670 * 6 },
      door = { x: building.front!.x, y: building.front!.y + 12 };
    expect(unobstructed(apron, door, EAST_MAP.obstacles)).toBe(true);
    expect(
      unobstructed(
        apron,
        { x: entry.x + entry.width / 2, y: entry.y + entry.height / 2 },
        EAST_MAP.obstacles,
      ),
    ).toBe(false);
    const corners = [
      [250, 619],
      [464, 619],
      [464, 670],
      [250, 670],
    ].map(([x, y]) => ({ x: x! * 6, y: y! * 6 }));
    for (let i = 0; i < corners.length; i++) {
      expect(
        unobstructed(corners[i]!, corners[(i + 1) % corners.length]!, EAST_MAP.obstacles),
      ).toBe(true);
    }
    expect(pathTo(EAST_MAP.spawn, apron).length).toBeGreaterThan(1);
  });

  it('adds usable ground outside the gate and separates it from the existing buildings', () => {
    const gate = layout.southGate;
    const southernBuilding = layout.buildings.find((b) => b.id === 'Continuing')!;
    const nearestGateWall = Math.min(...gate.solids.map((s) => s.y));
    expect(nearestGateWall - southernBuilding.y - southernBuilding.height).toBeGreaterThan(60 * 6);
    expect(EAST_MAP.height - gate.y).toBeGreaterThan(90 * 6);
    const forecourt = { x: gate.x, y: 835 * 6 };
    expect(forecourt.y).toBeLessThan(EAST_MAP.bounds.y + EAST_MAP.bounds.height);
    expect(pathTo(EAST_MAP.spawn, forecourt).length).toBeGreaterThan(1);
    expect(contains(EAST_MAP.extraction, { x: 350 * 6, y: 681 * 6 })).toBe(false);
    expect(
      unobstructed(
        { x: 350 * 6, y: layout.height - 35 },
        { x: 350 * 6, y: layout.height + 12 },
        EAST_MAP.obstacles,
      ),
    ).toBe(false);
  });

  it('isolates the East Campus entry, save namespace and lock from the first map', async () => {
    vi.resetModules();
    vi.stubGlobal('location', { search: '?area=east&time=day' });
    const selected = await import('../../src/campus-3d/map');
    expect(selected.TRIAL_MAP.id).toBe('east-campus-reference');
    expect(selected.MODEL_URL).toContain('bjtu-east-campus');
    expect(selected.TRIAL_NAMESPACE).toBe('bjtu-campus-3d:east:v1:');
    expect(selected.TRIAL_LOCK).toBe('bjtu-campus-3d:east:save');
  });

  it('plays an actual four-chest search and returns through connected roads to extract', async () => {
    let now = 0,
      nextId = 0;
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
    };
    const session = new TrialSession(
      storage,
      () => now,
      () => `east-${++nextId}`,
      undefined,
      EAST_MAP,
      false,
    );
    const tick = (move: Point = { x: 0, y: 0 }, interact = false) => {
      now += 20;
      session.update(20, { move, interact });
    };
    const walk = (target: Point) => {
      const route = pathTo(session.frame().position, target);
      for (const p of route) {
        let steps = 0;
        while (
          Math.hypot(p.x - session.frame().position.x, p.y - session.frame().position.y) > 2.95
        ) {
          if (++steps > 200)
            throw new Error(`Movement stuck at ${JSON.stringify(session.frame().position)}`);
          const here = session.frame().position;
          tick({ x: p.x - here.x, y: p.y - here.y });
        }
      }
      tick();
    };
    expect((await session.start()).ok).toBe(true);
    for (const chest of EAST_MAP.chests.slice(0, 4)) {
      walk(chest);
      for (let i = 0; i < 110; i++) tick({ x: 0, y: 0 }, true);
      tick();
    }
    expect(session.controller.getView().value).toBeGreaterThanOrEqual(100);
    // The former eastern entrance must no longer start extraction, even at 100 value.
    walk({ x: 495 * 6, y: 690 * 6 });
    tick({ x: 0, y: 0 }, true);
    for (let i = 0; i < 260; i++) tick();
    expect(session.controller.getView().phase).toBe('active');
    // The former interior extraction zone must also stay inactive at full value.
    walk(EAST_MAP.spawn);
    tick({ x: 0, y: 0 }, true);
    for (let i = 0; i < 260; i++) tick();
    expect(session.controller.getView().phase).toBe('active');
    // Cross the gate to the exterior road marked by the user's red box.
    walk({ x: 350 * 6, y: 815 * 6 });
    expect(contains(EAST_MAP.extraction, session.frame().position)).toBe(true);
    tick({ x: 0, y: 0 }, true);
    for (let i = 0; i < 260; i++) tick();
    await Promise.resolve();
    await Promise.resolve();
    expect(session.controller.getView().phase).toBe('success');
    session.dispose();
  }, 30000);

  it('ships every named building in a self-contained GLB within the map budget', () => {
    const bytes = readFileSync(
      new URL('../../public/assets/models/bjtu-east-campus/east-campus.glb', import.meta.url),
    );
    expect(bytes.subarray(0, 4).toString()).toBe('glTF');
    const model = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
    const binaryOffset = 20 + bytes.readUInt32LE(12) + 8;
    const component = (accessorIndex: number, index: number, axis = 0): number => {
      const accessor = model.accessors[accessorIndex];
      const view = model.bufferViews[accessor.bufferView];
      const size = accessor.componentType === 5123 ? 2 : 4;
      const stride =
        view.byteStride ?? size * (accessor.type === 'VEC3' ? 3 : accessor.type === 'VEC2' ? 2 : 1);
      const offset =
        binaryOffset +
        (view.byteOffset ?? 0) +
        (accessor.byteOffset ?? 0) +
        index * stride +
        axis * size;
      return accessor.componentType === 5126
        ? bytes.readFloatLE(offset)
        : size === 2
          ? bytes.readUInt16LE(offset)
          : bytes.readUInt32LE(offset);
    };
    // Check the shipped geometry too: stale GLB data must not retain the overlapping wing.
    const axisBounds = (id: string, axis = 0, material?: string, projection = new Matrix4()) => {
      const bounds = new Box3();
      for (const node of model.nodes.filter((n: { name?: string }) =>
        n.name?.startsWith(`District_${id}_`),
      )) {
        // Unbatched labels retain local coordinates and their node transform.
        const matrix = node.matrix
          ? new Matrix4().fromArray(node.matrix)
          : new Matrix4().compose(
              new Vector3().fromArray(node.translation ?? [0, 0, 0]),
              new Quaternion().fromArray(node.rotation ?? [0, 0, 0, 1]),
              new Vector3().fromArray(node.scale ?? [1, 1, 1]),
            );
        for (const primitive of model.meshes[node.mesh].primitives) {
          if (material && model.materials[primitive.material].name !== material) continue;
          const accessor = model.accessors[primitive.attributes.POSITION];
          bounds.union(
            new Box3(
              new Vector3().fromArray(accessor.min),
              new Vector3().fromArray(accessor.max),
            ).applyMatrix4(projection.clone().multiply(matrix)),
          );
        }
      }
      return { min: bounds.min.getComponent(axis), max: bounds.max.getComponent(axis) };
    };
    expect(axisBounds('Dorm3').min - axisBounds('Youth').max).toBeGreaterThan(2);
    const college = layout.buildings.find((b) => b.id === 'Continuing')!;
    // Check the actual red entrance name faces the south apron, beyond the glass front.
    const collegeSignZ = axisBounds('Continuing', 2, 'east_continuing_sign_red');
    expect(collegeSignZ.min).toBeGreaterThan(college.front!.y / 32 + 0.2);
    expect(collegeSignZ.max - collegeSignZ.min).toBeLessThan(0.05);
    expect(
      axisBounds('Continuing', 0, 'east_continuing_sign_red').max -
        axisBounds('Continuing', 0, 'east_continuing_sign_red').min,
    ).toBeGreaterThan(3);
    expect(axisBounds('Continuing', 1, 'east_continuing_tile').max).toBeCloseTo(5.2, 3);
    expect(axisBounds('Continuing', 1, 'east_terracotta').max).toBeGreaterThan(6.4);
    expect(axisBounds('Continuing', 2, 'east_continuing_glass').max).toBeCloseTo(
      college.front!.y / 32 + 0.023,
      2,
    );
    for (const material of [
      'east_continuing_tile',
      'east_continuing_grout',
      'east_continuing_frame',
      'east_continuing_canopy',
    ]) {
      expect(model.materials.some((m: { name: string }) => m.name === material)).toBe(true);
    }

    // Verify real exported geometry, including eaves, against the new placement.
    for (const id of ['Gym', 'GymService']) {
      expect(
        model.nodes.some((n: { name?: string }) => n.name?.startsWith(`District_${id}_`)),
      ).toBe(true);
    }
    expect(axisBounds('Gym', 2).min - axisBounds('Dining', 2).max).toBeGreaterThan(2);
    expect(axisBounds('Dorm5', 2).min - axisBounds('Gym', 2).max).toBeGreaterThan(2);

    const slateHeight = axisBounds('Gym', 1, 'east_gym_slate');
    expect(slateHeight.min).toBeGreaterThan(4.1);
    expect(slateHeight.max).toBeGreaterThan(5.2);
    // Project the real golden sign onto its normal/tangent: metadata alone cannot pass.
    const dining = diningBuilding();
    const projection = new Matrix4().makeRotationY(Math.PI / 4);
    const goldNormal = axisBounds('Dining', 0, 'east_gold', projection);
    const goldTangent = axisBounds('Dining', 2, 'east_gold', projection);
    const frontNormal = ((dining.front!.x + dining.front!.y) / 32) * Math.SQRT1_2;
    expect(goldNormal.min).toBeGreaterThan(frontNormal + 0.04);
    expect(goldNormal.max - goldNormal.min).toBeLessThan(0.1);
    expect(goldTangent.max - goldTangent.min).toBeGreaterThan(6);
    const diningPoints: Point[] = [];
    for (const node of model.nodes.filter((n: { name?: string }) =>
      n.name?.startsWith('District_Dining_'),
    )) {
      const matrix = node.matrix
        ? new Matrix4().fromArray(node.matrix)
        : new Matrix4().compose(
            new Vector3().fromArray(node.translation ?? [0, 0, 0]),
            new Quaternion().fromArray(node.rotation ?? [0, 0, 0, 1]),
            new Vector3().fromArray(node.scale ?? [1, 1, 1]),
          );
      for (const primitive of model.meshes[node.mesh].primitives) {
        const positions = primitive.attributes.POSITION;
        for (let i = 0; i < model.accessors[positions].count; i++) {
          const v = new Vector3(
            component(positions, i),
            component(positions, i, 1),
            component(positions, i, 2),
          ).applyMatrix4(matrix);
          diningPoints.push({ x: v.x, y: v.z });
        }
      }
    }
    const diningHull = convexHull(diningPoints);
    for (const other of layout.buildings.filter((b) => b.id !== 'Dining')) {
      for (const b of other.blocks) {
        // Include a roof/eave allowance beyond the adjacent collision footprint.
        const polygon = rectPolygon(
          { x: b.x / 32, y: b.y / 32, width: b.width / 32, height: b.height / 32 },
          0.2,
        );
        expect(separated(diningHull, polygon), 'Shipped Dining geometry touches ' + other.id).toBe(
          true,
        );
      }
    }
    const teachingHeights = (materialName: string) =>
      model.nodes
        .filter((n: { name?: string }) => n.name?.startsWith('District_Teaching2_'))
        .flatMap((n: { mesh: number }) =>
          model.meshes[n.mesh].primitives
            .filter((p: { material: number }) => model.materials[p.material].name === materialName)
            .map(
              (p: { attributes: { POSITION: number } }) =>
                model.accessors[p.attributes.POSITION].max[1] as number,
            ),
        );
    expect(Math.max(...teachingHeights('east_ivory'))).toBeGreaterThan(8);
    expect(Math.max(...teachingHeights('east_terracotta'))).toBeGreaterThan(4);
    expect(Math.max(...teachingHeights('east_terracotta'))).toBeLessThan(4.5);
    // Probe the shipped triangles through the portal, not only the collision JSON.
    const sciencePrimitives = model.nodes
      .filter((n: { name?: string }) => n.name?.startsWith('District_Science_'))
      .flatMap((n: { mesh: number }) => model.meshes[n.mesh].primitives);
    // Probe a walking lane beside the middle stair handrail.
    const portalZ = (647 * 6) / 32;
    // Stop at the same courtyard waypoint as the movement test, ahead of the recessed stairwell.
    const courtyardBack = (147 * 6) / 32;
    const intersectsPortalRay = (height: number) =>
      sciencePrimitives.some((primitive: { indices: number; attributes: { POSITION: number } }) => {
        const positions = primitive.attributes.POSITION;
        const bounds = model.accessors[positions];
        if (
          bounds.max[0] <= courtyardBack ||
          portalZ < bounds.min[2] ||
          portalZ > bounds.max[2] ||
          height < bounds.min[1] ||
          height > bounds.max[1]
        )
          return false;
        for (let i = 0; i < model.accessors[primitive.indices].count; i += 3) {
          const indices = [0, 1, 2].map((j) => component(primitive.indices, i + j));
          if (indices.every((index) => component(positions, index) <= courtyardBack)) continue;
          const p = indices.map((index) => {
            return [component(positions, index, 2), component(positions, index, 1)];
          });
          const [a, b, c] = p as [number[], number[], number[]];
          const den = (b[1]! - c[1]!) * (a[0]! - c[0]!) + (c[0]! - b[0]!) * (a[1]! - c[1]!);
          if (Math.abs(den) < 1e-9) continue;
          const u =
            ((b[1]! - c[1]!) * (portalZ - c[0]!) + (c[0]! - b[0]!) * (height - c[1]!)) / den;
          const v =
            ((c[1]! - a[1]!) * (portalZ - c[0]!) + (a[0]! - c[0]!) * (height - c[1]!)) / den;
          if (u >= 0 && v >= 0 && u + v <= 1) {
            const hitX =
              u * component(positions, indices[0]!) +
              v * component(positions, indices[1]!) +
              (1 - u - v) * component(positions, indices[2]!);
            if (hitX > courtyardBack) return true;
          }
        }
        return false;
      });
    expect(intersectsPortalRay(1.8)).toBe(false);
    expect(intersectsPortalRay(6.3)).toBe(false);
    expect(intersectsPortalRay(4.6)).toBe(true);
    expect(intersectsPortalRay(8.4)).toBe(true);
    expect(intersectsPortalRay(12.2)).toBe(true);
    expect(intersectsPortalRay(17)).toBe(true);
    for (const material of ['east_science_white_tile', 'east_science_teal_glass']) {
      expect(model.materials.some((m: { name: string }) => m.name === material)).toBe(true);
    }
    const groundNode = model.nodes.find((n: { name?: string }) =>
      n.name?.startsWith('District_Ground_'),
    );
    const groundPositions =
      model.accessors[model.meshes[groundNode.mesh].primitives[0].attributes.POSITION];
    expect(groundPositions.max[2]).toBeCloseTo(EAST_MAP.height / 32, 3);
    expect(bytes.length).toBeLessThan(12 * 1024 * 1024);
    expect(model.buffers.every((b: { uri?: string }) => !b.uri)).toBe(true);
    expect(model.images).toHaveLength(1);
    expect(model.images[0].mimeType).toBe('image/png');
    expect(model.images[0].uri).toBeUndefined();
    const imageView = model.bufferViews[model.images[0].bufferView];
    const imageOffset = binaryOffset + (imageView.byteOffset ?? 0);
    expect(bytes.subarray(imageOffset + 1, imageOffset + 4).toString()).toBe('PNG');
    expect(bytes.readUInt32BE(imageOffset + 16)).toBe(128);
    expect(bytes.readUInt32BE(imageOffset + 20)).toBe(128);
    const wireMaterial = model.materials.find(
      (m: { name: string }) => m.name === 'east_court_fence_mesh',
    );
    expect(wireMaterial.alphaMode).toBe('MASK');
    expect(wireMaterial.doubleSided).toBe(true);
    expect(wireMaterial.pbrMetallicRoughness.baseColorTexture).toBeDefined();
    const wireNode = model.nodes.find(
      (n: { name?: string }) =>
        n.name?.startsWith('District_Sports_') && n.name.includes('east_court_fence_mesh'),
    );
    const wire = model.meshes[wireNode.mesh].primitives[0];
    expect(
      Math.max(
        ...Array.from({ length: model.accessors[wire.attributes.TEXCOORD_0].count }, (_, i) =>
          component(wire.attributes.TEXCOORD_0, i, 0),
        ),
      ),
    ).toBeGreaterThan(20);
    const fence = layout.courtFence;
    const west = fence.x / 32,
      low = (fence.entrance.y - fence.entrance.width / 2) / 32,
      high = (fence.entrance.y + fence.entrance.width / 2) / 32;
    let westPanels = 0;
    for (let i = 0; i < model.accessors[wire.indices].count; i += 3) {
      const ids = [0, 1, 2].map((j) => component(wire.indices, i + j));
      if (ids.every((id) => Math.abs(component(wire.attributes.POSITION, id, 0) - west) < 0.001)) {
        const z = ids.map((id) => component(wire.attributes.POSITION, id, 2));
        expect(Math.max(...z) <= low + 0.001 || Math.min(...z) >= high - 0.001).toBe(true);
        westPanels++;
      }
    }
    expect(westPanels).toBe(4);
    expect(axisBounds('Sports', 1, 'east_court_fence_mesh').max).toBeCloseTo(
      layout.courtFence.elevation,
      3,
    );
    expect(axisBounds('Sports', 1, 'east_court_fence_black').max).toBeCloseTo(
      layout.courtFence.elevation + 0.1,
      3,
    );
    expect(
      Math.hypot(
        layout.courtFence.openLeaf.b.x - layout.courtFence.openLeaf.a.x,
        layout.courtFence.openLeaf.b.y - layout.courtFence.openLeaf.a.y,
      ),
    ).toBe(layout.courtFence.entrance.width);

    for (const material of [
      'east_gate_white_stone',
      'east_gate_silver',
      'east_blue_glass',
      'east_gold',
    ]) {
      expect(
        model.nodes.some(
          (n: { name?: string }) =>
            n.name?.startsWith('District_Gate_') && n.name.includes(material),
        ),
      ).toBe(true);
    }
    for (const building of layout.buildings) {
      expect(
        model.nodes.some((n: { name?: string }) => n.name?.startsWith(`District_${building.id}_`)),
        building.title,
      ).toBe(true);
    }
  });
});
