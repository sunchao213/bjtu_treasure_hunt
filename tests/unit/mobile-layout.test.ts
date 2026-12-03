import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bindMobileLayout,
  androidChromeIntentUrl,
  fitMobileStage,
  isTouchActivationEvent,
  isTouchDevice,
  isPortraitTouch,
  landscapeSize,
  localTouchDelta,
  mobileLayoutStyleValue,
} from '../../src/modules/ui/mobile-layout';

afterEach(() => vi.unstubAllGlobals());
describe('mobile landscape coordinates', () => {
  it('recognizes WebView touch releases without treating mouse events as taps', () => {
    expect(isTouchActivationEvent('pointerup', 'touch')).toBe(true);
    expect(isTouchActivationEvent('touchend')).toBe(true);
    expect(isTouchActivationEvent('pointerup', 'mouse')).toBe(false);
    expect(isTouchActivationEvent('click')).toBe(false);
  });
  it('builds a Chrome intent for secure Android WebViews while refusing insecure URLs', () => {
    expect(androidChromeIntentUrl('https://game.example/raid?map=east#night')).toBe(
      'intent://game.example/raid?map=east#Intent;scheme=https;package=com.android.chrome;end',
    );
    expect(androidChromeIntentUrl('http://game.example/')).toBeNull();
  });
  it('writes a dimensionless CSS scale so the real mobile artboard fits its viewport', () => {
    const styles = new Map<string, string>();
    const events = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const root = {
      dataset: {},
      style: { setProperty: (name: string, value: string) => styles.set(name, value) },
    };
    vi.stubGlobal('document', { documentElement: root, ...events });
    vi.stubGlobal('window', {
      ...events,
      visualViewport: { width: 844, height: 390, offsetLeft: 0, offsetTop: 0, ...events },
    });
    vi.stubGlobal('screen', { orientation: events });
    vi.stubGlobal('navigator', {
      userAgent: 'Android Mobile',
      platform: 'Linux armv8l',
      maxTouchPoints: 1,
    });
    vi.stubGlobal('matchMedia', () => ({ matches: true, ...events }));
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '0' }));
    const app = { dataset: {} } as HTMLElement;
    const dispose = bindMobileLayout(app, vi.fn());
    expect(root.dataset).toMatchObject({ touch: 'true' });
    expect(styles.get('--mobile-scale')).toBe(String(390 / 720));
    expect(
      Number.parseFloat(styles.get('--touch-action-width')!) * Number(styles.get('--mobile-scale')),
    ).toBeCloseTo(88);
    expect(
      Number.parseFloat(styles.get('--touch-backpack-size')!) *
        Number(styles.get('--mobile-scale')),
    ).toBeCloseTo(64);
    expect(styles.get('--game-width')).toBe('1280px');
    const scale = Number(styles.get('--mobile-scale'));
    expect(1280 * scale + parseFloat(styles.get('--view-x')!)).toBeLessThanOrEqual(844);
    expect(720 * scale + parseFloat(styles.get('--view-y')!)).toBeLessThanOrEqual(390);
    dispose();
  });
  it('keeps the full game artboard visible in portrait WebViews', () => {
    const styles = new Map<string, string>();
    const events = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const root = {
      dataset: {},
      style: { setProperty: (name: string, value: string) => styles.set(name, value) },
    };
    vi.stubGlobal('document', { documentElement: root, ...events });
    vi.stubGlobal('window', {
      ...events,
      visualViewport: { width: 390, height: 844, offsetLeft: 0, offsetTop: 0, ...events },
    });
    vi.stubGlobal('screen', { orientation: events });
    vi.stubGlobal('navigator', {
      userAgent: 'MicroMessenger Android Mobile',
      platform: 'Linux armv8l',
      maxTouchPoints: 1,
    });
    vi.stubGlobal('matchMedia', () => ({ matches: true, ...events }));
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '0' }));
    const app = { dataset: {} } as HTMLElement;
    const dispose = bindMobileLayout(app, vi.fn());
    expect(root.dataset).toMatchObject({ touch: 'true', rotated: 'true' });
    expect(styles.get('--mobile-scale')).toBe(String(390 / 720));
    expect(styles.get('--view-x')).toBe('390px');
    expect(Number.parseFloat(styles.get('--view-y')!)).toBeCloseTo(75.33, 2);
    dispose();
  });
  it('detects touch hardware and mobile WebViews with fine or missing pointer data', () => {
    expect(isTouchDevice(true, 0, 'Mozilla/5.0 (iPhone) AppleWebKit', 'iPhone')).toBe(true);
    expect(isTouchDevice(false, 0, 'Mozilla/5.0 (iPad) AppleWebKit', 'iPad')).toBe(true);
    expect(isTouchDevice(false, 0, 'Mozilla/5.0 (Linux; Android 14) Mobile', 'Linux armv8l')).toBe(
      true,
    );
    expect(isTouchDevice(false, 5, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32')).toBe(
      false,
    );
    expect(isTouchDevice(true, 0, 'Mozilla/5.0 (Macintosh; Intel Mac OS X)', 'MacIntel')).toBe(
      false,
    );
    expect(isTouchDevice(false, 5, 'Mozilla/5.0 (Macintosh)', 'MacIntel')).toBe(true);
    expect(isTouchDevice(false, 0, 'Mozilla/5.0 (X11; Linux x86_64)', 'Linux x86_64')).toBe(false);
  });
  it('preserves physical viewport dimensions and marks portrait phones as blocked', () => {
    expect(isPortraitTouch(390, 844, true)).toBe(true);
    expect(isPortraitTouch(390, 844, false)).toBe(false);
    expect(landscapeSize(390, 844, true)).toEqual({ width: 390, height: 844, rotated: true });
    expect(landscapeSize(844, 390, true)).toEqual({ width: 844, height: 390, rotated: false });
    expect(landscapeSize(390, 844, false)).toEqual({ width: 390, height: 844, rotated: false });
  });
  it('fits the unchanged 16:9 stage inside landscape phone viewports', () => {
    expect(fitMobileStage(844, 390)).toMatchObject({ scale: 390 / 720, top: 0 });
    expect(fitMobileStage(844, 390).left).toBeCloseTo(75.33, 2);
    expect(fitMobileStage(1280, 720)).toEqual({ scale: 1, left: 0, top: 0 });
  });
  it('rotates the 16:9 stage inside a portrait viewport when native orientation lock is unavailable', () => {
    const fit = fitMobileStage(390, 844, undefined, true);
    expect(fit.scale).toBe(390 / 720);
    expect(fit.left).toBeCloseTo(390, 2);
    expect(fit.top).toBeCloseTo(75.33, 2);
    expect(fit.left - 720 * fit.scale).toBeCloseTo(0, 2);
    expect(fit.top + 1280 * fit.scale).toBeCloseTo(768.67, 2);
  });
  it('keeps the transform scale unitless while viewport coordinates retain pixel units', () => {
    expect(mobileLayoutStyleValue('mobile-scale', 390 / 720)).toBe(String(390 / 720));
    expect(mobileLayoutStyleValue('view-x', 75.33)).toBe('75.33px');
  });
  it('keeps the stage inside display cutouts and safe-area insets', () => {
    const fit = fitMobileStage(844, 390, { top: 12, right: 24, bottom: 24, left: 44 });
    expect(fit.top).toBeGreaterThanOrEqual(12);
    expect(fit.left).toBeGreaterThanOrEqual(44);
    expect(fit.left + 1280 * fit.scale).toBeLessThanOrEqual(844 - 24);
    expect(fit.top + 720 * fit.scale).toBeLessThanOrEqual(390 - 24);
  });
  it('maps each physical drag to the correct game axis after a clockwise rotation', () => {
    expect(localTouchDelta(0, 32, true)).toEqual({ x: 32, y: -0 });
    expect(localTouchDelta(-32, 0, true)).toEqual({ x: 0, y: 32 });
    expect(localTouchDelta(0, -32, true)).toEqual({ x: -32, y: -0 });
    expect(localTouchDelta(32, 0, true)).toEqual({ x: 0, y: -32 });
    expect(localTouchDelta(20, -10, false)).toEqual({ x: 20, y: -10 });
  });
});
