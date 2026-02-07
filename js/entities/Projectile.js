// ============================================================================
// Projectile.js - Simple Combat Projectile (arrows, magic bolts)
// ============================================================================

import { TILE_SIZE } from '../config.js';

// Speed in pixels per second by projectile type
const PROJECTILE_SPEED = {
    arrow: 200,
    magic: 150,
};

export class Projectile {
    /**
     * @param {Phaser.Scene} scene - The scene this projectile belongs to
     * @param {number} startX - Starting world-pixel x
     * @param {number} startY - Starting world-pixel y
     * @param {number} targetX - Target world-pixel x
     * @param {number} targetY - Target world-pixel y
     * @param {'arrow'|'magic'} type - Projectile type
     * @param {number} damage - Damage dealt on impact
     */
    constructor(scene, startX, startY, targetX, targetY, type, damage) {
        this.scene = scene;
        this.type = type;
        this.damage = damage;
        this.alive = true;

        this.startX = startX;
        this.startY = startY;
        this.targetX = targetX;
        this.targetY = targetY;

        // Calculate direction and distance
        const dx = targetX - startX;
        const dy = targetY - startY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        this.distance = dist;

        // Normalised direction vector
        this.dirX = dist > 0 ? dx / dist : 0;
        this.dirY = dist > 0 ? dy / dist : 0;

        // Angle in radians (Phaser rotation)
        this.angle = Math.atan2(dy, dx);

        // Speed
        this.speed = PROJECTILE_SPEED[type] || 200;

        // Track how far we have travelled
        this.travelled = 0;

        // Create sprite
        const spriteKey = type === 'arrow' ? 'projectile_arrow' : 'projectile_magic';
        this.sprite = scene.add.sprite(startX, startY, spriteKey);
        this.sprite.setOrigin(0.5, 0.5);
        this.sprite.setRotation(this.angle);

        // Visual flare for magic projectiles
        if (type === 'magic') {
            this.sprite.setTint(0x9966ff);
        }

        // Back-reference
        this.sprite.setData('entity', this);
        this.sprite.setData('entityType', 'projectile');
    }

    // -----------------------------------------------------------------------
    // Update
    // -----------------------------------------------------------------------

    /**
     * Move the projectile toward its target each frame.
     * @param {number} delta - Elapsed ms since last frame
     * @returns {boolean} True if the projectile has reached its target
     */
    update(delta) {
        if (!this.alive) return true;

        const dt = delta / 1000; // seconds
        const step = this.speed * dt;

        this.travelled += step;

        if (this.travelled >= this.distance) {
            // Snap to target and signal arrival
            if (this.sprite) {
                this.sprite.setPosition(this.targetX, this.targetY);
            }
            return true; // caller should invoke onHit then destroy
        }

        // Advance position
        const newX = this.startX + this.dirX * this.travelled;
        const newY = this.startY + this.dirY * this.travelled;

        if (this.sprite) {
            this.sprite.setPosition(newX, newY);
        }

        return false;
    }

    // -----------------------------------------------------------------------
    // Impact
    // -----------------------------------------------------------------------

    /**
     * Apply damage to the hit target and spawn a particle effect.
     * @param {object} target - Any entity with a takeDamage(amount) method
     */
    onHit(target) {
        if (!this.alive) return;

        // Apply damage
        if (target && typeof target.takeDamage === 'function') {
            target.takeDamage(this.damage);
        }

        // Spawn a small particle burst at impact point
        this._spawnImpactEffect();

        // Mark as done
        this.alive = false;
    }

    /**
     * Internal: emit particles at the impact location.
     */
    _spawnImpactEffect() {
        if (!this.scene || !this.sprite) return;

        const x = this.sprite.x;
        const y = this.sprite.y;

        if (this.type === 'arrow') {
            // Small dust puff using simple graphics (no external texture needed)
            for (let i = 0; i < 4; i++) {
                const particle = this.scene.add.circle(
                    x + Phaser.Math.Between(-4, 4),
                    y + Phaser.Math.Between(-4, 4),
                    2,
                    0xccaa77,
                    0.8
                );
                this.scene.tweens.add({
                    targets: particle,
                    alpha: 0,
                    scaleX: 2,
                    scaleY: 2,
                    duration: 250,
                    onComplete: () => particle.destroy(),
                });
            }
        } else {
            // Magic sparkle
            for (let i = 0; i < 6; i++) {
                const particle = this.scene.add.circle(
                    x + Phaser.Math.Between(-6, 6),
                    y + Phaser.Math.Between(-6, 6),
                    2,
                    0xbb88ff,
                    0.9
                );
                this.scene.tweens.add({
                    targets: particle,
                    alpha: 0,
                    scaleX: 2.5,
                    scaleY: 2.5,
                    duration: 350,
                    onComplete: () => particle.destroy(),
                });
            }
        }
    }

    // -----------------------------------------------------------------------
    // Cleanup
    // -----------------------------------------------------------------------

    destroy() {
        this.alive = false;
        if (this.sprite) {
            this.sprite.destroy();
            this.sprite = null;
        }
        this.scene = null;
    }
}
