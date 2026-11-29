export const PLAY_MAP_IDS = ['campus', 'east-campus'] as const;
export type PlayMapId = (typeof PLAY_MAP_IDS)[number];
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
