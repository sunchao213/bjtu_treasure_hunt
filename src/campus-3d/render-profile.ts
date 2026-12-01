export interface CampusRenderProfile {
  readonly antialias: boolean;
  readonly powerPreference: WebGLPowerPreference;
  readonly pixelRatio: number;
  readonly shadows: boolean;
}

/** Reduce WebGL startup and memory pressure on mobile GPUs and embedded browsers. */
export function campusRenderProfile(touch: boolean, devicePixelRatio: number): CampusRenderProfile {
  return touch
    ? {
        antialias: false,
        powerPreference: 'low-power',
        pixelRatio: Math.min(devicePixelRatio || 1, 1),
        shadows: false,
      }
    : {
        antialias: true,
        powerPreference: 'high-performance',
        pixelRatio: Math.min(devicePixelRatio || 1, 1.5),
        shadows: true,
      };
}
