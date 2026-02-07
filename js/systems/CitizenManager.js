// ============================================================================
// CitizenManager.js - Citizen Lifecycle: Spawning, Needs, Jobs, Death
// ============================================================================

import { eventBus, EVENTS } from './EventBus.js';
import { Citizen } from '../entities/Citizen.js';
import { JOBS, NEEDS, TILE_SIZE } from '../config.js';

// ------------------------------------------------------------------
// Inline fantasy name generator
// ------------------------------------------------------------------

const NAME_PREFIXES = [
    'Ael', 'Bran', 'Cor', 'Dael', 'Eld', 'Fen', 'Gal', 'Hel',
    'Ith', 'Jas', 'Kel', 'Lor', 'Myr', 'Nor', 'Oth', 'Pyr',
    'Quen', 'Ral', 'Sar', 'Thal', 'Ulf', 'Val', 'Wyn', 'Xan',
    'Yar', 'Zeph', 'Ash', 'Bel', 'Cael', 'Dor', 'Eira', 'Fin',
    'Grim', 'Hal', 'Ivy', 'Jun', 'Kira', 'Lun', 'Mael', 'Nyx',
];

const NAME_SUFFIXES = [
    'ric', 'wen', 'dor', 'mir', 'ius', 'ath', 'iel', 'rin',
    'oth', 'wyn', 'ar', 'en', 'is', 'on', 'uk', 'ax',
    'ora', 'iel', 'ius', 'ene', 'isa', 'ana', 'eth', 'lyn',
    'ara', 'iel', 'oth', 'ane', 'ith', 'orn', 'eld', 'ard',
];

function generateName() {
    const prefix = NAME_PREFIXES[Math.floor(Math.random() * NAME_PREFIXES.length)];
    const suffix = NAME_SUFFIXES[Math.floor(Math.random() * NAME_SUFFIXES.length)];
    return prefix + suffix;
}

// ------------------------------------------------------------------
// Movement helper
// ------------------------------------------------------------------
const CITIZEN_SPEED = 0.5; // tiles per second base speed

export class CitizenManager {
    /**
     * @param {Phaser.Scene}       scene
     * @param {EventBus}           eventBus
     * @param {PathfindingManager} pathfindingManager
     */
    constructor(scene, eventBus, pathfindingManager) {
        this.scene = scene;
        this.eventBus = eventBus;
        this.pathfinding = pathfindingManager;

        /** @type {Citizen[]} */
        this.citizens = [];

        /** Auto-increment id */
        this._nextId = 1;
    }

    // ------------------------------------------------------------------
    // Spawning
    // ------------------------------------------------------------------

    /**
     * Create and register a new citizen.
     *
     * @param {string}      nationId
     * @param {number}      tileX
     * @param {number}      tileY
     * @param {string|null} name - optional, auto-generated if null
     * @param {string}      job  - JOBS constant, defaults to IDLE
     * @returns {Citizen}
     */
    spawnCitizen(nationId, tileX, tileY, name = null, job = JOBS.IDLE) {
        const citizenName = name || generateName();
        const worldX = tileX * TILE_SIZE + TILE_SIZE / 2;
        const worldY = tileY * TILE_SIZE + TILE_SIZE / 2;

        const citizen = new Citizen(this.scene, {
            id: this._nextId++,
            nationId,
            name: citizenName,
            tileX,
            tileY,
            worldX,
            worldY,
            job,

            // Stats
            hp: 100,
            maxHp: 100,
            attack: 5,
            defense: 3,

            // Needs (start full)
            hunger: NEEDS.HUNGER_MAX,
            rest: NEEDS.REST_MAX,
            safety: NEEDS.SAFETY_MAX,

            // Movement
            path: null,
            pathIndex: 0,
            targetTileX: null,
            targetTileY: null,
            moving: false,

            // Task
            currentTask: null,
            alive: true,
        });

        this.citizens.push(citizen);

        this.eventBus.emit(EVENTS.NATION_CITIZEN_BORN, {
            citizen,
            nationId,
            name: citizenName,
            tileX,
            tileY,
        });

        return citizen;
    }

    // ------------------------------------------------------------------
    // Per-frame update
    // ------------------------------------------------------------------

    /**
     * Main simulation tick for all citizens.
     * @param {number} delta - ms since last frame
     */
    update(delta) {
        const deltaSeconds = delta / 1000;

        for (let i = this.citizens.length - 1; i >= 0; i--) {
            const citizen = this.citizens[i];
            if (!citizen.alive) continue;

            // --- Decay needs ---
            citizen.hunger -= NEEDS.HUNGER_DECAY_RATE * deltaSeconds;
            citizen.rest -= NEEDS.REST_DECAY_RATE * deltaSeconds;

            // Clamp
            citizen.hunger = Math.max(0, Math.min(citizen.hunger, NEEDS.HUNGER_MAX));
            citizen.rest = Math.max(0, Math.min(citizen.rest, NEEDS.REST_MAX));

            // --- Critical need responses ---
            if (citizen.hunger <= NEEDS.HUNGER_CRITICAL && citizen.currentTask !== 'seek_food') {
                this._assignUrgentTask(citizen, 'seek_food');
            } else if (citizen.rest <= NEEDS.REST_CRITICAL && citizen.currentTask !== 'seek_shelter') {
                this._assignUrgentTask(citizen, 'seek_shelter');
            } else if (citizen.safety <= NEEDS.SAFETY_CRITICAL && citizen.currentTask !== 'flee') {
                this._assignUrgentTask(citizen, 'flee');
            }

            // --- Movement ---
            if (citizen.moving && citizen.path && citizen.pathIndex < citizen.path.length) {
                this._processMovement(citizen, deltaSeconds);
            }

            // --- Death check ---
            if (citizen.hp <= 0 || citizen.hunger <= 0) {
                this._killCitizen(citizen);
            }
        }
    }

    // ------------------------------------------------------------------
    // Queries
    // ------------------------------------------------------------------

    /**
     * All living citizens of a nation.
     * @param {string} nationId
     * @returns {Citizen[]}
     */
    getCitizensForNation(nationId) {
        return this.citizens.filter(c => c.nationId === nationId && c.alive);
    }

    /**
     * Citizen occupying a specific tile, or null.
     * @param {number} tileX
     * @param {number} tileY
     * @returns {Citizen|null}
     */
    getCitizenAt(tileX, tileY) {
        return this.citizens.find(
            c => c.alive && c.tileX === tileX && c.tileY === tileY
        ) || null;
    }

    /**
     * Citizens that are alive, belong to the nation, and have no current task.
     * @param {string} nationId
     * @returns {Citizen[]}
     */
    getIdleCitizens(nationId) {
        return this.citizens.filter(
            c => c.alive &&
                 c.nationId === nationId &&
                 (!c.currentTask || c.currentTask === 'idle') &&
                 c.job === JOBS.IDLE
        );
    }

    /**
     * Change a citizen's job assignment.
     * @param {Citizen} citizen
     * @param {string}  job - JOBS constant
     */
    assignJob(citizen, job) {
        const oldJob = citizen.job;
        citizen.job = job;

        this.eventBus.emit(EVENTS.CITIZEN_TASK_STARTED, {
            citizen,
            nationId: citizen.nationId,
            job,
            previousJob: oldJob,
        });
    }

    /**
     * Find nearest living citizen of a given nation.
     * @param {number} x - world x
     * @param {number} y - world y
     * @param {string} nationId
     * @returns {Citizen|null}
     */
    getNearestCitizen(x, y, nationId) {
        let best = null;
        let bestDist = Infinity;

        for (const citizen of this.citizens) {
            if (!citizen.alive) continue;
            if (nationId && citizen.nationId !== nationId) continue;

            const dx = citizen.worldX - x;
            const dy = citizen.worldY - y;
            const dist = dx * dx + dy * dy;

            if (dist < bestDist) {
                bestDist = dist;
                best = citizen;
            }
        }

        return best;
    }

    /**
     * Count of living citizens for a nation.
     * @param {string} nationId
     * @returns {number}
     */
    getPopulation(nationId) {
        let count = 0;
        for (const citizen of this.citizens) {
            if (citizen.alive && citizen.nationId === nationId) count++;
        }
        return count;
    }

    // ------------------------------------------------------------------
    // Internal helpers
    // ------------------------------------------------------------------

    /**
     * Override current task with an urgent need-driven task.
     * @param {Citizen} citizen
     * @param {string}  task
     */
    _assignUrgentTask(citizen, task) {
        citizen.currentTask = task;

        this.eventBus.emit(EVENTS.CITIZEN_THOUGHT, {
            citizen,
            nationId: citizen.nationId,
            thought: `I need to ${task.replace('_', ' ')}!`,
            urgency: 'critical',
        });
    }

    /**
     * Step a citizen along their current pathfinding path.
     * @param {Citizen} citizen
     * @param {number}  dt - seconds
     */
    _processMovement(citizen, dt) {
        const target = citizen.path[citizen.pathIndex];
        const targetWorldX = target.x * TILE_SIZE + TILE_SIZE / 2;
        const targetWorldY = target.y * TILE_SIZE + TILE_SIZE / 2;

        const dx = targetWorldX - citizen.worldX;
        const dy = targetWorldY - citizen.worldY;
        const dist = Math.sqrt(dx * dx + dy * dy);

        const moveAmount = CITIZEN_SPEED * TILE_SIZE * dt;

        if (dist <= moveAmount) {
            // Arrived at waypoint
            citizen.worldX = targetWorldX;
            citizen.worldY = targetWorldY;
            citizen.tileX = target.x;
            citizen.tileY = target.y;
            citizen.pathIndex++;

            if (citizen.pathIndex >= citizen.path.length) {
                // Reached destination
                citizen.moving = false;
                citizen.path = null;
                citizen.pathIndex = 0;
                citizen.targetTileX = null;
                citizen.targetTileY = null;

                this.eventBus.emit(EVENTS.CITIZEN_MOVED, {
                    citizen,
                    nationId: citizen.nationId,
                    tileX: citizen.tileX,
                    tileY: citizen.tileY,
                });
            }
        } else {
            // Move towards waypoint
            const nx = dx / dist;
            const ny = dy / dist;
            citizen.worldX += nx * moveAmount;
            citizen.worldY += ny * moveAmount;
        }

        // Update sprite position
        if (citizen.sprite) {
            citizen.sprite.setPosition(citizen.worldX, citizen.worldY);
        }
    }

    /**
     * Kill a citizen, remove from active list, emit death event.
     * @param {Citizen} citizen
     */
    _killCitizen(citizen) {
        citizen.alive = false;
        citizen.moving = false;
        citizen.currentTask = null;

        if (citizen.sprite) {
            citizen.sprite.setAlpha(0.2);
        }

        this.eventBus.emit(EVENTS.NATION_CITIZEN_DIED, {
            citizen,
            nationId: citizen.nationId,
            name: citizen.name,
            cause: citizen.hp <= 0 ? 'combat' : 'starvation',
            tileX: citizen.tileX,
            tileY: citizen.tileY,
        });
    }
}
