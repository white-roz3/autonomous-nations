// ============================================================================
// Building.js - Building Entity with Construction, Production, and Health
// ============================================================================

import { BUILDINGS, TILE_SIZE } from '../config.js';

export class Building {
    /**
     * @param {Phaser.Scene} scene - The scene this building belongs to
     * @param {number} x - Tile x coordinate
     * @param {number} y - Tile y coordinate
     * @param {object} buildingDef - A definition object from the BUILDINGS config
     * @param {string} nationId - The owning nation's id
     */
    constructor(scene, x, y, buildingDef, nationId) {
        this.scene = scene;
        this.tileX = x;
        this.tileY = y;
        this.buildingDef = buildingDef;
        this.nationId = nationId;

        // Health
        this.maxHp = this._calculateMaxHp(buildingDef);
        this.hp = this.maxHp;

        // Construction progress (0 = just placed, 100 = fully built)
        this.constructionProgress = 0;
        this.isConstructed = false;

        // Production timer (only relevant if the building produces resources)
        this.productionTimer = 0;

        // World position
        this.worldX = x * TILE_SIZE + TILE_SIZE / 2;
        this.worldY = y * TILE_SIZE + TILE_SIZE / 2;

        // Create the Phaser sprite (only if scene supports rendering)
        this.sprite = null;
        if (scene && scene.add) {
            this.sprite = scene.add.sprite(this.worldX, this.worldY, buildingDef.spriteKey);
            this.sprite.setOrigin(0.5, 0.5);

            // Start translucent to indicate under-construction
            this.sprite.setAlpha(0.4);

            // Back-reference for click/overlap lookups
            this.sprite.setData('entity', this);
            this.sprite.setData('entityType', 'building');
        }
    }

    // -----------------------------------------------------------------------
    // Internal helpers
    // -----------------------------------------------------------------------

    /**
     * Derive a reasonable maxHp from the building definition.
     * Buildings with a defense property are sturdier; walls get extra HP.
     */
    _calculateMaxHp(def) {
        let base = 100;
        if (def.defense) {
            base += def.defense * 5;
        }
        // Heavier cost buildings are assumed sturdier
        if (def.cost) {
            const totalCost = Object.values(def.cost).reduce((sum, v) => sum + v, 0);
            base += totalCost;
        }
        return base;
    }

    // -----------------------------------------------------------------------
    // Update
    // -----------------------------------------------------------------------

    /**
     * Per-frame update. Handles production accumulation when the building is
     * fully constructed and has a `produces` config.
     * @param {number} delta - Time elapsed in ms since the last frame
     * @returns {{ type: string, amount: number }[] | null} Produced resources
     *          this tick, or null if nothing was produced.
     */
    update(delta) {
        if (!this.isConstructed) {
            return null;
        }

        const produces = this.buildingDef.produces;
        if (!produces) {
            return null; // This building type does not produce anything
        }

        const interval = this.buildingDef.productionInterval || 10000;
        this.productionTimer += delta;

        if (this.productionTimer >= interval) {
            this.productionTimer -= interval;

            // Build an array of produced resources
            const output = [];
            for (const [resourceType, amount] of Object.entries(produces)) {
                output.push({ type: resourceType, amount });
            }
            return output;
        }

        return null;
    }

    // -----------------------------------------------------------------------
    // Construction
    // -----------------------------------------------------------------------

    /**
     * Advance the building's construction progress.
     * @param {number} amount - How much progress to add (0-100 scale)
     * @returns {boolean} True if the building is now fully constructed
     */
    construct(amount) {
        if (this.isConstructed) {
            return true;
        }

        this.constructionProgress = Math.min(this.constructionProgress + amount, 100);

        // Visual feedback: opacity scales with progress
        if (this.sprite) {
            this.sprite.setAlpha(0.4 + 0.6 * (this.constructionProgress / 100));
        }

        if (this.constructionProgress >= 100) {
            this.isConstructed = true;
            if (this.sprite) this.sprite.setAlpha(1);
            return true;
        }

        return false;
    }

    // -----------------------------------------------------------------------
    // Damage / Repair
    // -----------------------------------------------------------------------

    /**
     * Apply damage to this building.
     * @param {number} amount - Damage to apply
     * @returns {boolean} True if the building has been destroyed (hp <= 0)
     */
    takeDamage(amount) {
        this.hp = Math.max(this.hp - amount, 0);

        // Flash red on hit
        if (this.sprite && this.scene && this.scene.time) {
            this.sprite.setTint(0xff0000);
            this.scene.time.delayedCall(120, () => {
                if (this.sprite) {
                    this.sprite.clearTint();
                }
            });
        }

        if (this.hp <= 0) {
            this.destroy();
            return true;
        }

        return false;
    }

    /**
     * Repair the building, restoring hp up to maxHp.
     * @param {number} amount - Amount of hp to restore
     */
    repair(amount) {
        this.hp = Math.min(this.hp + amount, this.maxHp);
    }

    // -----------------------------------------------------------------------
    // Production query
    // -----------------------------------------------------------------------

    /**
     * Returns what this building produces per production tick, or null.
     * @returns {object|null} e.g. { food: 2 }
     */
    getProduction() {
        if (!this.isConstructed) {
            return null;
        }
        return this.buildingDef.produces || null;
    }

    // -----------------------------------------------------------------------
    // Position helpers
    // -----------------------------------------------------------------------

    /**
     * @returns {{ x: number, y: number }} World-pixel position
     */
    getWorldPosition() {
        return {
            x: this.tileX * TILE_SIZE + TILE_SIZE / 2,
            y: this.tileY * TILE_SIZE + TILE_SIZE / 2,
        };
    }

    // -----------------------------------------------------------------------
    // Cleanup
    // -----------------------------------------------------------------------

    destroy() {
        if (this.sprite) {
            this.sprite.destroy();
            this.sprite = null;
        }
        this.scene = null;
    }
}
