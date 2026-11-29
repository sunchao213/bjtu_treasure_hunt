import * as THREE from 'three';
import {
  HELMET_SHIELD_EFFECT,
  UTILITY_ITEM_EFFECTS,
  type UtilityItemEffectFrame,
} from '../config/item-effects';
import type { Point } from '../shared/types/game';
import { toWorld } from './scene-config';

/** The supplied helmet and shell share their original 256px frame anchors. */
export class HelmetShieldEffectView {
  readonly sprite: THREE.Sprite;
  private readonly up = new THREE.Vector3();
  private readonly towardCamera = new THREE.Vector3();

  constructor(scene: THREE.Scene, texture: THREE.Texture) {
    texture.repeat.set(0.25, 0.25);
    this.sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.sprite.name = 'ElectricBikeHelmetShield';
    this.sprite.scale.set(HELMET_SHIELD_EFFECT.size, HELMET_SHIELD_EFFECT.size, 1);
    this.sprite.renderOrder = 20;
    this.sprite.visible = false;
    scene.add(this.sprite);
  }

  update(state: UtilityItemEffectFrame | undefined, position: Point, camera: THREE.Camera): void {
    this.sprite.visible = false;
    if (
      state?.itemId !== 'electric-bike-helmet' ||
      !Number.isFinite(state.elapsedMs) ||
      state.elapsedMs < 0
    )
      return;
    const effect = UTILITY_ITEM_EFFECTS['electric-bike-helmet'];
    const frames = effect[`${state.phase}Frames`];
    const index = Math.floor(state.elapsedMs / effect[`${state.phase}FrameMs`]);
    if (state.phase !== 'loop' && index >= frames.length) return;
    const frame = frames[state.phase === 'loop' ? index % frames.length : index]!;
    this.sprite.material.map!.offset.set((frame % 4) / 4, 0.75 - Math.floor(frame / 4) / 4);
    const endMs = effect.endFrames.length * effect.endFrameMs;
    this.sprite.material.opacity =
      state.phase === 'end' ? Math.min(1, (endMs - state.elapsedMs) / 160) : 1;
    const p = toWorld(position);
    this.up.setFromMatrixColumn(camera.matrixWorld, 1);
    this.towardCamera.setFromMatrixColumn(camera.matrixWorld, 2);
    this.sprite.position
      .set(p.x, 0.03, p.z)
      .addScaledVector(this.up, HELMET_SHIELD_EFFECT.bodyOffset)
      .addScaledVector(this.towardCamera, 0.025);
    this.sprite.visible = true;
  }
}
