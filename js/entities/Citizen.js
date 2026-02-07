// ============================================================================
// Citizen.js - Main Citizen Entity with State Machine, Needs, and Inventory
// ============================================================================

import { TILE_SIZE, JOBS, NEEDS } from '../config.js';

// Animation frame layout (spritesheet rows, 4 frames per row)
const DIR_ROW = { down: 0, up: 1, left: 2, right: 3 };
const FRAMES_PER_ROW = 4;
const WALK_ANIM_RATE = 8; // frames per second

export class Citizen {
    /**
     * @param {Phaser.Scene} scene - The scene this citizen belongs to
     * @param {number} x - Starting tile x coordinate
     * @param {number} y - Starting tile y coordinate
     * @param {string} nationId - Owning nation id
     * @param {string} name - Display name for this citizen
     * @param {string} spriteKey - Phaser texture / spritesheet key
     */
    constructor(scene, x, y, nationId, name, spriteKey) {
        this.scene = scene;
        this.tileX = x;
        this.tileY = y;
        this.nationId = nationId;
        this.name = name;
        this.spriteKey = spriteKey;

        // --- Job ---
        this.job = JOBS.IDLE;

        // --- Needs ---
        this.needs = {
            hunger: NEEDS.HUNGER_MAX,
            rest: NEEDS.REST_MAX,
            safety: NEEDS.SAFETY_MAX,
        };

        // --- Inventory ---
        this.inventory = {
            food: 0,
            wood: 0,
            stone: 0,
            iron: 0,
            gold: 0,
        };

        // --- State machine ---
        this.state = 'idle'; // 'idle' | 'moving' | 'working' | 'fighting' | 'resting' | 'socializing'

        // --- Pathfinding ---
        this.currentPath = [];
        this.pathIndex = 0;

        // --- Interaction target ---
        this.targetEntity = null;

        // --- Agent binding (set by CitizenAgent) ---
        this.agent = null;

        // --- Thoughts (for UI display) ---
        this.thoughts = [];

        // --- Movement ---
        this.speed = 1.0; // tiles per second base speed
        this._moveProgress = 0; // 0-1 interpolation between current tile and next

        // --- Combat stats ---
        this.maxHp = 100;
        this.hp = this.maxHp;
        this.attack = 5;
        this.defense = 2;

        // --- Alive flag ---
        this.isAlive = true;

        // --- Direction facing ---
        this._direction = 'down';

        // --- World position ---
        this.worldX = x * TILE_SIZE + TILE_SIZE / 2;
        this.worldY = y * TILE_SIZE + TILE_SIZE / 2;

        // --- Create the Phaser sprite (only if scene supports rendering) ---
        this.sprite = null;
        if (scene && scene.add) {
            this.sprite = scene.add.sprite(this.worldX, this.worldY, spriteKey);
            this.sprite.setOrigin(0.5, 0.5);

            // Set up walk animations for each direction
            this._createAnimations(spriteKey);

            // Back-reference
            this.sprite.setData('entity', this);
            this.sprite.setData('entityType', 'citizen');
        }
    }

    // -----------------------------------------------------------------------
    // Animation setup
    // -----------------------------------------------------------------------

    _createAnimations(key) {
        const directions = ['down', 'up', 'left', 'right'];
        for (let i = 0; i < directions.length; i++) {
            const animKey = `${key}_walk_${directions[i]}`;
            // Only create if not already registered (shared spritesheet)
            if (!this.scene.anims.exists(animKey)) {
                this.scene.anims.create({
                    key: animKey,
                    frames: this.scene.anims.generateFrameNumbers(key, {
                        start: i * FRAMES_PER_ROW,
                        end: i * FRAMES_PER_ROW + FRAMES_PER_ROW - 1,
                    }),
                    frameRate: WALK_ANIM_RATE,
                    repeat: -1,
                });
            }
        }
    }

    // -----------------------------------------------------------------------
    // Main update loop
    // -----------------------------------------------------------------------

    /**
     * Called every frame by the simulation system.
     * @param {number} delta - Elapsed ms since last frame
     */
    update(delta) {
        if (!this.isAlive) return;

        const dt = delta / 1000; // seconds

        // --- Decay needs ---
        this.needs.hunger = Math.max(this.needs.hunger - NEEDS.HUNGER_DECAY_RATE * dt, 0);
        this.needs.rest = Math.max(this.needs.rest - NEEDS.REST_DECAY_RATE * dt, 0);

        // --- State behaviour ---
        switch (this.state) {
            case 'moving':
                this._updateMovement(dt);
                break;
            case 'idle':
            case 'working':
            case 'fighting':
            case 'resting':
            case 'socializing':
                // Animation handled below
                break;
        }

        // --- Sprite animation ---
        this._updateAnimation();
    }

    // -----------------------------------------------------------------------
    // Movement
    // -----------------------------------------------------------------------

    /**
     * Internal: advance along the current path.
     */
    _updateMovement(dt) {
        if (!this.currentPath || this.pathIndex >= this.currentPath.length) {
            // Arrived at destination
            this.state = this.targetEntity ? 'working' : 'idle';
            this.currentPath = [];
            this.pathIndex = 0;
            this._moveProgress = 0;
            return;
        }

        const target = this.currentPath[this.pathIndex];
        const startX = this.tileX * TILE_SIZE + TILE_SIZE / 2;
        const startY = this.tileY * TILE_SIZE + TILE_SIZE / 2;
        const endX = target.x * TILE_SIZE + TILE_SIZE / 2;
        const endY = target.y * TILE_SIZE + TILE_SIZE / 2;

        // Update direction based on movement vector
        const dx = target.x - this.tileX;
        const dy = target.y - this.tileY;
        if (Math.abs(dx) >= Math.abs(dy)) {
            this._direction = dx > 0 ? 'right' : 'left';
        } else {
            this._direction = dy > 0 ? 'down' : 'up';
        }

        // Advance interpolation
        this._moveProgress += this.speed * dt;

        if (this._moveProgress >= 1) {
            // Snap to the next tile
            this.tileX = target.x;
            this.tileY = target.y;
            this.worldX = endX;
            this.worldY = endY;
            if (this.sprite) this.sprite.setPosition(endX, endY);
            this._moveProgress = 0;
            this.pathIndex++;
        } else {
            // Smooth interpolation between tiles
            const lerpX = startX + (endX - startX) * this._moveProgress;
            const lerpY = startY + (endY - startY) * this._moveProgress;
            this.worldX = lerpX;
            this.worldY = lerpY;
            if (this.sprite) this.sprite.setPosition(lerpX, lerpY);
        }
    }

    /**
     * Internal: play the correct animation frame for the current state.
     */
    _updateAnimation() {
        if (!this.sprite) return;

        const walkAnimKey = `${this.spriteKey}_walk_${this._direction}`;

        if (this.state === 'moving') {
            if (this.sprite.anims.currentAnim?.key !== walkAnimKey) {
                this.sprite.play(walkAnimKey, true);
            }
        } else {
            // Idle: show first frame of current direction
            this.sprite.stop();
            const row = DIR_ROW[this._direction] || 0;
            this.sprite.setFrame(row * FRAMES_PER_ROW);
        }
    }

    // -----------------------------------------------------------------------
    // Public movement API
    // -----------------------------------------------------------------------

    /**
     * Assign a path for this citizen to follow.
     * @param {Array<{x: number, y: number}>} path - Array of tile coordinates
     */
    moveTo(path) {
        if (!path || path.length === 0) return;
        this.currentPath = path;
        this.pathIndex = 0;
        this._moveProgress = 0;
        this.state = 'moving';
    }

    // -----------------------------------------------------------------------
    // Job management
    // -----------------------------------------------------------------------

    /**
     * Assign a new job to this citizen.
     * @param {string} job - A value from JOBS
     */
    setJob(job) {
        this.job = job;

        // Apply a subtle tint based on job for visual distinction
        const tintMap = {
            [JOBS.FARMER]:     0x88cc88,
            [JOBS.MINER]:      0xaaaacc,
            [JOBS.LUMBERJACK]: 0xccaa77,
            [JOBS.HUNTER]:     0xcc8888,
            [JOBS.FISHER]:     0x88aacc,
            [JOBS.BUILDER]:    0xcccc88,
            [JOBS.SOLDIER]:    0xcc6666,
            [JOBS.TRADER]:     0xccaa44,
            [JOBS.SCHOLAR]:    0xaa88cc,
        };

        if (tintMap[job] && this.sprite) {
            this.sprite.setTint(tintMap[job]);
        } else if (this.sprite) {
            this.sprite.clearTint();
        }
    }

    // -----------------------------------------------------------------------
    // Thoughts
    // -----------------------------------------------------------------------

    /**
     * Add a thought string to the citizen's recent thoughts list (max 10).
     * @param {string} text
     */
    addThought(text) {
        this.thoughts.push(text);
        if (this.thoughts.length > 10) {
            this.thoughts.shift();
        }
    }

    // -----------------------------------------------------------------------
    // Inventory
    // -----------------------------------------------------------------------

    /**
     * Add resources to this citizen's inventory.
     * @param {string} type - Resource type key (food, wood, etc.)
     * @param {number} amount
     */
    addToInventory(type, amount) {
        if (this.inventory.hasOwnProperty(type)) {
            this.inventory[type] += amount;
        }
    }

    /**
     * Remove resources from inventory. Returns the actual amount removed.
     * @param {string} type
     * @param {number} amount
     * @returns {number}
     */
    removeFromInventory(type, amount) {
        if (!this.inventory.hasOwnProperty(type)) return 0;
        const removed = Math.min(this.inventory[type], amount);
        this.inventory[type] -= removed;
        return removed;
    }

    /**
     * @returns {number} Sum of all items currently carried
     */
    getTotalInventory() {
        return Object.values(this.inventory).reduce((sum, v) => sum + v, 0);
    }

    // -----------------------------------------------------------------------
    // Combat
    // -----------------------------------------------------------------------

    /**
     * Apply damage to this citizen.
     * @param {number} amount - Raw damage (defense is NOT auto-applied here)
     */
    takeDamage(amount) {
        if (!this.isAlive) return;

        this.hp = Math.max(this.hp - amount, 0);

        // Flash red
        if (this.sprite && this.scene && this.scene.time) {
            this.sprite.setTint(0xff0000);
            this.scene.time.delayedCall(100, () => {
                if (this.sprite && this.isAlive) {
                    this.sprite.clearTint();
                    // Re-apply job tint if needed
                    this.setJob(this.job);
                }
            });
        }

        if (this.hp <= 0) {
            this.die();
        }
    }

    /**
     * Handle citizen death: play animation, mark as dead.
     */
    die() {
        this.isAlive = false;
        this.state = 'idle';
        this.currentPath = [];

        if (this.sprite && this.scene && this.scene.tweens) {
            // Simple death effect: fade out and tint grey
            this.sprite.setTint(0x333333);
            this.scene.tweens.add({
                targets: this.sprite,
                alpha: 0,
                duration: 600,
                onComplete: () => {
                    if (this.sprite) {
                        this.sprite.destroy();
                        this.sprite = null;
                    }
                },
            });
        }
    }

    /**
     * Restore hp.
     * @param {number} amount
     */
    heal(amount) {
        if (!this.isAlive) return;
        this.hp = Math.min(this.hp + amount, this.maxHp);
    }

    // -----------------------------------------------------------------------
    // Needs restoration
    // -----------------------------------------------------------------------

    /**
     * Restore hunger.
     * @param {number} amount
     */
    feed(amount) {
        this.needs.hunger = Math.min(this.needs.hunger + amount, NEEDS.HUNGER_MAX);
    }

    /**
     * Restore rest.
     * @param {number} amount
     */
    rest(amount) {
        this.needs.rest = Math.min(this.needs.rest + amount, NEEDS.REST_MAX);
    }

    // -----------------------------------------------------------------------
    // Direction helper
    // -----------------------------------------------------------------------

    /**
     * @returns {'up'|'down'|'left'|'right'} Current facing direction
     */
    getDirection() {
        return this._direction;
    }

    // -----------------------------------------------------------------------
    // Position helpers
    // -----------------------------------------------------------------------

    /**
     * @returns {{ x: number, y: number }} Current tile coordinates
     */
    getTilePosition() {
        return { x: this.tileX, y: this.tileY };
    }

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
        this.currentPath = [];
        this.targetEntity = null;
        this.agent = null;
        this.scene = null;
    }
}
