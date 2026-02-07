// ============================================================================
// Resource.js - Resource Node Entity (tree, rock, ore, fish spot, etc.)
// ============================================================================

import { NODE_TYPES, RESOURCE_TYPES } from '../config.js';

const TILE_SIZE = 16;

// Resource configuration per node type
const RESOURCE_CONFIG = {
    [NODE_TYPES.TREE]:         { amount: 50,  regenRate: 0.1,  resourceType: RESOURCE_TYPES.WOOD  },
    [NODE_TYPES.ROCK]:         { amount: 40,  regenRate: 0.05, resourceType: RESOURCE_TYPES.STONE },
    [NODE_TYPES.ORE]:          { amount: 30,  regenRate: 0.02, resourceType: RESOURCE_TYPES.IRON  },
    [NODE_TYPES.GOLD_DEPOSIT]: { amount: 15,  regenRate: 0.01, resourceType: RESOURCE_TYPES.GOLD  },
    [NODE_TYPES.FISH_SPOT]:    { amount: 100, regenRate: 0.3,  resourceType: RESOURCE_TYPES.FOOD  },
    [NODE_TYPES.BERRY_BUSH]:   { amount: 25,  regenRate: 0.2,  resourceType: RESOURCE_TYPES.FOOD  },
    [NODE_TYPES.FARM_PLOT]:    { amount: 0,   regenRate: 0,    resourceType: RESOURCE_TYPES.FOOD  },
    [NODE_TYPES.HUNT_ZONE]:    { amount: 60,  regenRate: 0.15, resourceType: RESOURCE_TYPES.FOOD  },
};

export class Resource {
    /**
     * @param {Phaser.Scene} scene - The scene this resource belongs to
     * @param {number} x - Tile x coordinate
     * @param {number} y - Tile y coordinate
     * @param {string} type - A value from NODE_TYPES
     * @param {string} spriteKey - Phaser texture key for the sprite
     */
    constructor(scene, x, y, type, spriteKey) {
        this.scene = scene;
        this.tileX = x;
        this.tileY = y;
        this.type = type;
        this.spriteKey = spriteKey;

        // Look up config for this node type
        const config = RESOURCE_CONFIG[type] || { amount: 10, regenRate: 0.05, resourceType: RESOURCE_TYPES.FOOD };

        this.maxAmount = config.amount;
        this.amount = config.amount;
        this.regenRate = config.regenRate;
        this.depleted = this.amount <= 0;

        // World position
        this.worldX = x * TILE_SIZE + TILE_SIZE / 2;
        this.worldY = y * TILE_SIZE + TILE_SIZE / 2;

        // Create the Phaser sprite (only if scene supports rendering)
        this.sprite = null;
        if (scene && scene.add) {
            this.sprite = scene.add.sprite(this.worldX, this.worldY, spriteKey);
            this.sprite.setOrigin(0.5, 0.5);

            // Store a back-reference on the sprite for click/overlap lookups
            this.sprite.setData('entity', this);
            this.sprite.setData('entityType', 'resource');
        }
    }

    // -----------------------------------------------------------------------
    // Harvest
    // -----------------------------------------------------------------------

    /**
     * Attempt to harvest a given amount from this resource.
     * @param {number} amount - Desired harvest amount
     * @returns {number} Actual amount harvested (clamped to what remains)
     */
    harvest(amount) {
        if (this.depleted || this.amount <= 0) {
            return 0;
        }

        const harvested = Math.min(amount, this.amount);
        this.amount -= harvested;

        if (this.amount <= 0) {
            this.amount = 0;
            this.depleted = true;

            // Swap to a depleted sprite appearance
            if (this.sprite) {
                this.sprite.setAlpha(0.35);
                this.sprite.setTint(0x888888);
            }
        }

        return harvested;
    }

    // -----------------------------------------------------------------------
    // Regeneration
    // -----------------------------------------------------------------------

    /**
     * Slowly restores the resource if it has been depleted.
     * Should be called every resource tick.
     * @param {number} delta - Time elapsed (ms) since last call (unused for
     *                         rate-per-tick model, but available for scaling)
     */
    regenerate(delta) {
        if (this.regenRate <= 0) {
            return; // Farm plots don't passively regen
        }

        if (this.amount >= this.maxAmount) {
            return; // Already full
        }

        this.amount = Math.min(this.amount + this.regenRate, this.maxAmount);

        // If we were depleted and have regenerated enough, restore visual
        if (this.depleted && this.amount >= this.maxAmount * 0.25) {
            this.depleted = false;
            if (this.sprite) {
                this.sprite.setAlpha(1);
                this.sprite.clearTint();
            }
        }
    }

    // -----------------------------------------------------------------------
    // Type mapping
    // -----------------------------------------------------------------------

    /**
     * Maps this node's NODE_TYPE to the RESOURCE_TYPE it yields.
     * @returns {string} A value from RESOURCE_TYPES
     */
    getResourceType() {
        const config = RESOURCE_CONFIG[this.type];
        return config ? config.resourceType : RESOURCE_TYPES.FOOD;
    }

    // -----------------------------------------------------------------------
    // Position helpers
    // -----------------------------------------------------------------------

    /**
     * Returns the world-pixel position of this resource.
     * @returns {{ x: number, y: number }}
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
