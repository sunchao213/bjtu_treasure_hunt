import * as THREE from 'three';
import { SILENT_CLOAK_EFFECT, type SilentCloakEffectFrame } from '../config/item-effects';
import type { Point } from '../shared/types/game';
import { toWorld } from './scene-config';

/** A single reusable billboard: appear, sustain smoke, then dissolve exactly once. */
export class SilentCloakEffectView {
  readonly sprite: THREE.Sprite;
  private readonly up = new THREE.Vector3();
  private readonly towardCamera = new THREE.Vector3();

  constructor(scene: THREE.Scene, texture: THREE.Texture) {
    const effect = SILENT_CLOAK_EFFECT;
    texture.repeat.set(1 / effect.columns, 1 / effect.rows);
    this.sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.sprite.name = 'SilentCloak';
    this.sprite.scale.set(effect.size, effect.size, 1);
    this.sprite.renderOrder = 20;
    this.sprite.visible = false;
    scene.add(this.sprite);
  }

  update(state: SilentCloakEffectFrame | undefined, position: Point, camera: THREE.Camera): void {
    this.sprite.visible = false;
    const effect = SILENT_CLOAK_EFFECT;
    if (
      !state ||
      !Number.isFinite(state.elapsedMs) ||
      !Number.isFinite(state.remainingMs) ||
      state.elapsedMs < 0 ||
      state.remainingMs <= -effect.endMs
    )
      return;
    const startMs = effect.startFrames.length * effect.frameMs;
    const ending = state.remainingMs <= 0;
    const frame = ending
      ? effect.endFrames[Math.floor(-state.remainingMs / effect.frameMs)]!
      : state.elapsedMs < startMs
        ? effect.startFrames[Math.floor(state.elapsedMs / effect.frameMs)]!
        : effect.loopFrames[
            Math.floor((state.elapsedMs - startMs) / effect.frameMs) % effect.loopFrames.length
          ]!;
    this.sprite.material.map!.offset.set(
      (frame % effect.columns) / effect.columns,
      1 - (Math.floor(frame / effect.columns) + 1) / effect.rows,
    );
    this.sprite.material.opacity =
      0.9 *
      (ending
        ? Math.max(0, 1 + state.remainingMs / effect.endMs)
        : Math.min(1, state.elapsedMs / 60));
    const p = toWorld(position);
    this.up.setFromMatrixColumn(camera.matrixWorld, 1);
    this.towardCamera.setFromMatrixColumn(camera.matrixWorld, 2);
    this.sprite.position
      .set(p.x, 0.03, p.z)
      .addScaledVector(this.up, effect.bodyOffset)
      .addScaledVector(this.towardCamera, 0.025);
    this.sprite.visible = this.sprite.material.opacity > 0;
  }
}
