import { describe, expect, it } from 'vitest';
import {
  fitMobileStage,
  isPortraitTouch,
  landscapeSize,
  localTouchDelta,
} from '../../src/modules/ui/mobile-layout';

describe('mobile landscape coordinates', () => {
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
  it('maps each physical drag to the correct game axis after a clockwise rotation', () => {
    expect(localTouchDelta(0, 32, true)).toEqual({ x: 32, y: -0 });
    expect(localTouchDelta(-32, 0, true)).toEqual({ x: 0, y: 32 });
    expect(localTouchDelta(0, -32, true)).toEqual({ x: -32, y: -0 });
    expect(localTouchDelta(32, 0, true)).toEqual({ x: 0, y: -32 });
    expect(localTouchDelta(20, -10, false)).toEqual({ x: 20, y: -10 });
  });
});
