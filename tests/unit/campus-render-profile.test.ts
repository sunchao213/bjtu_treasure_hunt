import { describe, expect, it } from 'vitest';
import { campusRenderProfile } from '../../src/campus-3d/render-profile';

describe('mobile WebGL startup profile', () => {
  it('uses a lower memory render profile on touch devices', () => {
    expect(campusRenderProfile(true, 3)).toEqual({
      antialias: false,
      powerPreference: 'low-power',
      pixelRatio: 1,
      shadows: false,
    });
  });

  it('keeps the desktop quality profile', () => {
    expect(campusRenderProfile(false, 2)).toEqual({
      antialias: true,
      powerPreference: 'high-performance',
      pixelRatio: 1.5,
      shadows: true,
    });
  });
});
