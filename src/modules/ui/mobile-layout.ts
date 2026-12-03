export function isTouchDevice(
  pointerCoarse: boolean,
  maxTouchPoints: number,
  userAgent: string,
  platform: string,
) {
  if (/android|iphone|ipad|ipod|mobile/i.test(userAgent)) return true;
  if (platform === 'MacIntel' && maxTouchPoints > 1) return true;
  if (/windows nt|macintosh|x11|linux x86_64/i.test(userAgent)) return false;
  return pointerCoarse;
}

/** Prefer touch hardware and mobile browser signals over viewport width. */
export const isTouchLayout = (): boolean =>
  isTouchDevice(
    matchMedia('(pointer: coarse)').matches,
    navigator.maxTouchPoints,
    navigator.userAgent,
    navigator.platform,
  );

/** Touch end events that should activate a button in embedded mobile WebViews. */
export function isTouchActivationEvent(eventType: string, pointerType = ''): boolean {
  return eventType === 'touchend' || (eventType === 'pointerup' && pointerType === 'touch');
}
export const isPortraitTouch = (width: number, height: number, touch: boolean): boolean =>
  touch && height > width;

/** Android WebView escape hatch for browsers that lack Web Locks. */
export function androidChromeIntentUrl(href: string): string | null {
  try {
    const target = new URL(href);
    if (target.protocol !== 'https:') return null;
    return `intent://${target.host}${target.pathname}${target.search}#Intent;scheme=https;package=com.android.chrome;end`;
  } catch {
    return null;
  }
}

export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export function readSafeAreaInsets(): SafeAreaInsets {
  const style = getComputedStyle(document.documentElement);
  const value = (name: string) => Number.parseFloat(style.getPropertyValue(name)) || 0;
  return {
    top: value('--safe-top'),
    right: value('--safe-right'),
    bottom: value('--safe-bottom'),
    left: value('--safe-left'),
  };
}

export function landscapeSize(width: number, height: number, touch: boolean) {
  return { width, height, rotated: isPortraitTouch(width, height, touch) };
}

export function fitMobileStage(
  width: number,
  height: number,
  insets: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 },
  rotated = false,
) {
  const availableWidth = Math.max(0, width - insets.left - insets.right);
  const availableHeight = Math.max(0, height - insets.top - insets.bottom);
  if (rotated) {
    const scale = Math.min(availableWidth / 720, availableHeight / 1280);
    return {
      scale,
      left: insets.left + (availableWidth + 720 * scale) / 2,
      top: insets.top + (availableHeight - 1280 * scale) / 2,
    };
  }
  const scale = Math.min(availableWidth / 1280, availableHeight / 720);
  return {
    scale,
    left: insets.left + (availableWidth - 1280 * scale) / 2,
    top: insets.top + (availableHeight - 720 * scale) / 2,
  };
}

/** CSS `scale()` takes a unitless number; viewport positions and sizes use pixels. */
export function mobileLayoutStyleValue(name: string, value: number): string {
  return name === 'mobile-scale' ? String(value) : `${value}px`;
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
    const touch = isTouchDevice(
      query.matches,
      navigator.maxTouchPoints,
      navigator.userAgent,
      navigator.platform,
    );
    const size = landscapeSize(width, height, touch);
    const insets = touch ? readSafeAreaInsets() : undefined;
    const signature = `${width}:${height}:${touch}:${viewport?.offsetTop}:${viewport?.offsetLeft}:${JSON.stringify(insets)}`;
    if (signature === previous) return;
    previous = signature;
    root.dataset.touch = String(touch);
    root.dataset.rotated = String(size.rotated);
    root.dataset.compact = String(!touch && size.height < 350);
    app.dataset.mobile = String(touch);
    const fit = fitMobileStage(width, height, insets, size.rotated);
    const touchScale = touch ? 1 / fit.scale : 1;
    for (const [name, value] of Object.entries({
      'touch-stick-size': 132 * touchScale,
      'touch-stick-knob-size': 44 * touchScale,
      'touch-action-width': 88 * touchScale,
      'touch-action-height': 76 * touchScale,
      'touch-action-gap': 8 * touchScale,
      'touch-action-font': 15 * touchScale,
      'touch-arrow-font': 16 * touchScale,
      'touch-control-gap': 14 * touchScale,
      'touch-control-edge': 10 * touchScale,
      'touch-backpack-size': 64 * touchScale,
      'touch-backpack-left': 18 * touchScale,
      'touch-backpack-top': 58 * touchScale,
      'touch-inventory-top': 136 * touchScale,
    }))
      root.style.setProperty(`--${name}`, `${value}px`);
    const stageWidth = touch ? 1280 : size.width;
    const stageHeight = touch ? 720 : size.height;
    const viewX = touch ? (viewport?.offsetLeft ?? 0) + fit.left : (viewport?.offsetLeft ?? 0);
    const viewY = touch ? (viewport?.offsetTop ?? 0) + fit.top : (viewport?.offsetTop ?? 0);
    for (const [name, value] of Object.entries({
      'viewport-width': width,
      'viewport-height': height,
      'game-width': stageWidth,
      'game-height': stageHeight,
      'view-x': viewX,
      'view-y': viewY,
    }))
      root.style.setProperty(`--${name}`, mobileLayoutStyleValue(name, value));
    root.style.setProperty('--mobile-scale', String(touch ? fit.scale : 1));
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
