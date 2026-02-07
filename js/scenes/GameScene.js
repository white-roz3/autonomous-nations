// ============================================================================
// GameScene.js - Core Phaser 3 Scene: Map, Entities, Managers, Simulation Loop
// ============================================================================

import {
    TILE_SIZE, MAP_WIDTH, MAP_HEIGHT, WORLD_WIDTH, WORLD_HEIGHT,
    NATIONS, JOBS, BUILDINGS, BIOMES, NODE_TYPES,
    RESOURCE_TICK_INTERVAL, NATION_DECISION_INTERVAL, CITIZEN_DECISION_INTERVAL,
    gameSpeed,
} from '../config.js';

import { eventBus, EVENTS } from '../systems/EventBus.js';
import { MapGenerator } from '../systems/MapGenerator.js';
import { PathfindingManager } from '../systems/PathfindingManager.js';
import { NationManager } from '../systems/NationManager.js';
import { ResourceManager } from '../systems/ResourceManager.js';
import { BuildingManager } from '../systems/BuildingManager.js';
import { CitizenManager } from '../systems/CitizenManager.js';
import { CombatManager } from '../systems/CombatManager.js';
import { DiplomacyManager } from '../systems/DiplomacyManager.js';
import { LLMClient } from '../agents/LLMClient.js';
import { AgentScheduler } from '../agents/AgentScheduler.js';
import { SoulManager } from '../agents/SoulManager.js';
import { MemorySystem } from '../agents/MemorySystem.js';
import { NationAgent } from '../agents/NationAgent.js';
import { CitizenAgent } from '../agents/CitizenAgent.js';

// ============================================================================
// Constants
// ============================================================================

const CAMERA_PAN_SPEED = 300;       // pixels per second
const CAMERA_ZOOM_MIN = 0.5;
const CAMERA_ZOOM_MAX = 3.0;
const CAMERA_ZOOM_STEP = 0.1;

// Tileset layout: 384x640 = 24 cols x 40 rows of 16x16
const TILESET_COLS = 24;
const TILESET_ROWS = 40;

// Grass tile rows within the tileset image (rows 0-2 are basic grass variants)
const GRASS_TILE_INDICES = [
    // Row 0: basic grass tiles (col 0-7)
    { row: 0, cols: [0, 1, 2, 3, 4, 5, 6, 7] },
    // Row 1: slightly different grass
    { row: 1, cols: [0, 1, 2, 3, 4, 5, 6, 7] },
    // Row 2: more grass variants
    { row: 2, cols: [0, 1, 2, 3, 4, 5, 6, 7] },
];

// Decoration tile candidates (flowers, pebbles, etc.) from the grass tilesets
const DECOR_TILE_INDICES = [
    { row: 3, cols: [0, 1, 2, 3, 4, 5] },
    { row: 4, cols: [0, 1, 2, 3] },
];

// Sand tile region in the tileset
const SAND_TILE_INDICES = [
    { row: 5, cols: [0, 1, 2, 3, 4, 5, 6, 7] },
];

// Mountain/cliff tile region
const MOUNTAIN_TILE_INDICES = [
    { row: 8, cols: [0, 1, 2, 3, 4, 5] },
];

const CLIFF_TILE_INDICES = [
    { row: 7, cols: [0, 1, 2, 3, 4, 5] },
];

// Path tile region
const PATH_TILE_INDICES = [
    { row: 6, cols: [0, 1, 2, 3] },
];

// Forest tile region (dense grass with undergrowth look)
const FOREST_TILE_INDICES = [
    { row: 2, cols: [8, 9, 10, 11, 12, 13, 14, 15] },
];

// Citizen starting configurations per nation
const STARTING_CITIZENS = [
    { job: JOBS.FARMER,     count: 3 },
    { job: JOBS.LUMBERJACK, count: 1 },
    { job: JOBS.MINER,      count: 1 },
    { job: JOBS.HUNTER,     count: 1 },
    { job: JOBS.BUILDER,    count: 1 },
    { job: JOBS.SOLDIER,    count: 1 },
];

// Nation character sprite key mapping
const NATION_CHAR_MAP = {
    verdantia:  'josh',
    ironhold:   'manu',
    azuremist:  'alex',
    embercrown: 'lyria',
};

// Building placement offsets relative to settlement center (3 houses, 1 barn, 1 silo)
const BUILDING_LAYOUT = [
    { def: BUILDINGS.HOUSE, offsetX: -2, offsetY: -2 },
    { def: BUILDINGS.HOUSE, offsetX:  0, offsetY: -2 },
    { def: BUILDINGS.HOUSE, offsetX:  2, offsetY: -2 },
    { def: BUILDINGS.FARM,  offsetX: -2, offsetY:  1 },
    { def: BUILDINGS.SILO,  offsetX:  2, offsetY:  1 },
];

// Fantasy name generator (inline)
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
    'ora', 'ene', 'isa', 'ana', 'eth', 'lyn', 'ara', 'ane',
    'ith', 'orn', 'eld', 'ard',
];

function generateFantasyName() {
    const pre = NAME_PREFIXES[Math.floor(Math.random() * NAME_PREFIXES.length)];
    const suf = NAME_SUFFIXES[Math.floor(Math.random() * NAME_SUFFIXES.length)];
    return pre + suf;
}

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
// GameScene
// ============================================================================

export class GameScene extends Phaser.Scene {
    constructor() {
        super({ key: 'GameScene' });

        // Systems
        this.mapGenerator = null;
        this.pathfinding = null;
        this.nationManager = null;
        this.resourceManager = null;
        this.buildingManager = null;
        this.citizenManager = null;
        this.combatManager = null;
        this.diplomacyManager = null;

        // AI agents
        this.llmClient = null;
        this.agentScheduler = null;
        this.soulManager = null;
        this.memorySystem = null;
        this.nationAgents = {};
        this.citizenAgents = [];

        // Visual layers
        this.terrainRT = null;         // RenderTexture for the terrain
        this.territoryGraphics = null; // Graphics overlay for nation territories
        this.borderGraphics = null;    // Graphics overlay for nation borders
        this.selectionGraphics = null; // Pulsing selection indicator

        // Entity groups
        this.resourceSprites = null;
        this.buildingSprites = null;
        this.citizenSprites = null;
        this.decorSprites = null;
        this.bannerSprites = {};

        // Input state
        this.cursors = null;
        this.wasd = null;
        this.middleMouseDown = false;
        this.lastPointerPos = { x: 0, y: 0 };

        // Selection state
        this.selectedEntity = null;
        this.selectedType = null; // 'citizen', 'building', 'nation'
        this.selectionPulse = null;

        // Map data cache
        this.mapData = null;

        // Tick tracking
        this.simulationTime = 0;
        this.tickAccumulator = 0;

        // Debug
        this.debugMode = false;
    }

    // ========================================================================
    // Phaser Lifecycle: create
    // ========================================================================

    create() {
        console.log('[GameScene] Creating game world...');

        // 1. Generate the world map
        this._generateMap();

        // 2. Paint the terrain onto a RenderTexture
        this._paintTerrain();

        // 3. Initialize all game managers
        this._initManagers();

        // 4. Spawn initial buildings for each nation
        this._spawnInitialBuildings();

        // 5. Spawn initial citizens for each nation
        this._spawnInitialCitizens();

        // 6. Spawn resource nodes from map data
        this._spawnResourceNodes();

        // 7. Scatter decorative elements
        this._scatterDecorations();

        // 8. Draw nation territory overlays
        this._drawTerritoryOverlays();

        // 9. Place nation banners at settlement centers
        this._placeNationBanners();

        // 10. Initialize AI agent system
        this._initAgentSystem();

        // 11. Configure camera
        this._setupCamera();

        // 12. Configure input controls
        this._setupInput();

        // 13. Setup selection system
        this._setupSelection();

        // 14. Setup event listeners
        this._setupEventListeners();

        // 15. Create minimap indicator (simple colored dot per nation)
        this._createMinimapIndicators();

        // 16. Launch UI overlay scene in parallel
        this.scene.launch('UIScene');

        console.log('[GameScene] World creation complete.');
    }

    // ========================================================================
    // Map Generation
    // ========================================================================

    _generateMap() {
        this.mapGenerator = new MapGenerator();
        this.mapData = this.mapGenerator.generate();
        console.log(
            `[GameScene] Map generated: ${MAP_WIDTH}x${MAP_HEIGHT} tiles, ` +
            `${this.mapData.resources.length} resource nodes`
        );
    }

    // ========================================================================
    // Terrain Painting
    // ========================================================================

    _paintTerrain() {
        // Create a large RenderTexture to hold the entire painted map
        this.terrainRT = this.add.renderTexture(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
        this.terrainRT.setOrigin(0, 0);
        this.terrainRT.setDepth(-100);

        const rng = new TileRNG(this.mapGenerator.seed);
        const terrain = this.mapData.terrain;

        // Determine which tileset to use per tile based on nation quadrant
        // NW=spring (Verdantia), NE=fall (Ironhold), SW=water (Azuremist), SE=summer (Embercrown)
        const halfW = Math.floor(MAP_WIDTH / 2);
        const halfH = Math.floor(MAP_HEIGHT / 2);

        // Pre-fetch tileset texture sources for direct canvas drawing
        const tilesetKeys = {
            spring: 'tiles_spring',
            summer: 'tiles_summer',
            fall:   'tiles_fall',
            water:  'tiles_water',
        };

        // Paint each tile
        for (let ty = 0; ty < MAP_HEIGHT; ty++) {
            for (let tx = 0; tx < MAP_WIDTH; tx++) {
                const biome = terrain[ty][tx];
                const worldX = tx * TILE_SIZE;
                const worldY = ty * TILE_SIZE;

                // Determine the quadrant tileset for this tile
                const tilesetKey = this._getTilesetForPosition(tx, ty, halfW, halfH);

                // Select appropriate tile region from the tileset based on biome
                const tileInfo = this._selectTileForBiome(biome, tx, ty, rng);

                // Draw the tile from the tileset onto the render texture
                this._drawTileFromTileset(tilesetKey, tileInfo, worldX, worldY, tileInfo.tint);
            }
        }

        console.log('[GameScene] Terrain painted onto RenderTexture');
    }

    /**
     * Determine which tileset image to use based on the tile's quadrant position.
     * Uses a smooth gradient blend at borders to avoid harsh transitions.
     */
    _getTilesetForPosition(tx, ty, halfW, halfH) {
        // Primary quadrant assignment (no blending for now - all quadrants
        // use same grass fill tiles so the visual difference comes from
        // the tileset's seasonal coloring only)
        if (tx < halfW && ty < halfH) return 'tiles_spring';  // NW - Verdantia
        if (tx >= halfW && ty < halfH) return 'tiles_fall';    // NE - Ironhold
        if (tx < halfW && ty >= halfH) return 'tiles_spring';  // SW - Azuremist (use spring, tint via overlay)
        return 'tiles_summer';                                   // SE - Embercrown
    }

    /**
     * Choose the source tile coordinates (col, row) from the tileset image
     * based on the biome type, with minimal variation for clean appearance.
     *
     * All seasonal tilesets (spring/summer/fall) are 384x640 = 24 cols x 40 rows.
     * Water tileset is 768x256 = 48 cols x 16 rows.
     *
     * Tilesets use 4x4-tile modular autotile blocks. Within each block:
     *   Center fill tiles are at offsets (1,1), (2,1), (1,2), (2,2).
     *
     * STRATEGY: Use very few specific center-fill tiles per biome to keep
     * terrain clean and cohesive. Only vary with 2-4 tiles max.
     */
    _selectTileForBiome(biome, tx, ty, rng) {
        // Grass center fills from block(0,0): tiles at (1,1),(2,1),(1,2),(2,2)
        const grassFills = [
            { col: 1, row: 1 },
            { col: 2, row: 1 },
            { col: 1, row: 2 },
            { col: 2, row: 2 },
        ];

        const idx = rng.nextInt(0, 3);

        // All biomes use grass base tiles, differentiated by tint
        // Return { col, row, tint? }
        switch (biome) {
            case BIOMES.GRASS:
                return grassFills[idx];
            case BIOMES.FOREST:
                return { ...grassFills[idx], tint: 0x66aa55 };
            case BIOMES.WATER:
                return { ...grassFills[idx], tint: 0x4488cc };
            case BIOMES.DEEP_WATER:
                return { ...grassFills[idx], tint: 0x224488 };
            case BIOMES.SAND:
                return { ...grassFills[idx], tint: 0xddcc88 };
            case BIOMES.MOUNTAIN:
                return { ...grassFills[idx], tint: 0x889999 };
            case BIOMES.CLIFF:
                return { ...grassFills[idx], tint: 0x556666 };
            case BIOMES.PATH:
                return { ...grassFills[idx], tint: 0xccbb88 };
            default:
                return grassFills[0];
        }
    }

    /**
     * Draw a single 16x16 tile from the tileset image onto the render texture.
     * Uses Phaser's stamp approach: create a temporary frame and draw it.
     * @param {string} tilesetKey - Texture key for the tileset
     * @param {{ col: number, row: number }} tileCoord - Tile column and row
     * @param {number} worldX - World pixel X position
     * @param {number} worldY - World pixel Y position
     * @param {number} [tint] - Optional tint color (e.g., 0x3366ff for blue water)
     */
    _drawTileFromTileset(tilesetKey, tileCoord, worldX, worldY, tint) {
        const { col, row } = tileCoord;
        const srcX = col * TILE_SIZE;
        const srcY = row * TILE_SIZE;

        // Check if tileset texture exists
        if (!this.textures.exists(tilesetKey)) {
            // Fallback: fill with a solid color based on biome
            return;
        }

        const texture = this.textures.get(tilesetKey);
        const source = texture.source[0];

        // Clamp source coordinates to the actual texture dimensions
        if (srcX + TILE_SIZE > source.width || srcY + TILE_SIZE > source.height) {
            // Out of bounds: use a safe center fill tile (1,1) from this tileset
            const safeKey = 'tile_1_1';
            if (!texture.has(safeKey)) {
                texture.add(safeKey, 0, TILE_SIZE, TILE_SIZE, TILE_SIZE, TILE_SIZE);
            }
            this.terrainRT.drawFrame(tilesetKey, safeKey, worldX, worldY);
            return;
        }

        // Create a dynamic frame name for this tile region
        const frameKey = `tile_${col}_${row}`;

        // Add the frame to the tileset texture if not already present
        if (!texture.has(frameKey)) {
            texture.add(frameKey, 0, srcX, srcY, TILE_SIZE, TILE_SIZE);
        }

        // Stamp the frame onto the render texture
        if (tint !== undefined) {
            // Use a temporary sprite for tinted drawing
            if (!this._stampSprite) {
                this._stampSprite = this.add.sprite(0, 0, tilesetKey, frameKey);
                this._stampSprite.setOrigin(0, 0);
                this._stampSprite.setVisible(false);
            }
            this._stampSprite.setTexture(tilesetKey, frameKey);
            this._stampSprite.setTint(tint);
            this._stampSprite.setPosition(worldX, worldY);
            this.terrainRT.draw(this._stampSprite);
        } else {
            this.terrainRT.drawFrame(tilesetKey, frameKey, worldX, worldY);
        }
    }

    // ========================================================================
    // Manager Initialization
    // ========================================================================

    _initManagers() {
        // Pathfinding needs the map generator for walkability queries
        this.pathfinding = new PathfindingManager(this.mapGenerator);

        // Nation manager tracks all nation state
        this.nationManager = new NationManager(this);
        this.nationManager.init(this.mapGenerator);

        // Resource manager handles resource node lifecycle
        // Note: ResourceManager.init calls mapGenerator.generate() again internally,
        // so we pass the mapGenerator and let it re-generate. However the resource
        // positions use the same seed so results are deterministic.
        this.resourceManager = new ResourceManager(this, eventBus);

        // Building manager handles construction and production
        this.buildingManager = new BuildingManager(this, eventBus);

        // Citizen manager handles citizen spawning, needs, and movement
        this.citizenManager = new CitizenManager(this, eventBus, this.pathfinding);

        // Combat manager handles battles and wild enemies
        this.combatManager = new CombatManager(this, eventBus, this.citizenManager);

        // Diplomacy manager handles inter-nation relations
        this.diplomacyManager = new DiplomacyManager(eventBus);
        this.diplomacyManager.init(Object.keys(NATIONS));

        // Establish initial diplomatic state: all nations start as NEUTRAL
        const nationIds = Object.keys(NATIONS);
        for (let i = 0; i < nationIds.length; i++) {
            for (let j = i + 1; j < nationIds.length; j++) {
                this.diplomacyManager.setRelation(nationIds[i], nationIds[j], 'neutral');
            }
        }

        console.log('[GameScene] All managers initialized');
    }

    // ========================================================================
    // Initial Building Spawning
    // ========================================================================

    _spawnInitialBuildings() {
        this.buildingSprites = this.add.group();

        for (const [nationId, nationDef] of Object.entries(NATIONS)) {
            const center = this.mapGenerator.getSettlementCenter(nationId);
            if (!center) continue;

            for (const layout of BUILDING_LAYOUT) {
                const tileX = center.x + layout.offsetX;
                const tileY = center.y + layout.offsetY;
                const worldX = tileX * TILE_SIZE + TILE_SIZE / 2;
                const worldY = tileY * TILE_SIZE + TILE_SIZE / 2;
                const def = layout.def;

                // Determine the correct house sprite variant per nation
                let spriteKey = def.spriteKey;
                if (def.id === 'house') {
                    const houseVariant = this._getHouseVariant(nationId, layout.offsetX);
                    spriteKey = houseVariant;
                }

                // Create building sprite
                const sprite = this.add.sprite(worldX, worldY, spriteKey);
                sprite.setOrigin(0.5, 1.0); // buildings anchor at the bottom
                sprite.setScale(0.25);       // scale down from large sprite to fit tile grid
                sprite.setDepth(worldY);     // depth sort by y position
                sprite.setTint(nationDef.colorLight); // subtle nation tinting

                // Create a building data record for the manager
                const buildingRecord = {
                    id: `building_${nationId}_${tileX}_${tileY}`,
                    nationId,
                    buildingType: def.id,
                    config: def,
                    tileX,
                    tileY,
                    worldX,
                    worldY,
                    sprite,
                    isConstructed: true,
                    underConstruction: false,
                    constructionElapsed: 0,
                    constructionTime: 0,
                    productionTimer: 0,
                    tier: 1,
                    destroyed: false,
                };

                // Set back-reference on sprite for click detection
                sprite.setInteractive(
                    new Phaser.Geom.Rectangle(
                        -sprite.width * 0.125, -sprite.height * 0.25,
                        sprite.width * 0.25, sprite.height * 0.25
                    ),
                    Phaser.Geom.Rectangle.Contains
                );
                sprite.setData('entity', buildingRecord);
                sprite.setData('entityType', 'building');
                sprite.setData('nationId', nationId);

                this.buildingSprites.add(sprite);

                // Register with managers
                this.buildingManager.buildings.push(buildingRecord);
                this.buildingManager.tileIndex[`${tileX},${tileY}`] = buildingRecord;
                this.nationManager.addBuilding(nationId, buildingRecord);
            }
        }

        console.log(`[GameScene] Initial buildings spawned: ${this.buildingManager.buildings.length}`);
    }

    /**
     * Return a house sprite key based on the nation.
     * Each nation gets a different house style (1-8 variants available).
     */
    _getHouseVariant(nationId, offsetX) {
        const nationHouseMap = {
            verdantia:  [1, 2, 3],
            ironhold:   [4, 5, 6],
            azuremist:  [7, 8, 1],
            embercrown: [2, 4, 6],
        };
        const variants = nationHouseMap[nationId] || [1, 2, 3];
        // Use offsetX to deterministically pick a variant
        const idx = Math.abs(offsetX) % variants.length;
        return `building_house_${variants[idx]}`;
    }

    // ========================================================================
    // Initial Citizen Spawning
    // ========================================================================

    _spawnInitialCitizens() {
        this.citizenSprites = this.add.group();

        for (const [nationId, nationDef] of Object.entries(NATIONS)) {
            const center = this.mapGenerator.getSettlementCenter(nationId);
            if (!center) continue;

            const charLabel = NATION_CHAR_MAP[nationId];
            let citizenIndex = 0;

            for (const config of STARTING_CITIZENS) {
                for (let i = 0; i < config.count; i++) {
                    // Spread citizens around the settlement center
                    const angle = (citizenIndex / 8) * Math.PI * 2;
                    const radius = 2 + Math.random() * 2;
                    const tileX = Math.floor(center.x + Math.cos(angle) * radius);
                    const tileY = Math.floor(center.y + Math.sin(angle) * radius);
                    const worldX = tileX * TILE_SIZE + TILE_SIZE / 2;
                    const worldY = tileY * TILE_SIZE + TILE_SIZE / 2;

                    const name = generateFantasyName();
                    const spriteKey = `char_${charLabel}_idle`;

                    // Create citizen sprite
                    const sprite = this.add.sprite(worldX, worldY, spriteKey);
                    sprite.setOrigin(0.5, 0.75);
                    sprite.setDepth(worldY + 10); // citizens render above ground

                    // Play idle animation if available
                    const idleAnim = `${charLabel}_idle_down`;
                    if (this.anims.exists(idleAnim)) {
                        sprite.play(idleAnim);
                    }

                    // Create citizen data object compatible with CitizenManager
                    const citizenData = {
                        id: `citizen_${nationId}_${citizenIndex}`,
                        nationId,
                        name,
                        tileX,
                        tileY,
                        worldX,
                        worldY,
                        job: config.job,
                        spriteKey: `char_${charLabel}`,
                        charLabel,

                        hp: 100,
                        maxHp: 100,
                        attack: config.job === JOBS.SOLDIER ? 15 : 5,
                        defense: config.job === JOBS.SOLDIER ? 10 : 3,
                        speed: 1.0,

                        hunger: 100,
                        rest: 100,
                        safety: 100,
                        needs: { hunger: 100, rest: 100, safety: 100 },

                        inventory: { food: 0, wood: 0, stone: 0, iron: 0, gold: 0 },

                        path: null,
                        pathIndex: 0,
                        targetTileX: null,
                        targetTileY: null,
                        moving: false,
                        currentTask: null,

                        alive: true,
                        isAlive: true,
                        state: 'idle',
                        thoughts: [],
                        sprite,

                        // Agent binding slot
                        agent: null,
                    };

                    // Make interactive for click selection
                    sprite.setInteractive(
                        new Phaser.Geom.Rectangle(-8, -12, 16, 24),
                        Phaser.Geom.Rectangle.Contains
                    );
                    sprite.setData('entity', citizenData);
                    sprite.setData('entityType', 'citizen');
                    sprite.setData('nationId', nationId);

                    this.citizenSprites.add(sprite);

                    // Register with citizen manager
                    this.citizenManager.citizens.push(citizenData);

                    // Register with nation manager
                    this.nationManager.addCitizen(nationId, citizenData);

                    citizenIndex++;
                }
            }
        }

        console.log(`[GameScene] Initial citizens spawned: ${this.citizenManager.citizens.length}`);
    }

    // ========================================================================
    // Resource Node Spawning
    // ========================================================================

    _spawnResourceNodes() {
        this.resourceSprites = this.add.group();

        for (const res of this.mapData.resources) {
            const worldX = res.x * TILE_SIZE + TILE_SIZE / 2;
            const worldY = res.y * TILE_SIZE + TILE_SIZE / 2;

            let sprite = null;
            let animKey = null;

            switch (res.type) {
                case NODE_TYPES.TREE: {
                    // Pick random tree type
                    const treeTypes = ['tree_birch', 'tree_pine', 'tree_maple'];
                    const treeKey = treeTypes[Math.floor(Math.random() * treeTypes.length)];
                    sprite = this.add.sprite(worldX, worldY, treeKey, 0);
                    sprite.setOrigin(0.5, 0.8);
                    sprite.setDepth(worldY + 5);

                    // Play sway animation if available
                    if (this.anims.exists('tree_birch_sway') && treeKey === 'tree_birch') {
                        sprite.play('tree_birch_sway');
                    }
                    break;
                }

                case NODE_TYPES.ROCK:
                case NODE_TYPES.ORE:
                case NODE_TYPES.GOLD_DEPOSIT: {
                    // Use stones spritesheet with a random frame
                    const frame = Math.floor(Math.random() * 8);
                    sprite = this.add.sprite(worldX, worldY, 'stones', frame);
                    sprite.setOrigin(0.5, 0.5);
                    sprite.setDepth(worldY);

                    // Tint gold deposits
                    if (res.type === NODE_TYPES.GOLD_DEPOSIT) {
                        sprite.setTint(0xFFD700);
                    } else if (res.type === NODE_TYPES.ORE) {
                        sprite.setTint(0xB0B0C0);
                    }
                    break;
                }

                case NODE_TYPES.FISH_SPOT: {
                    sprite = this.add.sprite(worldX, worldY, 'fish_point', 0);
                    sprite.setOrigin(0.5, 0.5);
                    sprite.setDepth(worldY - 1);
                    if (this.anims.exists('fish_bubbles')) {
                        sprite.play('fish_bubbles');
                    }
                    break;
                }

                case NODE_TYPES.BERRY_BUSH: {
                    // Use ground_stones as a placeholder bush with green tint
                    const frame = Math.floor(Math.random() * 4);
                    sprite = this.add.sprite(worldX, worldY, 'ground_stones', frame);
                    sprite.setOrigin(0.5, 0.5);
                    sprite.setDepth(worldY);
                    sprite.setTint(0x66AA44);
                    break;
                }

                case NODE_TYPES.FARM_PLOT: {
                    // Use tilled soil tiles if available, else just a ground sprite
                    if (this.textures.exists('tiles_soil')) {
                        sprite = this.add.sprite(worldX, worldY, 'tiles_soil');
                        sprite.setOrigin(0.5, 0.5);
                        sprite.setDepth(worldY - 5);
                        sprite.setCrop(0, 0, TILE_SIZE, TILE_SIZE);
                    } else {
                        sprite = this.add.sprite(worldX, worldY, 'ground_stones', 0);
                        sprite.setOrigin(0.5, 0.5);
                        sprite.setDepth(worldY - 5);
                        sprite.setTint(0x8B6914);
                    }
                    break;
                }

                case NODE_TYPES.HUNT_ZONE: {
                    // Place a deer sprite as the hunt marker
                    if (this.textures.exists('animal_deer')) {
                        sprite = this.add.sprite(worldX, worldY, 'animal_deer', 0);
                        sprite.setOrigin(0.5, 0.5);
                        sprite.setDepth(worldY + 2);
                        if (this.anims.exists('deer_idle')) {
                            sprite.play('deer_idle');
                        }
                    } else {
                        sprite = this.add.sprite(worldX, worldY, 'ground_stones', 2);
                        sprite.setOrigin(0.5, 0.5);
                        sprite.setDepth(worldY);
                        sprite.setTint(0xCC8844);
                    }
                    break;
                }

                default: {
                    sprite = this.add.sprite(worldX, worldY, 'stones', 0);
                    sprite.setOrigin(0.5, 0.5);
                    sprite.setDepth(worldY);
                    break;
                }
            }

            if (sprite) {
                // Create resource data record
                const resourceData = {
                    type: res.type,
                    tileX: res.x,
                    tileY: res.y,
                    worldX,
                    worldY,
                    sprite,
                    amount: this._getBaseResourceAmount(res.type),
                    maxAmount: this._getBaseResourceAmount(res.type),
                    depleted: false,
                    depletedAt: null,
                    resourceType: this._getResourceTypeForNode(res.type),
                    nationId: this.mapGenerator.getNationAt(res.x, res.y),
                };

                sprite.setInteractive(
                    new Phaser.Geom.Rectangle(-8, -8, 16, 16),
                    Phaser.Geom.Rectangle.Contains
                );
                sprite.setData('entity', resourceData);
                sprite.setData('entityType', 'resource');

                this.resourceSprites.add(sprite);

                // Register with resource manager
                this.resourceManager.resources.push(resourceData);
                this.resourceManager.tileIndex[`${res.x},${res.y}`] = resourceData;
            }
        }

        console.log(`[GameScene] Resource nodes spawned: ${this.resourceManager.resources.length}`);
    }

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
    // Decorative Elements
    // ========================================================================

    _scatterDecorations() {
        this.decorSprites = this.add.group();
        const rng = new TileRNG(this.mapGenerator.seed + 999);
        const terrain = this.mapData.terrain;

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

        console.log(`[GameScene] Decorations scattered: ${this.decorSprites.getLength()}`);
    }

    // ========================================================================
    // Territory Overlays
    // ========================================================================

    _drawTerritoryOverlays() {
        this.territoryGraphics = this.add.graphics();
        this.territoryGraphics.setDepth(-50);
        this.territoryGraphics.setAlpha(0.08);

        for (const [nationId, nationDef] of Object.entries(NATIONS)) {
            const tiles = this.mapData.nationTerritories[nationId];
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

            const center = this.mapGenerator.getSettlementCenter(nationId);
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
            const center = this.mapGenerator.getSettlementCenter(nationId);
            if (!center) continue;

            const worldX = center.x * TILE_SIZE + TILE_SIZE / 2;
            const worldY = center.y * TILE_SIZE + TILE_SIZE / 2;

            // Create a banner/flag indicator at the settlement center
            // Use a colored circle with the nation initial
            const bannerBg = this.add.circle(worldX, worldY - 20, 10, nationDef.color, 0.9);
            bannerBg.setDepth(1000);
            bannerBg.setStrokeStyle(2, 0xFFFFFF, 0.8);

            // Add nation initial text
            const initial = nationDef.name.charAt(0).toUpperCase();
            const bannerText = this.add.text(worldX, worldY - 20, initial, {
                fontFamily: 'monospace',
                fontSize: '12px',
                color: '#ffffff',
                fontStyle: 'bold',
            }).setOrigin(0.5).setDepth(1001);

            // Nation name label below the banner
            const nameLabel = this.add.text(worldX, worldY - 6, nationDef.name, {
                fontFamily: 'monospace',
                fontSize: '7px',
                color: nationDef.colorHex,
                fontStyle: 'bold',
                stroke: '#000000',
                strokeThickness: 2,
            }).setOrigin(0.5).setDepth(1001);

            // Make the banner clickable to select the nation
            bannerBg.setInteractive(
                new Phaser.Geom.Circle(0, 0, 10),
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

            this.bannerSprites[nationId] = { bg: bannerBg, text: bannerText, label: nameLabel };
        }
    }

    // ========================================================================
    // AI Agent System Initialization
    // ========================================================================

    _initAgentSystem() {
        // LLM Client (unconfigured by default -- user sets API key via UI)
        this.llmClient = new LLMClient();

        // Memory system
        this.memorySystem = new MemorySystem(eventBus);

        // Soul manager (personality/culture definitions)
        this.soulManager = new SoulManager();
        this.soulManager.init();

        // Agent scheduler (rate-limited LLM call queue)
        this.agentScheduler = new AgentScheduler(this.llmClient, eventBus);
        // Start in fallback mode since no API key is configured yet
        this.agentScheduler.setFallbackMode(true);

        // Create a NationAgent for each nation
        for (const nationId of Object.keys(NATIONS)) {
            const agent = new NationAgent(
                nationId,
                this.agentScheduler,
                this.soulManager,
                this.memorySystem,
                eventBus
            );
            agent.init(
                this.nationManager,
                this.diplomacyManager,
                this.citizenManager,
                this.buildingManager
            );
            this.nationAgents[nationId] = agent;
        }

        // Create a CitizenAgent for each citizen
        for (const citizen of this.citizenManager.citizens) {
            const nationAgent = this.nationAgents[citizen.nationId];
            const agent = new CitizenAgent(
                citizen,
                nationAgent,
                this.agentScheduler,
                this.soulManager,
                this.memorySystem,
                eventBus
            );
            agent.init();
            citizen.agent = agent;
            this.citizenAgents.push(agent);
        }

        console.log(
            `[GameScene] Agent system initialized: ` +
            `${Object.keys(this.nationAgents).length} nation agents, ` +
            `${this.citizenAgents.length} citizen agents`
        );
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

        // Smooth follow (for future click-to-follow)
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
            console.log(`[GameScene] Debug mode: ${this.debugMode}`);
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
                // Check if we clicked on a game object -- if not, deselect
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
                console.log(`[GameScene] Selected citizen: ${entity.name} (${entity.job}) [${entity.nationId}]`);
                break;

            case 'building':
                eventBus.emit(EVENTS.UI_BUILDING_SELECTED, {
                    building: entity,
                    nationId: entity.nationId,
                });
                console.log(`[GameScene] Selected building: ${entity.buildingType} [${entity.nationId}]`);
                break;

            case 'nation':
                eventBus.emit(EVENTS.UI_NATION_SELECTED, {
                    nationId: entity.nationId,
                    name: entity.name,
                });
                console.log(`[GameScene] Selected nation: ${entity.name}`);
                break;

            case 'resource':
                console.log(`[GameScene] Selected resource: ${entity.type} at (${entity.tileX}, ${entity.tileY})`);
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
    // Event Listeners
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
            console.log(`[GameScene] ${data.nationId} completed building: ${data.buildingType}`);
        });

        // Listen for citizen death
        eventBus.on(EVENTS.NATION_CITIZEN_DIED, (data) => {
            console.log(`[GameScene] Citizen died: ${data.name} (${data.nationId}) - ${data.cause}`);
        });

        // Listen for diplomatic changes
        eventBus.on(EVENTS.DIPLO_STATE_CHANGED, (data) => {
            console.log(
                `[GameScene] Diplomacy: ${data.nationA} <-> ${data.nationB}: ` +
                `${data.previousState} -> ${data.newState}`
            );
        });
    }

    // ========================================================================
    // Visual Effects
    // ========================================================================

    _showThoughtBubble(citizen, thought) {
        if (!citizen || !citizen.sprite || !thought) return;

        const x = citizen.worldX || citizen.sprite.x;
        const y = (citizen.worldY || citizen.sprite.y) - 20;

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
        const defender = this.citizenManager.citizens.find(c => c.name === data.target);
        if (!defender || !defender.sprite) return;

        const x = defender.worldX || defender.sprite.x;
        const y = (defender.worldY || defender.sprite.y) - 10;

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
    // Minimap Indicators
    // ========================================================================

    _createMinimapIndicators() {
        // Simple colored indicators in the top-right corner showing nation status
        // This is a placeholder; a full minimap would be a separate UI scene
        const baseX = this.cameras.main.width - 80;
        const baseY = 10;
        let offsetY = 0;

        for (const [nationId, nationDef] of Object.entries(NATIONS)) {
            const dot = this.add.circle(baseX, baseY + offsetY, 4, nationDef.color, 1);
            dot.setScrollFactor(0);
            dot.setDepth(5000);

            const label = this.add.text(baseX + 10, baseY + offsetY - 4, nationDef.name, {
                fontFamily: 'monospace',
                fontSize: '8px',
                color: nationDef.colorHex,
            });
            label.setScrollFactor(0);
            label.setDepth(5000);

            offsetY += 14;
        }
    }

    // ========================================================================
    // Phaser Lifecycle: update (Simulation Loop)
    // ========================================================================

    update(time, delta) {
        // Scale delta by game speed
        const scaledDelta = delta * gameSpeed;

        // ---- Camera controls ----
        this._updateCamera(delta);

        // ---- Simulation updates ----
        this.simulationTime += scaledDelta;

        // 1. Resource Manager: regeneration ticks
        if (this.resourceManager) {
            this.resourceManager.update(scaledDelta);
        }

        // 2. Building Manager: construction and production
        if (this.buildingManager) {
            this.buildingManager.update(scaledDelta);
        }

        // 3. Citizen Manager: needs decay, movement, death
        if (this.citizenManager) {
            this.citizenManager.update(scaledDelta);
        }

        // 4. Combat Manager: encounters, battles, wild enemies
        if (this.combatManager) {
            this.combatManager.update(scaledDelta);
        }

        // 5. Nation Manager: resource ticks, population tracking
        if (this.nationManager) {
            this.nationManager.update(scaledDelta);
        }

        // 6. Nation agent order execution (one per tick per nation)
        for (const nationId of Object.keys(this.nationAgents)) {
            const agent = this.nationAgents[nationId];
            if (agent && typeof agent.executePendingOrders === 'function') {
                agent.executePendingOrders();
            }
        }

        // ---- Visual updates ----
        this._updateEntityDepths();
        this._updateCitizenAnimations();
        this._updateSelectionTracking();

        // ---- Emit game tick event periodically ----
        this.tickAccumulator += scaledDelta;
        if (this.tickAccumulator >= RESOURCE_TICK_INTERVAL) {
            this.tickAccumulator -= RESOURCE_TICK_INTERVAL;
            eventBus.emit(EVENTS.GAME_TICK, {
                time: this.simulationTime,
                delta: RESOURCE_TICK_INTERVAL,
            });
        }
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
    // Visual Updates
    // ========================================================================

    /**
     * Update depth sorting for entities based on their y position.
     * Buildings and trees should sort behind citizens at the same y level.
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

        // Update building depths (relative to their y, offset down slightly)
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
            const charLabel = entity.charLabel;
            if (!charLabel) continue;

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
        // Use a simple approach: create/update a child graphics object
        // To avoid creating hundreds of graphics, use a pooled approach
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
        const sprite = entity.sprite;

        if (sprite && this.selectionPulse && sprite.active) {
            // Update selection ring position to follow moving entities
            // The drawRing callback in the tween handles this via closure
        }
    }

    // ========================================================================
    // Public API (for UI scene or external control)
    // ========================================================================

    /**
     * Configure the LLM client with an API provider and key.
     * Called from the UI settings panel.
     */
    configureLLM(provider, apiKey) {
        if (this.llmClient) {
            this.llmClient.configure(provider, apiKey);
            if (this.agentScheduler) {
                this.agentScheduler.setFallbackMode(!this.llmClient.isConfigured());
            }
            console.log(`[GameScene] LLM configured: ${provider} (${this.llmClient.isConfigured() ? 'active' : 'fallback mode'})`);
        }
    }

    /**
     * Get the full state summary for a nation (used by UI panels).
     */
    getNationSummary(nationId) {
        const nation = this.nationManager ? this.nationManager.getNation(nationId) : null;
        if (!nation) return null;

        return {
            id: nation.id,
            name: nation.name,
            color: nation.colorHex,
            population: nation.population,
            maxPopulation: nation.maxPopulation,
            resources: { ...nation.resources },
            militaryStrength: nation.militaryStrength,
            buildingCount: nation.buildings.length,
            stats: { ...nation.stats },
            disposition: nation.disposition,
            specialty: nation.specialty,
            lastDecision: this.nationAgents[nationId]
                ? this.nationAgents[nationId].getLastDecision()
                : null,
        };
    }

    /**
     * Get citizen details for a UI panel.
     */
    getCitizenDetails(citizenId) {
        const citizen = this.citizenManager
            ? this.citizenManager.citizens.find(c => c.id === citizenId)
            : null;
        if (!citizen) return null;

        return {
            id: citizen.id,
            name: citizen.name,
            nationId: citizen.nationId,
            job: citizen.job,
            hp: citizen.hp,
            maxHp: citizen.maxHp,
            hunger: citizen.needs ? citizen.needs.hunger : citizen.hunger,
            rest: citizen.needs ? citizen.needs.rest : citizen.rest,
            safety: citizen.needs ? citizen.needs.safety : citizen.safety,
            inventory: citizen.inventory,
            alive: citizen.alive && citizen.isAlive,
            currentTask: citizen.currentTask,
            thoughts: citizen.thoughts || [],
            personality: citizen.agent && citizen.agent.soul
                ? citizen.agent.soul.personality
                : [],
        };
    }

    /**
     * Get diplomacy state between all nations.
     */
    getDiplomacyOverview() {
        if (!this.diplomacyManager) return {};

        const overview = {};
        const nationIds = Object.keys(NATIONS);
        for (const nId of nationIds) {
            overview[nId] = this.diplomacyManager.getRelationsForNation(nId);
        }
        return overview;
    }

    /**
     * Center the camera on a specific nation's settlement.
     */
    focusOnNation(nationId) {
        const center = this.mapGenerator.getSettlementCenter(nationId);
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
        const citizen = this.citizenManager
            ? this.citizenManager.citizens.find(c => c.id === citizenId)
            : null;
        if (!citizen) return;

        const cam = this.cameras.main;
        cam.pan(citizen.worldX, citizen.worldY, 500, 'Power2');
    }

    // ========================================================================
    // Cleanup
    // ========================================================================

    shutdown() {
        console.log('[GameScene] Shutting down...');

        // Destroy agent systems
        for (const agent of this.citizenAgents) {
            agent.destroy();
        }
        for (const nationId of Object.keys(this.nationAgents)) {
            this.nationAgents[nationId].destroy();
        }
        if (this.agentScheduler) {
            this.agentScheduler.destroy();
        }

        // Clear event listeners
        eventBus.clear();

        // Clear selection
        this._deselectEntity();
    }
}
