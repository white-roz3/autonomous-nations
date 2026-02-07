// ============================================================================
// DecorationPlacer.js - Dense, rich decoration scattering system
// ============================================================================
//
// Creates the dense, lush look from the reference images using:
//   Layer 0: Large decorations (trees) — sparse
//   Layer 1: Medium decorations (stumps, rocks) — moderate
//   Layer 2: Small flowers & grass tufts — very dense, using Graphics for
//            tiny colored dots (pink/white/yellow/blue flowers, green grass)
// ============================================================================

import { TILE_SIZE, BIOMES } from '../config.js';

// ============================================================================
// Decoration definitions per biome
// ============================================================================

// Layer 0: Trees — low density, large sprites
const LARGE_DECORATIONS = {
    [BIOMES.GRASS]: [
        { key: 'tree_birch', frame: 0, scale: 0.75, originY: 0.85, weight: 3 },
        { key: 'tree_maple', frame: 0, scale: 0.75, originY: 0.85, weight: 2 },
        { key: 'tree_pine', frame: 0, scale: 0.75, originY: 0.85, weight: 1 },
    ],
    [BIOMES.FOREST]: [
        { key: 'tree_pine', frame: 0, scale: 0.75, originY: 0.85, weight: 4 },
        { key: 'tree_birch', frame: 0, scale: 0.75, originY: 0.85, weight: 2 },
        { key: 'tree_mahogany', frame: 0, scale: 0.75, originY: 0.85, weight: 2 },
        { key: 'tree_maple', frame: 0, scale: 0.75, originY: 0.85, weight: 1 },
    ],
    [BIOMES.MOUNTAIN]: [
        { key: 'stones', frame: 0, scale: 1.8, originY: 0.5, weight: 3 },
    ],
    [BIOMES.SAND]: [],
};

// Layer 1: Medium items — stumps, rocks, actual asset sprites
const MEDIUM_DECORATIONS = {
    [BIOMES.GRASS]: [
        { key: 'stones', frame: 0, scale: 1.0, originY: 0.5, weight: 3 },   // rock
        { key: 'stones', frame: 1, scale: 1.0, originY: 0.5, weight: 2 },   // rock variant
        { key: 'stones', frame: 2, scale: 0.9, originY: 0.5, weight: 2 },   // small rock
    ],
    [BIOMES.FOREST]: [
        { key: 'stones', frame: 0, scale: 1.0, originY: 0.5, weight: 2 },
        { key: 'stones', frame: 1, scale: 1.0, originY: 0.5, weight: 2 },
        { key: 'props_deep_forest_stones', frame: 0, scale: 1.0, originY: 0.5, weight: 3 },
    ],
    [BIOMES.MOUNTAIN]: [
        { key: 'stones', frame: 0, scale: 1.2, originY: 0.5, weight: 3 },
        { key: 'stones', frame: 1, scale: 1.2, originY: 0.5, weight: 2 },
    ],
    [BIOMES.SAND]: [
        { key: 'stones', frame: 0, scale: 0.8, originY: 0.5, weight: 3, tint: 0xddcc99 },
    ],
};

// Layer 2: Small ground cover — rendered as tiny Graphics shapes
// Colors per biome for scattered flowers and grass
const FLOWER_COLORS = {
    [BIOMES.GRASS]: [
        0xff88aa, // pink
        0xffffff, // white
        0xffee44, // yellow
        0x88aaff, // blue
        0xff6699, // deep pink
        0xaaddff, // light blue
    ],
    [BIOMES.FOREST]: [
        0xffffff, // white
        0xcc88ff, // purple
        0xffcc44, // golden
    ],
    [BIOMES.MOUNTAIN]: [
        0xcccccc, // gray pebble
        0xaaaaaa, // dark gray
    ],
    [BIOMES.SAND]: [
        0xeeddaa, // sand pebble
        0xddccaa, // light sand
    ],
};

const GRASS_COLORS = {
    [BIOMES.GRASS]: [0x66bb44, 0x77cc55, 0x88aa55, 0x55aa44],
    [BIOMES.FOREST]: [0x446633, 0x557744, 0x335522, 0x556633],
    [BIOMES.MOUNTAIN]: [0x888877, 0x777766],
    [BIOMES.SAND]: [],
};

// Density configs per layer
const LAYER_CONFIG = {
    large:  { density: 0.12, minSpacing: 3, forestDensity: 0.45, forestSpacing: 2, edgeDensity: 0.50, edgeSpacing: 2 },
    medium: { density: 0.08, minSpacing: 2 },
    flowers: { density: 0.55 },
    grass:  { density: 0.45 },
};

// How many tiles from the edge count as "edge" for dense tree border
const EDGE_BORDER = 6;

export class DecorationPlacer {
    /**
     * Scatter decorations across a terrain grid using layered approach.
     */
    static scatter(scene, biomeGrid, bounds, occupiedTiles, options = {}) {
        const seed = options.seed || 42;
        const group = options.group || null;
        const sprites = [];

        let rngState = seed % 2147483647;
        if (rngState <= 0) rngState += 2147483646;
        const nextRng = () => {
            rngState = (rngState * 16807) % 2147483647;
            return (rngState - 1) / 2147483646;
        };

        const rows = biomeGrid.length;
        const cols = rows > 0 ? biomeGrid[0].length : 0;

        // Track placed decorations for spacing
        const placedLarge = new Set();
        const placedMedium = new Set();

        // === LAYER 0: Large decorations (trees) ===
        this._scatterSpriteLayer(
            scene, biomeGrid, bounds, occupiedTiles,
            LARGE_DECORATIONS, LAYER_CONFIG.large, placedLarge,
            rows, cols, nextRng, sprites, group, -5
        );

        // === LAYER 1: Medium decorations (rocks, stumps) ===
        this._scatterSpriteLayer(
            scene, biomeGrid, bounds, occupiedTiles,
            MEDIUM_DECORATIONS, LAYER_CONFIG.medium, placedMedium,
            rows, cols, nextRng, sprites, group, -8
        );

        // === LAYER 2: Small flowers (tiny colored dots via Graphics) ===
        this._scatterFlowers(
            scene, biomeGrid, bounds, occupiedTiles,
            rows, cols, nextRng, sprites, group
        );

        // === LAYER 3: Grass tufts (tiny green marks via Graphics) ===
        this._scatterGrassTufts(
            scene, biomeGrid, bounds, occupiedTiles,
            rows, cols, nextRng, sprites, group
        );

        return sprites;
    }

    /**
     * Scatter sprite-based decorations (trees, rocks).
     */
    static _scatterSpriteLayer(scene, biomeGrid, bounds, occupiedTiles, decorPool, layerConfig, spacingSet, rows, cols, nextRng, sprites, group, depthOffset) {
        const { density, minSpacing } = layerConfig;

        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                const biome = biomeGrid[gy][gx];
                if (biome === BIOMES.WATER || biome === BIOMES.DEEP_WATER) continue;

                // Biome-aware density: forest tiles and edge tiles get denser trees
                const isEdge = gx < EDGE_BORDER || gx >= cols - EDGE_BORDER ||
                               gy < EDGE_BORDER || gy >= rows - EDGE_BORDER;
                const isForest = biome === BIOMES.FOREST;

                let tileDensity = density;
                let tileSpacing = minSpacing;
                if (isEdge && layerConfig.edgeDensity) {
                    tileDensity = layerConfig.edgeDensity;
                    tileSpacing = layerConfig.edgeSpacing || minSpacing;
                } else if (isForest && layerConfig.forestDensity) {
                    tileDensity = layerConfig.forestDensity;
                    tileSpacing = layerConfig.forestSpacing || minSpacing;
                }

                if (nextRng() > tileDensity) continue;

                const worldTX = bounds.offsetX + gx;
                const worldTY = bounds.offsetY + gy;
                const tileKey = `${worldTX},${worldTY}`;

                if (occupiedTiles && occupiedTiles.has(tileKey)) continue;

                // Check minimum spacing
                if (spacingSet && tileSpacing > 0) {
                    let tooClose = false;
                    for (let dy = -tileSpacing; dy <= tileSpacing && !tooClose; dy++) {
                        for (let dx = -tileSpacing; dx <= tileSpacing && !tooClose; dx++) {
                            if (dx === 0 && dy === 0) continue;
                            if (spacingSet.has(`${worldTX + dx},${worldTY + dy}`)) tooClose = true;
                        }
                    }
                    if (tooClose) continue;
                }

                const pool = decorPool[biome] || decorPool[BIOMES.GRASS] || [];
                if (pool.length === 0) continue;

                // Weighted random selection
                const totalWeight = pool.reduce((s, d) => s + d.weight, 0);
                let roll = nextRng() * totalWeight;
                let selected = pool[0];
                for (const dec of pool) {
                    roll -= dec.weight;
                    if (roll <= 0) { selected = dec; break; }
                }

                if (!scene.textures.exists(selected.key)) continue;

                const tex = scene.textures.get(selected.key);
                const frameCount = tex.frameTotal - 1;
                const frame = selected.frame < frameCount ? selected.frame : 0;

                const jitterX = (nextRng() - 0.5) * 10;
                const jitterY = (nextRng() - 0.5) * 10;
                const worldX = worldTX * TILE_SIZE + TILE_SIZE / 2 + jitterX;
                const worldY = worldTY * TILE_SIZE + TILE_SIZE / 2 + jitterY;

                const spr = scene.add.sprite(worldX, worldY, selected.key, frame);
                spr.setOrigin(0.5, selected.originY || 0.5);
                spr.setDepth(worldY + depthOffset);
                spr.setScale(selected.scale || 1.0);

                if (selected.tint) spr.setTint(selected.tint);
                if (nextRng() > 0.5) spr.setFlipX(true);

                if (spacingSet) spacingSet.add(tileKey);
                if (group) group.add(spr);
                sprites.push(spr);
            }
        }
    }

    /**
     * Scatter tiny flower dots using a single Graphics object batched draw.
     * Each flower is a tiny 2-3px colored circle — just like in the references.
     */
    static _scatterFlowers(scene, biomeGrid, bounds, occupiedTiles, rows, cols, nextRng, sprites, group) {
        const graphics = scene.add.graphics();
        graphics.setDepth(-20);

        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                if (nextRng() > LAYER_CONFIG.flowers.density) continue;

                const worldTX = bounds.offsetX + gx;
                const worldTY = bounds.offsetY + gy;
                const tileKey = `${worldTX},${worldTY}`;

                if (occupiedTiles && occupiedTiles.has(tileKey)) continue;

                const biome = biomeGrid[gy][gx];
                if (biome === BIOMES.WATER || biome === BIOMES.DEEP_WATER) continue;

                const colors = FLOWER_COLORS[biome] || FLOWER_COLORS[BIOMES.GRASS];
                if (!colors || colors.length === 0) continue;

                const color = colors[Math.floor(nextRng() * colors.length)];

                // Position with jitter within tile
                const worldX = worldTX * TILE_SIZE + nextRng() * TILE_SIZE;
                const worldY = worldTY * TILE_SIZE + nextRng() * TILE_SIZE;

                // Draw a tiny flower: 2px circle with a 1px center dot
                const size = 1 + Math.floor(nextRng() * 2); // 1-2px radius
                graphics.fillStyle(color, 0.85);
                graphics.fillCircle(worldX, worldY, size);

                // Occasional second dot nearby for a "petal cluster" look
                if (nextRng() > 0.6) {
                    const ox = (nextRng() - 0.5) * 4;
                    const oy = (nextRng() - 0.5) * 4;
                    graphics.fillCircle(worldX + ox, worldY + oy, 1);
                }
            }
        }

        if (group) group.add(graphics);
        sprites.push(graphics);
    }

    /**
     * Scatter grass tufts — tiny green V/line marks on the ground.
     */
    static _scatterGrassTufts(scene, biomeGrid, bounds, occupiedTiles, rows, cols, nextRng, sprites, group) {
        const graphics = scene.add.graphics();
        graphics.setDepth(-21); // below flowers

        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                if (nextRng() > LAYER_CONFIG.grass.density) continue;

                const worldTX = bounds.offsetX + gx;
                const worldTY = bounds.offsetY + gy;
                const tileKey = `${worldTX},${worldTY}`;

                if (occupiedTiles && occupiedTiles.has(tileKey)) continue;

                const biome = biomeGrid[gy][gx];
                if (biome === BIOMES.WATER || biome === BIOMES.DEEP_WATER || biome === BIOMES.SAND) continue;

                const colors = GRASS_COLORS[biome] || GRASS_COLORS[BIOMES.GRASS];
                if (!colors || colors.length === 0) continue;

                const color = colors[Math.floor(nextRng() * colors.length)];

                const worldX = worldTX * TILE_SIZE + nextRng() * TILE_SIZE;
                const worldY = worldTY * TILE_SIZE + nextRng() * TILE_SIZE;

                // Draw a tiny grass mark: small V shape or vertical line
                graphics.lineStyle(1, color, 0.6);
                const h = 2 + Math.floor(nextRng() * 3);
                if (nextRng() > 0.5) {
                    // V shape
                    graphics.beginPath();
                    graphics.moveTo(worldX - 1, worldY);
                    graphics.lineTo(worldX, worldY + h);
                    graphics.lineTo(worldX + 1, worldY);
                    graphics.strokePath();
                } else {
                    // Simple line
                    graphics.beginPath();
                    graphics.moveTo(worldX, worldY);
                    graphics.lineTo(worldX, worldY + h);
                    graphics.strokePath();
                }
            }
        }

        if (group) group.add(graphics);
        sprites.push(graphics);
    }
}
