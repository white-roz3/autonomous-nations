// ============================================================================
// NationScene.js - Per-Nation Settlement Detail View (48x48 tile zoom)
// ============================================================================
//
// Detailed settlement renderer for a single nation. Launched by WorldScene
// when a nation banner is clicked. Shows a 48x48 tile area centered on the
// nation's settlement, with full-size citizen sprites, buildings, resources,
// decorations, paths, and fences.
//
// Reads all simulation data from SimulationScene (no ownership of managers).
// ============================================================================

import { TILE_SIZE, NATIONS, BIOMES, NODE_TYPES } from '../config.js';
import { eventBus, EVENTS } from '../systems/EventBus.js';
import { AutotileRenderer } from '../rendering/AutotileRenderer.js?v=3';
import { SettlementLayout } from '../rendering/SettlementLayout.js?v=3';
import { DecorationPlacer } from '../rendering/DecorationPlacer.js?v=3';

// ============================================================================
// Constants
// ============================================================================

const GRID_SIZE = 64;                   // Settlement view grid size in tiles
const VIEW_PIXELS = GRID_SIZE * TILE_SIZE; // 1024px

const CAMERA_PAN_SPEED = 200;           // pixels per second
const CAMERA_ZOOM_MIN = 1.5;
const CAMERA_ZOOM_MAX = 5.0;
const CAMERA_ZOOM_STEP = 0.15;
const CAMERA_ZOOM_DEFAULT = 2.5;

const THOUGHT_BUBBLE_DURATION = 3500;   // ms
const DAMAGE_NUMBER_DURATION = 1200;    // ms
const CONSTRUCTION_ALPHA_MIN = 0.35;    // unfinished building minimum opacity
const FADE_DURATION = 350;              // scene transition fade in ms

// Nation character sprite key mapping
const NATION_CHAR_MAP = {
    verdantia:  'josh',
    ironhold:   'manu',
    azuremist:  'alex',
    embercrown: 'lyria',
};

// ============================================================================
// NationScene
// ============================================================================

export class NationScene extends Phaser.Scene {
    constructor() {
        super({ key: 'NationScene' });

        // Nation identity
        this.nationId = null;
        this.nationDef = null;

        // Simulation reference
        this.sim = null;

        // Terrain slice data
        this.sliceData = null;   // { terrain, offsetX, offsetY, size }
        this.terrainRT = null;   // RenderTexture for painted terrain

        // Settlement layout data
        this.layout = null;      // { buildingPositions, pathTiles, fenceSegments, centerFeature }

        // Sprite tracking maps  (entity id -> Phaser.GameObjects.Sprite)
        this._citizenSpriteMap = new Map();
        this._buildingSpriteMap = new Map();
        this._resourceSpriteMap = new Map();

        // Phaser groups
        this.citizenSprites = null;
        this.buildingSprites = null;
        this.resourceSprites = null;
        this.decorSprites = null;
        this.fenceSprites = null;

        // Center feature sprite
        this.centerFeatureSprite = null;

        // Input state
        this.cursors = null;
        this.wasd = null;
        this.middleMouseDown = false;
        this.lastPointerPos = { x: 0, y: 0 };

        // Selection state
        this.selectedEntity = null;
        this.selectedType = null;
        this.selectionGraphics = null;
        this.selectionPulse = null;

        // Stamp sprite for tinted RT drawing
        this._stampSprite = null;

        // Bound event handlers (stored for cleanup)
        this._boundOnThought = null;
        this._boundOnDamage = null;
    }

    // ========================================================================
    // Phaser Lifecycle: init
    // ========================================================================

    init(data) {
        this.nationId = data.nationId;
        this.nationDef = NATIONS[this.nationId] || null;

        if (!this.nationDef) {
            console.error(`[NationScene] Unknown nationId: ${this.nationId}`);
        }

        console.log(`[NationScene] init for nation: ${this.nationId}`);
    }

    // ========================================================================
    // Phaser Lifecycle: create
    // ========================================================================

    create() {
        console.log(`[NationScene] Creating settlement view for ${this.nationId}...`);

        // Hide WorldScene and UIScene so they don't bleed through
        if (this.scene.isActive('WorldScene')) {
            this.scene.sleep('WorldScene');
        }
        if (this.scene.isActive('UIScene')) {
            this.scene.sleep('UIScene');
        }

        // 1. Get reference to the headless simulation scene
        this.sim = this.scene.get('SimulationScene');

        // 2. Get settlement center from the map generator
        const center = this.sim.mapGenerator.getSettlementCenter(this.nationId);
        if (!center) {
            console.error(`[NationScene] No settlement center for ${this.nationId}`);
            return;
        }

        // 3. Extract a 48x48 terrain slice around the settlement center
        this.sliceData = this.sim.mapGenerator.getTerrainSlice(center.x, center.y, GRID_SIZE);
        const bounds = { offsetX: this.sliceData.offsetX, offsetY: this.sliceData.offsetY };

        // 4. Create RenderTexture for terrain and paint it
        this._paintTerrain(bounds);

        // 5. Generate settlement layout (building positions, paths, fences)
        const nationBuildings = this.sim.buildingManager.buildings.filter(
            b => b.nationId === this.nationId && !b.destroyed
        );
        this.layout = SettlementLayout.generate({
            center,
            buildings: nationBuildings,
            biomeGrid: this.sliceData.terrain,
            bounds,
            gridSize: GRID_SIZE,
        });

        // 6. Paint path tiles onto the terrain RT
        this._paintPaths(bounds);

        // 7. Scatter decorations (avoid paths and building footprints)
        this._scatterDecorations(bounds);

        // 8. Place crop plots (tilled soil + crop sprites)
        this._placeCropPlots();

        // 9. Place animal pens with animals
        this._placeAnimalPens();

        // 10. Place layout props (benches, lampposts, etc.)
        this._placeLayoutProps();

        // 11. Create building sprites
        this._createBuildingSprites(nationBuildings);

        // 12. Create citizen sprites (this nation only)
        this._createCitizenSprites();

        // 13. Create resource sprites within the terrain slice
        this._createResourceSprites(bounds);

        // 14. Place fence sprites from layout
        this._placeFences();

        // 15. Place center feature (well or bonfire)
        this._placeCenterFeature();

        // 13. Configure camera
        this._setupCamera(center);

        // 14. Configure input controls
        this._setupInput();

        // 15. Setup click selection system
        this._setupSelection();

        // 16. Listen for eventBus events (visual effects)
        this._setupEventListeners();

        // 17. Fade in
        this.cameras.main.fadeIn(FADE_DURATION, 0, 0, 0);

        // Register shutdown cleanup (called when scene.stop() is invoked)
        this.events.once('shutdown', this.shutdown, this);

        console.log(`[NationScene] Settlement view created for ${this.nationId}.`);
    }

    // ========================================================================
    // Terrain Painting
    // ========================================================================

    _paintTerrain(bounds) {
        this.terrainRT = this.add.renderTexture(
            bounds.offsetX * TILE_SIZE,
            bounds.offsetY * TILE_SIZE,
            VIEW_PIXELS,
            VIEW_PIXELS
        );
        this.terrainRT.setOrigin(0, 0);
        this.terrainRT.setDepth(-100);

        const tilesetKey = this.nationDef ? this.nationDef.tilesetKey : 'tiles_spring';

        AutotileRenderer.paintTerrain(
            this,
            this.terrainRT,
            this.sliceData.terrain,
            bounds,
            tilesetKey,
            {
                seed: this.sim.mapGenerator.seed + this.nationId.charCodeAt(0),
                rtLocal: true,
            }
        );

        // ---- Fix pass: repaint forest & mountain tiles with correct colors ----
        this._fixBiomeTileColors(bounds);

        // ---- Grass texture variation: subtle shade randomization ----
        this._paintGrassVariation(bounds);

        // ---- Water edge transitions: soft grass-to-water blending ----
        this._paintWaterEdges(bounds);

        console.log(`[NationScene] Terrain painted (${GRID_SIZE}x${GRID_SIZE})`);
    }

    /**
     * Repaint biome tiles with correct textures/colors.
     * Forest tiles get the grass tileset tile (same as GRASS biome).
     * Mountain/Cliff/Sand get tinted grass tiles for warm colors.
     * This fixes any stale cached AutotileRenderer painting teal forest.
     */
    _fixBiomeTileColors(bounds) {
        const terrain = this.sliceData.terrain;
        const rows = terrain.length;
        const cols = rows > 0 ? terrain[0].length : 0;

        const tilesetKey = this.nationDef ? this.nationDef.tilesetKey : 'tiles_spring';

        // Ensure grass fill frames exist in the tileset
        const GRASS_COL = 9, GRASS_ROW = 2;
        const DARK_GRASS_COL = 21, DARK_GRASS_ROW = 2; // darker variant for forest
        const texture = this.textures.get(tilesetKey);
        if (!texture) return;

        const frameKey = `at_${GRASS_COL}_${GRASS_ROW}`;
        if (!texture.has(frameKey)) {
            texture.add(frameKey, 0, GRASS_COL * TILE_SIZE, GRASS_ROW * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
        const darkFrameKey = `at_${DARK_GRASS_COL}_${DARK_GRASS_ROW}`;
        if (!texture.has(darkFrameKey)) {
            texture.add(darkFrameKey, 0, DARK_GRASS_COL * TILE_SIZE, DARK_GRASS_ROW * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }

        // Stamp sprite for tinted drawing
        let stamp = null;

        // Tint map for biomes that need tinted grass
        const TINT_MAP = {
            [BIOMES.MOUNTAIN]: 0xAABB99,
            [BIOMES.CLIFF]: 0x998877,
            [BIOMES.SAND]: 0xddcc88,
        };

        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                const biome = terrain[gy][gx];

                // Skip biomes that AutotileRenderer handles correctly
                if (biome === BIOMES.GRASS) continue;
                if (biome === BIOMES.WATER || biome === BIOMES.DEEP_WATER) continue;

                const localX = gx * TILE_SIZE;
                const localY = gy * TILE_SIZE;

                const tint = TINT_MAP[biome];
                if (tint !== undefined) {
                    // Tinted grass for mountain/cliff/sand
                    if (!stamp) {
                        stamp = this.add.sprite(0, 0, tilesetKey, frameKey);
                        stamp.setOrigin(0, 0);
                        stamp.setVisible(false);
                    }
                    stamp.setTexture(tilesetKey, frameKey);
                    stamp.setTint(tint);
                    stamp.setPosition(localX, localY);
                    this.terrainRT.draw(stamp);
                } else {
                    // Forest: use slightly darker grass variant for natural look
                    this.terrainRT.drawFrame(tilesetKey, darkFrameKey, localX, localY);
                }
            }
        }

        if (stamp) stamp.destroy();
    }

    /**
     * Add subtle random grass shade variations to break up the flat uniform look.
     * Uses very low-alpha tinted overlays so the effect is organic, not blocky.
     */
    _paintGrassVariation(bounds) {
        const terrain = this.sliceData.terrain;
        const rows = terrain.length;
        const cols = rows > 0 ? terrain[0].length : 0;

        // Seeded RNG for consistent results
        let rng = (this.sim.mapGenerator.seed + 3333 + this.nationId.charCodeAt(0)) % 2147483647;
        if (rng <= 0) rng += 2147483646;
        const nextRng = () => { rng = (rng * 16807) % 2147483647; return (rng - 1) / 2147483646; };

        const graphics = this.add.graphics();

        // Shade variations: light highlight and dark shadow
        const lightGreen = 0x88CC66;   // lighter grass highlight
        const darkGreen = 0x448833;    // darker grass shadow

        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                const biome = terrain[gy][gx];
                // Only apply to grass and forest biomes
                if (biome !== BIOMES.GRASS && biome !== BIOMES.FOREST) { nextRng(); continue; }

                const roll = nextRng();
                if (roll > 0.35) continue; // Only affect ~35% of tiles

                const localX = gx * TILE_SIZE;
                const localY = gy * TILE_SIZE;

                if (roll < 0.15) {
                    // Light spot
                    graphics.fillStyle(lightGreen, 0.12);
                    graphics.fillRect(localX, localY, TILE_SIZE, TILE_SIZE);
                } else {
                    // Dark spot
                    graphics.fillStyle(darkGreen, 0.10);
                    graphics.fillRect(localX, localY, TILE_SIZE, TILE_SIZE);
                }
            }
        }

        this.terrainRT.draw(graphics);
        graphics.destroy();
    }

    /**
     * Paint soft water-to-grass edge transitions.
     * Draws gradient-like edge overlays on water tiles adjacent to land,
     * and land tiles adjacent to water, to eliminate hard borders.
     */
    _paintWaterEdges(bounds) {
        const terrain = this.sliceData.terrain;
        const rows = terrain.length;
        const cols = rows > 0 ? terrain[0].length : 0;

        const isWater = (gx, gy) => {
            if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) return false;
            const b = terrain[gy][gx];
            return b === BIOMES.WATER || b === BIOMES.DEEP_WATER;
        };

        const graphics = this.add.graphics();

        // Water shoreline color (dark green-blue edge along water)
        const shoreColor = 0x4A8C5C;    // grassy shore
        const shallowColor = 0x6AB8D8;  // light water near shore

        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                const biome = terrain[gy][gx];
                const thisWater = biome === BIOMES.WATER || biome === BIOMES.DEEP_WATER;
                const localX = gx * TILE_SIZE;
                const localY = gy * TILE_SIZE;

                if (thisWater) {
                    // This tile is water — check for land neighbors and draw shore tint
                    const hasN = !isWater(gx, gy - 1) && gy > 0;
                    const hasS = !isWater(gx, gy + 1) && gy < rows - 1;
                    const hasW = !isWater(gx - 1, gy) && gx > 0;
                    const hasE = !isWater(gx + 1, gy) && gx < cols - 1;

                    if (hasN || hasS || hasW || hasE) {
                        // Light blue shallow water overlay on edges
                        graphics.fillStyle(shallowColor, 0.3);
                        graphics.fillRect(localX, localY, TILE_SIZE, TILE_SIZE);

                        // Draw darker edge stripes on the land-facing sides
                        graphics.fillStyle(shoreColor, 0.35);
                        if (hasN) graphics.fillRect(localX, localY, TILE_SIZE, 4);
                        if (hasS) graphics.fillRect(localX, localY + TILE_SIZE - 4, TILE_SIZE, 4);
                        if (hasW) graphics.fillRect(localX, localY, 4, TILE_SIZE);
                        if (hasE) graphics.fillRect(localX + TILE_SIZE - 4, localY, 4, TILE_SIZE);

                        // Corner darkening for diagonal land neighbors
                        const hasNW = !isWater(gx - 1, gy - 1);
                        const hasNE = !isWater(gx + 1, gy - 1);
                        const hasSW = !isWater(gx - 1, gy + 1);
                        const hasSE = !isWater(gx + 1, gy + 1);
                        graphics.fillStyle(shoreColor, 0.25);
                        if (hasNW && hasN && hasW) graphics.fillRect(localX, localY, 6, 6);
                        if (hasNE && hasN && hasE) graphics.fillRect(localX + TILE_SIZE - 6, localY, 6, 6);
                        if (hasSW && hasS && hasW) graphics.fillRect(localX, localY + TILE_SIZE - 6, 6, 6);
                        if (hasSE && hasS && hasE) graphics.fillRect(localX + TILE_SIZE - 6, localY + TILE_SIZE - 6, 6, 6);
                    }
                } else {
                    // This tile is land — check for water neighbors and add grass darkening
                    const hasN = isWater(gx, gy - 1);
                    const hasS = isWater(gx, gy + 1);
                    const hasW = isWater(gx - 1, gy);
                    const hasE = isWater(gx + 1, gy);

                    if (hasN || hasS || hasW || hasE) {
                        // Darken land edges facing water (looks like damp earth/shore)
                        graphics.fillStyle(0x3A7A4C, 0.25);
                        if (hasN) graphics.fillRect(localX, localY, TILE_SIZE, 3);
                        if (hasS) graphics.fillRect(localX, localY + TILE_SIZE - 3, TILE_SIZE, 3);
                        if (hasW) graphics.fillRect(localX, localY, 3, TILE_SIZE);
                        if (hasE) graphics.fillRect(localX + TILE_SIZE - 3, localY, 3, TILE_SIZE);
                    }
                }
            }
        }

        this.terrainRT.draw(graphics);
        graphics.destroy();
    }

    // ========================================================================
    // Path Painting
    // ========================================================================

    _paintPaths(bounds) {
        if (!this.layout || !this.layout.pathTiles || this.layout.pathTiles.size === 0) return;

        // Build a fast lookup set for path tiles in local coordinates
        const pathSet = new Set();
        for (const key of this.layout.pathTiles) {
            const [txStr, tyStr] = key.split(',');
            const tx = parseInt(txStr, 10);
            const ty = parseInt(tyStr, 10);
            if (tx < bounds.offsetX || tx >= bounds.offsetX + GRID_SIZE) continue;
            if (ty < bounds.offsetY || ty >= bounds.offsetY + GRID_SIZE) continue;
            pathSet.add(`${tx - bounds.offsetX},${ty - bounds.offsetY}`);
        }

        const pathFill  = 0xC8924A;   // warm orange-brown path fill (like reference)
        const pathLight = 0xDDA85A;   // highlight for inner area
        const pathEdge  = 0x6B4A0A;   // dark brown border edge (stronger contrast)

        const graphics = this.add.graphics();

        // First pass: draw dark edge border (1px outline around path edges)
        for (const localKey of pathSet) {
            const [lxStr, lyStr] = localKey.split(',');
            const lx = parseInt(lxStr, 10);
            const ly = parseInt(lyStr, 10);
            const px = lx * TILE_SIZE;
            const py = ly * TILE_SIZE;

            // Check neighbors: if any neighbor is NOT a path tile, draw edge there
            const hasN = pathSet.has(`${lx},${ly - 1}`);
            const hasS = pathSet.has(`${lx},${ly + 1}`);
            const hasW = pathSet.has(`${lx - 1},${ly}`);
            const hasE = pathSet.has(`${lx + 1},${ly}`);

            graphics.fillStyle(pathEdge, 1.0);
            if (!hasN) graphics.fillRect(px, py, TILE_SIZE, 3);
            if (!hasS) graphics.fillRect(px, py + TILE_SIZE - 3, TILE_SIZE, 3);
            if (!hasW) graphics.fillRect(px, py, 3, TILE_SIZE);
            if (!hasE) graphics.fillRect(px + TILE_SIZE - 3, py, 3, TILE_SIZE);
        }

        // Second pass: fill path interior
        for (const localKey of pathSet) {
            const [lxStr, lyStr] = localKey.split(',');
            const lx = parseInt(lxStr, 10);
            const ly = parseInt(lyStr, 10);
            const px = lx * TILE_SIZE;
            const py = ly * TILE_SIZE;

            // Main fill
            graphics.fillStyle(pathFill, 1.0);
            graphics.fillRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);

            // Subtle highlight on top-left for 3D effect
            graphics.fillStyle(pathLight, 0.35);
            graphics.fillRect(px + 3, py + 3, TILE_SIZE - 6, 2);
            graphics.fillRect(px + 3, py + 3, 2, TILE_SIZE - 6);
        }

        this.terrainRT.draw(graphics);
        graphics.destroy();

        console.log(`[NationScene] Paths painted: ${pathSet.size} tiles`);
    }

    // ========================================================================
    // Decorations
    // ========================================================================

    _scatterDecorations(bounds) {
        this.decorSprites = this.add.group();

        // Build occupied tile set: paths + building footprints + crop plots + animal pens
        const occupiedTiles = new Set(this.layout.pathTiles);

        // Mark building footprints (4x4 area around each)
        if (this.layout.buildingPositions) {
            for (const [, pos] of this.layout.buildingPositions) {
                for (let dy = -1; dy < 4; dy++) {
                    for (let dx = -1; dx < 4; dx++) {
                        occupiedTiles.add(`${pos.tileX + dx},${pos.tileY + dy}`);
                    }
                }
            }
        }

        // Mark crop plots
        if (this.layout.cropPlots) {
            for (const plot of this.layout.cropPlots) {
                for (let dy = -1; dy <= plot.h; dy++) {
                    for (let dx = -1; dx <= plot.w; dx++) {
                        occupiedTiles.add(`${plot.x + dx},${plot.y + dy}`);
                    }
                }
            }
        }

        // Mark animal pens
        if (this.layout.animalPens) {
            for (const pen of this.layout.animalPens) {
                for (let dy = -1; dy <= pen.h; dy++) {
                    for (let dx = -1; dx <= pen.w; dx++) {
                        occupiedTiles.add(`${pen.x + dx},${pen.y + dy}`);
                    }
                }
            }
        }

        // Mark center feature area
        if (this.layout.centerFeature) {
            const cf = this.layout.centerFeature;
            for (let dy = -2; dy <= 2; dy++) {
                for (let dx = -2; dx <= 2; dx++) {
                    occupiedTiles.add(`${cf.x + dx},${cf.y + dy}`);
                }
            }
        }

        DecorationPlacer.scatter(
            this,
            this.sliceData.terrain,
            bounds,
            occupiedTiles,
            {
                seed: this.sim.mapGenerator.seed + 7777 + this.nationId.charCodeAt(0),
                group: this.decorSprites,
            }
        );

        // === Extra dense tree pass (edge border + forest biome) ===
        // This runs directly in NationScene to avoid ES module cache issues.
        this._scatterDenseTrees(bounds, occupiedTiles);

        // === Forest props: mushrooms, stumps, wood logs near trees ===
        this._scatterForestProps(bounds, occupiedTiles);

        console.log(`[NationScene] Decorations scattered: ${this.decorSprites.getLength()}`);
    }

    /**
     * Dense tree scattering for edge borders and forest biome.
     * Creates the lush tree-ring border seen in the reference images.
     */
    _scatterDenseTrees(bounds, occupiedTiles) {
        const terrain = this.sliceData.terrain;
        const rows = terrain.length;
        const cols = rows > 0 ? terrain[0].length : 0;

        const EDGE_BORDER = 8;        // tiles from edge that count as "border"
        const EDGE_DENSITY = 0.65;    // 65% chance per tile at edges
        const FOREST_DENSITY = 0.50;  // 50% chance in forest biome
        const GRASS_TREE_DENSITY = 0.08; // light scattering on open grass
        const MIN_SPACING = 2;        // minimum 2 tiles between trees

        // Tree definitions: key, frame (fully-grown green variant), weight
        const treeDefs = [
            { key: 'tree_birch', frame: 3, weight: 3 },    // large green birch
            { key: 'tree_pine', frame: 3, weight: 4 },     // large green pine
            { key: 'tree_maple', frame: 3, weight: 2 },    // large green maple
            { key: 'tree_mahogany', frame: 3, weight: 2 }, // large green mahogany
        ];
        const availableTrees = treeDefs.filter(d => this.textures.exists(d.key));
        if (availableTrees.length === 0) return;
        const totalWeight = availableTrees.reduce((s, d) => s + d.weight, 0);

        // Settlement center exclusion zone — keep trees away from buildings
        const center = this.sim.mapGenerator.getSettlementCenter(this.nationId);
        const centerGX = center.x - bounds.offsetX;
        const centerGY = center.y - bounds.offsetY;
        const CLEAR_RADIUS = 7; // tiles from settlement center kept tree-free (reduced to allow some inner trees)

        // Seeded RNG
        let rng = (this.sim.mapGenerator.seed + 9999 + this.nationId.charCodeAt(0)) % 2147483647;
        if (rng <= 0) rng += 2147483646;
        const nextRng = () => { rng = (rng * 16807) % 2147483647; return (rng - 1) / 2147483646; };

        const placed = new Set();
        let treeCount = 0;

        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                const biome = terrain[gy][gx];
                if (biome === BIOMES.WATER || biome === BIOMES.DEEP_WATER) continue;

                const isEdge = gx < EDGE_BORDER || gx >= cols - EDGE_BORDER ||
                               gy < EDGE_BORDER || gy >= rows - EDGE_BORDER;
                const isForest = biome === BIOMES.FOREST;

                // Determine density based on location/biome
                let density;
                if (isEdge) density = EDGE_DENSITY;
                else if (isForest) density = FOREST_DENSITY;
                else if (biome === BIOMES.GRASS) density = GRASS_TREE_DENSITY;
                else { nextRng(); continue; } // skip mountain/cliff/sand
                if (nextRng() > density) continue;

                // Skip tiles too close to settlement center
                const dx = gx - centerGX;
                const dy = gy - centerGY;
                if (dx * dx + dy * dy < CLEAR_RADIUS * CLEAR_RADIUS) continue;

                const worldTX = bounds.offsetX + gx;
                const worldTY = bounds.offsetY + gy;
                const tileKey = `${worldTX},${worldTY}`;

                if (occupiedTiles.has(tileKey)) continue;

                // Check spacing
                let tooClose = false;
                for (let dy = -MIN_SPACING; dy <= MIN_SPACING && !tooClose; dy++) {
                    for (let dx = -MIN_SPACING; dx <= MIN_SPACING && !tooClose; dx++) {
                        if (dx === 0 && dy === 0) continue;
                        if (placed.has(`${worldTX + dx},${worldTY + dy}`)) tooClose = true;
                    }
                }
                if (tooClose) continue;

                // Weighted random tree selection
                let roll = nextRng() * totalWeight;
                let selected = availableTrees[0];
                for (const def of availableTrees) {
                    roll -= def.weight;
                    if (roll <= 0) { selected = def; break; }
                }

                const jitterX = (nextRng() - 0.5) * 10;
                const jitterY = (nextRng() - 0.5) * 10;
                const worldX = worldTX * TILE_SIZE + TILE_SIZE / 2 + jitterX;
                const worldY = worldTY * TILE_SIZE + TILE_SIZE / 2 + jitterY;

                // Use the full-grown frame, scaled up since 32x32 tiles
                const spr = this.add.sprite(worldX, worldY, selected.key, selected.frame);
                spr.setOrigin(0.5, 0.85);
                spr.setDepth(worldY - 5);
                // Scale 1.2-1.6 for 32x32 trees to look prominent
                const treeScale = 1.2 + nextRng() * 0.4;
                spr.setScale(treeScale);
                if (nextRng() > 0.5) spr.setFlipX(true);

                placed.add(tileKey);
                this.decorSprites.add(spr);
                treeCount++;
            }
        }

        console.log(`[NationScene] Extra dense trees placed: ${treeCount}`);
    }

    /**
     * Scatter mushrooms, tree stumps, and wood logs near trees.
     * Creates the lived-in forest floor look from the reference images.
     */
    _scatterForestProps(bounds, occupiedTiles) {
        const terrain = this.sliceData.terrain;
        const rows = terrain.length;
        const cols = rows > 0 ? terrain[0].length : 0;

        // Settlement center exclusion zone
        const center = this.sim.mapGenerator.getSettlementCenter(this.nationId);
        const centerGX = center.x - bounds.offsetX;
        const centerGY = center.y - bounds.offsetY;
        const CLEAR_RADIUS = 12;

        const PROP_DENSITY = 0.12; // 12% of forest/edge tiles get a prop

        // Available prop definitions
        const propDefs = [];
        if (this.textures.exists('mushroom')) {
            // Mushroom spritesheet: 96x288 = 3 cols x 9 rows of 32x32
            propDefs.push({ key: 'mushroom', frame: 0, scale: 0.6, weight: 3, originY: 0.8 });
            propDefs.push({ key: 'mushroom', frame: 1, scale: 0.6, weight: 2, originY: 0.8 });
            propDefs.push({ key: 'mushroom', frame: 3, scale: 0.55, weight: 2, originY: 0.8 });
            propDefs.push({ key: 'mushroom', frame: 6, scale: 0.5, weight: 1, originY: 0.8 });
        }
        if (this.textures.exists('tree_trunk')) {
            propDefs.push({ key: 'tree_trunk', frame: 0, scale: 0.8, weight: 3, originY: 0.7 });
            propDefs.push({ key: 'tree_trunk', frame: 1, scale: 0.8, weight: 2, originY: 0.7 });
            propDefs.push({ key: 'tree_trunk', frame: 2, scale: 0.8, weight: 2, originY: 0.7 });
        }
        if (this.textures.exists('wood_log')) {
            propDefs.push({ key: 'wood_log', frame: 0, scale: 1.0, weight: 2, originY: 0.5 });
            propDefs.push({ key: 'wood_log', frame: 1, scale: 1.0, weight: 2, originY: 0.5 });
        }

        if (propDefs.length === 0) return;
        const totalWeight = propDefs.reduce((s, d) => s + d.weight, 0);

        let rng = (this.sim.mapGenerator.seed + 5555 + this.nationId.charCodeAt(0)) % 2147483647;
        if (rng <= 0) rng += 2147483646;
        const nextRng = () => { rng = (rng * 16807) % 2147483647; return (rng - 1) / 2147483646; };

        let propCount = 0;

        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                const biome = terrain[gy][gx];
                if (biome === BIOMES.WATER || biome === BIOMES.DEEP_WATER) continue;

                const isEdge = gx < 6 || gx >= cols - 6 || gy < 6 || gy >= rows - 6;
                const isForest = biome === BIOMES.FOREST;
                if (!isEdge && !isForest) { nextRng(); continue; }

                if (nextRng() > PROP_DENSITY) continue;

                // Skip settlement center
                const dx = gx - centerGX;
                const dy = gy - centerGY;
                if (dx * dx + dy * dy < CLEAR_RADIUS * CLEAR_RADIUS) continue;

                const worldTX = bounds.offsetX + gx;
                const worldTY = bounds.offsetY + gy;
                const tileKey = `${worldTX},${worldTY}`;
                if (occupiedTiles.has(tileKey)) continue;

                // Weighted random selection
                let roll = nextRng() * totalWeight;
                let selected = propDefs[0];
                for (const def of propDefs) {
                    roll -= def.weight;
                    if (roll <= 0) { selected = def; break; }
                }

                const jitterX = (nextRng() - 0.5) * 12;
                const jitterY = (nextRng() - 0.5) * 12;
                const worldX = worldTX * TILE_SIZE + TILE_SIZE / 2 + jitterX;
                const worldY = worldTY * TILE_SIZE + TILE_SIZE / 2 + jitterY;

                const spr = this.add.sprite(worldX, worldY, selected.key, selected.frame);
                spr.setOrigin(0.5, selected.originY);
                spr.setDepth(worldY - 8);
                spr.setScale(selected.scale);
                if (nextRng() > 0.5) spr.setFlipX(true);

                this.decorSprites.add(spr);
                propCount++;
            }
        }

        console.log(`[NationScene] Forest props (mushrooms/stumps) placed: ${propCount}`);
    }

    // ========================================================================
    // Building Sprites
    // ========================================================================

    _createBuildingSprites(nationBuildings) {
        this.buildingSprites = this.add.group();

        for (const building of nationBuildings) {
            const sprite = this._createSingleBuildingSprite(building);
            if (sprite) {
                this.buildingSprites.add(sprite);
                this._buildingSpriteMap.set(building.id, sprite);
            }
        }

        console.log(`[NationScene] Building sprites: ${this._buildingSpriteMap.size}`);
    }

    _createSingleBuildingSprite(building) {
        // Map building types to varied texture keys
        const buildingTextureMap = {
            house: ['building_house_1', 'building_house_2', 'building_house_3', 'building_house_4',
                    'building_house_5', 'building_house_6', 'building_house_7', 'building_house_8'],
            big_house: ['building_house_5', 'building_house_6', 'building_house_7', 'building_house_8'],
            farm: ['building_barn', 'building_greenhouse', 'building_chicken_coop'],
            big_farm: ['building_barn', 'building_mill'],
            mine: ['building_blacksmith'],
            barracks: ['building_house_3', 'building_house_4'],
            market: ['building_house_6', 'building_house_7'],
            library: ['building_school', 'building_temple'],
            silo: ['building_silo'],
            stable: ['building_stable'],
            barn: ['building_barn'],
            dock: ['building_house_2'],
        };

        const type = building.buildingType || 'house';
        const candidates = buildingTextureMap[type] || buildingTextureMap.house;
        // Pick a consistent texture based on building id hash
        const hash = building.id.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
        const candidateKey = candidates[hash % candidates.length];

        const spriteKey = building.spriteKey ||
            (building.config ? building.config.spriteKey : null) ||
            candidateKey;

        // Use layout position if available, otherwise use simulation position
        let worldX = building.worldX;
        let worldY = building.worldY;
        if (this.layout && this.layout.buildingPositions.has(building.id)) {
            const pos = this.layout.buildingPositions.get(building.id);
            worldX = pos.tileX * TILE_SIZE + TILE_SIZE * 1.5;  // center of footprint
            worldY = pos.tileY * TILE_SIZE + TILE_SIZE * 3;     // bottom of footprint
        }

        const textureKey = this.textures.exists(spriteKey) ? spriteKey :
            (this.textures.exists('building_house_1') ? 'building_house_1' : null);
        if (!textureKey) return null;

        const sprite = this.add.sprite(worldX, worldY, textureKey);
        sprite.setOrigin(0.5, 1.0);
        sprite.setDepth(worldY);

        // Scale buildings to fit ~5-6 tile footprint for proper visual impact
        const tex = this.textures.get(textureKey);
        const srcW = tex.source[0].width;
        const srcH = tex.source[0].height;
        const targetW = TILE_SIZE * 5;
        if (srcW > targetW) {
            const scale = targetW / srcW;
            sprite.setScale(scale);
        } else if (srcW < TILE_SIZE * 3) {
            // Small textures: scale up slightly
            const scale = (TILE_SIZE * 3) / srcW;
            sprite.setScale(Math.min(scale, 2.5));
        }

        // Construction progress alpha
        if (!building.isConstructed) {
            const progress = building.constructionTime > 0
                ? building.constructionElapsed / building.constructionTime
                : 0;
            sprite.setAlpha(CONSTRUCTION_ALPHA_MIN + (1 - CONSTRUCTION_ALPHA_MIN) * progress);
        }

        // Make interactive for selection
        const hitW = Math.min(sprite.displayWidth, 64);
        const hitH = Math.min(sprite.displayHeight, 64);
        sprite.setInteractive(
            new Phaser.Geom.Rectangle(
                -hitW * 0.5, -hitH,
                hitW, hitH
            ),
            Phaser.Geom.Rectangle.Contains
        );
        sprite.setData('entity', building);
        sprite.setData('entityType', 'building');
        sprite.setData('nationId', building.nationId);

        return sprite;
    }

    // ========================================================================
    // Citizen Sprites
    // ========================================================================

    _createCitizenSprites() {
        this.citizenSprites = this.add.group();

        for (const citizen of this.sim.citizenManager.citizens) {
            if (citizen.nationId !== this.nationId) continue;
            if (!citizen.alive && !citizen.isAlive) continue;

            const sprite = this._createSingleCitizenSprite(citizen);
            if (sprite) {
                this.citizenSprites.add(sprite);
                this._citizenSpriteMap.set(citizen.id, sprite);
            }
        }

        console.log(`[NationScene] Citizen sprites: ${this._citizenSpriteMap.size}`);
    }

    _createSingleCitizenSprite(citizen) {
        const charLabel = citizen.charLabel || NATION_CHAR_MAP[citizen.nationId] || 'josh';
        const spriteKey = `char_${charLabel}_idle`;

        const sprite = this.add.sprite(citizen.worldX, citizen.worldY, spriteKey);
        sprite.setOrigin(0.5, 0.75);
        sprite.setDepth(citizen.worldY + 10);

        // Full 32x32 size (no scaling for nation view)
        // Play idle animation if available
        const idleAnim = `${charLabel}_idle_down`;
        if (this.anims.exists(idleAnim)) {
            sprite.play(idleAnim);
        }

        // Name label above the citizen
        const nameTag = this.add.text(citizen.worldX, citizen.worldY - 20, citizen.name, {
            fontFamily: 'monospace',
            fontSize: '7px',
            color: '#ffffff',
            stroke: '#000000',
            strokeThickness: 2,
        }).setOrigin(0.5).setDepth(citizen.worldY + 11);
        sprite.setData('nameTag', nameTag);

        // Job label below name
        const jobTag = this.add.text(citizen.worldX, citizen.worldY - 13, citizen.job, {
            fontFamily: 'monospace',
            fontSize: '5px',
            color: this.nationDef ? this.nationDef.colorHex : '#aaaaaa',
            stroke: '#000000',
            strokeThickness: 1,
        }).setOrigin(0.5).setDepth(citizen.worldY + 11);
        sprite.setData('jobTag', jobTag);

        // Make interactive for selection
        sprite.setInteractive(
            new Phaser.Geom.Rectangle(-16, -24, 32, 32),
            Phaser.Geom.Rectangle.Contains
        );
        sprite.setData('entity', citizen);
        sprite.setData('entityType', 'citizen');
        sprite.setData('nationId', citizen.nationId);

        return sprite;
    }

    // ========================================================================
    // Resource Sprites
    // ========================================================================

    _createResourceSprites(bounds) {
        this.resourceSprites = this.add.group();

        const minX = bounds.offsetX;
        const maxX = bounds.offsetX + GRID_SIZE;
        const minY = bounds.offsetY;
        const maxY = bounds.offsetY + GRID_SIZE;

        // Cap resource sprites per type to avoid overcrowding
        const typeCounts = {};
        const TYPE_LIMITS = {
            [NODE_TYPES.TREE]: 15,
            [NODE_TYPES.ROCK]: 8,
            [NODE_TYPES.ORE]: 5,
            [NODE_TYPES.GOLD_DEPOSIT]: 3,
            [NODE_TYPES.FISH_SPOT]: 4,
            [NODE_TYPES.BERRY_BUSH]: 5,
            [NODE_TYPES.HUNT_ZONE]: 4,
            [NODE_TYPES.FARM_PLOT]: 6,
        };

        for (const res of this.sim.resourceManager.resources) {
            // Only show resources within this nation's slice
            if (res.tileX < minX || res.tileX >= maxX) continue;
            if (res.tileY < minY || res.tileY >= maxY) continue;
            if (res.depleted) continue;

            // Enforce type limits
            const count = typeCounts[res.type] || 0;
            const limit = TYPE_LIMITS[res.type] || 10;
            if (count >= limit) continue;

            const sprite = this._createSingleResourceSprite(res);
            if (sprite) {
                this.resourceSprites.add(sprite);
                this._resourceSpriteMap.set(`${res.tileX},${res.tileY}`, sprite);
                typeCounts[res.type] = count + 1;
            }
        }

        console.log(`[NationScene] Resource sprites: ${this._resourceSpriteMap.size}`);
    }

    _createSingleResourceSprite(res) {
        const worldX = res.worldX !== undefined ? res.worldX : res.tileX * TILE_SIZE + TILE_SIZE / 2;
        const worldY = res.worldY !== undefined ? res.worldY : res.tileY * TILE_SIZE + TILE_SIZE / 2;

        let sprite = null;

        switch (res.type) {
            case NODE_TYPES.TREE: {
                const treeTypes = ['tree_birch', 'tree_pine', 'tree_maple'];
                const available = treeTypes.find(k => this.textures.exists(k));
                if (!available) return null;
                const treeKey = treeTypes[Math.floor(Math.random() * treeTypes.length)];
                const key = this.textures.exists(treeKey) ? treeKey : available;
                sprite = this.add.sprite(worldX, worldY, key, 0);
                sprite.setOrigin(0.5, 0.8);
                sprite.setDepth(worldY + 5);
                if (key === 'tree_birch' && this.anims.exists('tree_birch_sway')) {
                    sprite.play('tree_birch_sway');
                }
                break;
            }
            case NODE_TYPES.ROCK:
            case NODE_TYPES.ORE:
            case NODE_TYPES.GOLD_DEPOSIT: {
                if (!this.textures.exists('stones')) return null;
                const frame = Math.floor(Math.random() * 8);
                sprite = this.add.sprite(worldX, worldY, 'stones', frame);
                sprite.setOrigin(0.5, 0.5);
                sprite.setDepth(worldY);
                if (res.type === NODE_TYPES.GOLD_DEPOSIT) sprite.setTint(0xFFD700);
                else if (res.type === NODE_TYPES.ORE) sprite.setTint(0xB0B0C0);
                break;
            }
            case NODE_TYPES.FISH_SPOT: {
                if (!this.textures.exists('fish_point')) return null;
                sprite = this.add.sprite(worldX, worldY, 'fish_point', 0);
                sprite.setOrigin(0.5, 0.5);
                sprite.setDepth(worldY - 1);
                if (this.anims.exists('fish_bubbles')) sprite.play('fish_bubbles');
                break;
            }
            case NODE_TYPES.BERRY_BUSH: {
                if (!this.textures.exists('ground_stones')) return null;
                const frame = Math.floor(Math.random() * 4);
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
                    if (this.anims.exists('deer_idle')) sprite.play('deer_idle');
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
    // Fences
    // ========================================================================

    _placeFences() {
        this.fenceSprites = this.add.group();
        if (!this.layout || !this.layout.fenceSegments) return;

        // The fence_wood image is 96x160 — a spritesheet of fence pieces
        // We'll use it as a source, or fall back to a tinted rectangle
        const hasFenceWood = this.textures.exists('fence_wood');
        const hasFenceStone = this.textures.exists('fence_stone');
        const fenceKey = hasFenceWood ? 'fence_wood' : (hasFenceStone ? 'fence_stone' : null);

        // Create fence frames if needed (96x160 = 6 cols x 10 rows of 16x16)
        if (fenceKey) {
            const tex = this.textures.get(fenceKey);
            const srcW = tex.source[0].width;
            const srcH = tex.source[0].height;
            const cols = Math.floor(srcW / TILE_SIZE);
            const rows = Math.floor(srcH / TILE_SIZE);
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    const fk = `fence_${c}_${r}`;
                    if (!tex.has(fk)) {
                        tex.add(fk, 0, c * TILE_SIZE, r * TILE_SIZE, TILE_SIZE, TILE_SIZE);
                    }
                }
            }
        }

        // The fence spritesheet (96x160) is a 6x10 grid of 16x16 tiles.
        // Looking at the image:
        //   Row 0: horizontal rail pieces (cols 0-5)
        //   Row 1-2: vertical post pieces
        //   Row 3+: corners, junctions, etc.
        // Horizontal: fence_1_0 (middle horizontal rail piece)
        // Vertical: fence_0_2 (middle vertical post piece)
        // Corner pieces: fence_0_3 (top-left), fence_1_3 (top-right), etc.
        // End pieces: fence_0_0 (left end), fence_5_0 (right end)
        for (const seg of this.layout.fenceSegments) {
            const worldX = seg.x * TILE_SIZE + TILE_SIZE / 2;
            const worldY = seg.y * TILE_SIZE + TILE_SIZE / 2;

            let spr;
            if (fenceKey) {
                const tex = this.textures.get(fenceKey);
                // Pick the best frame for this fence type
                let frameKey;
                if (seg.type === 'horizontal') {
                    // Try middle horizontal rail; first row has horizontal pieces
                    frameKey = tex.has('fence_2_0') ? 'fence_2_0' :
                               tex.has('fence_1_0') ? 'fence_1_0' : 'fence_0_0';
                } else if (seg.type === 'vertical') {
                    // Vertical post pieces are typically in column 0, rows 1-2
                    frameKey = tex.has('fence_0_2') ? 'fence_0_2' :
                               tex.has('fence_0_1') ? 'fence_0_1' : 'fence_0_0';
                } else if (seg.type === 'corner_tl') {
                    frameKey = tex.has('fence_0_3') ? 'fence_0_3' : 'fence_0_0';
                } else if (seg.type === 'corner_tr') {
                    frameKey = tex.has('fence_5_3') ? 'fence_5_3' :
                               tex.has('fence_2_3') ? 'fence_2_3' : 'fence_0_0';
                } else if (seg.type === 'corner_bl') {
                    frameKey = tex.has('fence_0_5') ? 'fence_0_5' :
                               tex.has('fence_0_4') ? 'fence_0_4' : 'fence_0_0';
                } else if (seg.type === 'corner_br') {
                    frameKey = tex.has('fence_5_5') ? 'fence_5_5' :
                               tex.has('fence_2_4') ? 'fence_2_4' : 'fence_0_0';
                } else {
                    frameKey = 'fence_0_0';
                }
                spr = this.add.sprite(worldX, worldY, fenceKey, frameKey);
            } else {
                // Fallback: tinted rectangle (should rarely happen)
                const g = this.add.graphics();
                g.fillStyle(0xAA7744, 0.8);
                if (seg.type === 'horizontal') {
                    g.fillRect(worldX - 8, worldY - 2, 16, 4);
                } else {
                    g.fillRect(worldX - 2, worldY - 8, 4, 16);
                }
                g.setDepth(worldY - 1);
                this.fenceSprites.add(g);
                continue;
            }

            spr.setOrigin(0.5, 0.5);
            spr.setDepth(worldY - 1);
            this.fenceSprites.add(spr);
        }

        console.log(`[NationScene] Fence segments: ${this.fenceSprites.getLength()}`);
    }

    // ========================================================================
    // Center Feature (Well / Bonfire)
    // ========================================================================

    _placeCenterFeature() {
        if (!this.layout || !this.layout.centerFeature) return;

        const cf = this.layout.centerFeature;
        const worldX = cf.x * TILE_SIZE + TILE_SIZE / 2;
        const worldY = cf.y * TILE_SIZE + TILE_SIZE / 2;

        const featureType = cf.type || 'well';

        // Try actual building_well / building_bonfire textures
        const textureMap = {
            well: 'building_well',
            bonfire: 'building_bonfire',
        };
        let textureKey = textureMap[featureType] || 'building_well';

        if (!this.textures.exists(textureKey)) {
            // Try the other one
            textureKey = featureType === 'well' ? 'building_bonfire' : 'building_well';
        }
        if (!this.textures.exists(textureKey)) {
            // Last resort fallback
            textureKey = 'stones';
            if (!this.textures.exists(textureKey)) return;
        }

        this.centerFeatureSprite = this.add.sprite(worldX, worldY, textureKey, 0);
        this.centerFeatureSprite.setOrigin(0.5, 0.8);
        this.centerFeatureSprite.setDepth(worldY + 1);

        // Scale to ~2.5 tile area (40px target)
        // For spritesheets, use frameWidth not full texture width
        const tex = this.textures.get(textureKey);
        const frame0 = tex.get(0);
        const frameW = frame0 ? frame0.width : tex.source[0].width;
        const targetW = TILE_SIZE * 2.5;
        if (frameW > 0) {
            this.centerFeatureSprite.setScale(targetW / frameW);
        }

        // Play animation if available
        if (featureType === 'bonfire' && this.anims.exists('bonfire_burn')) {
            this.centerFeatureSprite.play('bonfire_burn');
        } else if (featureType === 'well' && this.anims.exists('well_idle')) {
            this.centerFeatureSprite.play('well_idle');
        }
    }

    // ========================================================================
    // Crop Plots
    // ========================================================================

    _placeCropPlots() {
        if (!this.layout || !this.layout.cropPlots) return;

        const cropKeys = [
            'crop_carrot', 'crop_potato', 'crop_cabbage', 'crop_tomato',
            'crop_corn', 'crop_wheat', 'crop_strawberry', 'crop_onion',
            'crop_sunflower', 'crop_pumpkin', 'crop_melon', 'crop_grapes',
        ];
        // Filter to only keys that are actually loaded
        const availableCrops = cropKeys.filter(k => this.textures.exists(k));
        if (availableCrops.length === 0) return;

        const hasSoil = this.textures.exists('tiles_soil');

        for (const plot of this.layout.cropPlots) {
            // Always paint tilled soil tiles onto the terrain RT
            this._paintSoilOnRT(plot);

            // Choose 1-2 crop types for this plot
            const cropKey = availableCrops[Math.floor(Math.random() * availableCrops.length)];
            const tex = this.textures.get(cropKey);
            const frameCount = tex.frameTotal - 1;
            // Use the last frame (most grown) or a random growth stage
            const matureFrame = Math.max(0, frameCount - 1);

            // Plant crops in rows within the plot
            for (let dy = 0; dy < plot.h; dy++) {
                for (let dx = 0; dx < plot.w; dx++) {
                    // Skip every other row for visual spacing
                    if (dy % 2 === 1 && dx % 2 === 1) continue;

                    const worldX = (plot.x + dx) * TILE_SIZE + TILE_SIZE / 2;
                    const worldY = (plot.y + dy) * TILE_SIZE + TILE_SIZE / 2;

                    // Random growth stage (mostly mature, some younger)
                    const frame = Math.random() > 0.3
                        ? matureFrame
                        : Math.floor(Math.random() * frameCount);

                    const spr = this.add.sprite(worldX, worldY, cropKey, frame);
                    spr.setOrigin(0.5, 0.7);
                    spr.setDepth(worldY - 5);
                    spr.setScale(0.85); // slightly smaller for cleaner look
                    if (this.decorSprites) this.decorSprites.add(spr);
                }
            }
        }

        console.log(`[NationScene] Crop plots placed: ${this.layout.cropPlots.length}`);
    }

    _paintSoilOnRT(plot) {
        if (!this.terrainRT) return;
        const bounds = this.sliceData;

        // Draw tilled soil as brown rectangles with row lines
        const soilColor = 0x8B6B2A;
        const rowColor = 0x725520;
        const graphics = this.add.graphics();

        for (let dy = 0; dy < plot.h; dy++) {
            for (let dx = 0; dx < plot.w; dx++) {
                const localX = (plot.x + dx - bounds.offsetX) * TILE_SIZE;
                const localY = (plot.y + dy - bounds.offsetY) * TILE_SIZE;
                if (localX < 0 || localY < 0) continue;

                // Base soil fill
                graphics.fillStyle(soilColor, 1.0);
                graphics.fillRect(localX, localY, TILE_SIZE, TILE_SIZE);

                // Tilled row lines (horizontal dark lines every 4px)
                graphics.fillStyle(rowColor, 0.5);
                for (let ry = 3; ry < TILE_SIZE; ry += 4) {
                    graphics.fillRect(localX, localY + ry, TILE_SIZE, 1);
                }
            }
        }

        this.terrainRT.draw(graphics);
        graphics.destroy();
    }

    // ========================================================================
    // Animal Pens
    // ========================================================================

    _placeAnimalPens() {
        if (!this.layout || !this.layout.animalPens) return;

        const farmAnimals = [
            { key: 'animal_chicken', size: 16 },
            { key: 'animal_sheep', size: 32 },
            { key: 'animal_cow', size: 32 },
            { key: 'animal_pig', size: 32 },
            { key: 'animal_goat', size: 32 },
            { key: 'animal_duck', size: 16 },
        ];
        const availableAnimals = farmAnimals.filter(a => this.textures.exists(a.key));
        if (availableAnimals.length === 0) return;

        for (const pen of this.layout.animalPens) {
            // Pick an animal type for this pen
            const animalDef = availableAnimals[Math.floor(Math.random() * availableAnimals.length)];
            const count = animalDef.size === 16 ? 4 : 2; // more small animals, fewer large

            for (let i = 0; i < count; i++) {
                const rx = pen.x + Math.random() * pen.w;
                const ry = pen.y + Math.random() * pen.h;
                const worldX = rx * TILE_SIZE + TILE_SIZE / 2;
                const worldY = ry * TILE_SIZE + TILE_SIZE / 2;

                const spr = this.add.sprite(worldX, worldY, animalDef.key, 0);
                spr.setOrigin(0.5, 0.7);
                spr.setDepth(worldY + 2);

                // Scale animals to appropriate pen size
                // 32x32 animals should be ~0.7x scale, 16x16 should be ~0.8x
                const animalScale = animalDef.size === 32 ? 0.7 : 0.8;
                spr.setScale(animalScale);

                // Random flip
                if (Math.random() > 0.5) spr.setFlipX(true);

                // Gentle wander tween for animals
                this.tweens.add({
                    targets: spr,
                    x: worldX + (Math.random() - 0.5) * TILE_SIZE * 2,
                    y: worldY + (Math.random() - 0.5) * TILE_SIZE,
                    duration: 3000 + Math.random() * 4000,
                    yoyo: true,
                    repeat: -1,
                    ease: 'Sine.easeInOut',
                    delay: Math.random() * 2000,
                });

                if (this.decorSprites) this.decorSprites.add(spr);
            }
        }

        console.log(`[NationScene] Animal pens placed: ${this.layout.animalPens.length}`);
    }

    // ========================================================================
    // Layout Props (benches, lampposts, barrels, scarecrows, etc.)
    // ========================================================================

    _placeLayoutProps() {
        if (!this.layout || !this.layout.propPositions) return;

        // Map prop type names to actual texture keys and frame index
        const propTextureMap = {
            scarecrow: { key: 'building_scarecrow', frame: 0 },
            well: { key: 'building_well', frame: 0 },
            bonfire: { key: 'building_bonfire', frame: 0 },
            bench: { key: 'workbench_anvil', frame: null },
            lamppost: { key: 'prop_chest', frame: 0 },
            flower_pot: { key: 'prop_beehive', frame: 0 },
            barrel: { key: 'prop_barrel', frame: 0 },
            crate: { key: 'prop_chest', frame: 1 },
            sign: { key: 'prop_butter_churn', frame: 0 },
        };

        for (const prop of this.layout.propPositions) {
            const worldX = prop.x * TILE_SIZE + TILE_SIZE / 2;
            const worldY = prop.y * TILE_SIZE + TILE_SIZE / 2;

            const propDef = propTextureMap[prop.type] || { key: 'stones', frame: 0 };
            let textureKey = propDef.key;
            if (!this.textures.exists(textureKey)) {
                textureKey = 'stones';
                if (!this.textures.exists(textureKey)) continue;
            }

            const spr = this.add.sprite(worldX, worldY, textureKey, propDef.frame || 0);
            spr.setOrigin(0.5, 0.8);
            spr.setDepth(worldY);

            // Scale larger textures to prop-appropriate size
            const tex = this.textures.get(textureKey);
            const frame0 = tex.get(propDef.frame || 0);
            const frameW = frame0 ? frame0.width : tex.source[0].width;
            const targetPropSize = TILE_SIZE * 2;
            if (frameW > targetPropSize) {
                spr.setScale(targetPropSize / frameW);
            }

            // Apply tint if specified
            if (propDef.tint) spr.setTint(propDef.tint);

            // Play animation for bonfire props
            if (prop.type === 'bonfire' && this.anims.exists('bonfire_burn')) {
                spr.play('bonfire_burn');
            }

            if (this.decorSprites) this.decorSprites.add(spr);
        }

        console.log(`[NationScene] Props placed: ${this.layout.propPositions.length}`);
    }

    // ========================================================================
    // Camera Setup
    // ========================================================================

    _setupCamera(center) {
        const cam = this.cameras.main;
        const bounds = this.sliceData;

        // Set camera bounds to the 48x48 tile area
        cam.setBounds(
            bounds.offsetX * TILE_SIZE,
            bounds.offsetY * TILE_SIZE,
            VIEW_PIXELS,
            VIEW_PIXELS
        );

        // Center on the settlement
        cam.centerOn(
            center.x * TILE_SIZE + TILE_SIZE / 2,
            center.y * TILE_SIZE + TILE_SIZE / 2
        );

        // Set zoom level for detailed view
        cam.setZoom(CAMERA_ZOOM_DEFAULT);
        cam.setLerp(0.1, 0.1);
        cam.setBackgroundColor('#5a8a3a');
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

        // Scroll wheel zoom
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

        // ESC to return to world view
        this.input.keyboard.on('keydown-ESC', () => {
            this.returnToWorld();
        });
    }

    // ========================================================================
    // Selection System
    // ========================================================================

    _setupSelection() {
        this.selectionGraphics = this.add.graphics();
        this.selectionGraphics.setDepth(2000);

        // Click on interactive game objects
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

        this._drawSelectionIndicator(gameObject);

        switch (entityType) {
            case 'citizen':
                eventBus.emit(EVENTS.UI_CITIZEN_SELECTED, {
                    citizen: entity,
                    nationId: entity.nationId,
                });
                console.log(`[NationScene] Selected citizen: ${entity.name} (${entity.job})`);
                break;

            case 'building':
                eventBus.emit(EVENTS.UI_BUILDING_SELECTED, {
                    building: entity,
                    nationId: entity.nationId,
                });
                console.log(`[NationScene] Selected building: ${entity.buildingType}`);
                break;

            case 'resource':
                console.log(`[NationScene] Selected resource: ${entity.type} at (${entity.tileX},${entity.tileY})`);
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

        const color = this.nationDef ? this.nationDef.color : 0xFFFFFF;
        let radius = 14;
        if (entityType === 'building') radius = 20;
        if (entityType === 'resource') radius = 10;

        const drawRing = (alpha) => {
            this.selectionGraphics.clear();
            this.selectionGraphics.lineStyle(2, color, alpha);
            this.selectionGraphics.strokeCircle(x, y, radius);
            this.selectionGraphics.lineStyle(1, 0xFFFFFF, alpha * 0.5);
            this.selectionGraphics.strokeCircle(x, y, radius + 2);
        };

        drawRing(0.9);

        const pulseObj = { alpha: 0.9 };
        this.selectionPulse = this.tweens.add({
            targets: pulseObj,
            alpha: 0.3,
            duration: 800,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
            onUpdate: () => drawRing(pulseObj.alpha),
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
    // Event Listeners (Visual Effects)
    // ========================================================================

    _setupEventListeners() {
        // Thought bubbles
        this._boundOnThought = (data) => {
            if (!data.citizen || data.citizen.nationId !== this.nationId) return;
            this._showThoughtBubble(data.citizen, data.thought);
        };
        eventBus.on(EVENTS.CITIZEN_THOUGHT, this._boundOnThought);

        // Damage numbers
        this._boundOnDamage = (data) => {
            this._showDamageNumber(data);
        };
        eventBus.on(EVENTS.COMBAT_DAMAGE, this._boundOnDamage);
    }

    _showThoughtBubble(citizen, thought) {
        if (!citizen || !thought) return;

        const sprite = this._citizenSpriteMap.get(citizen.id);
        const x = sprite ? sprite.x : citizen.worldX;
        const y = (sprite ? sprite.y : citizen.worldY) - 28;

        if (x === undefined || y === undefined) return;

        // Background bubble
        const bubbleBg = this.add.graphics();
        bubbleBg.setDepth(3000);
        const textContent = thought.slice(0, 50);
        const textWidth = textContent.length * 3.5 + 8;

        bubbleBg.fillStyle(0x000000, 0.7);
        bubbleBg.fillRoundedRect(x - textWidth / 2, y - 8, textWidth, 14, 4);

        const text = this.add.text(x, y - 1, textContent, {
            fontFamily: 'monospace',
            fontSize: '7px',
            color: '#ffffff',
            padding: { x: 2, y: 1 },
        }).setOrigin(0.5).setDepth(3001);

        this.tweens.add({
            targets: [text, bubbleBg],
            y: `-=18`,
            alpha: 0,
            duration: THOUGHT_BUBBLE_DURATION,
            ease: 'Power1',
            onComplete: () => {
                text.destroy();
                bubbleBg.destroy();
            },
        });
    }

    _showDamageNumber(data) {
        // Find the defender among this nation's citizens
        const defender = this.sim.citizenManager.citizens.find(
            c => c.name === data.target && c.nationId === this.nationId
        );
        if (!defender) return;

        const sprite = this._citizenSpriteMap.get(defender.id);
        const x = sprite ? sprite.x : defender.worldX;
        const y = (sprite ? sprite.y : defender.worldY) - 12;

        const dmgText = this.add.text(x, y, `-${data.damage}`, {
            fontFamily: 'monospace',
            fontSize: '10px',
            color: '#ff4444',
            fontStyle: 'bold',
            stroke: '#000000',
            strokeThickness: 3,
        }).setOrigin(0.5).setDepth(3000);

        this.tweens.add({
            targets: dmgText,
            y: y - 24,
            alpha: 0,
            duration: DAMAGE_NUMBER_DURATION,
            ease: 'Power2',
            onComplete: () => dmgText.destroy(),
        });
    }

    // ========================================================================
    // Phaser Lifecycle: update
    // ========================================================================

    update(time, delta) {
        // 1. Camera controls
        this._updateCamera(delta);

        // 2. Sync citizen sprites with simulation data
        this._syncCitizenSprites();

        // 3. Sync building sprites (construction progress)
        this._syncBuildingSprites();

        // 4. Update entity depths (y-sorting)
        this._updateEntityDepths();

        // 5. Update citizen animations (walking/idle)
        this._updateCitizenAnimations();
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

        if (this.wasd && this.wasd.A.isDown) dx -= speed * dt;
        if (this.wasd && this.wasd.D.isDown) dx += speed * dt;
        if (this.wasd && this.wasd.W.isDown) dy -= speed * dt;
        if (this.wasd && this.wasd.S.isDown) dy += speed * dt;

        if (this.cursors) {
            if (this.cursors.left.isDown) dx -= speed * dt;
            if (this.cursors.right.isDown) dx += speed * dt;
            if (this.cursors.up.isDown) dy -= speed * dt;
            if (this.cursors.down.isDown) dy += speed * dt;
        }

        if (dx !== 0 || dy !== 0) {
            cam.scrollX += dx;
            cam.scrollY += dy;
        }
    }

    // ========================================================================
    // Sprite Sync
    // ========================================================================

    _syncCitizenSprites() {
        if (!this.sim || !this.sim.citizenManager) return;

        const citizens = this.sim.citizenManager.citizens;
        const aliveCitizenIds = new Set();

        for (const citizen of citizens) {
            if (citizen.nationId !== this.nationId) continue;
            const isAlive = citizen.alive !== false && citizen.isAlive !== false;

            if (isAlive) {
                aliveCitizenIds.add(citizen.id);

                if (this._citizenSpriteMap.has(citizen.id)) {
                    // Update position
                    const sprite = this._citizenSpriteMap.get(citizen.id);
                    if (citizen.worldX !== undefined && citizen.worldY !== undefined) {
                        sprite.setPosition(citizen.worldX, citizen.worldY);
                    }
                    sprite.setData('entity', citizen);

                    // Update name/job tag positions
                    const nameTag = sprite.getData('nameTag');
                    if (nameTag) nameTag.setPosition(sprite.x, sprite.y - 20);
                    const jobTag = sprite.getData('jobTag');
                    if (jobTag) {
                        jobTag.setPosition(sprite.x, sprite.y - 13);
                        jobTag.setText(citizen.job);
                    }
                } else {
                    // New citizen appeared: create sprite
                    const sprite = this._createSingleCitizenSprite(citizen);
                    if (sprite) {
                        this.citizenSprites.add(sprite);
                        this._citizenSpriteMap.set(citizen.id, sprite);
                    }
                }
            }
        }

        // Remove sprites for dead/gone citizens
        for (const [citizenId, sprite] of this._citizenSpriteMap) {
            if (!aliveCitizenIds.has(citizenId)) {
                const nameTag = sprite.getData('nameTag');
                if (nameTag) nameTag.destroy();
                const jobTag = sprite.getData('jobTag');
                if (jobTag) jobTag.destroy();
                const healthBar = sprite.getData('healthBar');
                if (healthBar) healthBar.destroy();
                sprite.destroy();
                this._citizenSpriteMap.delete(citizenId);
            }
        }
    }

    _syncBuildingSprites() {
        if (!this.sim || !this.sim.buildingManager) return;

        const buildings = this.sim.buildingManager.buildings;
        const activeBuildingIds = new Set();

        for (const building of buildings) {
            if (building.nationId !== this.nationId) continue;
            if (building.destroyed) continue;

            activeBuildingIds.add(building.id);

            if (this._buildingSpriteMap.has(building.id)) {
                const sprite = this._buildingSpriteMap.get(building.id);
                sprite.setData('entity', building);

                // Update construction progress alpha
                if (!building.isConstructed) {
                    const progress = building.constructionTime > 0
                        ? building.constructionElapsed / building.constructionTime
                        : 0;
                    sprite.setAlpha(CONSTRUCTION_ALPHA_MIN + (1 - CONSTRUCTION_ALPHA_MIN) * progress);
                } else {
                    sprite.setAlpha(1);
                }
            } else {
                // New building: create sprite
                const sprite = this._createSingleBuildingSprite(building);
                if (sprite) {
                    this.buildingSprites.add(sprite);
                    this._buildingSpriteMap.set(building.id, sprite);
                }
            }
        }

        // Remove sprites for destroyed buildings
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

    _updateEntityDepths() {
        // Citizen depth based on Y position
        if (this.citizenSprites) {
            for (const sprite of this.citizenSprites.getChildren()) {
                sprite.setDepth(sprite.y + 10);
                const nameTag = sprite.getData('nameTag');
                if (nameTag) nameTag.setDepth(sprite.y + 11);
                const jobTag = sprite.getData('jobTag');
                if (jobTag) jobTag.setDepth(sprite.y + 11);
            }
        }

        // Building depth based on Y position
        if (this.buildingSprites) {
            for (const sprite of this.buildingSprites.getChildren()) {
                sprite.setDepth(sprite.y);
            }
        }
    }

    _updateCitizenAnimations() {
        if (!this.citizenSprites) return;

        // Job → animation key suffix mapping
        const JOB_ANIM_MAP = {
            farmer:     'hoe',
            miner:      'pickaxe',
            lumberjack: 'axe',
            hunter:     'bow',
            fisher:     'idle',      // fishing anim not universally loaded
            builder:    'axe',
            soldier:    'sword',
            trader:     'walk',
            scholar:    'idle',
        };

        for (const sprite of this.citizenSprites.getChildren()) {
            const entity = sprite.getData('entity');
            if (!entity || entity.alive === false || entity.isAlive === false) continue;

            // Sync sprite position
            if (entity.worldX !== undefined && entity.worldY !== undefined) {
                sprite.setPosition(entity.worldX, entity.worldY);
            }

            const charLabel = entity.charLabel || NATION_CHAR_MAP[entity.nationId] || 'josh';

            if (entity.moving && entity.path && entity.pathIndex < (entity.path ? entity.path.length : 0)) {
                // Walking animation
                const walkAnim = `${charLabel}_walk_down`;
                if (this.anims.exists(walkAnim) && sprite.anims.currentAnim?.key !== walkAnim) {
                    sprite.play(walkAnim);
                }
            } else {
                // When stationary, play job-specific tool animation or idle
                const job = entity.job || 'idle';
                const toolSuffix = JOB_ANIM_MAP[job];

                if (toolSuffix && toolSuffix !== 'idle' && toolSuffix !== 'walk') {
                    // Try tool animation (e.g. josh_hoe_down, josh_pickaxe_down)
                    const toolAnim = `${charLabel}_${toolSuffix}_down`;
                    if (this.anims.exists(toolAnim)) {
                        if (!sprite.anims.currentAnim || sprite.anims.currentAnim.key !== toolAnim) {
                            sprite.play(toolAnim);
                        }
                    } else {
                        // Fallback to idle
                        const idleAnim = `${charLabel}_idle_down`;
                        if (this.anims.exists(idleAnim) && (!sprite.anims.currentAnim || !sprite.anims.currentAnim.key.includes('idle'))) {
                            sprite.play(idleAnim);
                        }
                    }
                } else {
                    const idleAnim = `${charLabel}_idle_down`;
                    if (this.anims.exists(idleAnim)) {
                        if (!sprite.anims.currentAnim || !sprite.anims.currentAnim.key.includes('idle')) {
                            sprite.play(idleAnim);
                        }
                    }
                }
            }

            // Update job label
            const jobTag = sprite.getData('jobTag');
            if (jobTag && entity.job) {
                jobTag.setText(entity.job);
            }

            // Health bar for damaged citizens
            if (entity.hp < entity.maxHp && entity.hp > 0) {
                this._drawHealthBar(sprite, entity.hp, entity.maxHp);
            } else {
                const healthBar = sprite.getData('healthBar');
                if (healthBar) {
                    healthBar.clear();
                }
            }
        }
    }

    _drawHealthBar(sprite, hp, maxHp) {
        if (!sprite.getData('healthBar')) {
            const bar = this.add.graphics();
            sprite.setData('healthBar', bar);
        }

        const bar = sprite.getData('healthBar');
        bar.clear();

        const barWidth = 24;
        const barHeight = 3;
        const x = sprite.x - barWidth / 2;
        const y = sprite.y - 26;
        const ratio = Math.max(0, hp / maxHp);

        // Background
        bar.fillStyle(0x333333, 0.8);
        bar.fillRect(x, y, barWidth, barHeight);

        // Health fill
        const fillColor = ratio > 0.5 ? 0x44CC44 : ratio > 0.25 ? 0xCCCC44 : 0xCC4444;
        bar.fillStyle(fillColor, 0.9);
        bar.fillRect(x, y, barWidth * ratio, barHeight);

        bar.setDepth(sprite.depth + 1);
    }

    // ========================================================================
    // Scene Transition: Return to World
    // ========================================================================

    /**
     * Called by NationUIScene back button or ESC key.
     * Fades out, stops Nation scenes, wakes World scenes, resets camera zoom.
     */
    returnToWorld() {
        const cam = this.cameras.main;

        cam.fadeOut(FADE_DURATION, 0, 0, 0);

        cam.once('camerafadeoutcomplete', () => {
            // Stop nation detail scenes
            this.scene.stop('NationScene');
            this.scene.stop('NationUIScene');

            // Wake the world overview scenes
            this.scene.wake('WorldScene');
            this.scene.wake('UIScene');

            // Reset world camera zoom to default overview level
            const worldScene = this.scene.get('WorldScene');
            if (worldScene && worldScene.cameras) {
                worldScene.cameras.main.setZoom(1.5);
            }
        });
    }

    // ========================================================================
    // Public API
    // ========================================================================

    /**
     * Center the camera on a specific citizen within this settlement.
     * @param {string} citizenId
     */
    focusOnCitizen(citizenId) {
        const sprite = this._citizenSpriteMap.get(citizenId);
        if (!sprite) return;

        this.cameras.main.pan(sprite.x, sprite.y, 400, 'Power2');
    }

    /**
     * Center the camera on a specific building within this settlement.
     * @param {string} buildingId
     */
    focusOnBuilding(buildingId) {
        const sprite = this._buildingSpriteMap.get(buildingId);
        if (!sprite) return;

        this.cameras.main.pan(sprite.x, sprite.y, 400, 'Power2');
    }

    // ========================================================================
    // Cleanup
    // ========================================================================

    shutdown() {
        console.log(`[NationScene] Shutting down for ${this.nationId}...`);

        // Remove event listeners
        if (this._boundOnThought) {
            eventBus.off(EVENTS.CITIZEN_THOUGHT, this._boundOnThought);
            this._boundOnThought = null;
        }
        if (this._boundOnDamage) {
            eventBus.off(EVENTS.COMBAT_DAMAGE, this._boundOnDamage);
            this._boundOnDamage = null;
        }

        // Clear selection
        this._deselectEntity();

        // Destroy citizen label tags and health bars
        for (const [, sprite] of this._citizenSpriteMap) {
            const nameTag = sprite.getData('nameTag');
            if (nameTag) nameTag.destroy();
            const jobTag = sprite.getData('jobTag');
            if (jobTag) jobTag.destroy();
            const healthBar = sprite.getData('healthBar');
            if (healthBar) healthBar.destroy();
        }

        // Clear sprite maps
        this._citizenSpriteMap.clear();
        this._buildingSpriteMap.clear();
        this._resourceSpriteMap.clear();

        // Destroy center feature
        if (this.centerFeatureSprite) {
            this.centerFeatureSprite.destroy();
            this.centerFeatureSprite = null;
        }

        // Destroy stamp sprite
        if (this._stampSprite) {
            this._stampSprite.destroy();
            this._stampSprite = null;
        }

        // Reset state
        this.sim = null;
        this.sliceData = null;
        this.layout = null;
        this.nationId = null;
        this.nationDef = null;

        console.log('[NationScene] Shutdown complete.');
    }
}
