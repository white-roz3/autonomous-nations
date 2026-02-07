// ============================================================================
// ResourceManager.js - Resource Node Lifecycle: Spawning, Harvesting, Regen
// ============================================================================

import { eventBus, EVENTS } from './EventBus.js';
import { Resource } from '../entities/Resource.js';
import { RESOURCE_TYPES, NODE_TYPES, RESOURCE_TICK_INTERVAL, TILE_SIZE } from '../config.js';

// Maps node type to the resource type it yields
const NODE_YIELD_MAP = {
    [NODE_TYPES.TREE]:          { type: RESOURCE_TYPES.WOOD,  base: 10 },
    [NODE_TYPES.ROCK]:          { type: RESOURCE_TYPES.STONE, base: 12 },
    [NODE_TYPES.ORE]:           { type: RESOURCE_TYPES.IRON,  base: 8 },
    [NODE_TYPES.GOLD_DEPOSIT]:  { type: RESOURCE_TYPES.GOLD,  base: 5 },
    [NODE_TYPES.FISH_SPOT]:     { type: RESOURCE_TYPES.FOOD,  base: 8 },
    [NODE_TYPES.BERRY_BUSH]:    { type: RESOURCE_TYPES.FOOD,  base: 6 },
    [NODE_TYPES.FARM_PLOT]:     { type: RESOURCE_TYPES.FOOD,  base: 15 },
    [NODE_TYPES.HUNT_ZONE]:     { type: RESOURCE_TYPES.FOOD,  base: 10 },
};

// Regeneration rate (percentage of max restored per regen tick)
const REGEN_RATE = 0.05;
// Minimum time (ms) a depleted node stays empty before regen begins
const REGEN_COOLDOWN = 30000;

export class ResourceManager {
    /**
     * @param {Phaser.Scene} scene  - the active Phaser scene
     * @param {EventBus}     eventBus - shared pub/sub bus (kept as param for
     *                                  testability; falls back to singleton)
     */
    constructor(scene, eventBus) {
        this.scene = scene;
        this.eventBus = eventBus;

        /** @type {Resource[]} */
        this.resources = [];

        /** Lookup by tile key "x,y" for O(1) positional queries */
        this.tileIndex = {};

        /** Elapsed accumulator for regeneration ticks */
        this.regenTimer = 0;
    }

    // ------------------------------------------------------------------
    // Initialisation
    // ------------------------------------------------------------------

    /**
     * Populate resource nodes from map generator output.
     * @param {object} mapGenerator - must expose generate() returning
     *                                { resources: [{ tileX, tileY, type, nationId? }] }
     */
    init(mapGenerator) {
        const mapData = mapGenerator.generate();
        const resourcePositions = mapData.resources || [];

        for (const pos of resourcePositions) {
            const yieldInfo = NODE_YIELD_MAP[pos.type];
            if (!yieldInfo) {
                console.warn(`ResourceManager: unknown node type "${pos.type}" at (${pos.tileX}, ${pos.tileY})`);
                continue;
            }

            const worldX = pos.tileX * TILE_SIZE + TILE_SIZE / 2;
            const worldY = pos.tileY * TILE_SIZE + TILE_SIZE / 2;

            const spriteKey = this._spriteKeyForNode(pos.type);
            const resource = new Resource(this.scene, {
                tileX: pos.tileX,
                tileY: pos.tileY,
                worldX,
                worldY,
                nodeType: pos.type,
                resourceType: yieldInfo.type,
                maxAmount: yieldInfo.base,
                amount: yieldInfo.base,
                spriteKey,
                nationId: pos.nationId || null,
            });

            this.resources.push(resource);
            this.tileIndex[`${pos.tileX},${pos.tileY}`] = resource;
        }

        this.eventBus.emit(EVENTS.RESOURCE_DISCOVERED, {
            total: this.resources.length,
        });
    }

    // ------------------------------------------------------------------
    // Per-frame update
    // ------------------------------------------------------------------

    /**
     * Called every frame. Handles gradual regeneration of depleted nodes.
     * @param {number} delta - ms since last frame
     */
    update(delta) {
        this.regenTimer += delta;

        if (this.regenTimer < RESOURCE_TICK_INTERVAL) return;
        this.regenTimer -= RESOURCE_TICK_INTERVAL;

        const now = Date.now();

        for (const resource of this.resources) {
            if (resource.amount >= resource.maxAmount) continue;
            if (resource.depleted && resource.depletedAt) {
                // Wait for cooldown before regeneration begins
                if (now - resource.depletedAt < REGEN_COOLDOWN) continue;
            }

            const regenAmount = Math.ceil(resource.maxAmount * REGEN_RATE);
            resource.amount = Math.min(resource.amount + regenAmount, resource.maxAmount);

            if (resource.depleted && resource.amount > 0) {
                resource.depleted = false;
                resource.depletedAt = null;
                if (resource.sprite) {
                    resource.sprite.setAlpha(1);
                }
                this.eventBus.emit(EVENTS.RESOURCE_REGENERATED, {
                    resource,
                    tileX: resource.tileX,
                    tileY: resource.tileY,
                    type: resource.resourceType,
                });
            }
        }
    }

    // ------------------------------------------------------------------
    // Queries
    // ------------------------------------------------------------------

    /**
     * Find the nearest resource node of a given type.
     * Prefers nodes inside the requesting nation's territory.
     *
     * @param {number}      x        - world x
     * @param {number}      y        - world y
     * @param {string}      type     - RESOURCE_TYPES value
     * @param {string|null} nationId - prefer resources in this nation's territory
     * @returns {Resource|null}
     */
    findNearestResource(x, y, type, nationId = null) {
        let bestOwn = null;
        let bestOwnDist = Infinity;
        let bestAny = null;
        let bestAnyDist = Infinity;

        for (const resource of this.resources) {
            if (resource.depleted) continue;
            if (type && resource.resourceType !== type) continue;

            const dx = resource.worldX - x;
            const dy = resource.worldY - y;
            const dist = dx * dx + dy * dy; // squared for comparison

            if (nationId && resource.nationId === nationId) {
                if (dist < bestOwnDist) {
                    bestOwnDist = dist;
                    bestOwn = resource;
                }
            }

            if (dist < bestAnyDist) {
                bestAnyDist = dist;
                bestAny = resource;
            }
        }

        // Prefer own-territory resource if one exists within 2x the distance of the absolute nearest
        if (bestOwn && bestOwnDist <= bestAnyDist * 4) {
            return bestOwn;
        }
        return bestAny;
    }

    /**
     * Harvest a resource node by the given amount.
     * @param {Resource} resource
     * @param {number}   amount
     * @returns {number} the actual amount harvested (may be less than requested)
     */
    harvestResource(resource, amount) {
        if (!resource || resource.depleted) return 0;

        const harvested = Math.min(amount, resource.amount);
        resource.amount -= harvested;

        if (resource.amount <= 0) {
            resource.amount = 0;
            resource.depleted = true;
            resource.depletedAt = Date.now();
            if (resource.sprite) {
                resource.sprite.setAlpha(0.3);
            }
            this.eventBus.emit(EVENTS.RESOURCE_DEPLETED, {
                resource,
                tileX: resource.tileX,
                tileY: resource.tileY,
                type: resource.resourceType,
            });
        }

        this.eventBus.emit(EVENTS.CITIZEN_HARVESTED, {
            resource,
            amount: harvested,
            type: resource.resourceType,
        });

        return harvested;
    }

    /**
     * Get all non-depleted resources within a tile radius of a world position.
     * @param {number} x      - world x
     * @param {number} y      - world y
     * @param {number} radius - in tiles
     * @returns {Resource[]}
     */
    getResourcesInArea(x, y, radius) {
        const radiusWorld = radius * TILE_SIZE;
        const r2 = radiusWorld * radiusWorld;
        const results = [];

        for (const resource of this.resources) {
            if (resource.depleted) continue;
            const dx = resource.worldX - x;
            const dy = resource.worldY - y;
            if (dx * dx + dy * dy <= r2) {
                results.push(resource);
            }
        }

        return results;
    }

    /**
     * Total remaining amount of a specific resource type across all nodes.
     * @param {string} type - RESOURCE_TYPES value
     * @returns {number}
     */
    getResourceCount(type) {
        let total = 0;
        for (const resource of this.resources) {
            if (resource.resourceType === type) {
                total += resource.amount;
            }
        }
        return total;
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    /**
     * Derive a sprite key for a node type.
     * @param {string} nodeType
     * @returns {string}
     */
    _spriteKeyForNode(nodeType) {
        const mapping = {
            [NODE_TYPES.TREE]:          'resource_tree',
            [NODE_TYPES.ROCK]:          'resource_rock',
            [NODE_TYPES.ORE]:           'resource_ore',
            [NODE_TYPES.GOLD_DEPOSIT]:  'resource_gold',
            [NODE_TYPES.FISH_SPOT]:     'resource_fish',
            [NODE_TYPES.BERRY_BUSH]:    'resource_berry',
            [NODE_TYPES.FARM_PLOT]:     'resource_farm',
            [NODE_TYPES.HUNT_ZONE]:     'resource_hunt',
        };
        return mapping[nodeType] || 'resource_generic';
    }
}
