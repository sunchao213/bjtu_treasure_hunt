import * as THREE from 'three';
import { BROOM_EFFECT, type BroomEffectFrame } from '../config/weapon-effects';
import { toWorld } from './scene-config';

/** Reused sweep and deterministic ground-dust pixels; never gameplay hitboxes. */
export class BroomEffectView {
  readonly sweep: THREE.Sprite;
  readonly dust: THREE.Sprite[] = [];
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();

  constructor(scene: THREE.Scene, texture: THREE.Texture) {
    texture.repeat.set(1 / BROOM_EFFECT.columns, 1 / BROOM_EFFECT.rows);
    this.sweep = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
      }),
    );
    this.sweep.name = 'BroomSweep';
    this.sweep.scale.set(BROOM_EFFECT.sweepSize, BROOM_EFFECT.sweepSize, 1);
    this.sweep.renderOrder = 19;
    this.sweep.visible = false;
    scene.add(this.sweep);
    for (let i = 0; i < BROOM_EFFECT.dustCount; i++) {
      const particle = new THREE.Sprite(
        new THREE.SpriteMaterial({
          color: i % 2 ? 0xaaa08b : 0x857b67,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      particle.name = 'BroomDust';
      particle.visible = false;
      this.dust.push(particle);
      scene.add(particle);
    }
  }

  update(state: BroomEffectFrame | undefined, camera: THREE.Camera): void {
    this.sweep.visible = false;
    for (const particle of this.dust) particle.visible = false;
    if (!state || state.elapsedMs < 0 || state.elapsedMs >= BROOM_EFFECT.durationMs) return;
    const origin = toWorld(state.origin);
    const forwardX = Math.cos(state.aim),
      forwardZ = Math.sin(state.aim);
    const reach = BROOM_EFFECT.reach / 32;
    this.sweep.visible = state.elapsedMs < BROOM_EFFECT.sweepMs;
    if (this.sweep.visible) {
      const frame = Math.min(7, Math.floor((state.elapsedMs / BROOM_EFFECT.sweepMs) * 8));
      this.sweep.material.map!.offset.set((frame % 4) / 4, 0.5 - Math.floor(frame / 4) / 2);
      this.sweep.position.set(
        origin.x + forwardX * reach,
        BROOM_EFFECT.height,
        origin.z + forwardZ * reach,
      );
      this.right.setFromMatrixColumn(camera.matrixWorld, 0);
      this.up.setFromMatrixColumn(camera.matrixWorld, 1);
      this.direction.set(forwardX, 0, forwardZ);
      // The sheet faces screen-up; project the locked attack direction through the current camera.
      this.sweep.material.rotation =
        Math.atan2(this.direction.dot(this.up), this.direction.dot(this.right)) - Math.PI / 2;
    }
    const elapsed = state.elapsedMs - BROOM_EFFECT.dustDelayMs;
    if (elapsed < 0 || elapsed >= BROOM_EFFECT.dustMs) return;
    const t = elapsed / BROOM_EFFECT.dustMs;
    this.dust.forEach((particle, i) => {
      const lateral = (i / (BROOM_EFFECT.dustCount - 1) - 0.5) * (1.7 + t * 0.8);
      const forward = 0.65 + (i % 3) * 0.24 + t * 0.25;
      particle.position.set(
        origin.x + forwardX * forward - forwardZ * lateral,
        0.08 + (i % 3) * 0.025 + Math.sin(t * Math.PI) * 0.16,
        origin.z + forwardZ * forward + forwardX * lateral,
      );
      const size = (0.045 + (i % 3) * 0.018) * (1 - t * 0.55);
      particle.scale.set(size, size, 1);
      particle.material.opacity = 0.48 * Math.min(1, t * 8) * (1 - t);
      particle.visible = particle.material.opacity > 0;
    });
  }
}
