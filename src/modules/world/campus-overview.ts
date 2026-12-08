import { activeMap } from '../../config/play-map';
import type { Point } from '../../shared/types/game';
import type { StoryMarker } from './story-triggers';
import type { MapRoute } from './map-navigation';

export const EXPLORED_CELL_SIZE = 16;

function exploredGrid(): { columns: number; rows: number; width: number; height: number } {
  const map = activeMap();
  return {
    columns: Math.ceil(map.width / EXPLORED_CELL_SIZE),
    rows: Math.ceil(map.height / EXPLORED_CELL_SIZE),
    width: map.width,
    height: map.height,
  };
}

export type ExploredMap = Uint8Array;

export interface CampusOverviewOptions {
  /** Render a compact, player-centred radar view instead of the full campus. */
  followPlayer?: boolean;
  /** World-space radius shown around the player in the compact view. */
  viewRadius?: number;
  teammates?: readonly { readonly position: Point; readonly name: string }[];
  storyMarkers?: readonly StoryMarker[];
  navigationTargetId?: string;
  navigation?: MapRoute;
  /** Player aim in world coordinates (radians), used for the minimap facing arrow. */
  playerAim?: number;
  /** Current navigation destination shown as a dashed route from the player. */
  navigationTarget?: Point;
}

export function createExploredMap(): ExploredMap {
  const { columns, rows } = exploredGrid();
  return new Uint8Array(columns * rows);
}

export function clearExploredMap(explored: ExploredMap): void {
  explored.fill(0);
}

export function revealExploredArea(explored: ExploredMap, center: Point, radius = 68): void {
  const { columns, rows } = exploredGrid();
  const minColumn = Math.max(0, Math.floor((center.x - radius) / EXPLORED_CELL_SIZE));
  const maxColumn = Math.min(columns - 1, Math.floor((center.x + radius) / EXPLORED_CELL_SIZE));
  const minRow = Math.max(0, Math.floor((center.y - radius) / EXPLORED_CELL_SIZE));
  const maxRow = Math.min(rows - 1, Math.floor((center.y + radius) / EXPLORED_CELL_SIZE));
  const radiusSquared = radius * radius;

  for (let row = minRow; row <= maxRow; row += 1) {
    for (let column = minColumn; column <= maxColumn; column += 1) {
      const cellCenterX = column * EXPLORED_CELL_SIZE + EXPLORED_CELL_SIZE / 2;
      const cellCenterY = row * EXPLORED_CELL_SIZE + EXPLORED_CELL_SIZE / 2;
      const distanceX = cellCenterX - center.x;
      const distanceY = cellCenterY - center.y;
      if (distanceX * distanceX + distanceY * distanceY <= radiusSquared) {
        explored[row * columns + column] = 1;
      }
    }
  }
}

export function isExplored(explored: ExploredMap, worldX: number, worldY: number): boolean {
  const { columns, rows } = exploredGrid();
  const column = Math.floor(worldX / EXPLORED_CELL_SIZE);
  const row = Math.floor(worldY / EXPLORED_CELL_SIZE);
  if (column < 0 || column >= columns || row < 0 || row >= rows) {
    return false;
  }
  return explored[row * columns + column] === 1;
}

/** One projection for rendering and pointer picking, including radar crop and letterboxing. */
export function overviewTransform(
  canvas: { width: number; height: number },
  player: Point,
  options: CampusOverviewOptions = {},
  map = activeMap(),
): { scale: number; offsetX: number; offsetY: number } {
  const radius = Math.max(96, options.viewRadius ?? 320);
  const follow = options.followPlayer === true;
  const width = follow ? radius * 2 : map.width;
  const height = follow ? radius * 2 : map.height;
  const scale = Math.min(canvas.width / width, canvas.height / height);
  const centerX = follow ? Math.max(radius, Math.min(map.width - radius, player.x)) : map.width / 2;
  const centerY = follow
    ? Math.max(radius, Math.min(map.height - radius, player.y))
    : map.height / 2;
  return {
    scale,
    offsetX: canvas.width / 2 - centerX * scale,
    offsetY: canvas.height / 2 - centerY * scale,
  };
}

export function overviewPoint(
  canvas: { width: number; height: number },
  point: Point,
  player: Point,
  options: CampusOverviewOptions = {},
): Point | null {
  const { scale, offsetX, offsetY } = overviewTransform(canvas, player, options);
  const world = { x: (point.x - offsetX) / scale, y: (point.y - offsetY) / scale };
  const map = activeMap();
  return world.x >= 0 && world.y >= 0 && world.x <= map.width && world.y <= map.height
    ? world
    : null;
}

export function drawCampusOverview(
  canvas: HTMLCanvasElement,
  player: Point,
  image: CanvasImageSource,
  explored: ExploredMap,
  options: CampusOverviewOptions = {},
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const map = exploredGrid();
  const followPlayer = options.followPlayer === true;
  const { scale, offsetX, offsetY } = overviewTransform(canvas, player, options);
  const width = map.width;
  const height = map.height;
  const x = (worldX: number) => offsetX + worldX * scale;
  const y = (worldY: number) => offsetY + worldY * scale;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#101713';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (followPlayer) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, canvas.height);
    ctx.clip();
    ctx.drawImage(image, offsetX, offsetY, map.width * scale, map.height * scale);
  } else {
    ctx.drawImage(image, offsetX, offsetY, width * scale, height * scale);
  }

  ctx.fillStyle = '#020305';
  for (let row = 0; row < map.rows; row += 1) {
    for (let column = 0; column < map.columns; column += 1) {
      if (explored[row * map.columns + column] === 1) continue;
      const worldX = column * EXPLORED_CELL_SIZE;
      const worldY = row * EXPLORED_CELL_SIZE;
      ctx.fillRect(
        x(worldX),
        y(worldY),
        Math.ceil(EXPLORED_CELL_SIZE * scale) + 1,
        Math.ceil(EXPLORED_CELL_SIZE * scale) + 1,
      );
    }
  }

  const route = options.navigation;
  if (route?.target) {
    if (route.points.length > 1) {
      ctx.beginPath();
      route.points.forEach((p, i) => (i ? ctx.lineTo(x(p.x), y(p.y)) : ctx.moveTo(x(p.x), y(p.y))));
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#081b24';
      ctx.lineWidth = followPlayer ? 5 : 6;
      ctx.stroke();
      ctx.strokeStyle = '#75eaff';
      ctx.lineWidth = followPlayer ? 2.5 : 3;
      ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const px = x(route.target.x),
      py = y(route.target.y);
    const dx = px - canvas.width / 2,
      dy = py - canvas.height / 2;
    const length = Math.hypot(dx, dy);
    const radius = Math.min(canvas.width, canvas.height) / 2 - 16;
    const factor = followPlayer && length > radius ? radius / length : 1;
    const mx = followPlayer
      ? canvas.width / 2 + dx * factor
      : Math.max(12, Math.min(canvas.width - 12, px));
    const my = followPlayer
      ? canvas.height / 2 + dy * factor
      : Math.max(12, Math.min(canvas.height - 12, py));
    ctx.save();
    ctx.translate(mx, my);
    const offscreen = px !== mx || py !== my;
    if (offscreen) ctx.rotate(Math.atan2(py - my, px - mx) + Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(7, offscreen ? 7 : 0);
    ctx.lineTo(0, offscreen ? 3 : 9);
    ctx.lineTo(-7, offscreen ? 7 : 0);
    ctx.closePath();
    ctx.fillStyle =
      route.status === 'unreachable'
        ? '#ff8b83'
        : route.status === 'arrived'
          ? '#8cdeb2'
          : '#75eaff';
    ctx.strokeStyle = '#081b24';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  for (const gate of activeMap().gates) {
    if (!isExplored(explored, gate.x, gate.y)) continue;
    ctx.beginPath();
    ctx.arc(x(gate.x), y(gate.y), gate.role === 'extraction' ? 5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = gate.role === 'extraction' ? '#8cdeb2' : '#d3c08d';
    ctx.fill();
    if (!followPlayer) {
      ctx.font = '11px sans-serif';
      ctx.fillText(gate.name, x(gate.x) + 7, y(gate.y) - 5);
    }
  }

  const layout = activeMap();
  const landmarks = [
    ...(layout.questChest ? [{ ...layout.questChest, name: '手记宝箱' }] : []),
    ...(layout.chapterTwoPoints
      ? [
          { ...layout.chapterTwoPoints.campusMap, name: '教学区公告栏' },
          { ...layout.chapterTwoPoints.siyuanKey, name: '思源楼东侧' },
        ]
      : []),
    ...layout.lootZones
      .filter((zone) => ['east-garden', 'central-lawn'].includes(zone.id))
      .map((zone) => ({
        x: zone.x + zone.width / 2,
        y: zone.y + zone.height / 2,
        name: zone.id === 'east-garden' ? '芳华园搜寻区' : '中心广场搜寻区',
      })),
  ];
  for (const landmark of options.storyMarkers ? [] : landmarks) {
    if (!isExplored(explored, landmark.x, landmark.y)) continue;
    ctx.fillStyle = '#ddbd7a';
    ctx.fillRect(x(landmark.x) - 2, y(landmark.y) - 2, 5, 5);
    if (!followPlayer) {
      ctx.font = '11px sans-serif';
      ctx.fillText(landmark.name, x(landmark.x) + 7, y(landmark.y) + 10);
    }
  }

  // Known story clues remain visible over unexplored areas so a new chapter has a destination.
  for (const marker of options.storyMarkers ?? []) {
    if (marker.status === 'inactive') continue;
    if (marker.status !== 'active' && !isExplored(explored, marker.x, marker.y)) continue;
    ctx.fillStyle =
      marker.status === 'active' ? '#f5ce77' : marker.status === 'done' ? '#83bc9f' : '#899baf';
    ctx.beginPath();
    ctx.moveTo(x(marker.x), y(marker.y) - 5);
    ctx.lineTo(x(marker.x) + 5, y(marker.y));
    ctx.lineTo(x(marker.x), y(marker.y) + 5);
    ctx.lineTo(x(marker.x) - 5, y(marker.y));
    ctx.closePath();
    ctx.fill();
    if (!followPlayer) {
      ctx.font = '11px sans-serif';
      ctx.fillText(
        `${marker.status === 'active' && marker.id === options.navigationTargetId ? '当前线索 · ' : ''}${marker.title}`,
        x(marker.x) + 8,
        y(marker.y) - 7,
      );
    }
  }

  for (const teammate of options.teammates ?? []) {
    ctx.beginPath();
    ctx.arc(x(teammate.position.x), y(teammate.position.y), 4, 0, Math.PI * 2);
    ctx.fillStyle = '#78c4ee';
    ctx.fill();
    if (!followPlayer) {
      ctx.font = '11px sans-serif';
      ctx.fillText(teammate.name, x(teammate.position.x) + 7, y(teammate.position.y) - 5);
    }
  }

  const navigationTarget = options.navigationTarget;
  if (navigationTarget) {
    ctx.save();
    ctx.strokeStyle = '#f5ce77';
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = Math.max(1.5, scale * 3);
    ctx.setLineDash([Math.max(4, scale * 9), Math.max(3, scale * 7)]);
    ctx.beginPath();
    ctx.moveTo(x(player.x), y(player.y));
    ctx.lineTo(x(navigationTarget.x), y(navigationTarget.y));
    ctx.stroke();
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(x(player.x), y(player.y), 5, 0, Math.PI * 2);
  ctx.fillStyle = '#ffc767';
  ctx.fill();
  ctx.strokeStyle = '#111714';
  ctx.lineWidth = 2;
  ctx.stroke();
  if (options.playerAim !== undefined && Number.isFinite(options.playerAim)) {
    const angle = options.playerAim;
    const px = x(player.x);
    const py = y(player.y);
    const length = Math.max(9, scale * 28);
    const tipX = px + Math.cos(angle) * length;
    const tipY = py + Math.sin(angle) * length;
    const wing = Math.max(4, scale * 11);
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(
      tipX - Math.cos(angle - Math.PI / 6) * wing,
      tipY - Math.sin(angle - Math.PI / 6) * wing,
    );
    ctx.lineTo(
      tipX - Math.cos(angle + Math.PI / 6) * wing,
      tipY - Math.sin(angle + Math.PI / 6) * wing,
    );
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#111714';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  if (followPlayer) ctx.restore();
}
