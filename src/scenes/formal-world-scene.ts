import { controlHint } from '../modules/input/control-settings';
import { CampusView } from '../campus-3d/view';
import { UNITS_PER_METRE } from '../campus-3d/map';
import { DISTRICT_SCENE } from '../campus-3d/scene-config';
import { FormalWorld, type FormalWorldServices } from '../modules/world/formal-world';
import { FormalControls } from '../modules/world/formal-controls';
import type { TouchControls } from '../modules/world/touch-controls';
import {
  clearExploredMap,
  createExploredMap,
  drawCampusOverview,
  revealExploredArea,
  overviewPoint,
  isExplored,
} from '../modules/world/campus-overview';
import { MapNavigation } from '../modules/world/map-navigation';
import { activeMap } from '../config/play-map';
import formal from '../config/formal-campus.json';
import district from '../../assets-source/campus-3d/district/layout.json';
import east from '../../assets-source/campus-3d/east-campus/layout.json';
import teaching from '../../assets-source/campus-3d/teaching-sports/layout.json';
import '../formal-world.css';

interface SceneServices extends FormalWorldServices {
  touch: TouchControls;
  onReady?(): void;
  onLoadError?(message: string): void;
}

/** Production lifecycle, input and rendering; gameplay lives in FormalWorld. */
export class FormalWorldScene extends FormalWorld {
  view?: CampusView;
  private controls?: FormalControls;
  private readonly lifetime = new AbortController();
  private observer?: ResizeObserver;
  private animation = 0;
  private contextLost = false;
  private disposed = false;
  private explored = createExploredMap();
  private navigation?: MapNavigation;
  private mapRaid: string | null = null;
  private overviewImage?: HTMLCanvasElement;
  private cameraControls?: HTMLElement;
  private objective?: HTMLElement;

  constructor(private readonly sceneServices: SceneServices) {
    super(sceneServices);
  }
  async start(): Promise<void> {
    const parent = document.getElementById('game-canvas')!;
    try {
      // Let mobile orientation and visualViewport sizing settle before WebGL measures the canvas.
      for (let frame = 0; frame < 30 && (!parent.clientWidth || !parent.clientHeight); frame += 1) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        if (this.disposed) return;
      }
      const map = activeMap();
      this.view = new CampusView(parent, true, {
        ...DISTRICT_SCENE,
        area:
          map.id === 'teaching-sports'
            ? 'teaching-sports'
            : map.id === 'east-campus'
              ? 'east'
              : 'district',
        overview: map.id === 'teaching-sports' ? teaching.overview : undefined,
        name: map.title,
        modelUrl:
          map.id === 'teaching-sports'
            ? 'assets/models/bjtu-teaching-sports/teaching-sports.glb'
            : map.id === 'east-campus'
              ? 'assets/models/bjtu-east-campus/east-campus.glb'
              : DISTRICT_SCENE.modelUrl,
        trees:
          map.id === 'teaching-sports'
            ? teaching.trees
            : map.id === 'east-campus'
              ? east.trees
              : district.trees,
        roads:
          map.id === 'teaching-sports'
            ? [...teaching.roads, ...teaching.paths]
            : map.id === 'east-campus'
              ? [...east.roads, ...east.paths]
              : DISTRICT_SCENE.roads,
        map: {
          ...DISTRICT_SCENE.map,
          id: map.id,
          width: map.width,
          height: map.height,
          playerRadius: map.playerRadius,
          playerSpeed: map.playerSpeed,
          bounds: { x: 30, y: 35, width: map.width - 60, height: map.height - 70 },
          chests: [],
          spawn: map.spawn,
          extraction: map.extraction,
          obstacles: map.obstacles,
        },
        lamps: map.lamps,
        markers: map.hasStory
          ? [
              { ...formal.stone, kind: 'stele' },
              { ...formal.chapterTwoPoints.campusMap, kind: 'board' },
              { ...formal.chapterTwoPoints.siyuanKey, kind: 'door' },
              { ...formal.chapterThreePoints.record, kind: 'record' },
            ]
          : [],
      });
      await this.view.init();
      if (this.disposed) return;
      this.controls = new FormalControls(
        this.view,
        this.sceneServices.touch,
        () => this.inputEnabled(),
        () => document.getElementById('open-raid-settings')?.click(),
        () => document.getElementById('app')?.dataset.bagOpen === 'true',
      );
      const canvas = this.view.renderer.domElement;
      canvas.addEventListener(
        'webglcontextlost',
        (event) => {
          event.preventDefault();
          this.contextLost = true;
          this.services.controller.pause();
          this.clearInteractions();
          document.getElementById('open-raid-settings')?.click();
          this.services.notify('画面连接中断，正在恢复三维校园…');
        },
        { signal: this.lifetime.signal },
      );
      canvas.addEventListener(
        'webglcontextrestored',
        () => {
          this.contextLost = false;
          this.view?.restore();
          this.clearInteractions();
          this.services.notify('三维校园已恢复，请在设置中点击继续游戏。');
          document.getElementById('open-raid-settings')?.click();
        },
        { signal: this.lifetime.signal },
      );
      document.addEventListener(
        'visibilitychange',
        () => {
          if (document.hidden) {
            this.services.controller.pause();
            this.services.controller.cancelExtraction();
            this.clearInteractions();
            document.getElementById('open-raid-settings')?.click();
          } else if (['active', 'extracting'].includes(this.services.controller.getView().phase))
            document.getElementById('open-raid-settings')?.click();
        },
        { signal: this.lifetime.signal },
      );
      this.cameraControls = document.createElement('div');
      this.cameraControls.className = 'formal-camera-controls';
      this.cameraControls.innerHTML =
        '<button type="button" id="camera-overview">区域总览</button><button type="button" id="camera-reset">重置镜头</button>';
      parent.after(this.cameraControls);
      this.objective = document.createElement('div');
      this.objective.className = 'formal-story-objective';
      this.objective.innerHTML =
        '<span>思源记录册 · 当前线索</span><strong></strong><small></small>';
      document.querySelector('.raid-hud-left')!.append(this.objective);
      document.getElementById('camera-overview')!.onclick = () => {
        this.clearInteractions();
        const overview = this.view!.toggleOverview();
        document.getElementById('camera-overview')!.textContent = overview
          ? '返回人物'
          : '区域总览';
      };
      document.getElementById('camera-reset')!.onclick = () => {
        this.clearInteractions();
        this.view!.resetCamera();
      };
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(parent);
      this.overviewImage = this.makeOverview();
      this.bindMapNavigation();
      let previous = performance.now(),
        mapAt = 0;
      const loop = (now: number) => {
        if (this.disposed) return;
        const delta = Math.max(0, Math.min(100, now - previous));
        previous = now;
        if (!this.contextLost) {
          const input = this.controls!.read(this.position, this.aim);
          this.tick(delta, {
            ...input,
            camera: this.services.network?.isInRoom()
              ? this.view!.cameraSnapshot(this.lighting.enabled && this.lighting.battery > 0)
              : undefined,
          });
          this.view!.render(this.frame(), now, delta);
          this.cameraControls!.hidden = !!this.services.spectating?.();
          this.sceneServices.touch.finishFrame();
          if (now - mapAt > 100) {
            this.drawMaps();
            mapAt = now;
          }
        }
        this.animation = requestAnimationFrame(loop);
      };
      this.animation = requestAnimationFrame(loop);
      this.sceneServices.onReady?.();
    } catch (error) {
      if (this.disposed) return;
      console.error('Campus initialization failed', error);
      this.view?.dispose();
      this.view = undefined;
      this.sceneServices.onLoadError?.('三维校园加载失败，请重新加载；装备和仓库尚未带入。');
    }
  }
  private inputEnabled(): boolean {
    return (
      this.canResume() &&
      !this.services.controller.isPaused() &&
      ['active', 'extracting'].includes(this.services.controller.getView().phase) &&
      !document.querySelector('dialog[open]') &&
      !document.getElementById('game-page')?.hidden
    );
  }
  canResume(): boolean {
    return !this.contextLost && !document.hidden;
  }
  resize(): void {
    this.view?.resize();
  }
  captureMouse(): void {
    this.controls?.captureMouse();
  }
  releaseMouse(): void {
    this.controls?.releaseMouse();
  }
  override clearInteractions(preserveMouse = false): void {
    super.clearInteractions();
    this.controls?.clear(preserveMouse);
  }
  private makeOverview(): HTMLCanvasElement {
    const image = document.createElement('canvas');
    const map = activeMap();
    const layout =
      map.id === 'teaching-sports' ? teaching : map.id === 'east-campus' ? east : district;
    image.width = Math.ceil(map.width / 4);
    image.height = Math.ceil(map.height / 4);
    const ctx = image.getContext('2d')!;
    ctx.scale(0.25, 0.25);
    ctx.fillStyle = map.id === 'teaching-sports' ? '#080f21' : '#29462e';
    ctx.fillRect(0, 0, map.width, map.height);
    if (map.id === 'teaching-sports') {
      ctx.fillStyle = '#29462e';
      for (const ground of teaching.ground) {
        ctx.beginPath();
        ground.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const road of [...layout.roads, ...layout.paths]) {
      ctx.strokeStyle = road.width >= 90 ? '#4a5669' : '#867c66';
      ctx.lineWidth = road.width;
      ctx.beginPath();
      road.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    }
    ctx.fillStyle = '#1b4051';
    ctx.beginPath();
    (map.id === 'campus' ? district.lake : []).forEach((p, i) =>
      i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y),
    );
    ctx.closePath();
    ctx.fill();
    if (map.id === 'east-campus' || map.id === 'teaching-sports') {
      const sports = map.id === 'teaching-sports' ? teaching : east;
      ctx.fillStyle = '#98594d';
      ctx.beginPath();
      ctx.roundRect(
        sports.track.x,
        sports.track.y,
        sports.track.width,
        sports.track.height,
        sports.track.radius,
      );
      ctx.fill();
      ctx.fillStyle = '#537e4b';
      const pitch = sports.track.pitch;
      ctx.fillRect(pitch.x, pitch.y, pitch.width, pitch.height);
      ctx.fillStyle = '#477c92';
      for (const court of sports.courts) ctx.fillRect(court.x, court.y, court.width, court.height);
      ctx.strokeStyle = '#18252b';
      ctx.lineWidth = 6;
      for (const segment of map.id === 'east-campus'
        ? [...east.courtFence.segments, east.courtFence.openLeaf]
        : []) {
        ctx.beginPath();
        ctx.moveTo(segment.a.x, segment.a.y);
        ctx.lineTo(segment.b.x, segment.b.y);
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#a3aaa0';
    for (const building of layout.buildings) {
      for (const b of building.blocks) {
        if ('footprint' in b && b.footprint) {
          ctx.beginPath();
          b.footprint.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
          ctx.fill();
        } else ctx.fillRect(b.x, b.y, b.width, b.height);
      }
    }
    return image;
  }
  private bindMapNavigation(): void {
    const options = { signal: this.lifetime.signal };
    for (const id of ['campus-overview', 'campus-map-expanded']) {
      const canvas = document.getElementById(id) as HTMLCanvasElement | null;
      canvas?.addEventListener(
        'click',
        (event) => {
          const raid = this.services.controller.getView();
          if (!['active', 'extracting'].includes(raid.phase) || this.services.spectating?.())
            return;
          const box = canvas.getBoundingClientRect();
          if (!box.width || !box.height) return;
          const point = overviewPoint(
            canvas,
            {
              x: ((event.clientX - box.left) * canvas.width) / box.width,
              y: ((event.clientY - box.top) * canvas.height) / box.height,
            },
            this.position,
            { followPlayer: id === 'campus-overview' && !!raid.raidId },
          );
          if (!point) return;
          // A click can arrive before the first map frame of a new raid.
          if (this.mapRaid !== raid.raidId) this.drawMaps();
          const canMark = (p: { x: number; y: number }) => isExplored(this.explored, p.x, p.y);
          if (!canMark(point)) {
            this.services.notify('请先探索该区域，只能在地图亮区标点。');
            return;
          }
          this.navigation ??= new MapNavigation(activeMap());
          const previous = this.navigation.snapshot();
          const route = this.navigation.setTarget(this.position, point, canMark);
          if (route === previous) {
            this.services.notify('附近可通行处尚未探索，请在地图亮区重新标点。');
            return;
          }
          this.services.notify(
            route.status === 'unreachable'
              ? '该标点暂时无法到达，请重新选择位置。'
              : route.adjusted
                ? '标点已移到附近可通行处，沿蓝色路线前往。'
                : '已标点，沿蓝色路线前往。',
          );
          this.drawMaps();
        },
        options,
      );
    }
    document.getElementById('clear-map-waypoint')?.addEventListener(
      'click',
      () => {
        this.navigation?.clear();
        this.drawMaps();
      },
      options,
    );
  }
  refreshMaps(): void {
    this.drawMaps();
  }
  private drawMaps(): void {
    if (!this.overviewImage) return;
    const raidId = this.services.controller.getView().raidId;
    if (this.objective) {
      this.objective.hidden =
        !raidId || !['active', 'extracting'].includes(this.services.controller.getView().phase);
      const objective = this.storyObjective();
      this.objective.querySelector('strong')!.textContent = objective.title;
      this.objective.querySelector('small')!.textContent = controlHint(objective.hint);
    }
    if (raidId !== this.mapRaid) {
      clearExploredMap(this.explored);
      this.mapRaid = raidId;
      this.navigation?.clear();
    }
    const inRaid = ['active', 'extracting'].includes(this.services.controller.getView().phase);
    if (!inRaid) this.navigation?.clear();
    const navigation = this.navigation?.update(this.position, performance.now());
    const status = document.getElementById('map-navigation-status');
    if (status)
      status.textContent = !inRaid
        ? '进入探索后，可在地图亮区标点'
        : !navigation?.target
          ? '点击大小地图亮区标点'
          : navigation.status === 'unreachable'
            ? '此处无法到达，请重新标点'
            : navigation.status === 'arrived'
              ? '已到达标点'
              : `沿蓝色路线前往 · ${Math.ceil(navigation.distance / UNITS_PER_METRE)} 米`;
    const clear = document.getElementById('clear-map-waypoint') as HTMLButtonElement | null;
    if (clear) clear.disabled = !navigation?.target;
    revealExploredArea(this.explored, this.position);
    const mask = raidId ? this.explored : new Uint8Array(this.explored.length).fill(1);
    const teammates = [...this.teammates.values()].map((p) => ({
      position: p.position,
      name: p.name,
    }));
    const markers = this.storyMarkers();
    const activeMarker = markers.find((marker) => marker.status === 'active');
    const extraction = activeMap().extraction;
    const navigationTarget = activeMarker
      ? { x: activeMarker.x, y: activeMarker.y }
      : { x: extraction.x + extraction.width / 2, y: extraction.y + extraction.height / 2 };
    for (const id of ['campus-overview', 'campus-map-expanded']) {
      const canvas = document.getElementById(id) as HTMLCanvasElement | null;
      if (canvas) {
        if (id === 'campus-map-expanded') {
          if (!document.querySelector<HTMLDialogElement>('#campus-map-dialog')?.open) continue;
          const ratio = Math.min(devicePixelRatio || 1, 2);
          const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
          const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }
        }
        drawCampusOverview(canvas, this.position, this.overviewImage, mask, {
          followPlayer: id === 'campus-overview' && !!raidId,
          teammates,
          storyMarkers: this.mapStoryMarkers(),
          navigationTargetId: activeMarker?.id,
          navigation,
          playerAim: this.aim,
          navigationTarget: raidId && !navigation?.target ? navigationTarget : undefined,
        });
      }
    }
  }
  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.animation);
    this.lifetime.abort();
    this.observer?.disconnect();
    this.controls?.dispose();
    this.view?.dispose();
    this.cameraControls?.remove();
    this.objective?.remove();
    super.dispose();
  }
}
