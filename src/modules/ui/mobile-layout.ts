/** Use the primary input device, not desktop window width, to enable touch UI. */
export const isTouchLayout = (): boolean => matchMedia('(pointer: coarse)').matches;
export const isPortraitTouch = (width: number, height: number, touch: boolean): boolean =>
  touch && height > width;

export function landscapeSize(width: number, height: number, touch: boolean) {
  return { width, height, rotated: isPortraitTouch(width, height, touch) };
}

export function fitMobileStage(width: number, height: number) {
  const scale = Math.min(width / 1280, height / 720);
  return {
    scale,
    left: (width - 1280 * scale) / 2,
    top: (height - 720 * scale) / 2,
  };
}

/** Inverse of the clockwise CSS rotation, shared by both touch joysticks. */
export function localTouchDelta(x: number, y: number, rotated: boolean) {
  return rotated ? { x: y, y: -x } : { x, y };
}

export function bindMobileLayout(app: HTMLElement, onChange: () => void): () => void {
  const root = document.documentElement;
  const query = matchMedia('(pointer: coarse)');
  let previous = '';
  const sync = () => {
    const viewport = window.visualViewport;
    const width = viewport?.width ?? innerWidth;
    const height = viewport?.height ?? innerHeight;
    const size = landscapeSize(width, height, query.matches);
    const signature = `${width}:${height}:${query.matches}:${viewport?.offsetTop}:${viewport?.offsetLeft}`;
    if (signature === previous) return;
    previous = signature;
    root.dataset.touch = String(query.matches);
    root.dataset.rotated = String(size.rotated);
    root.dataset.compact = String(!query.matches && size.height < 350);
    app.dataset.mobile = String(query.matches);
    const fit = fitMobileStage(width, height);
    const stageWidth = query.matches ? 1280 : size.width;
    const stageHeight = query.matches ? 720 : size.height;
    const viewX = query.matches ? fit.left : (viewport?.offsetLeft ?? 0);
    const viewY = query.matches ? fit.top : (viewport?.offsetTop ?? 0);
    for (const [name, value] of Object.entries({
      'viewport-width': width,
      'viewport-height': height,
      'game-width': stageWidth,
      'game-height': stageHeight,
      'mobile-scale': query.matches ? fit.scale : 1,
      'view-x': viewX,
      'view-y': viewY,
    }))
      root.style.setProperty(`--${name}`, `${value}px`);
    onChange();
  };
  window.addEventListener('resize', sync);
  window.visualViewport?.addEventListener('resize', sync);
  window.visualViewport?.addEventListener('scroll', sync);
  screen.orientation?.addEventListener('change', sync);
  document.addEventListener('fullscreenchange', sync);
  query.addEventListener('change', sync);
  sync();
  return () => {
    window.removeEventListener('resize', sync);
    window.visualViewport?.removeEventListener('resize', sync);
    window.visualViewport?.removeEventListener('scroll', sync);
    screen.orientation?.removeEventListener('change', sync);
    document.removeEventListener('fullscreenchange', sync);
    query.removeEventListener('change', sync);
  };
}

export async function requestLandscape(): Promise<void> {
  if (!isTouchLayout()) return;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
  } catch {
    // iOS and embedded browsers keep using the CSS landscape layout.
  }
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (direction: string) => Promise<void>;
    };
    await orientation?.lock?.('landscape');
  } catch {
    // Orientation lock is optional; neither failure blocks starting a raid.
  }
}
