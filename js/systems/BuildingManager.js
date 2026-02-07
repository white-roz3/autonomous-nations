// ============================================================================
// BuildingManager.js - Building Construction, Upgrades, and Production
// ============================================================================

import { eventBus, EVENTS } from './EventBus.js';
import { Building } from '../entities/Building.js';
import { BUILDINGS, TILE_SIZE } from '../config.js';

// Time in ms for a building to finish construction
const BASE_CONSTRUCTION_TIME = 15000;
// Fraction of original cost refunded on demolish
const DEMOLISH_REFUND_RATE = 0.5;

export class BuildingManager {
    /**
     * @param {Phaser.Scene} scene
     * @param {EventBus}     eventBus
     */
    constructor(scene, eventBus) {
        this.scene = scene;
        this.eventBus = eventBus;

        /** @type {Building[]} */
        this.buildings = [];

        /** Positional lookup by "tileX,tileY" */
        this.tileIndex = {};

        /** Auto-increment id for buildings */
        this._nextId = 1;
    }

    // ------------------------------------------------------------------
    // Per-frame update
    // ------------------------------------------------------------------

    /**
     * Tick all buildings: finish construction, run production timers.
     * @param {number} delta - ms since last frame
     */
    update(delta) {
        const now = Date.now();

        for (const building of this.buildings) {
            if (building.destroyed) continue;

            // --- Construction phase ---
            if (building.underConstruction) {
                building.constructionElapsed += delta;
                if (building.constructionElapsed >= building.constructionTime) {
                    building.underConstruction = false;
                    building.constructionElapsed = 0;
                    if (building.sprite) {
                        building.sprite.setAlpha(1);
                    }
                    this.eventBus.emit(EVENTS.NATION_BUILDING_BUILT, {
                        building,
                        nationId: building.nationId,
                        buildingType: building.buildingType,
                        tileX: building.tileX,
                        tileY: building.tileY,
                    });
                }
                continue; // skip production while building
            }

            // --- Production phase ---
            const def = this._getDefinition(building.buildingType);
            if (!def || !def.produces) continue;

            building.productionTimer += delta;
            const interval = def.productionInterval || 10000;

            if (building.productionTimer >= interval) {
                building.productionTimer -= interval;

                // Emit produced resources for the owning nation to collect
                this.eventBus.emit(EVENTS.NATION_RESOURCE_CHANGED, {
                    nationId: building.nationId,
                    changes: { ...def.produces },
                    source: building.buildingType,
                });
            }
        }
    }

    // ------------------------------------------------------------------
    // Actions
    // ------------------------------------------------------------------

    /**
     * Construct a new building for a nation at the given tile.
     *
     * @param {string} nationId
     * @param {string} buildingType - key in BUILDINGS (case-insensitive lookup)
     * @param {number} tileX
     * @param {number} tileY
     * @param {object} nationResources - mutable reference to the nation's current
     *                                    resource stockpile { food, wood, ... }
     * @returns {Building|null} the new Building entity, or null if blocked
     */
    build(nationId, buildingType, tileX, tileY, nationResources) {
        // Normalise key
        const key = buildingType.toUpperCase();
        const def = BUILDINGS[key];
        if (!def) {
            console.warn(`BuildingManager: unknown building type "${buildingType}"`);
            return null;
        }

        // Check tile is free
        const tileKey = `${tileX},${tileY}`;
        if (this.tileIndex[tileKey]) {
            console.warn(`BuildingManager: tile (${tileX}, ${tileY}) already occupied`);
            return null;
        }

        // Check cost
        if (nationResources && def.cost) {
            for (const [res, amt] of Object.entries(def.cost)) {
                if ((nationResources[res] || 0) < amt) {
                    return null; // not enough resources
                }
            }
            // Deduct
            for (const [res, amt] of Object.entries(def.cost)) {
                nationResources[res] -= amt;
            }
            this.eventBus.emit(EVENTS.NATION_RESOURCE_CHANGED, {
                nationId,
                changes: Object.fromEntries(
                    Object.entries(def.cost).map(([r, a]) => [r, -a])
                ),
                source: 'building_cost',
            });
        }

        const worldX = tileX * TILE_SIZE + TILE_SIZE / 2;
        const worldY = tileY * TILE_SIZE + TILE_SIZE / 2;

        const building = new Building(this.scene, {
            id: this._nextId++,
            nationId,
            buildingType: def.id,
            tileX,
            tileY,
            worldX,
            worldY,
            spriteKey: def.spriteKey,
            underConstruction: true,
            constructionTime: BASE_CONSTRUCTION_TIME,
            constructionElapsed: 0,
            productionTimer: 0,
            tier: 1,
            destroyed: false,
        });

        if (building.sprite) {
            building.sprite.setAlpha(0.5); // ghost while building
        }

        this.buildings.push(building);
        this.tileIndex[tileKey] = building;

        return building;
    }

    /**
     * Upgrade a building to its next tier if the nation has resources.
     *
     * @param {Building} building
     * @param {object}   nationResources - mutable stockpile
     * @returns {boolean} true if upgrade started
     */
    upgrade(building, nationResources) {
        const def = this._getDefinition(building.buildingType);
        if (!def || !def.upgrades || def.upgrades.length === 0) return false;

        // Pick next upgrade in list based on current tier
        const upgradeIndex = building.tier - 1;
        if (upgradeIndex >= def.upgrades.length) return false;

        const nextKey = def.upgrades[upgradeIndex].toUpperCase();
        const nextDef = BUILDINGS[nextKey];
        if (!nextDef) return false;

        // Check cost
        if (nationResources && nextDef.cost) {
            for (const [res, amt] of Object.entries(nextDef.cost)) {
                if ((nationResources[res] || 0) < amt) return false;
            }
            for (const [res, amt] of Object.entries(nextDef.cost)) {
                nationResources[res] -= amt;
            }
            this.eventBus.emit(EVENTS.NATION_RESOURCE_CHANGED, {
                nationId: building.nationId,
                changes: Object.fromEntries(
                    Object.entries(nextDef.cost).map(([r, a]) => [r, -a])
                ),
                source: 'upgrade_cost',
            });
        }

        building.buildingType = nextDef.id;
        building.tier += 1;
        building.underConstruction = true;
        building.constructionTime = BASE_CONSTRUCTION_TIME * building.tier;
        building.constructionElapsed = 0;

        if (building.sprite) {
            building.sprite.setAlpha(0.5);
            building.sprite.setTexture(nextDef.spriteKey);
        }

        this.eventBus.emit(EVENTS.NATION_BUILDING_UPGRADED, {
            building,
            nationId: building.nationId,
            newType: nextDef.id,
            tier: building.tier,
        });

        return true;
    }

    /**
     * Demolish a building, partially refunding its cost.
     *
     * @param {Building} building
     * @param {object}   nationResources - mutable stockpile for refund
     */
    demolish(building, nationResources) {
        const def = this._getDefinition(building.buildingType);

        // Refund
        if (nationResources && def && def.cost) {
            const refund = {};
            for (const [res, amt] of Object.entries(def.cost)) {
                const refundAmt = Math.floor(amt * DEMOLISH_REFUND_RATE);
                if (refundAmt > 0) {
                    nationResources[res] = (nationResources[res] || 0) + refundAmt;
                    refund[res] = refundAmt;
                }
            }
            if (Object.keys(refund).length > 0) {
                this.eventBus.emit(EVENTS.NATION_RESOURCE_CHANGED, {
                    nationId: building.nationId,
                    changes: refund,
                    source: 'demolish_refund',
                });
            }
        }

        // Remove from lookups
        const tileKey = `${building.tileX},${building.tileY}`;
        delete this.tileIndex[tileKey];
        this.buildings = this.buildings.filter(b => b !== building);

        building.destroyed = true;
        if (building.sprite) {
            building.sprite.destroy();
        }
    }

    // ------------------------------------------------------------------
    // Queries
    // ------------------------------------------------------------------

    /**
     * All buildings belonging to a nation.
     * @param {string} nationId
     * @returns {Building[]}
     */
    getBuildingsForNation(nationId) {
        return this.buildings.filter(
            b => b.nationId === nationId && !b.destroyed
        );
    }

    /**
     * Building at a specific tile, or null.
     * @param {number} tileX
     * @param {number} tileY
     * @returns {Building|null}
     */
    getBuildingAt(tileX, tileY) {
        return this.tileIndex[`${tileX},${tileY}`] || null;
    }

    /**
     * Aggregate production rates for every operational building of a nation.
     * Returns an object like { food: 5, stone: 1, ... } representing
     * resources produced per production interval.
     *
     * @param {string} nationId
     * @returns {object}
     */
    getProductionForNation(nationId) {
        const totals = {};

        for (const building of this.buildings) {
            if (building.nationId !== nationId) continue;
            if (building.destroyed || building.underConstruction) continue;

            const def = this._getDefinition(building.buildingType);
            if (!def || !def.produces) continue;

            for (const [res, amt] of Object.entries(def.produces)) {
                totals[res] = (totals[res] || 0) + amt;
            }
        }

        return totals;
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    /**
     * Look up a BUILDINGS definition by its id (lowercase match).
     * @param {string} buildingId
     * @returns {object|null}
     */
    _getDefinition(buildingId) {
        // BUILDINGS keys are uppercase, ids are lowercase
        for (const key of Object.keys(BUILDINGS)) {
            if (BUILDINGS[key].id === buildingId) return BUILDINGS[key];
        }
        return null;
    }
}
