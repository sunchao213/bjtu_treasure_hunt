import campus from './formal-campus.json';
import type { PlayMapId } from './map-access';
import type { Point } from '../shared/types/game';

export const CAMPUS_INVESTIGATION_SITES = [
  {
    ...campus.stone,
    id: 'minghu-stele',
    mapId: 'campus',
    kind: 'stele',
    title: '明湖石碑',
    text: '湖风把一片银杏叶吹到碑脚。叶脉在手电光下分成两岔，其中一岔恰好贴着石碑背面的旧刻痕。你把这个位置记了下来。',
  },
  {
    id: 'east-campus-south-road',
    mapId: 'east-campus',
    kind: 'investigation',
    x: 2360,
    y: 4890,
    title: '东校区南门外横路',
    text: '校门外的横路比旧图上画得更长。路缘那道褪色的白线绕开了门柱，你沿着它走到转角，把新路线补进了记事本。',
  },
  {
    id: 'east-campus-stands',
    mapId: 'east-campus',
    kind: 'investigation',
    x: 1710,
    y: 576,
    title: '东校区运动场看台',
    text: '从看台边能望见跑道尽头。远处两盏灯依次熄灭，间隔和白天记录里的巡查时间对不上。你记下了灯光的方向。',
  },
  {
    id: 'mechanical-lab-east',
    mapId: 'teaching-sports',
    kind: 'investigation',
    x: 3600,
    y: 2176,
    title: '机械实验室东侧',
    text: '机械实验室东墙下有一排落满灰的样本标签。最外侧那张只剩一个日期，旁边却多了一道新划痕。你照着原样抄进了记录。',
  },
  {
    id: 'yifu-foyer-old-clock',
    mapId: 'teaching-sports',
    kind: 'investigation',
    x: 2594,
    y: 1816,
    title: '逸夫教学楼门厅外 · 旧挂钟',
    text: '玻璃门厅外的旧挂钟停住了。秒针没有动，玻璃上的倒影却像是往前跳了一格。你记下指针的位置，合上记事本。',
  },
] as const satisfies readonly (Point & {
  id: string;
  mapId: PlayMapId;
  kind: 'stele' | 'investigation';
  title: string;
  text: string;
})[];

export type CampusInvestigationSite = (typeof CAMPUS_INVESTIGATION_SITES)[number];
