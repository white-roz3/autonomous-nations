// ============================================================================
// AutotileRenderer.js - Terrain painting with proper tileset tile selection
// Uses dedicated seasonal tilesets for each biome type
// ============================================================================
//
// Strategy: Clean solid fills for all biomes. Each biome gets its own
// tileset-sourced solid fill tile. No broken edge transition attempts.
//
// Verified solid fill tile positions (via pixel analysis):
//   Grass:  col 9, row 2  (block 2,0 local 1,2) — ALL pixels are solid grass
//   Grass Alt: col 21, row 2 (block 5,0 local 1,2) — lighter green variant
//   Water:  col 9, row 6  (block 2,1 local 1,2) — ALL pixels are solid water
//   Forest: col 9, row 2  in tiles_deep_forest — solid forest ground
//   Cliff:  col 1, row 2  in cliff tileset — multi-color cliff face
//
// For biomes like cliff where tiles are inherently multi-colored (3D cliff
// face perspective), we use tinted grass tiles instead for a clean look.
// ============================================================================

import { TILE_SIZE, BIOMES, BIOME_TILESETS } from '../config.js';

export class AutotileRenderer {
    /**
     * Paint terrain onto a RenderTexture.
     *
     * @param {Phaser.Scene} scene - The Phaser scene for texture access
     * @param {Phaser.GameObjects.RenderTexture} rt - Target render texture
     * @param {number[][]} biomeGrid - 2D array of BIOMES enum values
     * @param {{ offsetX: number, offsetY: number }} bounds - Grid offset in world tiles
     * @param {string} tilesetKey - Primary grass tileset key (e.g. 'tiles_spring')
     * @param {object} options - { seed, rtLocal }
     */
    static paintTerrain(scene, rt, biomeGrid, bounds, tilesetKey, options = {}) {
        const rows = biomeGrid.length;
        const cols = rows > 0 ? biomeGrid[0].length : 0;
        if (rows === 0 || cols === 0) return;

        const seed = options.seed || 12345;
        let rngState = seed % 2147483647;
        if (rngState <= 0) rngState += 2147483646;
        const nextRng = () => {
            rngState = (rngState * 16807) % 2147483647;
            return (rngState - 1) / 2147483646;
        };
        const rngInt = (min, max) => min + Math.floor(nextRng() * (max - min + 1));

        // RT draw offset: rtLocal means the RT is already positioned at the
        // world offset, so we draw starting at (0,0) within the RT.
        const drawOX = options.rtLocal ? 0 : bounds.offsetX * TILE_SIZE;
        const drawOY = options.rtLocal ? 0 : bounds.offsetY * TILE_SIZE;

        // Look up matching biome tilesets for this season
        const biomeSets = BIOME_TILESETS[tilesetKey] || BIOME_TILESETS['tiles_spring'];
        const waterTsKey = biomeSets.water;
        const forestTsKey = biomeSets.forest;

        // ---- Solid fill tile positions (confirmed via pixel analysis) ----
        const GRASS_FILL = { col: 9, row: 2 };
        const GRASS_FILL_ALT = { col: 21, row: 2 };
        const WATER_FILL = { col: 9, row: 6 };
        const FOREST_FILL = { col: 9, row: 2 };

        // Stamp sprite for tinted drawing (shared across all passes)
        let stampSprite = null;

        // Create or retrieve a frame from a tileset texture
        const ensureFrame = (tsetKey, col, row) => {
            const texture = scene.textures.get(tsetKey);
            if (!texture) return false;
            const source = texture.source[0];
            const srcX = col * TILE_SIZE;
            const srcY = row * TILE_SIZE;
            if (srcX + TILE_SIZE > source.width || srcY + TILE_SIZE > source.height) return false;
            const frameKey = `at_${col}_${row}`;
            if (!texture.has(frameKey)) {
                texture.add(frameKey, 0, srcX, srcY, TILE_SIZE, TILE_SIZE);
            }
            return true;
        };

        // Draw a single tile from a tileset onto the RT
        const drawTile = (tsetKey, col, row, wx, wy, tint) => {
            if (!ensureFrame(tsetKey, col, row)) return;
            const frameKey = `at_${col}_${row}`;
            if (tint !== undefined) {
                if (!stampSprite) {
                    stampSprite = scene.add.sprite(0, 0, tsetKey, frameKey);
                    stampSprite.setOrigin(0, 0);
                    stampSprite.setVisible(false);
                }
                stampSprite.setTexture(tsetKey, frameKey);
                stampSprite.setTint(tint);
                stampSprite.setPosition(wx, wy);
                rt.draw(stampSprite);
            } else {
                rt.drawFrame(tsetKey, frameKey, wx, wy);
            }
        };

        const getBiome = (gx, gy) => {
            if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) return BIOMES.GRASS;
            return biomeGrid[gy][gx];
        };

        // ====================================================================
        // PASS 1: Solid grass base for EVERY tile
        // ====================================================================
        // This ensures no gaps. All other biomes paint over the top.
        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                const wx = drawOX + gx * TILE_SIZE;
                const wy = drawOY + gy * TILE_SIZE;
                // Use consistent grass fill for clean, uniform look
                drawTile(tilesetKey, GRASS_FILL.col, GRASS_FILL.row, wx, wy);
            }
        }

        // ====================================================================
        // PASS 2: Forest — same grass tile, no overlay.
        // Forest areas are visually distinguished by denser tree decorations
        // and darker flower/grass tufts (handled by DecorationPlacer).
        // Using tinted or alternate tiles always creates jarring patches.
        // ====================================================================
        // (No-op: forest uses the same grass fill from Pass 1)

        // ====================================================================
        // PASS 3: Water overlay using water tileset solid fill
        // ====================================================================
        const hasWater = scene.textures.exists(waterTsKey);
        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                const biome = getBiome(gx, gy);
                if (biome !== BIOMES.WATER && biome !== BIOMES.DEEP_WATER) continue;
                const wx = drawOX + gx * TILE_SIZE;
                const wy = drawOY + gy * TILE_SIZE;

                if (hasWater) {
                    drawTile(waterTsKey, WATER_FILL.col, WATER_FILL.row, wx, wy);
                    // Darken deep water slightly
                    if (biome === BIOMES.DEEP_WATER) {
                        drawTile(waterTsKey, WATER_FILL.col, WATER_FILL.row, wx, wy, 0x8899bb);
                    }
                } else {
                    const tint = biome === BIOMES.DEEP_WATER ? 0x224488 : 0x4488cc;
                    drawTile(tilesetKey, GRASS_FILL.col, GRASS_FILL.row, wx, wy, tint);
                }
            }
        }

        // ====================================================================
        // PASS 4: Cliff/Mountain using tinted grass (cliff tiles are 3D
        // perspective and don't tile cleanly as flat fills)
        // ====================================================================
        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                const biome = getBiome(gx, gy);
                if (biome !== BIOMES.MOUNTAIN && biome !== BIOMES.CLIFF) continue;
                const wx = drawOX + gx * TILE_SIZE;
                const wy = drawOY + gy * TILE_SIZE;
                const tint = biome === BIOMES.CLIFF ? 0x998877 : 0xAABB99;
                drawTile(tilesetKey, GRASS_FILL.col, GRASS_FILL.row, wx, wy, tint);
            }
        }

        // ====================================================================
        // PASS 5: Sand using tinted grass
        // ====================================================================
        for (let gy = 0; gy < rows; gy++) {
            for (let gx = 0; gx < cols; gx++) {
                if (getBiome(gx, gy) !== BIOMES.SAND) continue;
                const wx = drawOX + gx * TILE_SIZE;
                const wy = drawOY + gy * TILE_SIZE;
                drawTile(tilesetKey, GRASS_FILL.col, GRASS_FILL.row, wx, wy, 0xddcc88);
            }
        }

        if (stampSprite) stampSprite.destroy();
    }
}
