import fs from 'node:fs';
const layout = JSON.parse(
  fs.readFileSync(
    new URL('../assets-source/campus-3d/teaching-sports/layout.json', import.meta.url),
  ),
);
const base = JSON.parse(
  fs.readFileSync(new URL('../src/config/formal-campus.json', import.meta.url)),
);
const step = 16,
  cols = Math.ceil(layout.width / step),
  rows = Math.ceil(layout.height / step);
const clear = (p, radius = 35) =>
  p.x >= 30 + radius &&
  p.y >= 35 + radius &&
  p.x <= layout.width - 30 - radius &&
  p.y <= layout.height - 35 - radius &&
  !layout.obstacles.some(
    (w) =>
      p.x + radius > w.x &&
      p.x - radius < w.x + w.width &&
      p.y + radius > w.y &&
      p.y - radius < w.y + w.height,
  );
const cells = new Uint8Array(cols * rows);
const point = (i) => ({ x: ((i % cols) + 0.5) * step, y: (Math.floor(i / cols) + 0.5) * step });
let start = 0,
  nearest = Infinity;
for (let i = 0; i < cells.length; i++) {
  const p = point(i);
  if (!clear(p, 12)) continue;
  cells[i] = 1;
  const d = Math.hypot(p.x - layout.spawn.x, p.y - layout.spawn.y);
  if (d < nearest) {
    start = i;
    nearest = d;
  }
}
const queue = [start];
cells[start] = 2;
for (let head = 0; head < queue.length; head++) {
  const i = queue[head];
  for (const [dx, dy] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]) {
    const x = (i % cols) + dx,
      y = Math.floor(i / cols) + dy,
      n = y * cols + x;
    if (x >= 0 && x < cols && y >= 0 && y < rows && cells[n] === 1) {
      cells[n] = 2;
      queue.push(n);
    }
  }
}
const reachable = queue.map(point).filter((p) => clear(p));
const closest = (p) =>
  reachable.reduce((best, q) =>
    Math.hypot(q.x - p.x, q.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? q : best,
  );
const lootZones = layout.chests.map((p, i) => {
  const c = closest(p);
  return {
    id: 'teaching-sports-zone-' + (i + 1),
    x: Math.max(50, c.x - 250),
    y: Math.max(50, c.y - 250),
    width: 500,
    height: 500,
  };
});
const enemyRoutes = base.enemyRoutes.map((enemy, i) => ({
  ...enemy,
  id: 'teaching-sports-' + enemy.id,
  route: [closest(layout.chests[i % layout.chests.length])],
}));
const spawnPositions = [];
for (let i = 0; i < 10; i++) {
  const target = {
    x: layout.spawn.x + ((i % 5) - 2) * 40,
    y: layout.spawn.y - Math.floor(i / 5) * 48,
  };
  const candidates = reachable.filter((p) =>
    spawnPositions.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= base.playerRadius * 2 + 8),
  );
  if (!candidates.length) throw Error('Insufficient team spawn ground');
  spawnPositions.push(
    candidates.reduce((best, p) =>
      Math.hypot(p.x - target.x, p.y - target.y) < Math.hypot(best.x - target.x, best.y - target.y)
        ? p
        : best,
    ),
  );
}
if (new Set(spawnPositions.map((p) => p.x + ',' + p.y)).size !== 10)
  throw Error('Overlapping teaching sports spawns');
const result = {
  width: layout.width,
  height: layout.height,
  playerRadius: base.playerRadius,
  playerSpeed: base.playerSpeed,
  spawn: layout.spawn,
  bounds: { x: 30, y: 35, width: layout.width - 60, height: layout.height - 70 },
  buildings: layout.buildings.flatMap((b) =>
    b.blocks.map((r) => ({
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
      name: b.name,
      sub: 'TeachingSports',
      color: 0x889999,
    })),
  ),
  lake: { x: 0, y: 0, width: 0, height: 0 },
  obstacles: layout.obstacles,
  extraction: layout.extraction,
  questChest: null,
  stone: null,
  chapterTwoPoints: null,
  lootZones,
  lamps: layout.lamps,
  gates: [
    {
      x: layout.extraction.x + layout.extraction.width / 2,
      y: layout.extraction.y + layout.extraction.height / 2,
      name: '教学运动区集合点',
      role: 'extraction',
    },
  ],
  enemyRoutes,
  spawnPositions,
};
fs.writeFileSync(
  new URL('../src/config/formal-teaching-sports.json', import.meta.url),
  JSON.stringify(result, null, 2) + '\n',
);
