// ============================================================================
// WorldScene.js - World Overview Renderer (reads data from SimulationScene)
// ============================================================================
//
// This scene replaces the old GameScene as the visual renderer. It does NOT
// own any managers or simulation logic. Instead, it reads all entity data
// from SimulationScene and creates/syncs its own Phaser sprites each frame.
// ============================================================================

import {
    TILE_SIZE, MAP_WIDTH, MAP_HEIGHT, WORLD_WIDTH, WORLD_HEIGHT,
    NATIONS, BIOMES, NODE_TYPES,
} from '../config.js';
import { AutotileRenderer } from '../rendering/AutotileRenderer.js';

import { eventBus, EVENTS } from '../systems/EventBus.js';

// ============================================================================
// Constants
// ============================================================================

const CAMERA_PAN_SPEED = 300;       // pixels per second
const CAMERA_ZOOM_MIN = 0.5;
const CAMERA_ZOOM_MAX = 3.0;
const CAMERA_ZOOM_STEP = 0.1;

// Nation character sprite key mapping
const NATION_CHAR_MAP = {
    verdantia:  'josh',
    ironhold:   'manu',
    azuremist:  'alex',
    embercrown: 'lyria',
};

// ============================================================================
// Seeded RNG (for deterministic tile variation)
// ============================================================================

class TileRNG {
    constructor(seed) {
        this.state = seed % 2147483647;
        if (this.state <= 0) this.state += 2147483646;
    }
    next() {
        this.state = (this.state * 16807) % 2147483647;
        return (this.state - 1) / 2147483646;
    }
    nextInt(min, max) {
        return min + Math.floor(this.next() * (max - min + 1));
    }
    pick(arr) {
        return arr[Math.floor(this.next() * arr.length)];
    }
}

// ============================================================================
// WorldScene
// ============================================================================

export class WorldScene extends Phaser.Scene {
    constructor() {
        super({ key: 'WorldScene' });

        // Reference to the simulation scene (set in create)
        this.sim = null;

        // Visual layers
        this.terrainRT = null;          // RenderTexture for the terrain
        this.territoryGraphics = null;  // Graphics overlay for nation territories
        this.borderGraphics = null;     // Graphics overlay for nation borders
        this.selectionGraphics = null;  // Pulsing selection indicator

        // Sprite maps (entity id -> Phaser.Sprite)
        this._citizenSpriteMap = new Map();
        this._buildingSpriteMap = new Map();
        this._resourceSpriteMap = new Map();

        // Entity groups
        this.citizenSprites = null;
        this.buildingSprites = null;
        this.resourceSprites = null;
        this.decorSprites = null;
        this.bannerSprites = {};

        // Input state
        this.cursors = null;
        this.wasd = null;
        this.middleMouseDown = false;
        this.lastPointerPos = { x: 0, y: 0 };

        // Selection state
        this.selectedEntity = null;
        this.selectedType = null; // 'citizen', 'building', 'nation', 'resource'
        this.selectionPulse = null;

        // Internal stamp sprite for tinted terrain drawing
        this._stampSprite = null;
    }

    // ========================================================================
    // Phaser Lifecycle: create
    // ========================================================================

    create() {
        console.log('[WorldScene] Creating world view...');

        // 1. Get reference to the simulation scene
        this.sim = this.scene.get('SimulationScene');

        // 2. Paint the terrain onto a RenderTexture
        this._paintTerrain();

        // 3. Create entity sprites from simulation data
        this._createBuildingSprites();
        this._createCitizenSprites();
        this._createResourceSprites();

        // 4. Scatter decorative elements
        this._scatterDecorations();

        // 5. Draw nation territory overlays
        this._drawTerritoryOverlays();

        // 6. Place nation banners at settlement centers
        this._placeNationBanners();

        // 7. Configure camera
        this._setupCamera();

        // 8. Configure input controls
        this._setupInput();

        // 9. Setup selection system
        this._setupSelection();

        // 10. Setup event listeners for visual effects
        this._setupEventListeners();

        // 11. Handle sleep/wake lifecycle
        this.events.on('wake', () => {
            // Re-sync all sprites to current simulation state
            this._syncCitizenSprites();
            this._syncBuildingSprites();
        });

        console.log('[WorldScene] World view creation complete.');
    }

    // ========================================================================
    // Terrain Painting
    // ========================================================================

    _paintTerrain() {
        // Create a large RenderTexture to hold the entire painted map
        this.terrainRT = this.add.renderTexture(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
        this.terrainRT.setOrigin(0, 0);
        this.terrainRT.setDepth(-100);

        const terrain = this.sim.mapData.terrain;
        const halfW = Math.floor(MAP_WIDTH / 2);
        const halfH = Math.floor(MAP_HEIGHT / 2);

        // Define quadrants: each nation gets its own tileset from config
        const quadrants = [
            { name: 'NW', tileset: NATIONS.verdantia.tilesetKey,  ox: 0,     oy: 0,     w: halfW, h: halfH },
            { name: 'NE', tileset: NATIONS.ironhold.tilesetKey,   ox: halfW, oy: 0,     w: MAP_WIDTH - halfW, h: halfH },
            { name: 'SW', tileset: NATIONS.azuremist.tilesetKey,  ox: 0,     oy: halfH, w: halfW, h: MAP_HEIGHT - halfH },
            { name: 'SE', tileset: NATIONS.embercrown.tilesetKey, ox: halfW, oy: halfH, w: MAP_WIDTH - halfW, h: MAP_HEIGHT - halfH },
        ];

        // Paint each quadrant using AutotileRenderer
        for (const q of quadrants) {
            // Extract the biome sub-grid for this quadrant
            const subGrid = [];
            for (let ty = 0; ty < q.h; ty++) {
                const row = [];
                for (let tx = 0; tx < q.w; tx++) {
                    row.push(terrain[q.oy + ty][q.ox + tx]);
                }
                subGrid.push(row);
            }

            AutotileRenderer.paintTerrain(
                this,
                this.terrainRT,
                subGrid,
                { offsetX: q.ox, offsetY: q.oy },
                q.tileset,
                { seed: this.sim.mapGenerator.seed + q.name.charCodeAt(0) }
            );
        }

        // Destroy any leftover stamp sprite from AutotileRenderer
        if (this._stampSprite) {
            this._stampSprite.destroy();
            this._stampSprite = null;
        }

        console.log('[WorldScene] Terrain painted onto RenderTexture');
    }

    // ========================================================================
    // Entity Sprite Creation (reads from SimulationScene managers)
    // ========================================================================

    _createBuildingSprites() {
        this.buildingSprites = this.add.group();

        for (const building of this.sim.buildingManager.buildings) {
            const sprite = this._createSingleBuildingSprite(building);
            if (sprite) {
                this.buildingSprites.add(sprite);
                this._buildingSpriteMap.set(building.id, sprite);
            }
        }

        console.log(`[WorldScene] Building sprites created: ${this._buildingSpriteMap.size}`);
    }

    /**
     * Create a single building sprite from a building data record.
     * @param {object} building - The building data object from SimulationScene
     * @returns {Phaser.GameObjects.Sprite|null}
     */
    _createSingleBuildingSprite(building) {
        const spriteKey = building.spriteKey || (building.config ? building.config.spriteKey : 'building_house');

        // Verify the texture exists before creating
        if (!this.textures.exists(spriteKey)) {
            // Attempt fallback to a generic building texture
            const fallbackKey = 'building_house_1';
            if (!this.textures.exists(fallbackKey)) {
                return null;
            }
        }

        const sprite = this.add.sprite(building.worldX, building.worldY, spriteKey);
        sprite.setOrigin(0.5, 1.0);
        sprite.setScale(0.25);
        sprite.setDepth(building.worldY);

        // Apply nation tinting
        if (NATIONS[building.nationId]) {
            sprite.setTint(NATIONS[building.nationId].colorLight);
        }

        // Make interactive for click selection
        sprite.setInteractive(
            new Phaser.Geom.Rectangle(
                -sprite.width * 0.125, -sprite.height * 0.25,
                sprite.width * 0.25, sprite.height * 0.25
            ),
            Phaser.Geom.Rectangle.Contains
        );
        sprite.setData('entity', building);
        sprite.setData('entityType', 'building');
        sprite.setData('nationId', building.nationId);

        return sprite;
    }

    _createCitizenSprites() {
        this.citizenSprites = this.add.group();

        for (const citizen of this.sim.citizenManager.citizens) {
            if (!citizen.alive && !citizen.isAlive) continue;

            const sprite = this._createSingleCitizenSprite(citizen);
            if (sprite) {
                this.citizenSprites.add(sprite);
                this._citizenSpriteMap.set(citizen.id, sprite);
            }
        }

        console.log(`[WorldScene] Citizen sprites created: ${this._citizenSpriteMap.size}`);
    }

    /**
     * Create a single citizen sprite from a citizen data record.
     * @param {object} citizen - The citizen data object from SimulationScene
     * @returns {Phaser.GameObjects.Sprite|null}
     */
    _createSingleCitizenSprite(citizen) {
        const charLabel = citizen.charLabel || NATION_CHAR_MAP[citizen.nationId] || 'josh';
        const spriteKey = `char_${charLabel}_idle`;

        const sprite = this.add.sprite(citizen.worldX, citizen.worldY, spriteKey);
        sprite.setOrigin(0.5, 0.75);
        sprite.setDepth(citizen.worldY + 10);

        // Play idle animation if available
        const idleAnim = `${charLabel}_idle_down`;
        if (this.anims.exists(idleAnim)) {
            sprite.play(idleAnim);
        }

        // Make interactive for click selection
        sprite.setInteractive(
            new Phaser.Geom.Rectangle(-8, -12, 16, 24),
            Phaser.Geom.Rectangle.Contains
        );
        sprite.setData('entity', citizen);
        sprite.setData('entityType', 'citizen');
        sprite.setData('nationId', citizen.nationId);

        return sprite;
    }

    _createResourceSprites() {
        this.resourceSprites = this.add.group();

        for (const res of this.sim.resourceManager.resources) {
            const sprite = this._createSingleResourceSprite(res);
            if (sprite) {
                this.resourceSprites.add(sprite);
                this._resourceSpriteMap.set(`${res.tileX},${res.tileY}`, sprite);
            }
        }

        console.log(`[WorldScene] Resource sprites created: ${this._resourceSpriteMap.size}`);
    }

    /**
     * Create a single resource node sprite from a resource data record.
     * Uses the same visual logic as the old GameScene._spawnResourceNodes.
     * @param {object} res - The resource data object from SimulationScene
     * @returns {Phaser.GameObjects.Sprite|null}
     */
    _createSingleResourceSprite(res) {
        const worldX = res.worldX !== undefined ? res.worldX : res.tileX * TILE_SIZE + TILE_SIZE / 2;
        const worldY = res.worldY !== undefined ? res.worldY : res.tileY * TILE_SIZE + TILE_SIZE / 2;

        let sprite = null;

        switch (res.type) {
            case NODE_TYPES.TREE: {
                const treeTypes = ['tree_birch', 'tree_pine', 'tree_maple'];
                const treeKey = treeTypes[Math.floor(Math.random() * treeTypes.length)];
                if (!this.textures.exists(treeKey)) {
                    // Fallback: use first available tree texture
                    const available = treeTypes.find(k => this.textures.exists(k));
                    if (!available) return null;
                    sprite = this.add.sprite(worldX, worldY, available, 0);
                } else {
                    sprite = this.add.sprite(worldX, worldY, treeKey, 0);
                }
                sprite.setOrigin(0.5, 0.8);
                sprite.setDepth(worldY + 5);

                // Play sway animation if available
                if (sprite.texture.key === 'tree_birch' && this.anims.exists('tree_birch_sway')) {
                    sprite.play('tree_birch_sway');
                }
                break;
            }

            case NODE_TYPES.ROCK:
            case NODE_TYPES.ORE:
            case NODE_TYPES.GOLD_DEPOSIT: {
                const frame = Math.floor(Math.random() * 8);
                if (!this.textures.exists('stones')) return null;
                sprite = this.add.sprite(worldX, worldY, 'stones', frame);
                sprite.setOrigin(0.5, 0.5);
                sprite.setDepth(worldY);

                if (res.type === NODE_TYPES.GOLD_DEPOSIT) {
                    sprite.setTint(0xFFD700);
                } else if (res.type === NODE_TYPES.ORE) {
                    sprite.setTint(0xB0B0C0);
                }
                break;
            }

            case NODE_TYPES.FISH_SPOT: {
                if (!this.textures.exists('fish_point')) return null;
                sprite = this.add.sprite(worldX, worldY, 'fish_point', 0);
                sprite.setOrigin(0.5, 0.5);
                sprite.setDepth(worldY - 1);
                if (this.anims.exists('fish_bubbles')) {
                    sprite.play('fish_bubbles');
                }
                break;
            }

            case NODE_TYPES.BERRY_BUSH: {
                const frame = Math.floor(Math.random() * 4);
                if (!this.textures.exists('ground_stones')) return null;
                sprite = this.add.sprite(worldX, worldY, 'ground_stones', frame);
                sprite.setOrigin(0.5, 0.5);
                sprite.setDepth(worldY);
                sprite.setTint(0x66AA44);
                break;
            }

            case NODE_TYPES.FARM_PLOT: {
                if (this.textures.exists('tiles_soil')) {
                    sprite = this.add.sprite(worldX, worldY, 'tiles_soil');
                    sprite.setOrigin(0.5, 0.5);
                    sprite.setDepth(worldY - 5);
                    sprite.setCrop(0, 0, TILE_SIZE, TILE_SIZE);
                } else if (this.textures.exists('ground_stones')) {
                    sprite = this.add.sprite(worldX, worldY, 'ground_stones', 0);
                    sprite.setOrigin(0.5, 0.5);
                    sprite.setDepth(worldY - 5);
                    sprite.setTint(0x8B6914);
                } else {
                    return null;
                }
                break;
            }

            case NODE_TYPES.HUNT_ZONE: {
                if (this.textures.exists('animal_deer')) {
                    sprite = this.add.sprite(worldX, worldY, 'animal_deer', 0);
                    sprite.setOrigin(0.5, 0.5);
                    sprite.setDepth(worldY + 2);
                    if (this.anims.exists('deer_idle')) {
                        sprite.play('deer_idle');
                    }
                } else if (this.textures.exists('ground_stones')) {
                    sprite = this.add.sprite(worldX, worldY, 'ground_stones', 2);
                    sprite.setOrigin(0.5, 0.5);
                    sprite.setDepth(worldY);
                    sprite.setTint(0xCC8844);
                } else {
                    return null;
                }
                break;
            }

            default: {
                if (!this.textures.exists('stones')) return null;
                sprite = this.add.sprite(worldX, worldY, 'stones', 0);
                sprite.setOrigin(0.5, 0.5);
                sprite.setDepth(worldY);
                break;
            }
        }

        if (sprite) {
            sprite.setInteractive(
                new Phaser.Geom.Rectangle(-8, -8, 16, 16),
                Phaser.Geom.Rectangle.Contains
            );
            sprite.setData('entity', res);
            sprite.setData('entityType', 'resource');
        }

        return sprite;
    }

    // ========================================================================
    // Decorative Elements
    // ========================================================================

    _scatterDecorations() {
        this.decorSprites = this.add.group();
        const rng = new TileRNG(this.sim.mapGenerator.seed + 999);
        const terrain = this.sim.mapData.terrain;

        for (let ty = 0; ty < MAP_HEIGHT; ty += 3) {
            for (let tx = 0; tx < MAP_WIDTH; tx += 3) {
                if (rng.next() > 0.15) continue; // only 15% chance to place a decor

                const biome = terrain[ty][tx];
                const worldX = tx * TILE_SIZE + rng.nextInt(-4, 4);
                const worldY = ty * TILE_SIZE + rng.nextInt(-4, 4);

                // Near water: scatter shells/pebbles
                if (biome === BIOMES.SAND) {
                    if (rng.next() < 0.4 && this.textures.exists('ground_stones')) {
                        const frame = rng.nextInt(0, 7);
                        const spr = this.add.sprite(worldX, worldY, 'ground_stones', frame);
                        spr.setOrigin(0.5, 0.5);
                        spr.setDepth(worldY - 10);
                        spr.setAlpha(0.6);
                        this.decorSprites.add(spr);
                    }
                }

                // On grass: scatter flowers/small stones
                if (biome === BIOMES.GRASS) {
                    if (rng.next() < 0.3 && this.textures.exists('ground_stones')) {
                        const frame = rng.nextInt(0, 5);
                        const spr = this.add.sprite(worldX, worldY, 'ground_stones', frame);
                        spr.setOrigin(0.5, 0.5);
                        spr.setDepth(worldY - 10);
                        spr.setAlpha(0.4);
                        spr.setTint(rng.next() < 0.5 ? 0xAACC88 : 0xCCBB99);
                        this.decorSprites.add(spr);
                    }
                }

                // In forests: scatter darker ground elements
                if (biome === BIOMES.FOREST) {
                    if (rng.next() < 0.2 && this.textures.exists('ground_stones')) {
                        const frame = rng.nextInt(0, 3);
                        const spr = this.add.sprite(worldX, worldY, 'ground_stones', frame);
                        spr.setOrigin(0.5, 0.5);
                        spr.setDepth(worldY - 10);
                        spr.setAlpha(0.35);
                        spr.setTint(0x556633);
                        this.decorSprites.add(spr);
                    }
                }
            }
        }

        console.log(`[WorldScene] Decorations scattered: ${this.decorSprites.getLength()}`);
    }

    // ========================================================================
    // Territory Overlays
    // ========================================================================

    _drawTerritoryOverlays() {
        this.territoryGraphics = this.add.graphics();
        this.territoryGraphics.setDepth(-50);
        this.territoryGraphics.setAlpha(0.08);

        for (const [nationId, nationDef] of Object.entries(NATIONS)) {
            const tiles = this.sim.mapData.nationTerritories[nationId];
            if (!tiles || tiles.length === 0) continue;

            this.territoryGraphics.fillStyle(nationDef.color, 1);

            for (const tile of tiles) {
                this.territoryGraphics.fillRect(
                    tile.x * TILE_SIZE,
                    tile.y * TILE_SIZE,
                    TILE_SIZE,
                    TILE_SIZE
                );
            }
        }

        // Draw borders between nations
        this.borderGraphics = this.add.graphics();
        this.borderGraphics.setDepth(-49);
        this._drawNationBorders();
    }

    _drawNationBorders() {
        const halfW = Math.floor(MAP_WIDTH / 2);
        const halfH = Math.floor(MAP_HEIGHT / 2);
        const borderWidth = 2;

        this.borderGraphics.lineStyle(borderWidth, 0x333333, 0.3);

        // Vertical border (between west and east nations)
        this.borderGraphics.lineBetween(
            halfW * TILE_SIZE, 0,
            halfW * TILE_SIZE, WORLD_HEIGHT
        );

        // Horizontal border (between north and south nations)
        this.borderGraphics.lineBetween(
            0, halfH * TILE_SIZE,
            WORLD_WIDTH, halfH * TILE_SIZE
        );

        // Draw colored nation-specific border highlights
        for (const [nationId, nationDef] of Object.entries(NATIONS)) {
            this.borderGraphics.lineStyle(1, nationDef.color, 0.15);

            const center = this.sim.mapGenerator.getSettlementCenter(nationId);
            if (!center) continue;

            // Draw a soft territory boundary circle around the settlement
            const radius = 12 * TILE_SIZE;
            this.borderGraphics.strokeCircle(
                center.x * TILE_SIZE + TILE_SIZE / 2,
                center.y * TILE_SIZE + TILE_SIZE / 2,
                radius
            );
        }
    }

    // ========================================================================
    // Nation Banners
    // ========================================================================

    _placeNationBanners() {
        for (const [nationId, nationDef] of Object.entries(NATIONS)) {
            const center = this.sim.mapGenerator.getSettlementCenter(nationId);
            if (!center) continue;

            const worldX = center.x * TILE_SIZE + TILE_SIZE / 2;
            const worldY = center.y * TILE_SIZE + TILE_SIZE / 2;

            // Create a larger, more visible banner at the settlement center
            const bannerBg = this.add.circle(worldX, worldY - 20, 18, nationDef.color, 0.9);
            bannerBg.setDepth(1000);
            bannerBg.setStrokeStyle(3, 0xFFFFFF, 0.9);

            // Add nation initial text
            const initial = nationDef.name.charAt(0).toUpperCase();
            const bannerText = this.add.text(worldX, worldY - 20, initial, {
                fontFamily: 'monospace',
                fontSize: '16px',
                color: '#ffffff',
                fontStyle: 'bold',
            }).setOrigin(0.5).setDepth(1001);

            // Nation name label below the banner — bigger and clearer
            const nameLabel = this.add.text(worldX, worldY + 2, nationDef.name, {
                fontFamily: 'monospace',
                fontSize: '9px',
                color: nationDef.colorHex,
                fontStyle: 'bold',
                stroke: '#000000',
                strokeThickness: 3,
            }).setOrigin(0.5).setDepth(1001);

            // "Click to enter" hint below the name
            const hintLabel = this.add.text(worldX, worldY + 13, '▶ Enter', {
                fontFamily: 'monospace',
                fontSize: '7px',
                color: '#cccccc',
                stroke: '#000000',
                strokeThickness: 2,
            }).setOrigin(0.5).setDepth(1001).setAlpha(0.7);

            // Make the banner clickable with a larger hit area
            bannerBg.setInteractive(
                new Phaser.Geom.Circle(0, 0, 24),
                Phaser.Geom.Circle.Contains
            );
            bannerBg.setData('entity', { nationId, name: nationDef.name });
            bannerBg.setData('entityType', 'nation');
            bannerBg.setData('nationId', nationId);

            // Gentle pulse animation on the banner
            this.tweens.add({
                targets: bannerBg,
                scaleX: 1.15,
                scaleY: 1.15,
                duration: 1500,
                yoyo: true,
                repeat: -1,
                ease: 'Sine.easeInOut',
            });

            // Hover effect for better discoverability
            bannerBg.on('pointerover', () => {
                bannerBg.setStrokeStyle(3, 0xFFFF00, 1.0);
                hintLabel.setAlpha(1.0);
                hintLabel.setColor('#ffcc00');
            });
            bannerBg.on('pointerout', () => {
                bannerBg.setStrokeStyle(3, 0xFFFFFF, 0.9);
                hintLabel.setAlpha(0.7);
                hintLabel.setColor('#cccccc');
            });

            this.bannerSprites[nationId] = { bg: bannerBg, text: bannerText, label: nameLabel, hint: hintLabel };
        }
    }

    // ========================================================================
    // Camera Setup
    // ========================================================================

    _setupCamera() {
        const cam = this.cameras.main;

        // Set world bounds
        cam.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

        // Center on the map
        cam.centerOn(WORLD_WIDTH / 2, WORLD_HEIGHT / 2);

        // Set initial zoom
        cam.setZoom(1.5);

        // Smooth follow
        cam.setLerp(0.1, 0.1);

        // Background color (deep water blue)
        cam.setBackgroundColor('#1a2a3a');
    }

    // ========================================================================
    // Input Controls
    // ========================================================================

    _setupInput() {
        // WASD keys
        this.wasd = this.input.keyboard.addKeys({
            W: Phaser.Input.Keyboard.KeyCodes.W,
            A: Phaser.Input.Keyboard.KeyCodes.A,
            S: Phaser.Input.Keyboard.KeyCodes.S,
            D: Phaser.Input.Keyboard.KeyCodes.D,
        });

        // Arrow keys
        this.cursors = this.input.keyboard.createCursorKeys();

        // Mouse wheel zoom
        this.input.on('wheel', (pointer, gameObjects, deltaX, deltaY) => {
            const cam = this.cameras.main;
            if (deltaY > 0) {
                cam.setZoom(Math.max(CAMERA_ZOOM_MIN, cam.zoom - CAMERA_ZOOM_STEP));
            } else if (deltaY < 0) {
                cam.setZoom(Math.min(CAMERA_ZOOM_MAX, cam.zoom + CAMERA_ZOOM_STEP));
            }
        });

        // Middle-mouse drag to pan
        this.input.on('pointerdown', (pointer) => {
            if (pointer.middleButtonDown()) {
                this.middleMouseDown = true;
                this.lastPointerPos.x = pointer.x;
                this.lastPointerPos.y = pointer.y;
            }
        });

        this.input.on('pointerup', (pointer) => {
            if (!pointer.middleButtonDown()) {
                this.middleMouseDown = false;
            }
        });

        this.input.on('pointermove', (pointer) => {
            if (this.middleMouseDown) {
                const cam = this.cameras.main;
                const dx = (this.lastPointerPos.x - pointer.x) / cam.zoom;
                const dy = (this.lastPointerPos.y - pointer.y) / cam.zoom;
                cam.scrollX += dx;
                cam.scrollY += dy;
                this.lastPointerPos.x = pointer.x;
                this.lastPointerPos.y = pointer.y;
            }
        });

        // Debug toggle
        this.input.keyboard.on('keydown-F3', () => {
            this.debugMode = !this.debugMode;
            console.log(`[WorldScene] Debug mode: ${this.debugMode}`);
        });
    }

    // ========================================================================
    // Selection System
    // ========================================================================

    _setupSelection() {
        this.selectionGraphics = this.add.graphics();
        this.selectionGraphics.setDepth(2000);

        // Listen for clicks on interactive game objects
        this.input.on('gameobjectdown', (pointer, gameObject) => {
            if (pointer.leftButtonDown()) {
                this._handleEntityClick(gameObject);
            }
        });

        // Click on empty space to deselect
        this.input.on('pointerdown', (pointer) => {
            if (pointer.leftButtonDown()) {
                const hitObjects = this.input.hitTestPointer(pointer);
                if (hitObjects.length === 0) {
                    this._deselectEntity();
                }
            }
        });
    }

    _handleEntityClick(gameObject) {
        const entityType = gameObject.getData('entityType');
        const entity = gameObject.getData('entity');

        if (!entityType || !entity) return;

        this.selectedEntity = entity;
        this.selectedType = entityType;

        // Draw selection indicator
        this._drawSelectionIndicator(gameObject);

        // Emit appropriate event
        switch (entityType) {
            case 'citizen':
                eventBus.emit(EVENTS.UI_CITIZEN_SELECTED, {
                    citizen: entity,
                    nationId: entity.nationId,
                });
                console.log(`[WorldScene] Selected citizen: ${entity.name} (${entity.job}) [${entity.nationId}]`);
                break;

            case 'building':
                eventBus.emit(EVENTS.UI_BUILDING_SELECTED, {
                    building: entity,
                    nationId: entity.nationId,
                });
                console.log(`[WorldScene] Selected building: ${entity.buildingType} [${entity.nationId}]`);
                break;

            case 'nation':
                // Clicking a nation banner transitions to NationScene
                this.enterNation(entity.nationId);
                console.log(`[WorldScene] Entering nation: ${entity.name}`);
                break;

            case 'resource':
                console.log(`[WorldScene] Selected resource: ${entity.type} at (${entity.tileX}, ${entity.tileY})`);
                break;
        }
    }

    _drawSelectionIndicator(gameObject) {
        this.selectionGraphics.clear();

        if (this.selectionPulse) {
            this.selectionPulse.remove();
            this.selectionPulse = null;
        }

        const x = gameObject.x;
        const y = gameObject.y;
        const entityType = gameObject.getData('entityType');
        const nationId = gameObject.getData('nationId');

        // Determine color from nation
        let color = 0xFFFFFF;
        if (nationId && NATIONS[nationId]) {
            color = NATIONS[nationId].color;
        }

        // Selection ring radius based on entity type
        let radius = 12;
        if (entityType === 'building') radius = 16;
        if (entityType === 'nation') radius = 14;

        // Draw pulsing selection circle
        const drawRing = (alpha) => {
            this.selectionGraphics.clear();
            this.selectionGraphics.lineStyle(2, color, alpha);
            this.selectionGraphics.strokeCircle(x, y, radius);
            this.selectionGraphics.lineStyle(1, 0xFFFFFF, alpha * 0.5);
            this.selectionGraphics.strokeCircle(x, y, radius + 2);
        };

        drawRing(0.9);

        // Create pulsing tween
        const pulseObj = { alpha: 0.9 };
        this.selectionPulse = this.tweens.add({
            targets: pulseObj,
            alpha: 0.3,
            duration: 800,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
            onUpdate: () => {
                drawRing(pulseObj.alpha);
            },
        });
    }

    _deselectEntity() {
        this.selectedEntity = null;
        this.selectedType = null;
        this.selectionGraphics.clear();

        if (this.selectionPulse) {
            this.selectionPulse.remove();
            this.selectionPulse = null;
        }

        eventBus.emit(EVENTS.UI_PANEL_CLOSED, {});
    }

    // ========================================================================
    // Nation Transition
    // ========================================================================

    /**
     * Zoom into a nation's settlement and transition to NationScene.
     * @param {string} nationId - The nation to enter
     */
    enterNation(nationId) {
        const center = this.sim.mapGenerator.getSettlementCenter(nationId);
        if (!center) return;

        const cam = this.cameras.main;
        const worldX = center.x * TILE_SIZE + TILE_SIZE / 2;
        const worldY = center.y * TILE_SIZE + TILE_SIZE / 2;

        // Zoom-in transition
        cam.pan(worldX, worldY, 400, 'Power2');
        cam.zoomTo(3.0, 400, 'Power2');

        this.time.delayedCall(450, () => {
            this.scene.sleep('WorldScene');
            this.scene.sleep('UIScene');
            this.scene.launch('NationScene', { nationId });
            this.scene.launch('NationUIScene', { nationId });
            // Ensure NationUIScene renders on top of NationScene
            this.scene.bringToTop('NationUIScene');
        });
    }

    // ========================================================================
    // Event Listeners (Visual Effects)
    // ========================================================================

    _setupEventListeners() {
        // Listen for citizen thoughts to show thought bubbles
        eventBus.on(EVENTS.CITIZEN_THOUGHT, (data) => {
            this._showThoughtBubble(data.citizen, data.thought);
        });

        // Listen for combat events to show damage numbers
        eventBus.on(EVENTS.COMBAT_DAMAGE, (data) => {
            this._showDamageNumber(data);
        });

        // Listen for building completion
        eventBus.on(EVENTS.NATION_BUILDING_BUILT, (data) => {
            console.log(`[WorldScene] ${data.nationId} completed building: ${data.buildingType}`);
        });

        // Listen for citizen death
        eventBus.on(EVENTS.NATION_CITIZEN_DIED, (data) => {
            console.log(`[WorldScene] Citizen died: ${data.name} (${data.nationId}) - ${data.cause}`);
        });

        // Listen for diplomatic changes
        eventBus.on(EVENTS.DIPLO_STATE_CHANGED, (data) => {
            console.log(
                `[WorldScene] Diplomacy: ${data.nationA} <-> ${data.nationB}: ` +
                `${data.previousState} -> ${data.newState}`
            );
        });
    }

    // ========================================================================
    // Visual Effects
    // ========================================================================

    _showThoughtBubble(citizen, thought) {
        if (!citizen || !thought) return;

        // Find the sprite for this citizen
        const sprite = this._citizenSpriteMap.get(citizen.id);
        const x = citizen.worldX || (sprite ? sprite.x : 0);
        const y = (citizen.worldY || (sprite ? sprite.y : 0)) - 20;

        if (x === 0 && y === -20) return; // no valid position

        // Create a small thought text that fades out
        const text = this.add.text(x, y, thought.slice(0, 40), {
            fontFamily: 'monospace',
            fontSize: '6px',
            color: '#ffffff',
            backgroundColor: '#00000088',
            padding: { x: 2, y: 1 },
        }).setOrigin(0.5).setDepth(3000);

        this.tweens.add({
            targets: text,
            y: y - 15,
            alpha: 0,
            duration: 3000,
            ease: 'Power1',
            onComplete: () => text.destroy(),
        });
    }

    _showDamageNumber(data) {
        // Find the defender entity to position the number
        const defender = this.sim.citizenManager.citizens.find(c => c.name === data.target);
        if (!defender) return;

        const sprite = this._citizenSpriteMap.get(defender.id);
        const x = defender.worldX || (sprite ? sprite.x : 0);
        const y = (defender.worldY || (sprite ? sprite.y : 0)) - 10;

        if (x === 0 && y === -10) return;

        const dmgText = this.add.text(x, y, `-${data.damage}`, {
            fontFamily: 'monospace',
            fontSize: '8px',
            color: '#ff4444',
            fontStyle: 'bold',
            stroke: '#000000',
            strokeThickness: 2,
        }).setOrigin(0.5).setDepth(3000);

        this.tweens.add({
            targets: dmgText,
            y: y - 20,
            alpha: 0,
            duration: 1200,
            ease: 'Power2',
            onComplete: () => dmgText.destroy(),
        });
    }

    // ========================================================================
    // Phaser Lifecycle: update
    // ========================================================================

    update(time, delta) {
        // Camera controls (always use raw delta for camera, not game-speed scaled)
        this._updateCamera(delta);

        // Sync visual sprites with simulation data
        this._syncCitizenSprites();
        this._syncBuildingSprites();

        // Visual updates
        this._updateEntityDepths();
        this._updateCitizenAnimations();
        this._updateSelectionTracking();
    }

    // ========================================================================
    // Camera Update
    // ========================================================================

    _updateCamera(delta) {
        const cam = this.cameras.main;
        const speed = CAMERA_PAN_SPEED / cam.zoom;
        const dt = delta / 1000;

        let dx = 0;
        let dy = 0;

        // WASD
        if (this.wasd.A.isDown) dx -= speed * dt;
        if (this.wasd.D.isDown) dx += speed * dt;
        if (this.wasd.W.isDown) dy -= speed * dt;
        if (this.wasd.S.isDown) dy += speed * dt;

        // Arrow keys
        if (this.cursors.left.isDown) dx -= speed * dt;
        if (this.cursors.right.isDown) dx += speed * dt;
        if (this.cursors.up.isDown) dy -= speed * dt;
        if (this.cursors.down.isDown) dy += speed * dt;

        if (dx !== 0 || dy !== 0) {
            cam.scrollX += dx;
            cam.scrollY += dy;
        }
    }

    // ========================================================================
    // Sprite Sync (new sprites for new entities, destroy for dead/removed)
    // ========================================================================

    /**
     * Sync citizen sprites with the current simulation state.
     * Creates new sprites for citizens that appeared since last sync,
     * updates positions for existing citizens, and removes dead ones.
     */
    _syncCitizenSprites() {
        if (!this.sim || !this.sim.citizenManager) return;

        const citizens = this.sim.citizenManager.citizens;

        // Build a set of alive citizen IDs for quick lookup
        const aliveCitizenIds = new Set();

        for (const citizen of citizens) {
            const isAlive = citizen.alive !== false && citizen.isAlive !== false;

            if (isAlive) {
                aliveCitizenIds.add(citizen.id);

                if (this._citizenSpriteMap.has(citizen.id)) {
                    // Sprite exists: sync position
                    const sprite = this._citizenSpriteMap.get(citizen.id);
                    if (citizen.worldX !== undefined && citizen.worldY !== undefined) {
                        sprite.setPosition(citizen.worldX, citizen.worldY);
                    }
                    // Update entity reference in case the object was replaced
                    sprite.setData('entity', citizen);
                } else {
                    // No sprite yet: create one
                    const sprite = this._createSingleCitizenSprite(citizen);
                    if (sprite) {
                        this.citizenSprites.add(sprite);
                        this._citizenSpriteMap.set(citizen.id, sprite);
                    }
                }
            }
        }

        // Remove sprites for dead/removed citizens
        for (const [citizenId, sprite] of this._citizenSpriteMap) {
            if (!aliveCitizenIds.has(citizenId)) {
                // Destroy the health bar graphics if it exists
                const healthBar = sprite.getData('healthBar');
                if (healthBar) {
                    healthBar.destroy();
                }
                sprite.destroy();
                this._citizenSpriteMap.delete(citizenId);
            }
        }
    }

    /**
     * Sync building sprites with the current simulation state.
     * Creates new sprites for buildings that appeared since last sync,
     * and removes destroyed buildings.
     */
    _syncBuildingSprites() {
        if (!this.sim || !this.sim.buildingManager) return;

        const buildings = this.sim.buildingManager.buildings;

        // Build a set of active building IDs
        const activeBuildingIds = new Set();

        for (const building of buildings) {
            const isActive = !building.destroyed;

            if (isActive) {
                activeBuildingIds.add(building.id);

                if (!this._buildingSpriteMap.has(building.id)) {
                    // No sprite yet: create one
                    const sprite = this._createSingleBuildingSprite(building);
                    if (sprite) {
                        this.buildingSprites.add(sprite);
                        this._buildingSpriteMap.set(building.id, sprite);
                    }
                } else {
                    // Update entity reference
                    const sprite = this._buildingSpriteMap.get(building.id);
                    sprite.setData('entity', building);
                }
            }
        }

        // Remove sprites for destroyed/removed buildings
        for (const [buildingId, sprite] of this._buildingSpriteMap) {
            if (!activeBuildingIds.has(buildingId)) {
                sprite.destroy();
                this._buildingSpriteMap.delete(buildingId);
            }
        }
    }

    // ========================================================================
    // Visual Updates
    // ========================================================================

    /**
     * Update depth sorting for entities based on their y position.
     */
    _updateEntityDepths() {
        // Update citizen depths
        if (this.citizenSprites) {
            for (const sprite of this.citizenSprites.getChildren()) {
                const entity = sprite.getData('entity');
                if (entity && entity.alive !== false && entity.isAlive !== false) {
                    sprite.setDepth(sprite.y + 10);
                }
            }
        }

        // Update building depths
        if (this.buildingSprites) {
            for (const sprite of this.buildingSprites.getChildren()) {
                sprite.setDepth(sprite.y);
            }
        }
    }

    /**
     * Update citizen sprite positions and animations based on their data.
     */
    _updateCitizenAnimations() {
        if (!this.citizenSprites) return;

        for (const sprite of this.citizenSprites.getChildren()) {
            const entity = sprite.getData('entity');
            if (!entity || entity.alive === false || entity.isAlive === false) continue;

            // Sync sprite position with entity world position
            if (entity.worldX !== undefined && entity.worldY !== undefined) {
                sprite.setPosition(entity.worldX, entity.worldY);
            }

            // Determine animation based on movement state
            const charLabel = entity.charLabel || NATION_CHAR_MAP[entity.nationId] || 'josh';

            if (entity.moving && entity.path && entity.pathIndex < (entity.path ? entity.path.length : 0)) {
                // Walking animation
                const walkAnim = `${charLabel}_walk_down`;
                if (this.anims.exists(walkAnim) && sprite.anims.currentAnim?.key !== walkAnim) {
                    sprite.play(walkAnim);
                }
            } else {
                // Idle animation
                const idleAnim = `${charLabel}_idle_down`;
                if (this.anims.exists(idleAnim)) {
                    if (!sprite.anims.currentAnim || !sprite.anims.currentAnim.key.includes('idle')) {
                        sprite.play(idleAnim);
                    }
                }
            }

            // Update health bar visual if damaged
            if (entity.hp < entity.maxHp && entity.hp > 0) {
                this._drawHealthBar(sprite, entity.hp, entity.maxHp);
            }
        }
    }

    /**
     * Draw a small health bar above an entity sprite.
     */
    _drawHealthBar(sprite, hp, maxHp) {
        if (!sprite.getData('healthBar')) {
            const bar = this.add.graphics();
            bar.setDepth(sprite.depth + 1);
            sprite.setData('healthBar', bar);
        }

        const bar = sprite.getData('healthBar');
        bar.clear();

        const barWidth = 16;
        const barHeight = 2;
        const x = sprite.x - barWidth / 2;
        const y = sprite.y - 16;
        const ratio = Math.max(0, hp / maxHp);

        // Background
        bar.fillStyle(0x333333, 0.7);
        bar.fillRect(x, y, barWidth, barHeight);

        // Health fill
        const color = ratio > 0.5 ? 0x44CC44 : ratio > 0.25 ? 0xCCCC44 : 0xCC4444;
        bar.fillStyle(color, 0.9);
        bar.fillRect(x, y, barWidth * ratio, barHeight);

        bar.setPosition(0, 0);
        bar.setDepth(sprite.depth + 1);
    }

    /**
     * If an entity is selected, track its position for the selection ring.
     */
    _updateSelectionTracking() {
        if (!this.selectedEntity) return;

        const entity = this.selectedEntity;

        // For citizens, update the selection ring position to follow movement
        if (this.selectedType === 'citizen' && this.selectionPulse) {
            const sprite = this._citizenSpriteMap.get(entity.id);
            if (sprite && sprite.active) {
                // The tween's drawRing callback uses closure over x,y
                // so we need to re-draw if the entity has moved significantly
                // This is handled by the pulsing tween's onUpdate callback
            }
        }
    }

    // ========================================================================
    // Resource Helpers
    // ========================================================================

    _getBaseResourceAmount(nodeType) {
        const amounts = {
            [NODE_TYPES.TREE]: 50,
            [NODE_TYPES.ROCK]: 40,
            [NODE_TYPES.ORE]: 30,
            [NODE_TYPES.GOLD_DEPOSIT]: 15,
            [NODE_TYPES.FISH_SPOT]: 100,
            [NODE_TYPES.BERRY_BUSH]: 25,
            [NODE_TYPES.FARM_PLOT]: 0,
            [NODE_TYPES.HUNT_ZONE]: 60,
        };
        return amounts[nodeType] || 10;
    }

    _getResourceTypeForNode(nodeType) {
        const map = {
            [NODE_TYPES.TREE]: 'wood',
            [NODE_TYPES.ROCK]: 'stone',
            [NODE_TYPES.ORE]: 'iron',
            [NODE_TYPES.GOLD_DEPOSIT]: 'gold',
            [NODE_TYPES.FISH_SPOT]: 'food',
            [NODE_TYPES.BERRY_BUSH]: 'food',
            [NODE_TYPES.FARM_PLOT]: 'food',
            [NODE_TYPES.HUNT_ZONE]: 'food',
        };
        return map[nodeType] || 'food';
    }

    // ========================================================================
    // Public API (for UI scene or external control)
    // ========================================================================

    /**
     * Center the camera on a specific nation's settlement.
     */
    focusOnNation(nationId) {
        const center = this.sim.mapGenerator.getSettlementCenter(nationId);
        if (!center) return;

        const cam = this.cameras.main;
        cam.pan(
            center.x * TILE_SIZE + TILE_SIZE / 2,
            center.y * TILE_SIZE + TILE_SIZE / 2,
            500,
            'Power2'
        );
    }

    /**
     * Center the camera on a specific citizen.
     */
    focusOnCitizen(citizenId) {
        const citizen = this.sim.citizenManager
            ? this.sim.citizenManager.citizens.find(c => c.id === citizenId)
            : null;
        if (!citizen) return;

        const cam = this.cameras.main;
        cam.pan(citizen.worldX, citizen.worldY, 500, 'Power2');
    }

    // ========================================================================
    // Cleanup
    // ========================================================================

    shutdown() {
        console.log('[WorldScene] Shutting down...');

        // Clear selection
        this._deselectEntity();

        // Destroy all health bar graphics
        for (const [, sprite] of this._citizenSpriteMap) {
            const healthBar = sprite.getData('healthBar');
            if (healthBar) {
                healthBar.destroy();
            }
        }

        // Clear sprite maps
        this._citizenSpriteMap.clear();
        this._buildingSpriteMap.clear();
        this._resourceSpriteMap.clear();

        // Destroy the stamp sprite
        if (this._stampSprite) {
            this._stampSprite.destroy();
            this._stampSprite = null;
        }
    }
}
