import type { Point, Rect } from '../../shared/types/game';

export interface NavigationMap {
  width: number;
  height: number;
  playerRadius: number;
  obstacles: readonly Rect[];
}
export interface MapRoute {
  readonly target: Point | null;
  readonly points: readonly Point[];
  readonly status: 'idle' | 'guiding' | 'arrived' | 'unreachable';
  readonly adjusted: boolean;
  readonly distance: number;
}

const STEP = 16;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Local navigation hints only; uses the same bounds and obstacles as player movement. */
export class MapNavigation {
  private readonly columns: number;
  private readonly rows: number;
  private readonly ground: Uint8Array;
  private readonly walls: readonly Rect[];
  private lastStart?: Point;
  private lastUpdate = -Infinity;
  private state: MapRoute = {
    target: null,
    points: [],
    status: 'idle',
    adjusted: false,
    distance: 0,
  };

  constructor(private readonly map: NavigationMap) {
    this.columns = Math.ceil(map.width / STEP);
    this.rows = Math.ceil(map.height / STEP);
    this.ground = new Uint8Array(this.columns * this.rows);
    // Reserve the player's collision box, rather than routing its centre through a wall.
    const r = map.playerRadius + 1;
    this.walls = map.obstacles.map((w) => ({
      x: w.x - r,
      y: w.y - r,
      width: w.width + 2 * r,
      height: w.height + 2 * r,
    }));
    for (let i = 0; i < this.ground.length; i++) {
      const p = this.point(i);
      if (this.clearSegment(p, p)) this.ground[i] = 1;
    }
  }
  snapshot(): MapRoute {
    return this.state;
  }
  clear(): void {
    this.state = { target: null, points: [], status: 'idle', adjusted: false, distance: 0 };
    this.lastStart = undefined;
    this.lastUpdate = -Infinity;
  }
  private point(index: number): Point {
    return {
      x: ((index % this.columns) + 0.5) * STEP,
      y: (Math.floor(index / this.columns) + 0.5) * STEP,
    };
  }
  /** Segment/AABB clipping catches even thin fences between grid cells. */
  clearSegment(a: Point, b: Point): boolean {
    const r = this.map.playerRadius;
    for (const p of [a, b]) {
      if (
        !Number.isFinite(p.x) ||
        !Number.isFinite(p.y) ||
        p.x < 30 + r ||
        p.y < 35 + r ||
        p.x > this.map.width - 30 - r ||
        p.y > this.map.height - 35 - r
      )
        return false;
    }
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const left = Math.min(a.x, b.x),
      right = Math.max(a.x, b.x);
    const top = Math.min(a.y, b.y),
      bottom = Math.max(a.y, b.y);
    for (const wall of this.walls) {
      const wx = wall.x + wall.width,
        wy = wall.y + wall.height;
      if (right < wall.x || left > wx || bottom < wall.y || top > wy) continue;
      let min = 0,
        max = 1;
      if (dx !== 0) {
        const t1 = (wall.x - a.x) / dx,
          t2 = (wx - a.x) / dx;
        min = Math.max(min, Math.min(t1, t2));
        max = Math.min(max, Math.max(t1, t2));
      }
      if (dy !== 0) {
        const t1 = (wall.y - a.y) / dy,
          t2 = (wy - a.y) / dy;
        min = Math.max(min, Math.min(t1, t2));
        max = Math.min(max, Math.max(t1, t2));
      }
      if (min <= max) return false;
    }
    return true;
  }
  private nearest(p: Point, connect = false): number {
    let best = -1,
      score = Infinity;
    for (let i = 0; i < this.ground.length; i++) {
      if (!this.ground[i]) continue;
      const candidate = this.point(i);
      const d = distance(p, candidate);
      if (d < score && (!connect || this.clearSegment(p, candidate))) {
        best = i;
        score = d;
      }
    }
    return best;
  }
  setTarget(
    start: Point,
    requested: Point,
    canMark: (point: Point) => boolean = () => true,
  ): MapRoute {
    if (!Number.isFinite(requested.x) || !Number.isFinite(requested.y)) return this.state;
    if (!canMark(requested)) return this.state;
    const index = this.nearest(requested);
    const target = this.clearSegment(requested, requested)
      ? { ...requested }
      : index >= 0
        ? this.point(index)
        : { ...requested };
    if (!canMark(target)) return this.state;
    this.state = {
      target,
      points: [],
      status: 'unreachable',
      adjusted: distance(target, requested) > 1,
      distance: 0,
    };
    this.rebuild(start);
    return this.state;
  }
  update(start: Point, now: number): MapRoute {
    if (!this.state.target) return this.state;
    if (distance(start, this.state.target) <= 24 && this.clearSegment(start, this.state.target)) {
      this.state = { ...this.state, status: 'arrived', points: [], distance: 0 };
      return this.state;
    }
    if (
      now - this.lastUpdate >= 600 &&
      (!this.lastStart || distance(start, this.lastStart) >= 24 || this.state.status === 'arrived')
    ) {
      this.lastUpdate = now;
      this.rebuild(start);
    }
    return this.state;
  }
  private rebuild(start: Point): void {
    const target = this.state.target!;
    this.lastStart = { ...start };
    if (this.clearSegment(start, target)) {
      this.finish([start, target]);
      return;
    }
    const source = this.nearest(start, true),
      goal = this.nearest(target, true);
    if (source < 0 || goal < 0) {
      this.finish([]);
      return;
    }
    const costs = new Float64Array(this.ground.length).fill(Infinity);
    const parents = new Int32Array(this.ground.length).fill(-1);
    const visited = new Uint8Array(this.ground.length);
    const heap: { index: number; score: number }[] = [];
    const push = (index: number, score: number) => {
      let i = heap.length;
      heap.push({ index, score });
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (heap[parent]!.score <= score) break;
        heap[i] = heap[parent]!;
        i = parent;
      }
      heap[i] = { index, score };
    };
    const pop = () => {
      const first = heap[0]!;
      const last = heap.pop()!;
      if (heap.length) {
        let i = 0;
        while (i * 2 + 1 < heap.length) {
          let child = i * 2 + 1;
          if (child + 1 < heap.length && heap[child + 1]!.score < heap[child]!.score) child++;
          if (heap[child]!.score >= last.score) break;
          heap[i] = heap[child]!;
          i = child;
        }
        heap[i] = last;
      }
      return first.index;
    };
    costs[source] = 0;
    push(source, distance(this.point(source), target));
    while (heap.length) {
      const current = pop();
      if (visited[current]) continue;
      visited[current] = 1;
      if (current === goal) {
        const path: Point[] = [target];
        for (let i = current; i >= 0; i = parents[i]!) path.push(this.point(i));
        path.push(start);
        path.reverse();
        // Greedy line-of-sight smoothing preserves wall clearance at each bend.
        const smooth: Point[] = [path[0]!];
        let anchor = 0;
        while (anchor < path.length - 1) {
          let next = path.length - 1;
          while (next > anchor + 1 && !this.clearSegment(path[anchor]!, path[next]!)) next--;
          smooth.push(path[next]!);
          anchor = next;
        }
        this.finish(smooth);
        return;
      }
      const col = current % this.columns,
        row = Math.floor(current / this.columns);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const x = col + dx!,
          y = row + dy!,
          next = y * this.columns + x;
        if (
          x < 0 ||
          x >= this.columns ||
          y < 0 ||
          y >= this.rows ||
          !this.ground[next] ||
          visited[next]
        )
          continue;
        const cost = costs[current]! + STEP;
        if (cost >= costs[next]! || !this.clearSegment(this.point(current), this.point(next)))
          continue;
        costs[next] = cost;
        parents[next] = current;
        push(next, cost + distance(this.point(next), target));
      }
    }
    this.finish([]);
  }
  private finish(points: readonly Point[]): void {
    const length = points.reduce((sum, p, i) => sum + (i ? distance(points[i - 1]!, p) : 0), 0);
    this.state = {
      ...this.state,
      points,
      distance: length,
      status: !points.length ? 'unreachable' : length <= 24 ? 'arrived' : 'guiding',
    };
  }
}
