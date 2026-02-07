// ============================================================================
// SettlementLayout.js - Organic village layout algorithm
// ============================================================================
//
// Generates a rich, lived-in settlement layout with:
// - Central plaza with well/bonfire
// - Branching road network (main roads + side paths)
// - Zoned building placement (inner civic, mid farms, outer resources)
// - Fenced farm areas with tilled crop rows
// - Dedicated market/workshop areas
// - Animal pens near farms
// ============================================================================

import { TILE_SIZE, BIOMES } from '../config.js';

// Building footprint sizes in tiles (width x height)
const FOOTPRINTS = {
    house:    { w: 3, h: 3 },
    big_house:{ w: 4, h: 4 },
    farm:     { w: 3, h: 3 },
    big_farm: { w: 4, h: 3 },
    silo:     { w: 2, h: 3 },
    mine:     { w: 3, h: 3 },
    barracks: { w: 3, h: 3 },
    market:   { w: 3, h: 3 },
    library:  { w: 3, h: 3 },
    dock:     { w: 3, h: 2 },
    wall:     { w: 1, h: 1 },
    stable:   { w: 3, h: 3 },
    barn:     { w: 4, h: 3 },
};

// Zone assignments: how far from center each building type prefers
const ZONE_CONFIG = {
    house:    { minRadius: 3, maxRadius: 12, ring: 'inner' },
    big_house:{ minRadius: 4, maxRadius: 12, ring: 'inner' },
    market:   { minRadius: 3, maxRadius: 8,  ring: 'inner' },
    library:  { minRadius: 3, maxRadius: 8,  ring: 'inner' },
    barracks: { minRadius: 6, maxRadius: 14, ring: 'mid' },
    stable:   { minRadius: 6, maxRadius: 14, ring: 'mid' },
    farm:     { minRadius: 8, maxRadius: 18, ring: 'outer' },
    big_farm: { minRadius: 8, maxRadius: 18, ring: 'outer' },
    silo:     { minRadius: 7, maxRadius: 16, ring: 'outer' },
    barn:     { minRadius: 8, maxRadius: 16, ring: 'outer' },
    mine:     { minRadius: 12, maxRadius: 22, ring: 'outer' },
    dock:     { minRadius: 10, maxRadius: 20, ring: 'outer' },
    wall:     { minRadius: 16, maxRadius: 23, ring: 'outer' },
};

// Plaza size (radius in tiles from center)
const PLAZA_RADIUS = 3;

// Path width config
const MAIN_ROAD_LENGTH_MIN = 8;
const MAIN_ROAD_LENGTH_MAX = 16;
const SIDE_PATH_LENGTH_MIN = 3;
const SIDE_PATH_LENGTH_MAX = 7;

// Farm plot dimensions
const FARM_PLOT_W = 5;
const FARM_PLOT_H = 4;

export class SettlementLayout {
    /**
     * Generate a settlement layout for a nation.
     */
    static generate(params) {
        const { center, buildings, biomeGrid, bounds, gridSize } = params;

        // Local coordinate of center within the grid
        const localCX = center.x - bounds.offsetX;
        const localCY = center.y - bounds.offsetY;

        const occupied = new Set();
        const pathTiles = new Set();
        const fenceSegments = [];
        const buildingPositions = new Map();
        const cropPlots = [];       // { x, y, w, h } in world tile coords
        const animalPens = [];      // { x, y, w, h } in world tile coords
        const propPositions = [];   // { x, y, type } for placed props (well, bonfire, etc.)

        // Deterministic RNG
        let rngState = (center.x * 73856093 ^ center.y * 19349663) % 2147483647;
        if (rngState <= 0) rngState += 2147483646;
        const nextRng = () => {
            rngState = (rngState * 16807) % 2147483647;
            return (rngState - 1) / 2147483646;
        };
        const rngInt = (min, max) => min + Math.floor(nextRng() * (max - min + 1));

        // Helper: mark tiles as occupied
        const occupy = (x, y, w, h) => {
            for (let dy = 0; dy < h; dy++) {
                for (let dx = 0; dx < w; dx++) {
                    occupied.add(`${x + dx},${y + dy}`);
                }
            }
        };

        // Helper: check if area is free (local coords)
        const isFree = (x, y, w, h) => {
            for (let dy = 0; dy < h; dy++) {
                for (let dx = 0; dx < w; dx++) {
                    if (occupied.has(`${x + dx},${y + dy}`)) return false;
                    if (x + dx < 0 || x + dx >= gridSize) return false;
                    if (y + dy < 0 || y + dy >= gridSize) return false;
                    const biome = biomeGrid[y + dy] ? biomeGrid[y + dy][x + dx] : BIOMES.GRASS;
                    if (biome === BIOMES.WATER || biome === BIOMES.DEEP_WATER) return false;
                }
            }
            return true;
        };

        // Helper: check if a local tile is land (not water/deep water)
        const isLand = (lx, ly) => {
            if (lx < 0 || lx >= gridSize || ly < 0 || ly >= gridSize) return false;
            const biome = biomeGrid[ly] ? biomeGrid[ly][lx] : BIOMES.GRASS;
            return biome !== BIOMES.WATER && biome !== BIOMES.DEEP_WATER;
        };

        // ================================================================
        // 1. Central plaza (circular area)
        // ================================================================
        const centerFeature = {
            x: center.x,
            y: center.y,
            type: nextRng() > 0.5 ? 'well' : 'bonfire'
        };

        // Mark plaza area as occupied and add path tiles
        for (let dy = -PLAZA_RADIUS; dy <= PLAZA_RADIUS; dy++) {
            for (let dx = -PLAZA_RADIUS; dx <= PLAZA_RADIUS; dx++) {
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist <= PLAZA_RADIUS + 0.5) {
                    const lx = localCX + dx;
                    const ly = localCY + dy;
                    if (lx >= 0 && lx < gridSize && ly >= 0 && ly < gridSize) {
                        occupied.add(`${lx},${ly}`);
                        pathTiles.add(`${bounds.offsetX + lx},${bounds.offsetY + ly}`);
                    }
                }
            }
        }

        // Add decorative props around the plaza
        const plazaProps = ['bench', 'lamppost', 'flower_pot', 'sign'];
        for (let i = 0; i < 4; i++) {
            const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
            const px = center.x + Math.round(Math.cos(angle) * (PLAZA_RADIUS + 1));
            const py = center.y + Math.round(Math.sin(angle) * (PLAZA_RADIUS + 1));
            propPositions.push({ x: px, y: py, type: plazaProps[i % plazaProps.length] });
        }

        // ================================================================
        // 2. Road network: 4 main roads + branching side paths
        // ================================================================
        const directions = [
            { dx: 0, dy: -1, name: 'north' },
            { dx: 1, dy: 0,  name: 'east' },
            { dx: 0, dy: 1,  name: 'south' },
            { dx: -1, dy: 0, name: 'west' },
        ];

        const roadEndpoints = []; // Store endpoints for side path generation

        for (const dir of directions) {
            const length = rngInt(MAIN_ROAD_LENGTH_MIN, MAIN_ROAD_LENGTH_MAX);
            for (let i = PLAZA_RADIUS + 1; i <= PLAZA_RADIUS + length; i++) {
                const rx = localCX + dir.dx * i;
                const ry = localCY + dir.dy * i;
                if (rx >= 0 && rx < gridSize && ry >= 0 && ry < gridSize && isLand(rx, ry)) {
                    const worldKey = `${bounds.offsetX + rx},${bounds.offsetY + ry}`;
                    pathTiles.add(worldKey);

                    // Main roads are 3 tiles wide — add tiles on both sides
                    for (let w = -1; w <= 1; w++) {
                        const adjX = rx + (dir.dx === 0 ? w : 0);
                        const adjY = ry + (dir.dy === 0 ? w : 0);
                        if (adjX >= 0 && adjX < gridSize && adjY >= 0 && adjY < gridSize && isLand(adjX, adjY)) {
                            pathTiles.add(`${bounds.offsetX + adjX},${bounds.offsetY + adjY}`);
                        }
                    }

                    // Generate side paths every 4-6 tiles
                    if (i > PLAZA_RADIUS + 3 && (i - PLAZA_RADIUS) % rngInt(3, 5) === 0) {
                        // Perpendicular direction
                        const perpDirs = dir.dx === 0
                            ? [{ dx: 1, dy: 0 }, { dx: -1, dy: 0 }]
                            : [{ dx: 0, dy: 1 }, { dx: 0, dy: -1 }];

                        const sideDir = perpDirs[rngInt(0, 1)];
                        const sideLen = rngInt(SIDE_PATH_LENGTH_MIN, SIDE_PATH_LENGTH_MAX);

                        for (let s = 1; s <= sideLen; s++) {
                            const sx = rx + sideDir.dx * s;
                            const sy = ry + sideDir.dy * s;
                            if (sx >= 0 && sx < gridSize && sy >= 0 && sy < gridSize && isLand(sx, sy)) {
                                pathTiles.add(`${bounds.offsetX + sx},${bounds.offsetY + sy}`);
                                // Side paths are 2 tiles wide
                                const sadjX = sx + (sideDir.dx === 0 ? 1 : 0);
                                const sadjY = sy + (sideDir.dy === 0 ? 1 : 0);
                                if (sadjX >= 0 && sadjX < gridSize && sadjY >= 0 && sadjY < gridSize && isLand(sadjX, sadjY)) {
                                    pathTiles.add(`${bounds.offsetX + sadjX},${bounds.offsetY + sadjY}`);
                                }
                            }
                        }

                        roadEndpoints.push({
                            x: rx + sideDir.dx * sideLen,
                            y: ry + sideDir.dy * sideLen,
                        });
                    }
                }
            }
            roadEndpoints.push({
                x: localCX + dir.dx * (PLAZA_RADIUS + length),
                y: localCY + dir.dy * (PLAZA_RADIUS + length),
            });
        }

        // ================================================================
        // 3. Place buildings in zoned rings
        // ================================================================
        const sortedBuildings = [...buildings].sort((a, b) => {
            const priority = {
                house: 0, big_house: 0,
                market: 1, library: 1,
                barracks: 2, stable: 2,
                farm: 3, big_farm: 3, silo: 3, barn: 3,
                mine: 4, dock: 4, wall: 5,
            };
            return (priority[a.buildingType] || 5) - (priority[b.buildingType] || 5);
        });

        for (const building of sortedBuildings) {
            const type = building.buildingType || 'house';
            const fp = FOOTPRINTS[type] || { w: 3, h: 3 };
            const zone = ZONE_CONFIG[type] || { minRadius: 4, maxRadius: 14 };

            let placed = false;

            // Try multiple angles at each radius for more organic placement
            for (let r = zone.minRadius; r <= zone.maxRadius && !placed; r++) {
                const angleCount = Math.max(12, r * 2);
                const startAngle = nextRng() * Math.PI * 2;

                for (let a = 0; a < angleCount && !placed; a++) {
                    const angle = startAngle + (a / angleCount) * Math.PI * 2;
                    const tx = Math.floor(localCX + Math.cos(angle) * r - fp.w / 2);
                    const ty = Math.floor(localCY + Math.sin(angle) * r - fp.h / 2);

                    // Check the footprint + 1 tile buffer around it
                    if (isFree(tx - 1, ty - 1, fp.w + 2, fp.h + 2)) {
                        const worldTX = bounds.offsetX + tx;
                        const worldTY = bounds.offsetY + ty;
                        buildingPositions.set(building.id, { tileX: worldTX, tileY: worldTY });
                        occupy(tx, ty, fp.w, fp.h);
                        placed = true;

                        // Connect building entrance to nearest path via L-shaped connector
                        const entranceX = bounds.offsetX + tx + Math.floor(fp.w / 2);
                        const entranceY = bounds.offsetY + ty + fp.h;
                        this._connectToPath(entranceX, entranceY, center, pathTiles, bounds, gridSize, biomeGrid);

                        // Generate farm zones with crops near farm buildings
                        if (type === 'farm' || type === 'big_farm') {
                            this._generateFarmZone(
                                tx, ty, fp, bounds, gridSize, biomeGrid,
                                occupied, fenceSegments, cropPlots, propPositions, nextRng
                            );
                        }

                        // Generate animal pens near barns/stables
                        if (type === 'barn' || type === 'stable') {
                            this._generateAnimalPen(
                                tx, ty, fp, bounds, gridSize, biomeGrid,
                                occupied, fenceSegments, animalPens, nextRng
                            );
                        }
                    }
                }
            }

            // Fallback: any free spot
            if (!placed) {
                for (let r = 2; r < gridSize / 2; r++) {
                    for (let a = 0; a < 16 && !placed; a++) {
                        const angle = (a / 16) * Math.PI * 2;
                        const tx = Math.floor(localCX + Math.cos(angle) * r);
                        const ty = Math.floor(localCY + Math.sin(angle) * r);
                        if (isFree(tx, ty, fp.w, fp.h)) {
                            buildingPositions.set(building.id, {
                                tileX: bounds.offsetX + tx,
                                tileY: bounds.offsetY + ty,
                            });
                            occupy(tx, ty, fp.w, fp.h);
                            placed = true;

                            const entranceX = bounds.offsetX + tx + Math.floor(fp.w / 2);
                            const entranceY = bounds.offsetY + ty + fp.h;
                            this._connectToPath(entranceX, entranceY, center, pathTiles, bounds, gridSize, biomeGrid);
                        }
                    }
                }
            }
        }

        // ================================================================
        // 4. Generate extra crop plots along outer areas (even without farms)
        // ================================================================
        const targetCropPlots = Math.max(3, 5 - cropPlots.length);
        for (let attempt = 0; attempt < targetCropPlots * 10; attempt++) {
            if (cropPlots.length >= 5) break;

            // Try random positions in outer ring
            const angle = nextRng() * Math.PI * 2;
            const radius = rngInt(10, 20);
            const px = Math.floor(localCX + Math.cos(angle) * radius);
            const py = Math.floor(localCY + Math.sin(angle) * radius);

            if (px < 1 || px + FARM_PLOT_W >= gridSize - 1) continue;
            if (py < 1 || py + FARM_PLOT_H >= gridSize - 1) continue;

            // Check area is free and on land
            let canPlace = true;
            for (let dy = -1; dy <= FARM_PLOT_H && canPlace; dy++) {
                for (let dx = -1; dx <= FARM_PLOT_W && canPlace; dx++) {
                    const lx = px + dx;
                    const ly = py + dy;
                    if (lx < 0 || lx >= gridSize || ly < 0 || ly >= gridSize) { canPlace = false; continue; }
                    if (occupied.has(`${lx},${ly}`)) { canPlace = false; continue; }
                    const biome = biomeGrid[ly] ? biomeGrid[ly][lx] : BIOMES.GRASS;
                    if (biome === BIOMES.WATER || biome === BIOMES.DEEP_WATER) canPlace = false;
                }
            }
            if (!canPlace) continue;

            const worldPlotX = bounds.offsetX + px;
            const worldPlotY = bounds.offsetY + py;

            // Mark as occupied
            for (let dy = 0; dy < FARM_PLOT_H; dy++) {
                for (let dx = 0; dx < FARM_PLOT_W; dx++) {
                    occupied.add(`${px + dx},${py + dy}`);
                }
            }

            cropPlots.push({ x: worldPlotX, y: worldPlotY, w: FARM_PLOT_W, h: FARM_PLOT_H });

            // Fence around the extra crop plot
            const fenceX = worldPlotX - 1;
            const fenceY = worldPlotY - 1;
            const fenceW = FARM_PLOT_W + 2;
            const fenceH = FARM_PLOT_H + 2;
            const gatePos = Math.floor(fenceW / 2);
            for (let fx = 0; fx < fenceW; fx++) {
                if (fx === gatePos) continue;
                fenceSegments.push({ x: fenceX + fx, y: fenceY, type: 'horizontal' });
            }
            for (let fx = 0; fx < fenceW; fx++) {
                fenceSegments.push({ x: fenceX + fx, y: fenceY + fenceH - 1, type: 'horizontal' });
            }
            for (let fy = 1; fy < fenceH - 1; fy++) {
                fenceSegments.push({ x: fenceX, y: fenceY + fy, type: 'vertical' });
                fenceSegments.push({ x: fenceX + fenceW - 1, y: fenceY + fy, type: 'vertical' });
            }

            // Connect to nearest path
            const entranceX = worldPlotX + Math.floor(FARM_PLOT_W / 2);
            const entranceY = worldPlotY - 1;
            this._connectToPath(entranceX, entranceY, center, pathTiles, bounds, gridSize, biomeGrid);

            // Scarecrow in some plots
            if (nextRng() > 0.4) {
                propPositions.push({
                    x: worldPlotX + Math.floor(FARM_PLOT_W / 2),
                    y: worldPlotY + Math.floor(FARM_PLOT_H / 2),
                    type: 'scarecrow',
                });
            }
        }

        // ================================================================
        // 4b. Generate extra animal pens (even without barns)
        // ================================================================
        const targetPens = Math.max(2, 3 - animalPens.length);
        for (let attempt = 0; attempt < targetPens * 10; attempt++) {
            if (animalPens.length >= 3) break;

            const angle = nextRng() * Math.PI * 2;
            const radius = rngInt(8, 16);
            const px = Math.floor(localCX + Math.cos(angle) * radius);
            const py = Math.floor(localCY + Math.sin(angle) * radius);
            const penW = 4;
            const penH = 3;

            if (px < 1 || px + penW >= gridSize - 1) continue;
            if (py < 1 || py + penH >= gridSize - 1) continue;

            let canPlace = true;
            for (let dy = -1; dy <= penH && canPlace; dy++) {
                for (let dx = -1; dx <= penW && canPlace; dx++) {
                    const lx = px + dx;
                    const ly = py + dy;
                    if (lx < 0 || lx >= gridSize || ly < 0 || ly >= gridSize) { canPlace = false; continue; }
                    if (occupied.has(`${lx},${ly}`)) { canPlace = false; continue; }
                    const biome = biomeGrid[ly] ? biomeGrid[ly][lx] : BIOMES.GRASS;
                    if (biome === BIOMES.WATER || biome === BIOMES.DEEP_WATER) canPlace = false;
                }
            }
            if (!canPlace) continue;

            const worldPenX = bounds.offsetX + px;
            const worldPenY = bounds.offsetY + py;

            for (let dy = 0; dy < penH; dy++) {
                for (let dx = 0; dx < penW; dx++) {
                    occupied.add(`${px + dx},${py + dy}`);
                }
            }

            animalPens.push({ x: worldPenX, y: worldPenY, w: penW, h: penH });

            // Fence around the pen
            const fenceX = worldPenX - 1;
            const fenceY = worldPenY - 1;
            const fenceW = penW + 2;
            const fenceH = penH + 2;
            for (let fx = 0; fx < fenceW; fx++) {
                if (fx === 0) continue; // gate on west side
                fenceSegments.push({ x: fenceX + fx, y: fenceY, type: 'horizontal' });
            }
            for (let fx = 0; fx < fenceW; fx++) {
                fenceSegments.push({ x: fenceX + fx, y: fenceY + fenceH - 1, type: 'horizontal' });
            }
            for (let fy = 1; fy < fenceH - 1; fy++) {
                fenceSegments.push({ x: fenceX, y: fenceY + fy, type: 'vertical' });
                fenceSegments.push({ x: fenceX + fenceW - 1, y: fenceY + fy, type: 'vertical' });
            }
        }

        // ================================================================
        // 5. Add extra props near buildings
        // ================================================================
        for (const [, pos] of buildingPositions) {
            // Random chance to place props near each building
            if (nextRng() > 0.4) {
                const propTypes = ['barrel', 'crate', 'flower_pot', 'bench', 'lamppost'];
                const propType = propTypes[rngInt(0, propTypes.length - 1)];
                const side = rngInt(0, 3);
                let px = pos.tileX;
                let py = pos.tileY;
                if (side === 0) { px -= 1; py += rngInt(0, 2); }
                else if (side === 1) { px += 3; py += rngInt(0, 2); }
                else if (side === 2) { px += rngInt(0, 2); py -= 1; }
                else { px += rngInt(0, 2); py += 3; }
                propPositions.push({ x: px, y: py, type: propType });
            }
        }

        return {
            buildingPositions,
            pathTiles,
            fenceSegments,
            centerFeature,
            cropPlots,
            animalPens,
            propPositions,
        };
    }

    /**
     * Connect a building entrance to the nearest path via L-shaped path.
     */
    static _connectToPath(entranceX, entranceY, center, pathTiles, bounds, gridSize, biomeGrid) {
        // Find nearest existing path tile
        let nearestPathX = center.x;
        let nearestPathY = center.y;
        let nearestDist = Infinity;

        for (const key of pathTiles) {
            const [px, py] = key.split(',').map(Number);
            const dist = Math.abs(px - entranceX) + Math.abs(py - entranceY);
            if (dist < nearestDist) {
                nearestDist = dist;
                nearestPathX = px;
                nearestPathY = py;
            }
            // Early exit for close paths
            if (dist <= 3) break;
        }

        // L-shaped path: horizontal then vertical (1 tile wide - narrow service path)
        const startX = Math.min(entranceX, nearestPathX);
        const endX = Math.max(entranceX, nearestPathX);
        for (let px = startX; px <= endX; px++) {
            const lx = px - bounds.offsetX;
            const ly = entranceY - bounds.offsetY;
            if (lx >= 0 && lx < gridSize && ly >= 0 && ly < gridSize) {
                const biome = biomeGrid[ly] ? biomeGrid[ly][lx] : BIOMES.GRASS;
                if (biome !== BIOMES.WATER && biome !== BIOMES.DEEP_WATER) {
                    pathTiles.add(`${px},${entranceY}`);
                }
            }
        }

        const startY = Math.min(entranceY, nearestPathY);
        const endY = Math.max(entranceY, nearestPathY);
        for (let py = startY; py <= endY; py++) {
            const ly = py - bounds.offsetY;
            const lx = nearestPathX - bounds.offsetX;
            if (lx >= 0 && lx < gridSize && ly >= 0 && ly < gridSize) {
                const biome = biomeGrid[ly] ? biomeGrid[ly][lx] : BIOMES.GRASS;
                if (biome !== BIOMES.WATER && biome !== BIOMES.DEEP_WATER) {
                    pathTiles.add(`${nearestPathX},${py}`);
                }
            }
        }
    }

    /**
     * Generate a fenced farm zone with crop plots next to a farm building.
     */
    static _generateFarmZone(tx, ty, fp, bounds, gridSize, biomeGrid, occupied, fenceSegments, cropPlots, propPositions, nextRng) {
        // Try to place crop plot south of the farm building
        const plotX = tx - 1;
        const plotY = ty + fp.h + 1;

        // Check if the plot area is free
        let canPlace = true;
        for (let dy = 0; dy < FARM_PLOT_H; dy++) {
            for (let dx = 0; dx < FARM_PLOT_W; dx++) {
                const lx = plotX + dx;
                const ly = plotY + dy;
                if (lx < 0 || lx >= gridSize || ly < 0 || ly >= gridSize) { canPlace = false; break; }
                if (occupied.has(`${lx},${ly}`)) { canPlace = false; break; }
                const biome = biomeGrid[ly] ? biomeGrid[ly][lx] : BIOMES.GRASS;
                if (biome === BIOMES.WATER || biome === BIOMES.DEEP_WATER) { canPlace = false; break; }
            }
            if (!canPlace) break;
        }

        if (!canPlace) return;

        const worldPlotX = bounds.offsetX + plotX;
        const worldPlotY = bounds.offsetY + plotY;

        // Mark as occupied
        for (let dy = 0; dy < FARM_PLOT_H; dy++) {
            for (let dx = 0; dx < FARM_PLOT_W; dx++) {
                occupied.add(`${plotX + dx},${plotY + dy}`);
            }
        }

        // Add crop plot data
        cropPlots.push({
            x: worldPlotX,
            y: worldPlotY,
            w: FARM_PLOT_W,
            h: FARM_PLOT_H,
        });

        // Add fences around the farm plot (with gate opening on north side)
        const fenceX = worldPlotX - 1;
        const fenceY = worldPlotY - 1;
        const fenceW = FARM_PLOT_W + 2;
        const fenceH = FARM_PLOT_H + 2;

        // North edge (with gate gap in center)
        const gatePos = Math.floor(fenceW / 2);
        for (let fx = 0; fx < fenceW; fx++) {
            if (fx === gatePos || fx === gatePos + 1) continue; // gate opening
            fenceSegments.push({ x: fenceX + fx, y: fenceY, type: 'horizontal' });
        }
        // South edge
        for (let fx = 0; fx < fenceW; fx++) {
            fenceSegments.push({ x: fenceX + fx, y: fenceY + fenceH - 1, type: 'horizontal' });
        }
        // Left edge
        for (let fy = 0; fy < fenceH; fy++) {
            fenceSegments.push({ x: fenceX, y: fenceY + fy, type: 'vertical' });
        }
        // Right edge
        for (let fy = 0; fy < fenceH; fy++) {
            fenceSegments.push({ x: fenceX + fenceW - 1, y: fenceY + fy, type: 'vertical' });
        }

        // Mark fence area as occupied too
        for (let fy = 0; fy < fenceH; fy++) {
            occupied.add(`${plotX - 1},${plotY - 1 + fy}`);
            occupied.add(`${plotX + FARM_PLOT_W},${plotY - 1 + fy}`);
        }
        for (let fx = 0; fx < fenceW; fx++) {
            occupied.add(`${plotX - 1 + fx},${plotY - 1}`);
            occupied.add(`${plotX - 1 + fx},${plotY + FARM_PLOT_H}`);
        }

        // Add scarecrow in the crop area
        if (nextRng() > 0.3) {
            propPositions.push({
                x: worldPlotX + Math.floor(FARM_PLOT_W / 2),
                y: worldPlotY + Math.floor(FARM_PLOT_H / 2),
                type: 'scarecrow',
            });
        }
    }

    /**
     * Generate a fenced animal pen near a barn/stable.
     */
    static _generateAnimalPen(tx, ty, fp, bounds, gridSize, biomeGrid, occupied, fenceSegments, animalPens, nextRng) {
        const penW = 4;
        const penH = 3;
        const penX = tx + fp.w + 1;
        const penY = ty;

        // Check if pen area is free
        let canPlace = true;
        for (let dy = 0; dy < penH; dy++) {
            for (let dx = 0; dx < penW; dx++) {
                const lx = penX + dx;
                const ly = penY + dy;
                if (lx < 0 || lx >= gridSize || ly < 0 || ly >= gridSize) { canPlace = false; break; }
                if (occupied.has(`${lx},${ly}`)) { canPlace = false; break; }
                const biome = biomeGrid[ly] ? biomeGrid[ly][lx] : BIOMES.GRASS;
                if (biome === BIOMES.WATER || biome === BIOMES.DEEP_WATER) { canPlace = false; break; }
            }
            if (!canPlace) break;
        }

        if (!canPlace) return;

        const worldPenX = bounds.offsetX + penX;
        const worldPenY = bounds.offsetY + penY;

        // Mark as occupied
        for (let dy = 0; dy < penH; dy++) {
            for (let dx = 0; dx < penW; dx++) {
                occupied.add(`${penX + dx},${penY + dy}`);
            }
        }

        animalPens.push({
            x: worldPenX,
            y: worldPenY,
            w: penW,
            h: penH,
        });

        // Fence around pen (gate on west side)
        const fenceX = worldPenX - 1;
        const fenceY = worldPenY - 1;
        const fenceW = penW + 2;
        const fenceH = penH + 2;

        for (let fx = 0; fx < fenceW; fx++) {
            fenceSegments.push({ x: fenceX + fx, y: fenceY, type: 'horizontal' });
            fenceSegments.push({ x: fenceX + fx, y: fenceY + fenceH - 1, type: 'horizontal' });
        }
        for (let fy = 1; fy < fenceH - 1; fy++) {
            // Gate opening on west side
            if (fy !== Math.floor(fenceH / 2)) {
                fenceSegments.push({ x: fenceX, y: fenceY + fy, type: 'vertical' });
            }
            fenceSegments.push({ x: fenceX + fenceW - 1, y: fenceY + fy, type: 'vertical' });
        }
    }
}
