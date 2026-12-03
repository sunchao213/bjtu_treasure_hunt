export const PLAY_MAP_IDS = ['campus', 'east-campus', 'teaching-sports'] as const;
export type PlayMapId = (typeof PLAY_MAP_IDS)[number];
export const PLAY_MAP_NAMES: Record<PlayMapId, string> = {
  campus: '南部校园',
  'east-campus': '东校区',
  'teaching-sports': '主校区教学运动区',
};
export const isFreeExplorationMap = (id: string): boolean =>
  id === 'east-campus' || id === 'teaching-sports';
export const STORY_COMPLETION_IDS = ['siyuan-code', 'siyuan-key', 'soothe-monster'] as const;
export const isPlayMapId = (value: unknown): value is PlayMapId =>
  PLAY_MAP_IDS.some((id) => id === value);
export function eastCampusProgress(completedIds: readonly string[]) {
  const completed = STORY_COMPLETION_IDS.filter((id) => completedIds.includes(id)).length;
  return {
    completed,
    total: STORY_COMPLETION_IDS.length,
    unlocked: completed === STORY_COMPLETION_IDS.length,
  };
}
export function canSelectMap(id: PlayMapId, completedIds: readonly string[]): boolean {
  return id === 'campus' || eastCampusProgress(completedIds).unlocked;
}
