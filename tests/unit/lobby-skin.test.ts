import { describe, expect, it } from 'vitest';
import { renderLobbyAvatar } from '../../src/modules/ui/lobby-avatar';
import { mountShell } from '../../src/modules/ui/reference-shell';
import { DEFAULT_SKIN_ID, SKIN_DEFINITIONS } from '../../src/modules/save/persistent-save';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function avatarElements() {
  let source: string | null = 'old-preview.png';
  const canvas = { dataset: {} } as HTMLElement;
  const avatar = {
    hidden: true,
    getAttribute: (name: string) => (name === 'src' ? source : null),
    removeAttribute: (name: string) => {
      if (name === 'src') source = null;
    },
    set src(value: string) {
      source = value;
    },
    get src() {
      return source ?? '';
    },
  } as unknown as HTMLImageElement;
  return { canvas, avatar, source: () => source };
}

describe('大厅皮肤展示', () => {
  it('默认校服沿用大厅背景角色并隐藏叠加预览', () => {
    const { canvas, avatar, source } = avatarElements();

    renderLobbyAvatar(canvas, avatar, DEFAULT_SKIN_ID);

    expect(canvas.dataset.playerSkin).toBe(DEFAULT_SKIN_ID);
    expect(avatar.hidden).toBe(true);
    expect(source()).toBeNull();
  });

  it('已装备的非默认皮肤显示对应预览图', () => {
    for (const skin of SKIN_DEFINITIONS.filter((entry) => entry.id !== DEFAULT_SKIN_ID)) {
      const { canvas, avatar, source } = avatarElements();

      renderLobbyAvatar(canvas, avatar, skin.id);

      expect(canvas.dataset.playerSkin).toBe(skin.id);
      expect(avatar.hidden).toBe(false);
      expect(source()).toContain(`${skin.id}-lobby.png`);
    }
  });

  it('大厅挂载皮肤图像和移除静态角色后的背景图层', () => {
    const root = { innerHTML: '' } as unknown as HTMLElement;
    mountShell(root);
    expect(root.innerHTML).toContain(
      '<img id="lobby-player-avatar" class="v19-player-avatar" alt="" aria-hidden="true" hidden',
    );

    const css = readFileSync(
      fileURLToPath(new URL('../../src/style.css', import.meta.url)),
      'utf8',
    );
    expect(css).toContain('lobby-v19-background-no-player.png');
    expect(css).toContain('.v19-lobby-canvas[data-player-skin]');

    const background = readFileSync(
      fileURLToPath(
        new URL('../../public/assets/ui/lobby-v19-background-no-player.png', import.meta.url),
      ),
    );
    expect(background.length).toBeGreaterThan(0);
  });
});
