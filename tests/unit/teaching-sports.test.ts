import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import layout from '../../assets-source/campus-3d/teaching-sports/layout.json';
import { TEACHING_SPORTS_MAP as map } from '../../src/campus-3d/map';
import { TrialSession } from '../../src/campus-3d/session';
import { contains, movePlayer } from '../../src/modules/world/movement';
import type { Point } from '../../src/shared/types/game';

const step = 16,
  cols = Math.ceil(map.width / step),
  rows = Math.ceil(map.height / step);
function clear(p: Point, radius = 10) {
  return (
    contains(map.bounds, p) &&
    !map.obstacles.some(
      (r) =>
        p.x + radius > r.x &&
        p.x - radius < r.x + r.width &&
        p.y + radius > r.y &&
        p.y - radius < r.y + r.height,
    )
  );
}
function position(i: number): Point {
  return { x: ((i % cols) + 0.5) * step, y: (Math.floor(i / cols) + 0.5) * step };
}
const cells = Uint8Array.from({ length: cols * rows }, (_, i) => Number(clear(position(i))));
function cell(p: Point) {
  let best = -1,
    distance = Infinity;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const x = Math.floor(p.x / step) + dx,
        y = Math.floor(p.y / step) + dy;
      if (x < 0 || x >= cols || y < 0 || y >= rows || !cells[y * cols + x]) continue;
      const index = y * cols + x,
        center = position(index),
        d = Math.hypot(center.x - p.x, center.y - p.y);
      const moved = movePlayer(
        p,
        { x: center.x - p.x, y: center.y - p.y },
        100,
        d * 10,
        8,
        map.bounds,
        map.obstacles,
      );
      if (d < distance && Math.hypot(moved.x - center.x, moved.y - center.y) < 0.01) {
        best = index;
        distance = d;
      }
    }
  if (best < 0) throw new Error('No navigation cell: ' + JSON.stringify(p));
  return best;
}
function route(from: Point, target: Point) {
  const start = cell(from),
    goal = cell(target),
    parents = new Int32Array(cells.length).fill(-1);
  const queue = [start];
  parents[start] = start;
  for (let head = 0; head < queue.length && parents[goal] === -1; head++) {
    const i = queue[head]!;
    for (const n of [
      i - cols,
      i + cols,
      ...(i % cols > 0 ? [i - 1] : []),
      ...(i % cols < cols - 1 ? [i + 1] : []),
    ]) {
      if (n < 0 || n >= cells.length || !cells[n] || parents[n] !== -1) continue;
      parents[n] = i;
      queue.push(n);
    }
  }
  if (parents[goal] === -1) throw new Error('Unreachable: ' + JSON.stringify(target));
  const result = [target];
  for (let i = goal; i !== start; i = parents[i]!) result.push(position(i));
  result.push(position(start));
  return result.reverse();
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
describe('third teaching/sports campus preview', () => {
  it('covers both selected regions and the reference sports layout', () => {
    expect(layout.buildings).toHaveLength(18);
    expect(layout.buildings.filter((b) => b.region === 'west')).toHaveLength(8);
    expect(layout.buildings.filter((b) => b.region === 'sports')).toHaveLength(10);
    expect(layout.track.lanes).toBe(6);
    expect(layout.track.radius).toBeLessThan(layout.track.width / 5);
    expect(layout.courts).toHaveLength(6);
    expect(layout.unitsPerMetre).toBe(32);
    expect(layout.buildings.filter((b) => b.identityConfirmed).map((b) => b.id)).toEqual([
      'sports-red-south',
      'sports-red-north',
      'sports-red-court',
      'sports-tall-court',
      'sports-front-lab',
    ]);
    expect(layout.ground).toHaveLength(2);
  });
  it('exports the mechanical laboratory as a low skylit hall joined to a taller wing', () => {
    const lab = layout.buildings.find((b) => b.id === 'sports-front-lab')!;
    const hall = lab.blocks.find((b) => b.role === 'experiment-hall')!;
    const wing = lab.blocks.find((b) => b.role === 'laboratory-wing')!;
    expect(lab.identityConfirmed).toBe(true);
    expect(hall.elevation).toBeLessThan(wing.elevation);
    expect(hall.x + hall.width).toBeCloseTo(wing.x);
    expect(hall.y).toBe(wing.y);
    expect(hall.height).toBe(wing.height);
    expect(hall.width + wing.width).toBeCloseTo(11.4 * 32);
    expect(hall.height).toBe(20 * 32);
    const bytes = readFileSync(
      new URL(
        '../../public/assets/models/bjtu-teaching-sports/teaching-sports.glb',
        import.meta.url,
      ),
    );
    const jsonLength = bytes.readUInt32LE(12);
    const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength));
    // Inspect shipped geometry, so losing roof caps in the exporter is detected.
    const glass = gltf.meshes.find(
      (m: { name: string }) => m.name === 'District_sportsfrontlab_lab_glass',
    );
    const accessor = gltf.accessors[glass.primitives[0].attributes.POSITION];
    const view = gltf.bufferViews[accessor.bufferView];
    const offset = 28 + jsonLength + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const peaks = new Set<string>();
    for (let i = 0; i < accessor.count; i++) {
      const at = offset + i * (view.byteStride ?? 12);
      if (Math.abs(bytes.readFloatLE(at + 4) - (hall.elevation + 0.56)) < 0.001) {
        peaks.add(`${bytes.readFloatLE(at).toFixed(3)},${bytes.readFloatLE(at + 8).toFixed(3)}`);
      }
    }
    expect(peaks.size).toBe(28);
  });
  it('links the Yifu ranges with a glazed atrium and keeps the entrance canopy walkable', () => {
    const south = layout.buildings.find((b) => b.id === 'sports-red-south')!;
    const north = layout.buildings.find((b) => b.id === 'sports-red-north')!;
    expect(south.identityConfirmed && north.identityConfirmed).toBe(true);
    expect(south.complexId).toBe(north.complexId);
    const atrium = south.blocks.find((b) => b.role === 'glass-atrium')!;
    const range = south.blocks.find((b) => b.role === 'teaching-range')!;
    expect(atrium.y + atrium.height).toBe(range.y);
    expect(north.blocks[0]!.y + north.blocks[0]!.height).toBe(atrium.y);
    const porch = south.blocks.find((b) => b.role === 'entrance-porch')!;
    const entry = { x: porch.x + porch.width / 2, y: porch.y + porch.height / 2 };
    expect(clear(entry, 8)).toBe(true);
    expect(route(map.spawn, entry).length).toBeGreaterThan(1);
    const bytes = readFileSync(
      new URL(
        '../../public/assets/models/bjtu-teaching-sports/teaching-sports.glb',
        import.meta.url,
      ),
    );
    const length = bytes.readUInt32LE(12);
    const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + length));
    for (const part of ['south', 'north']) {
      expect(
        gltf.meshes.some(
          (m: { name: string }) => m.name === `District_sportsred${part}_yifu_glass`,
        ),
      ).toBe(true);
    }
    const pergola = gltf.meshes.find(
      (m: { name: string }) => m.name === 'District_sportsredsouth_yifu_pergola',
    );
    const position = gltf.accessors[pergola.primitives[0].attributes.POSITION];
    expect(position.max[1]).toBeGreaterThan(range.elevation + 1);
    expect(
      gltf.nodes.filter(
        (n: { name?: string }) => n.name?.startsWith('District_sportsred') && /yifu_/.test(n.name),
      ).length,
    ).toBeLessThan(22);
  });
  it('rebuilds mechanical engineering as two joined wings with a hip-roof pavilion and an open court', () => {
    const building = layout.buildings.find((b) => b.id === 'sports-tall-court')!;
    const main = building.blocks.find((b) => b.role === 'engineering-main')!;
    const rear = building.blocks.find((b) => b.role === 'engineering-return')!;
    const stair = building.blocks.find((b) => b.role === 'glass-stair')!;
    const pavilion = building.blocks.find((b) => b.role === 'entrance-pavilion')!;
    expect(building.identityConfirmed).toBe(true);
    expect(main.x + main.width).toBeCloseTo(rear.x);
    expect(rear.y + rear.height).toBeCloseTo(stair.y);
    expect(pavilion.elevation).toBeLessThan(main.elevation / 3);
    expect(clear(building.center, 8)).toBe(true);
    expect(route(map.spawn, building.center).length).toBeGreaterThan(1);
    expect(
      clear({ x: pavilion.x + pavilion.width / 2, y: pavilion.y + pavilion.height / 2 }, 8),
    ).toBe(false);
    // The east-side approach to the court must remain open beside the low pavilion.
    const approach = { x: (135 - 36) * 32, y: (97 - 46) * 32 };
    expect(clear(approach, 8)).toBe(true);
    expect(route(map.spawn, approach).length).toBeGreaterThan(1);
    const bytes = readFileSync(
      new URL(
        '../../public/assets/models/bjtu-teaching-sports/teaching-sports.glb',
        import.meta.url,
      ),
    );
    const length = bytes.readUInt32LE(12),
      gltf = JSON.parse(bytes.toString('utf8', 20, 20 + length));
    const glazing = gltf.meshes.find(
      (m: { name: string }) => m.name === 'District_sportstallcourt_eng_roofglass',
    );
    const accessor = gltf.accessors[glazing.primitives[0].attributes.POSITION];
    expect(accessor.max[1] - accessor.min[1]).toBeCloseTo(1.27, 2);
    const roof = gltf.meshes.find(
      (m: { name: string }) => m.name === 'District_sportstallcourt_eng_roof',
    );
    const pos = gltf.accessors[roof.primitives[0].attributes.POSITION];
    const view = gltf.bufferViews[pos.bufferView];
    const offset = 28 + length + (view.byteOffset ?? 0) + (pos.byteOffset ?? 0);
    const hips = new Set<string>();
    for (let i = 0; i < pos.count; i++) {
      const at = offset + i * (view.byteStride ?? 12);
      if (Math.abs(bytes.readFloatLE(at + 4) - (pavilion.elevation + 1.85)) < 0.001)
        hips.add(`${bytes.readFloatLE(at).toFixed(3)},${bytes.readFloatLE(at + 8).toFixed(3)}`);
    }
    expect(hips.size).toBe(2);
    expect(
      gltf.meshes.filter((m: { name: string }) => m.name.startsWith('District_sportstallcourt_')),
    ).toHaveLength(7);
  });
  it('exports electrical engineering as a continuous stepped slab with walkable side access', () => {
    const building = layout.buildings.find((b) => b.id === 'sports-red-court')!;
    const main = building.blocks.find((b) => b.role === 'electrical-range')!;
    const south = building.blocks.find((b) => b.role === 'electrical-south-end')!;
    const north = building.blocks.find((b) => b.role === 'electrical-north-end')!;
    expect(building.name).toBe('电气工程楼');
    expect(building.identityConfirmed).toBe(true);
    expect(building.blocks).toHaveLength(4);
    expect(north.y + north.height).toBeCloseTo(main.y);
    expect(main.y + main.height).toBeCloseTo(south.y);
    expect(north.width).toBeGreaterThan(main.width);
    expect(south.width).toBeLessThan(main.width);
    expect(main.elevation).toBeLessThan(south.elevation);
    expect(south.elevation).toBeLessThan(north.elevation);
    expect(clear(building.center, 8)).toBe(false);
    const entry = { x: main.x - 24, y: main.y + main.height / 2 + 2.1 * 32 };
    expect(clear(entry, 8)).toBe(true);
    expect(route(map.spawn, entry).length).toBeGreaterThan(1);
    const bytes = readFileSync(
      new URL(
        '../../public/assets/models/bjtu-teaching-sports/teaching-sports.glb',
        import.meta.url,
      ),
    );
    const length = bytes.readUInt32LE(12);
    const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + length));
    const meshes = gltf.meshes.filter((m: { name: string }) =>
      m.name.startsWith('District_sportsredcourt_'),
    );
    expect(meshes).toHaveLength(5);
    const roof = meshes.find((m: { name: string }) => m.name.endsWith('_elec_roof'));
    const roofPos = gltf.accessors[roof.primitives[0].attributes.POSITION];
    expect(roofPos.max[1]).toBeCloseTo(north.elevation + 1.12, 3);
    const glass = meshes.find((m: { name: string }) => m.name.endsWith('_elec_glass'));
    const pos = gltf.accessors[glass.primitives[0].attributes.POSITION];
    const view = gltf.bufferViews[pos.bufferView];
    const offset = 28 + length + (view.byteOffset ?? 0) + (pos.byteOffset ?? 0);
    const rows = new Set<string>();
    for (let i = 0; i < pos.count; i++) {
      const at = offset + i * (view.byteStride ?? 12);
      const x = bytes.readFloatLE(at),
        y = bytes.readFloatLE(at + 4),
        z = bytes.readFloatLE(at + 8);
      // The west face of the main range must carry all eight actual window rows.
      if (
        x < main.x / 32 &&
        x > main.x / 32 - 0.1 &&
        z > main.y / 32 &&
        z < (main.y + main.height / 2) / 32 &&
        y > 0
      )
        rows.add(y.toFixed(3));
    }
    expect(rows.size).toBe(16); // two glazing edges for each of the eight rows
  });
  it('joins electrical engineering to Yifu with a solid red-brick wing and an open road bypass', () => {
    const electrical = layout.buildings.find((b) => b.id === 'sports-red-court')!;
    const yifu = layout.buildings.find((b) => b.id === 'sports-red-south')!;
    const wing = electrical.blocks.find((b) => b.role === 'yifu-connection')!;
    const yifuMain = yifu.blocks.find((b) => b.role === 'teaching-range')!;
    const end = electrical.blocks.find((b) => b.role === 'electrical-north-end')!;
    expect(wing.x).toBeCloseTo(yifuMain.x + yifuMain.width);
    expect(wing.x + wing.width).toBeCloseTo(end.x);
    expect(wing.y).toBe(end.y);
    expect(wing.y).toBe(yifuMain.y);
    expect(wing.y + wing.height).toBeLessThan(yifuMain.y + yifuMain.height);
    expect(wing.elevation).toBe(yifuMain.elevation);
    expect(clear({ x: wing.x + wing.width / 2, y: wing.y + wing.height / 2 }, 8)).toBe(false);
    const bypass = layout.roads.find((r) => r.name === '电气楼南端与东侧绕行路')!;
    for (const point of bypass.points) {
      expect(clear(point, 8)).toBe(true);
      expect(route(map.spawn, point).length).toBeGreaterThan(1);
    }
    const bytes = readFileSync(
      new URL(
        '../../public/assets/models/bjtu-teaching-sports/teaching-sports.glb',
        import.meta.url,
      ),
    );
    const length = bytes.readUInt32LE(12);
    const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + length));
    for (const name of ['elec_wall', 'eng_brick', 'lab_brick', 'lab_brick_light']) {
      const mat = gltf.materials.find((m: { name: string }) => m.name === 'teaching_' + name);
      const [r, g, b] = mat.pbrMetallicRoughness.baseColorFactor;
      expect(r).toBeGreaterThan(g * 1.8);
      expect(r).toBeGreaterThan(b * 2);
    }
    const wall = gltf.meshes.find(
      (m: { name: string }) => m.name === 'District_sportsredcourt_elec_wall',
    );
    const pos = gltf.accessors[wall.primitives[0].attributes.POSITION];
    expect(pos.min[0]).toBeCloseTo(wing.x / 32);
    const view = gltf.bufferViews[pos.bufferView];
    const offset = 28 + length + (view.byteOffset ?? 0) + (pos.byteOffset ?? 0);
    const endpoints = new Set<string>();
    for (let i = 0; i < pos.count; i++) {
      const at = offset + i * (view.byteStride ?? 12);
      const x = bytes.readFloatLE(at),
        y = bytes.readFloatLE(at + 4),
        z = bytes.readFloatLE(at + 8);
      if (Math.abs(y - wing.elevation) < 0.001 && Math.abs(z - wing.y / 32) < 0.001)
        endpoints.add(x.toFixed(3));
    }
    expect(endpoints.has((wing.x / 32).toFixed(3))).toBe(true);
    expect(endpoints.has(((wing.x + wing.width) / 32).toFixed(3))).toBe(true);
  });
  it('keeps distinct buildings separated in the shared ground frame', () => {
    for (let i = 0; i < layout.buildings.length; i++)
      for (let j = i + 1; j < layout.buildings.length; j++) {
        const a = layout.buildings[i]!,
          b = layout.buildings[j]!;
        for (const x of a.blocks)
          for (const y of b.blocks) {
            expect(
              x.x < y.x + y.width &&
                x.x + x.width > y.x &&
                x.y < y.y + y.height &&
                x.y + x.height > y.y,
              a.id + ' / ' + b.id,
            ).toBe(false);
          }
      }
  });
  it('keeps road and footpath curbs clear of building walls and plinths', () => {
    // Match the exported flat road strips, including 0.17-unit curb per side.
    // SAT also handles the sloping northern connection without an AABB shortcut.
    const intersects = (a: Point[], b: Point[]) =>
      [a, b].every((polygon) =>
        polygon.every((p, i) => {
          const q = polygon[(i + 1) % polygon.length]!;
          const nx = p.y - q.y,
            ny = q.x - p.x;
          const project = (points: Point[]) => points.map((v) => v.x * nx + v.y * ny);
          const pa = project(a),
            pb = project(b);
          return Math.max(...pa) > Math.min(...pb) && Math.max(...pb) > Math.min(...pa);
        }),
      );
    for (const road of [...layout.roads, ...layout.paths]) {
      for (let i = 1; i < road.points.length; i++) {
        const a = road.points[i - 1]!,
          b = road.points[i]!;
        const dx = b.x - a.x,
          dy = b.y - a.y,
          length = Math.hypot(dx, dy);
        const halfWidth = road.width / 2 + 0.17 * 32;
        const ox = (-dy / length) * halfWidth,
          oy = (dx / length) * halfWidth;
        const strip = [
          { x: a.x - ox, y: a.y - oy },
          { x: b.x - ox, y: b.y - oy },
          { x: b.x + ox, y: b.y + oy },
          { x: a.x + ox, y: a.y + oy },
        ];
        for (const building of layout.buildings)
          for (const block of building.blocks) {
            // Foundation/ground-floor facade relief extends beyond the wall box.
            const pad = 0.1 * 32,
              x = block.x - pad,
              y = block.y - pad;
            const w = block.width + 2 * pad,
              h = block.height + 2 * pad;
            expect(
              intersects(strip, [
                { x, y },
                { x: x + w, y },
                { x: x + w, y: y + h },
                { x, y: y + h },
              ]),
              `${road.name} / ${building.id} / ${block.role}`,
            ).toBe(false);
          }
      }
    }
  });
  it('derives wall collisions from model footprints and preserves courtyard entrances', () => {
    for (const b of layout.buildings)
      for (const block of b.blocks) {
        if (block.role !== 'corner-tower' && !('solid' in block && block.solid === false)) {
          const { x, y, width, height } = block;
          expect(map.obstacles).toContainEqual({ x, y, width, height });
        }
      }
    for (const b of layout.buildings.filter((b) => ['court', 'u'].includes(b.shape))) {
      expect(clear(b.center, 8), b.id).toBe(true);
      expect(route(map.spawn, b.center).length).toBeGreaterThan(1);
    }
  });
  it('connects every chest and the sports pitch, blocking excluded ground', () => {
    for (const p of [
      ...map.chests,
      {
        x: layout.track.pitch.x + layout.track.pitch.width / 2,
        y: layout.track.pitch.y + layout.track.pitch.height / 2,
      },
    ]) {
      expect(clear(p, 8), JSON.stringify(p)).toBe(true);
      expect(route(map.spawn, p).length).toBeGreaterThan(1);
    }
    expect(contains(map.extraction, map.spawn)).toBe(true);
    expect(clear({ x: (110 - 36) * 32, y: (97 + 25) * 32 }, 8)).toBe(false);
    const stopped = movePlayer(map.spawn, { x: 0, y: 1 }, 100, 2000, 8, map.bounds, map.obstacles);
    expect(stopped.y).toBeLessThan((97 + 59) * 32);
  });
  it('isolates URL selection, save reads/writes and writer lock', async () => {
    vi.resetModules();
    vi.stubGlobal('location', { search: '?area=teaching-sports&time=day' });
    const selected = await import('../../src/campus-3d/map');
    expect(selected.TRIAL_MAP.id).toBe(layout.id);
    expect(selected.MODEL_URL).toContain('bjtu-teaching-sports/teaching-sports.glb');
    expect(selected.TRIAL_NAMESPACE).toBe('bjtu-campus-3d:teaching-sports:v1:');
    expect(selected.TRIAL_LOCK).toBe('bjtu-campus-3d:teaching-sports:save');
    const { trialStorage } = await import('../../src/campus-3d/storage');
    const setItem = vi.fn(),
      getItem = vi.fn(() => null);
    trialStorage({ setItem, getItem }).setItem('save', 'test');
    trialStorage({ setItem, getItem }).getItem('save');
    expect(setItem).toHaveBeenCalledWith('bjtu-campus-3d:teaching-sports:v1:save', 'test');
    expect(getItem).toHaveBeenCalledWith('bjtu-campus-3d:teaching-sports:v1:save');
  });
  it('walks across both regions, searches four chests and returns to extract in the real session', async () => {
    let now = 0,
      id = 0;
    const data = new Map<string, string>();
    const session = new TrialSession(
      {
        getItem: (k) => data.get(k) ?? null,
        setItem: (k, v) => {
          data.set(k, v);
        },
      },
      () => now,
      () => 'third-' + ++id,
      undefined,
      map,
      false,
    );
    const tick = (move: Point = { x: 0, y: 0 }, interact = false) => {
      now += 20;
      session.update(20, { move, interact });
    };
    const walk = (target: Point) => {
      for (const p of route(session.frame().position, target)) {
        let guard = 0;
        while (
          Math.hypot(p.x - session.frame().position.x, p.y - session.frame().position.y) > 2.95
        ) {
          if (++guard > 100) throw Error('Stuck at ' + JSON.stringify(session.frame().position));
          const here = session.frame().position;
          tick({ x: p.x - here.x, y: p.y - here.y });
        }
      }
      tick();
    };
    try {
      expect((await session.start()).ok).toBe(true);
      for (const i of [0, 1, 4, 5]) {
        walk(map.chests[i]!);
        for (let j = 0; j < 110; j++) tick({ x: 0, y: 0 }, true);
        tick();
      }
      expect(session.frame().opened).toHaveLength(4);
      expect(session.controller.getView().value).toBeGreaterThanOrEqual(100);
      walk(map.spawn);
      expect(contains(map.extraction, session.frame().position)).toBe(true);
      tick({ x: 0, y: 0 }, true);
      for (let j = 0; j < 260; j++) tick();
      await Promise.resolve();
      await Promise.resolve();
      expect(session.controller.getView().phase).toBe('success');
      expect(now).toBeLessThan(600000);
    } finally {
      session.dispose();
    }
  }, 30000);
  it('ships every building in a self-contained GLB within the mesh/size budget', () => {
    const bytes = readFileSync(
      new URL(
        '../../public/assets/models/bjtu-teaching-sports/teaching-sports.glb',
        import.meta.url,
      ),
    );
    expect(bytes.toString('ascii', 0, 4)).toBe('glTF');
    expect(bytes.readUInt32LE(4)).toBe(2);
    const length = bytes.readUInt32LE(12),
      gltf = JSON.parse(bytes.toString('utf8', 20, 20 + length));
    expect(gltf.buffers.every((b: { uri?: string }) => !b.uri)).toBe(true);
    expect((gltf.images ?? []).every((i: { uri?: string }) => !i.uri)).toBe(true);
    for (const b of layout.buildings)
      expect(
        gltf.nodes.some((n: { name?: string }) =>
          n.name?.startsWith('District_' + b.id.replaceAll('-', '') + '_'),
        ),
        b.id,
      ).toBe(true);
    expect(gltf.meshes.length).toBeLessThan(200);
    expect(bytes.length).toBeLessThan(16 * 1024 * 1024);
    const report = JSON.parse(
      readFileSync(
        new URL(
          '../../public/assets/models/bjtu-teaching-sports/asset-report.json',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    expect(report.bytes).toBe(bytes.length);
    expect(report.triangles).toBeLessThan(300000);
  });
});
