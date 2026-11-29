import * as THREE from 'three';
import { COMPASS_EFFECT, type CompassEffectFrame } from '../config/item-effects';
import type { Point } from '../shared/types/game';
import { BandageHealingView } from './bandage-healing-view';
import { toWorld } from './scene-config';

/** Gold points toward evidence; purple points toward extraction, in camera space. */
export class CompassEffectView {
  readonly activation: BandageHealingView;
  readonly questMarker: THREE.Sprite;
  readonly extractionMarker: THREE.Sprite;
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    activation: THREE.Texture,
    quest: THREE.Texture,
    extraction: THREE.Texture,
  ) {
    this.activation = new BandageHealingView(scene, activation, COMPASS_EFFECT);
    this.activation.sprite.material.depthTest = false;
    this.activation.sprite.renderOrder = 21;
    this.questMarker = this.marker(scene, quest, 'CompassQuestDirection');
    this.extractionMarker = this.marker(scene, extraction, 'CompassExtractionDirection');
  }

  private marker(scene: THREE.Scene, texture: THREE.Texture, name: string): THREE.Sprite {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
      }),
    );
    sprite.name = name;
    sprite.scale.set(0.58, 0.58, 1);
    sprite.renderOrder = 20;
    sprite.visible = false;
    scene.add(sprite);
    return sprite;
  }

  update(state: CompassEffectFrame | undefined, position: Point, camera: THREE.Camera): void {
    const active = state !== undefined && state.elapsedMs >= 0 && state.remainingMs > 0;
    this.activation.update(active ? state.elapsedMs : undefined, position);
    this.questMarker.visible = this.extractionMarker.visible = false;
    if (!active) return;
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
    this.up.setFromMatrixColumn(camera.matrixWorld, 1);
    const opacity =
      (0.86 + 0.1 * Math.sin(state.elapsedMs / 240)) *
      Math.min(1, state.elapsedMs / 80, state.remainingMs / 300);
    if (state.questTarget) this.point(this.questMarker, position, state.questTarget, 0.85, opacity);
    // Separate radii keep both markers legible when their destinations align.
    this.point(this.extractionMarker, position, state.extractionTarget, 1.25, opacity);
  }

  private point(
    marker: THREE.Sprite,
    position: Point,
    destination: Point,
    radius: number,
    opacity: number,
  ): void {
    const p = toWorld(position);
    const target = toWorld(destination);
    this.direction.set(target.x - p.x, 0, target.z - p.z);
    const x = this.direction.dot(this.right);
    const y = this.direction.dot(this.up);
    const length = Math.hypot(x, y);
    if (length < 0.0001) return;
    marker.visible = true;
    marker.position
      .set(p.x, 1.15, p.z)
      .addScaledVector(this.right, (x / length) * radius)
      .addScaledVector(this.up, (y / length) * radius);
    marker.material.rotation = Math.atan2(-x, y);
    marker.material.opacity = opacity;
  }
}
