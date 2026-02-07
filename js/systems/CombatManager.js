// ============================================================================
// CombatManager.js - Combat: Armies, Auto-Combat, Damage, Wild Enemies
// ============================================================================

import { eventBus, EVENTS } from './EventBus.js';
import { UNIT_TYPES, COMBAT_TICK_INTERVAL, TILE_SIZE, MAP_WIDTH, MAP_HEIGHT } from '../config.js';

// How close (in tiles) two hostile citizens must be to auto-engage
const ENGAGEMENT_RANGE = 3;
// Interval between wild enemy spawns (ms)
const WILD_SPAWN_INTERVAL = 60000;
// Maximum wild enemies alive at once
const MAX_WILD_ENEMIES = 10;

// Wild enemy templates
const WILD_ENEMIES = {
    goblin: {
        name: 'Goblin',
        hp: 40,
        maxHp: 40,
        attack: 8,
        defense: 3,
        speed: 1.2,
        spriteKey: 'enemy_goblin',
    },
    slime: {
        name: 'Slime',
        hp: 25,
        maxHp: 25,
        attack: 5,
        defense: 1,
        speed: 0.6,
        spriteKey: 'enemy_slime',
    },
};

export class CombatManager {
    /**
     * @param {Phaser.Scene}   scene
     * @param {EventBus}       eventBus
     * @param {CitizenManager} citizenManager
     */
    constructor(scene, eventBus, citizenManager) {
        this.scene = scene;
        this.eventBus = eventBus;
        this.citizenManager = citizenManager;

        /**
         * Active battles: array of { id, attacker, defender, startedAt }
         * @type {Array<object>}
         */
        this.battles = [];
        this._nextBattleId = 1;

        /**
         * Armies formed by nations: array of { id, nationId, members[], targetX, targetY, moving }
         * @type {Array<object>}
         */
        this.armies = [];
        this._nextArmyId = 1;

        /**
         * Wild NPC enemies on the map.
         * @type {Array<object>}
         */
        this.wildEnemies = [];

        /** Timers */
        this.combatTickTimer = 0;
        this.wildSpawnTimer = 0;

        /**
         * Set of nation-pair keys currently at war, supplied externally
         * (typically by DiplomacyManager). Format: "nationA|nationB" (sorted).
         * @type {Set<string>}
         */
        this.warPairs = new Set();

        // Listen for war declarations to keep warPairs in sync
        this.eventBus.on(EVENTS.DIPLO_WAR_DECLARED, (data) => {
            const key = this._warKey(data.aggressor, data.target);
            this.warPairs.add(key);
        });
        this.eventBus.on(EVENTS.DIPLO_STATE_CHANGED, (data) => {
            if (data.newState !== 'at_war') {
                const key = this._warKey(data.nationA, data.nationB);
                this.warPairs.delete(key);
            }
        });
    }

    // ------------------------------------------------------------------
    // Per-frame update
    // ------------------------------------------------------------------

    /**
     * @param {number} delta - ms since last frame
     */
    update(delta) {
        this.combatTickTimer += delta;
        this.wildSpawnTimer += delta;

        // --- Combat tick ---
        if (this.combatTickTimer >= COMBAT_TICK_INTERVAL) {
            this.combatTickTimer -= COMBAT_TICK_INTERVAL;

            this._checkForEncounters();
            this._processActiveBattles();
            this._cleanupDead();
        }

        // --- Wild enemy spawning ---
        if (this.wildSpawnTimer >= WILD_SPAWN_INTERVAL) {
            this.wildSpawnTimer -= WILD_SPAWN_INTERVAL;
            this._trySpawnWildEnemy();
        }
    }

    // ------------------------------------------------------------------
    // Combat actions
    // ------------------------------------------------------------------

    /**
     * Initiate combat between two entities (citizens or wild enemies).
     * @param {object} attacker - must have { hp, attack, defense, worldX, worldY, ... }
     * @param {object} defender - same shape
     * @returns {object} battle record
     */
    engageCombat(attacker, defender) {
        // Avoid duplicate battles for the same pair
        const existing = this.battles.find(
            b => (b.attacker === attacker && b.defender === defender) ||
                 (b.attacker === defender && b.defender === attacker)
        );
        if (existing) return existing;

        const battle = {
            id: this._nextBattleId++,
            attacker,
            defender,
            startedAt: Date.now(),
        };

        this.battles.push(battle);

        this.eventBus.emit(EVENTS.COMBAT_BATTLE_START, {
            battleId: battle.id,
            attacker: { name: attacker.name, nationId: attacker.nationId },
            defender: { name: defender.name, nationId: defender.nationId },
        });

        return battle;
    }

    /**
     * Damage formula: max(1, attacker.attack - defender.defense / 2) * random(0.8..1.2)
     * @param {object} attacker
     * @param {object} defender
     * @returns {number} damage dealt
     */
    calculateDamage(attacker, defender) {
        const baseDamage = Math.max(1, attacker.attack - defender.defense / 2);
        const variance = 0.8 + Math.random() * 0.4;
        return Math.round(baseDamage * variance);
    }

    /**
     * Gather soldiers from a nation into an army group.
     * @param {string} nationId
     * @param {number} count - maximum number of soldiers to gather
     * @returns {object|null} army record, or null if no soldiers available
     */
    formArmy(nationId, count) {
        const soldiers = this.citizenManager.getCitizensForNation(nationId)
            .filter(c => c.job === 'soldier' && c.alive && !c.currentTask);

        if (soldiers.length === 0) return null;

        const members = soldiers.slice(0, count);

        const army = {
            id: this._nextArmyId++,
            nationId,
            members,
            targetX: null,
            targetY: null,
            moving: false,
        };

        // Mark soldiers as assigned
        for (const soldier of members) {
            soldier.currentTask = 'army_duty';
        }

        this.armies.push(army);
        return army;
    }

    /**
     * Send an army group to a target tile position.
     * @param {object} army
     * @param {number} targetX - tile x
     * @param {number} targetY - tile y
     */
    sendArmy(army, targetX, targetY) {
        army.targetX = targetX;
        army.targetY = targetY;
        army.moving = true;

        // Pathfind each member towards the target
        for (const member of army.members) {
            if (!member.alive) continue;
            member.targetTileX = targetX;
            member.targetTileY = targetY;
            member.moving = true;

            // If pathfinding manager is available via citizenManager, request path
            if (this.citizenManager.pathfinding) {
                const path = this.citizenManager.pathfinding.findPath(
                    member.tileX, member.tileY, targetX, targetY
                );
                if (path) {
                    member.path = path;
                    member.pathIndex = 0;
                }
            }
        }
    }

    /**
     * Spawn a wild enemy NPC at a given position.
     * @param {string} type - 'goblin' or 'slime'
     * @param {number} x    - tile x
     * @param {number} y    - tile y
     * @returns {object} the enemy entity
     */
    spawnWildEnemy(type, x, y) {
        const template = WILD_ENEMIES[type];
        if (!template) {
            console.warn(`CombatManager: unknown wild enemy type "${type}"`);
            return null;
        }

        const enemy = {
            ...template,
            id: `wild_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type,
            nationId: null, // wild / unaffiliated
            tileX: x,
            tileY: y,
            worldX: x * TILE_SIZE + TILE_SIZE / 2,
            worldY: y * TILE_SIZE + TILE_SIZE / 2,
            alive: true,
            isWild: true,
            sprite: null,
        };

        // Create sprite if scene is available
        if (this.scene && this.scene.add) {
            enemy.sprite = this.scene.add.sprite(enemy.worldX, enemy.worldY, template.spriteKey);
        }

        this.wildEnemies.push(enemy);

        this.eventBus.emit(EVENTS.COMBAT_RAID, {
            enemyType: type,
            tileX: x,
            tileY: y,
        });

        return enemy;
    }

    /**
     * Returns all currently active battles.
     * @returns {Array<object>}
     */
    getActiveBattles() {
        return this.battles.filter(b => b.attacker.alive && b.defender.alive);
    }

    // ------------------------------------------------------------------
    // Internal: encounter detection
    // ------------------------------------------------------------------

    _checkForEncounters() {
        const allCitizens = this.citizenManager.citizens.filter(c => c.alive);
        const rangeWorld = ENGAGEMENT_RANGE * TILE_SIZE;
        const r2 = rangeWorld * rangeWorld;

        // Citizen vs citizen (only nations at war)
        for (let i = 0; i < allCitizens.length; i++) {
            for (let j = i + 1; j < allCitizens.length; j++) {
                const a = allCitizens[i];
                const b = allCitizens[j];

                if (a.nationId === b.nationId) continue;

                const warKey = this._warKey(a.nationId, b.nationId);
                if (!this.warPairs.has(warKey)) continue;

                const dx = a.worldX - b.worldX;
                const dy = a.worldY - b.worldY;
                if (dx * dx + dy * dy <= r2) {
                    this.engageCombat(a, b);
                }
            }
        }

        // Citizen vs wild enemies
        for (const enemy of this.wildEnemies) {
            if (!enemy.alive) continue;
            for (const citizen of allCitizens) {
                const dx = citizen.worldX - enemy.worldX;
                const dy = citizen.worldY - enemy.worldY;
                if (dx * dx + dy * dy <= r2) {
                    this.engageCombat(citizen, enemy);
                }
            }
        }
    }

    // ------------------------------------------------------------------
    // Internal: process active fights
    // ------------------------------------------------------------------

    _processActiveBattles() {
        for (let i = this.battles.length - 1; i >= 0; i--) {
            const battle = this.battles[i];
            const { attacker, defender } = battle;

            if (!attacker.alive || !defender.alive) {
                this._endBattle(battle, i);
                continue;
            }

            // Attacker hits defender
            const dmgToDefender = this.calculateDamage(attacker, defender);
            defender.hp -= dmgToDefender;

            this.eventBus.emit(EVENTS.COMBAT_DAMAGE, {
                battleId: battle.id,
                source: attacker.name,
                target: defender.name,
                damage: dmgToDefender,
                remainingHp: defender.hp,
            });

            if (defender.hp <= 0) {
                defender.alive = false;
                this.eventBus.emit(EVENTS.COMBAT_DEATH, {
                    entity: defender.name,
                    nationId: defender.nationId,
                    killedBy: attacker.name,
                });
                this._endBattle(battle, i);
                continue;
            }

            // Defender hits attacker
            const dmgToAttacker = this.calculateDamage(defender, attacker);
            attacker.hp -= dmgToAttacker;

            this.eventBus.emit(EVENTS.COMBAT_DAMAGE, {
                battleId: battle.id,
                source: defender.name,
                target: attacker.name,
                damage: dmgToAttacker,
                remainingHp: attacker.hp,
            });

            if (attacker.hp <= 0) {
                attacker.alive = false;
                this.eventBus.emit(EVENTS.COMBAT_DEATH, {
                    entity: attacker.name,
                    nationId: attacker.nationId,
                    killedBy: defender.name,
                });
                this._endBattle(battle, i);
            }
        }
    }

    _endBattle(battle, index) {
        this.eventBus.emit(EVENTS.COMBAT_BATTLE_END, {
            battleId: battle.id,
            winner: battle.attacker.alive ? battle.attacker.name : battle.defender.name,
        });
        this.battles.splice(index, 1);
    }

    // ------------------------------------------------------------------
    // Internal: cleanup dead entities
    // ------------------------------------------------------------------

    _cleanupDead() {
        // Remove dead wild enemies
        for (let i = this.wildEnemies.length - 1; i >= 0; i--) {
            if (!this.wildEnemies[i].alive) {
                const enemy = this.wildEnemies[i];
                if (enemy.sprite) {
                    enemy.sprite.destroy();
                }
                this.wildEnemies.splice(i, 1);
            }
        }

        // Clean up army references
        for (const army of this.armies) {
            army.members = army.members.filter(m => m.alive);
        }
        this.armies = this.armies.filter(a => a.members.length > 0);
    }

    // ------------------------------------------------------------------
    // Internal: wild enemy spawning
    // ------------------------------------------------------------------

    _trySpawnWildEnemy() {
        if (this.wildEnemies.length >= MAX_WILD_ENEMIES) return;

        const types = Object.keys(WILD_ENEMIES);
        const type = types[Math.floor(Math.random() * types.length)];

        // Spawn at a random map edge
        const edge = Math.floor(Math.random() * 4);
        let x, y;

        switch (edge) {
            case 0: // top
                x = Math.floor(Math.random() * MAP_WIDTH);
                y = 0;
                break;
            case 1: // bottom
                x = Math.floor(Math.random() * MAP_WIDTH);
                y = MAP_HEIGHT - 1;
                break;
            case 2: // left
                x = 0;
                y = Math.floor(Math.random() * MAP_HEIGHT);
                break;
            case 3: // right
                x = MAP_WIDTH - 1;
                y = Math.floor(Math.random() * MAP_HEIGHT);
                break;
        }

        this.spawnWildEnemy(type, x, y);
    }

    // ------------------------------------------------------------------
    // Utility
    // ------------------------------------------------------------------

    /**
     * Produce a canonical key for a pair of nation ids (sorted).
     * @param {string} a
     * @param {string} b
     * @returns {string}
     */
    _warKey(a, b) {
        return a < b ? `${a}|${b}` : `${b}|${a}`;
    }
}
