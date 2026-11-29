import { assetUrl } from '../../app/asset-url';
import { DEFAULT_SKIN_ID, type SkinId } from '../save/persistent-save';

/** Keep the lobby portrait and its background layer in sync with the equipped skin. */
export function renderLobbyAvatar(
  canvas: HTMLElement,
  avatar: HTMLImageElement,
  skinId: SkinId,
): void {
  canvas.dataset.playerSkin = skinId;
  if (skinId === DEFAULT_SKIN_ID) {
    avatar.hidden = true;
    avatar.removeAttribute('src');
    return;
  }

  const source = assetUrl(`assets/characters/skins/${skinId}-lobby.png`);
  if (avatar.getAttribute('src') !== source) avatar.src = source;
  avatar.hidden = false;
}
