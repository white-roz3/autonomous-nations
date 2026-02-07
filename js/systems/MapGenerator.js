// ============================================================================
// MapGenerator.js - Procedural 128x128 Tile Map with 4 Nation Quadrants
// ============================================================================

import { TILE_SIZE, MAP_WIDTH, MAP_HEIGHT, BIOMES, NATIONS, NODE_TYPES } from '../config.js';

// ============================================================================
// Inline 2D Simplex Noise (no external dependencies)
// ============================================================================

class SimplexNoise {
    constructor(seed = Math.random() * 65536) {
        this.seed = seed;
        // Permutation table (256 entries, doubled to avoid wrapping)
        this.perm = new Uint8Array(512);
        this.permMod12 = new Uint8Array(512);
        this._buildPermutation(seed);
    }

    _buildPermutation(seed) {
        const p = new Uint8Array(256);
        for (let i = 0; i < 256; i++) p[i] = i;

        // Fisher-Yates shuffle driven by a simple seeded PRNG
        let s = seed;
        for (let i = 255; i > 0; i--) {
            s = (s * 16807 + 0) % 2147483647;
            const j = s % (i + 1);
            const tmp = p[i];
            p[i] = p[j];
            p[j] = tmp;
        }

        for (let i = 0; i < 512; i++) {
            this.perm[i] = p[i & 255];
            this.permMod12[i] = this.perm[i] % 12;
        }
    }

    // 2D simplex noise, returns value in [-1, 1]
    noise2D(xin, yin) {
        // Gradients for 2D (12 directions, only first 2 components matter)
        const grad3 = [
            [1, 1], [-1, 1], [1, -1], [-1, -1],
            [1, 0], [-1, 0], [0, 1], [0, -1],
            [1, 1], [-1, 1], [1, -1], [-1, -1],
        ];

        const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
        const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;

        // Skew the input space to determine which simplex cell we're in
        const s = (xin + yin) * F2;
        const i = Math.floor(xin + s);
        const j = Math.floor(yin + s);

        const t = (i + j) * G2;
        const X0 = i - t; // Unskew the cell origin back to (x,y) space
        const Y0 = j - t;
        const x0 = xin - X0; // distances from the cell origin
        const y0 = yin - Y0;

        // Determine which simplex we are in
        let i1, j1; // Offsets for second corner of simplex in (i,j) coords
        if (x0 > y0) { i1 = 1; j1 = 0; } // Lower triangle
        else { i1 = 0; j1 = 1; }          // Upper triangle

        const x1 = x0 - i1 + G2;
        const y1 = y0 - j1 + G2;
        const x2 = x0 - 1.0 + 2.0 * G2;
        const y2 = y0 - 1.0 + 2.0 * G2;

        // Hash coordinates of the three simplex corners
        const ii = i & 255;
        const jj = j & 255;
        const gi0 = this.permMod12[ii + this.perm[jj]];
        const gi1 = this.permMod12[ii + i1 + this.perm[jj + j1]];
        const gi2 = this.permMod12[ii + 1 + this.perm[jj + 1]];

        // Calculate the contribution from each corner
        let n0 = 0, n1 = 0, n2 = 0;

        let t0 = 0.5 - x0 * x0 - y0 * y0;
        if (t0 >= 0) {
            t0 *= t0;
            n0 = t0 * t0 * (grad3[gi0][0] * x0 + grad3[gi0][1] * y0);
        }

        let t1 = 0.5 - x1 * x1 - y1 * y1;
        if (t1 >= 0) {
            t1 *= t1;
            n1 = t1 * t1 * (grad3[gi1][0] * x1 + grad3[gi1][1] * y1);
        }

        let t2 = 0.5 - x2 * x2 - y2 * y2;
        if (t2 >= 0) {
            t2 *= t2;
            n2 = t2 * t2 * (grad3[gi2][0] * x2 + grad3[gi2][1] * y2);
        }

        // Scale to [-1, 1]
        return 70.0 * (n0 + n1 + n2);
    }
}

// ============================================================================
// Octave noise helpers
// ============================================================================

function octaveNoise(simplex, x, y, octaves, persistence, lacunarity, scale) {
    let total = 0;
    let amplitude = 1;
    let frequency = scale;
    let maxValue = 0;

    for (let o = 0; o < octaves; o++) {
        total += simplex.noise2D(x * frequency, y * frequency) * amplitude;
        maxValue += amplitude;
        amplitude *= persistence;
        frequency *= lacunarity;
    }

    // Normalize to [0, 1]
    return (total / maxValue + 1) * 0.5;
}

// ============================================================================
// Seeded PRNG (for deterministic resource placement etc.)
// ============================================================================

class SeededRandom {
    constructor(seed) {
        this.state = seed % 2147483647;
        if (this.state <= 0) this.state += 2147483646;
    }

    /** Returns a float in [0, 1) */
    next() {
        this.state = (this.state * 16807) % 2147483647;
        return (this.state - 1) / 2147483646;
    }

    /** Returns an int in [min, max] inclusive */
    nextInt(min, max) {
        return min + Math.floor(this.next() * (max - min + 1));
    }
}

// ============================================================================
// MapGenerator class
// ============================================================================

export class MapGenerator {
    /**
     * @param {number} [seed] - Optional seed for deterministic generation.
     */
    constructor(seed) {
        this.seed = seed !== undefined ? seed : Math.floor(Math.random() * 2147483647);
        this.simplex = new SimplexNoise(this.seed);
        this.rng = new SeededRandom(this.seed);

        this.width = MAP_WIDTH;
        this.height = MAP_HEIGHT;

        // Half dimensions for quadrant math
        this.halfW = Math.floor(this.width / 2);
        this.halfH = Math.floor(this.height / 2);

        // Output data (populated by generate())
        this.terrain = null;
        this.resources = null;
        this.nationTerritories = null;

        // River mask (true = river tile)
        this._riverMask = null;

        // Settlement centers per nation
        this._settlementCenters = {
            verdantia:  { x: Math.floor(this.halfW * 0.5),  y: Math.floor(this.halfH * 0.5) },
            ironhold:   { x: Math.floor(this.halfW * 1.5),  y: Math.floor(this.halfH * 0.5) },
            azuremist:  { x: Math.floor(this.halfW * 0.5),  y: Math.floor(this.halfH * 1.5) },
            embercrown: { x: Math.floor(this.halfW * 1.5),  y: Math.floor(this.halfH * 1.5) },
        };
    }

    // ========================================================================
    // Main generation entry point
    // ========================================================================

    /**
     * Generate the full map.
     * @returns {{ terrain: number[][], resources: Array<{type: string, x: number, y: number}>, nationTerritories: Object.<string, Array<{x: number, y: number}>> }}
     */
    generate() {
        // 1. Build raw noise layers
        const elevation = this._buildNoiseLayer(0.015, 6, 0.5, 2.0);   // Large-scale terrain
        const moisture  = this._buildNoiseLayer(0.025, 4, 0.55, 2.0);  // Medium-scale moisture
        const temperature = this._buildNoiseLayer(0.04, 3, 0.45, 2.0); // Small-scale temperature

        // 2. Apply quadrant biases to noise layers
        this._applyQuadrantBias(elevation, moisture, temperature);

        // 3. Generate river mask
        this._riverMask = this._generateRivers(elevation);

        // 4. Classify biomes from noise + rivers
        this.terrain = this._classifyTerrain(elevation, moisture, temperature);

        // 5. Carve settlement zones (8x8 flat grass)
        this._carveSettlementZones();

        // 6. Build nation territory map
        this.nationTerritories = this._assignNationTerritories();

        // 7. Place resources
        this.resources = this._placeResources();

        return {
            terrain: this.terrain,
            resources: this.resources,
            nationTerritories: this.nationTerritories,
        };
    }

    // ========================================================================
    // Noise layer construction
    // ========================================================================

    _buildNoiseLayer(scale, octaves, persistence, lacunarity) {
        const layer = new Array(this.height);
        for (let y = 0; y < this.height; y++) {
            layer[y] = new Float32Array(this.width);
            for (let x = 0; x < this.width; x++) {
                layer[y][x] = octaveNoise(
                    this.simplex, x, y, octaves, persistence, lacunarity, scale
                );
            }
        }
        return layer;
    }

    // ========================================================================
    // Quadrant biases - push each quadrant toward its intended climate
    // ========================================================================

    _applyQuadrantBias(elevation, moisture, temperature) {
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                // Normalized 0-1 position within map
                const nx = x / this.width;
                const ny = y / this.height;

                // Distance from center (for neutral zone)
                const cx = nx - 0.5;
                const cy = ny - 0.5;
                const distCenter = Math.sqrt(cx * cx + cy * cy) * 2; // 0 at center, ~1.41 at corner

                // Quadrant blend weights (smooth gradient, not hard edges)
                const bx = this._smoothstep(0.4, 0.6, nx); // 0 = west, 1 = east
                const by = this._smoothstep(0.4, 0.6, ny); // 0 = north, 1 = south

                // NW - Verdantia: lush green, moderate elevation, high moisture
                const wNW = (1 - bx) * (1 - by);
                // NE - Ironhold: mountainous, high elevation, low moisture
                const wNE = bx * (1 - by);
                // SW - Azuremist: coastal water, low elevation, high moisture
                const wSW = (1 - bx) * by;
                // SE - Embercrown: desert/savanna, moderate elevation, low moisture, high temp
                const wSE = bx * by;

                // Elevation biases
                elevation[y][x] += wNW * 0.05;   // Slightly raised (rolling hills)
                elevation[y][x] += wNE * 0.18;   // Mountains
                elevation[y][x] -= wSW * 0.15;   // Lowlands / water
                elevation[y][x] += wSE * 0.05;   // Moderate

                // Moisture biases
                moisture[y][x] += wNW * 0.15;    // Lush
                moisture[y][x] -= wNE * 0.12;    // Dry mountains
                moisture[y][x] += wSW * 0.20;    // Wet coast
                moisture[y][x] -= wSE * 0.18;    // Dry desert

                // Temperature biases
                temperature[y][x] -= wNW * 0.05; // Cool spring
                temperature[y][x] -= wNE * 0.10; // Cold mountains
                temperature[y][x] += wSW * 0.05; // Mild coast
                temperature[y][x] += wSE * 0.15; // Hot desert

                // Clamp to [0, 1]
                elevation[y][x]   = Math.max(0, Math.min(1, elevation[y][x]));
                moisture[y][x]    = Math.max(0, Math.min(1, moisture[y][x]));
                temperature[y][x] = Math.max(0, Math.min(1, temperature[y][x]));

                // Edge water border (pushes edges toward water for island-ish feel)
                const edgeDist = Math.min(nx, ny, 1 - nx, 1 - ny);
                if (edgeDist < 0.06) {
                    const edgeFade = edgeDist / 0.06;
                    elevation[y][x] *= edgeFade;
                }
            }
        }
    }

    // ========================================================================
    // Terrain classification
    // ========================================================================

    _classifyTerrain(elevation, moisture, temperature) {
        const terrain = new Array(this.height);

        for (let y = 0; y < this.height; y++) {
            terrain[y] = new Uint8Array(this.width);
            for (let x = 0; x < this.width; x++) {
                const e = elevation[y][x];
                const m = moisture[y][x];
                const t = temperature[y][x];

                // Rivers override everything except deep water
                if (this._riverMask[y][x]) {
                    terrain[y][x] = BIOMES.WATER;
                    continue;
                }

                // Classification thresholds
                if (e < 0.18) {
                    terrain[y][x] = BIOMES.DEEP_WATER;
                } else if (e < 0.30) {
                    terrain[y][x] = BIOMES.WATER;
                } else if (e < 0.35) {
                    terrain[y][x] = BIOMES.SAND; // Beach / shoreline
                } else if (e > 0.82) {
                    terrain[y][x] = BIOMES.MOUNTAIN;
                } else if (e > 0.72) {
                    terrain[y][x] = BIOMES.CLIFF;
                } else {
                    // Mid-range: use moisture & temperature to differentiate
                    if (m > 0.58 && t < 0.65) {
                        terrain[y][x] = BIOMES.FOREST;
                    } else if (t > 0.65 && m < 0.35) {
                        terrain[y][x] = BIOMES.SAND; // Desert sand
                    } else {
                        terrain[y][x] = BIOMES.GRASS;
                    }
                }
            }
        }

        return terrain;
    }

    // ========================================================================
    // River generation (2-3 winding rivers from edge to edge)
    // ========================================================================

    _generateRivers(elevation) {
        const mask = new Array(this.height);
        for (let y = 0; y < this.height; y++) {
            mask[y] = new Uint8Array(this.width); // 0 = no river
        }

        const riverCount = 2 + (this.rng.next() > 0.5 ? 1 : 0); // 2 or 3

        for (let r = 0; r < riverCount; r++) {
            this._carveRiver(mask, elevation, r);
        }

        return mask;
    }

    _carveRiver(mask, elevation, riverIndex) {
        // Pick start edge and end edge
        // River 0: top -> bottom (slightly left of center)
        // River 1: left -> right (slightly above center)
        // River 2: top-right -> bottom-left (diagonal)

        let x, y, targetX, targetY;

        if (riverIndex === 0) {
            x = this.rng.nextInt(Math.floor(this.width * 0.3), Math.floor(this.width * 0.5));
            y = 0;
            targetX = this.rng.nextInt(Math.floor(this.width * 0.4), Math.floor(this.width * 0.7));
            targetY = this.height - 1;
        } else if (riverIndex === 1) {
            x = 0;
            y = this.rng.nextInt(Math.floor(this.height * 0.3), Math.floor(this.height * 0.6));
            targetX = this.width - 1;
            targetY = this.rng.nextInt(Math.floor(this.height * 0.4), Math.floor(this.height * 0.7));
        } else {
            x = this.rng.nextInt(Math.floor(this.width * 0.6), Math.floor(this.width * 0.9));
            y = 0;
            targetX = this.rng.nextInt(Math.floor(this.width * 0.1), Math.floor(this.width * 0.4));
            targetY = this.height - 1;
        }

        const maxSteps = this.width + this.height + 200;

        for (let step = 0; step < maxSteps; step++) {
            // Paint river (width 1-2 tiles)
            this._paintRiverTile(mask, x, y);

            // Check if we reached the target edge
            if ((x <= 0 || x >= this.width - 1 || y <= 0 || y >= this.height - 1) && step > 10) {
                break;
            }

            // Move toward target with noise-driven wandering
            const dx = targetX - x;
            const dy = targetY - y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < 2) break;

            // Base direction toward target
            let dirX = dx / dist;
            let dirY = dy / dist;

            // Add noise-based wandering
            const wander = this.simplex.noise2D(x * 0.08 + riverIndex * 100, y * 0.08) * 1.5;
            dirX += -dirY * wander * 0.6; // Perpendicular wandering
            dirY += dirX * wander * 0.6;

            // Prefer lower elevation (rivers flow downhill when possible)
            const lookAhead = 2;
            let bestOffX = 0, bestOffY = 0, bestElev = Infinity;
            for (let oy = -1; oy <= 1; oy++) {
                for (let ox = -1; ox <= 1; ox++) {
                    if (ox === 0 && oy === 0) continue;
                    const nx = x + ox * lookAhead;
                    const ny = y + oy * lookAhead;
                    if (nx < 0 || nx >= this.width || ny < 0 || ny >= this.height) continue;
                    // Weight: prefer direction toward target AND lower elevation
                    const dotTarget = (ox * dirX + oy * dirY);
                    const elev = elevation[ny][nx] - dotTarget * 0.3;
                    if (elev < bestElev) {
                        bestElev = elev;
                        bestOffX = ox;
                        bestOffY = oy;
                    }
                }
            }

            x = Math.max(0, Math.min(this.width - 1, x + bestOffX));
            y = Math.max(0, Math.min(this.height - 1, y + bestOffY));
        }
    }

    _paintRiverTile(mask, x, y) {
        // Paint a 1-2 tile wide river
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (Math.abs(dx) + Math.abs(dy) > 1) continue; // Cross pattern (not diagonal)
                const nx = x + dx;
                const ny = y + dy;
                if (nx >= 0 && nx < this.width && ny >= 0 && ny < this.height) {
                    mask[ny][nx] = 1;
                }
            }
        }
    }

    // ========================================================================
    // Settlement zone carving (8x8 flat grass for each nation)
    // ========================================================================

    _carveSettlementZones() {
        const zoneSize = 8;
        const halfZone = Math.floor(zoneSize / 2);

        for (const nationId of Object.keys(NATIONS)) {
            const center = this._settlementCenters[nationId];
            if (!center) continue;

            for (let dy = -halfZone; dy < halfZone; dy++) {
                for (let dx = -halfZone; dx < halfZone; dx++) {
                    const tx = center.x + dx;
                    const ty = center.y + dy;
                    if (tx >= 0 && tx < this.width && ty >= 0 && ty < this.height) {
                        this.terrain[ty][tx] = BIOMES.GRASS;
                        // Also clear river mask so settlement is dry
                        if (this._riverMask[ty]) {
                            this._riverMask[ty][tx] = 0;
                        }
                    }
                }
            }
        }
    }

    // ========================================================================
    // Nation territory assignment
    // ========================================================================

    _assignNationTerritories() {
        const territories = {};
        for (const nationId of Object.keys(NATIONS)) {
            territories[nationId] = [];
        }

        // Border band width (tiles) for neutral / contested zone
        const borderBand = 8;
        // Center neutral zone radius
        const centerRadius = 10;

        const centerX = this.halfW;
        const centerY = this.halfH;

        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                // Distance from map center
                const dx = x - centerX;
                const dy = y - centerY;
                const distCenter = Math.sqrt(dx * dx + dy * dy);

                // Center neutral zone
                if (distCenter < centerRadius) continue;

                // Distance from the quadrant border lines (x = halfW, y = halfH)
                const distBorderX = Math.abs(x - this.halfW);
                const distBorderY = Math.abs(y - this.halfH);

                // If within the border band of either axis, it's contested/neutral
                if (distBorderX < borderBand || distBorderY < borderBand) continue;

                // Assign to quadrant
                const nationId = this._quadrantNation(x, y);
                if (nationId) {
                    territories[nationId].push({ x, y });
                }
            }
        }

        return territories;
    }

    _quadrantNation(x, y) {
        if (x < this.halfW && y < this.halfH) return 'verdantia';
        if (x >= this.halfW && y < this.halfH) return 'ironhold';
        if (x < this.halfW && y >= this.halfH) return 'azuremist';
        if (x >= this.halfW && y >= this.halfH) return 'embercrown';
        return null;
    }

    // ========================================================================
    // Resource placement
    // ========================================================================

    _placeResources() {
        const resources = [];
        // Density: roughly 1 resource per 12x12 area => ~113 resources
        // Scan in a grid and probabilistically place based on biome
        const step = 4; // Check every 4 tiles for candidates

        for (let y = 2; y < this.height - 2; y += step) {
            for (let x = 2; x < this.width - 2; x += step) {
                const biome = this.terrain[y][x];
                const roll = this.rng.next();

                const placed = this._tryPlaceResource(biome, x, y, roll, resources);
                if (!placed) continue;
            }
        }

        return resources;
    }

    _tryPlaceResource(biome, x, y, roll, resources) {
        // Settlement zones should not have random resources cluttering them
        for (const nationId of Object.keys(NATIONS)) {
            const center = this._settlementCenters[nationId];
            if (center && Math.abs(x - center.x) < 5 && Math.abs(y - center.y) < 5) {
                return false;
            }
        }

        switch (biome) {
            case BIOMES.FOREST:
                if (roll < 0.55) {
                    resources.push({ type: NODE_TYPES.TREE, x, y });
                    return true;
                }
                if (roll < 0.65) {
                    resources.push({ type: NODE_TYPES.BERRY_BUSH, x, y });
                    return true;
                }
                if (roll < 0.70) {
                    resources.push({ type: NODE_TYPES.HUNT_ZONE, x, y });
                    return true;
                }
                break;

            case BIOMES.GRASS:
                if (roll < 0.20) {
                    resources.push({ type: NODE_TYPES.BERRY_BUSH, x, y });
                    return true;
                }
                if (roll < 0.30) {
                    resources.push({ type: NODE_TYPES.TREE, x, y });
                    return true;
                }
                if (roll < 0.35) {
                    resources.push({ type: NODE_TYPES.HUNT_ZONE, x, y });
                    return true;
                }
                if (roll < 0.40) {
                    resources.push({ type: NODE_TYPES.FARM_PLOT, x, y });
                    return true;
                }
                break;

            case BIOMES.MOUNTAIN:
            case BIOMES.CLIFF:
                if (roll < 0.40) {
                    resources.push({ type: NODE_TYPES.ROCK, x, y });
                    return true;
                }
                if (roll < 0.55) {
                    resources.push({ type: NODE_TYPES.ORE, x, y });
                    return true;
                }
                if (roll < 0.60) {
                    resources.push({ type: NODE_TYPES.GOLD_DEPOSIT, x, y });
                    return true;
                }
                break;

            case BIOMES.SAND:
                if (roll < 0.12) {
                    resources.push({ type: NODE_TYPES.ROCK, x, y });
                    return true;
                }
                break;

            case BIOMES.WATER:
                if (roll < 0.30) {
                    resources.push({ type: NODE_TYPES.FISH_SPOT, x, y });
                    return true;
                }
                break;

            case BIOMES.DEEP_WATER:
                if (roll < 0.15) {
                    resources.push({ type: NODE_TYPES.FISH_SPOT, x, y });
                    return true;
                }
                break;

            default:
                break;
        }

        return false;
    }

    // ========================================================================
    // Public query methods
    // ========================================================================

    /**
     * Get the biome ID at a tile coordinate.
     * @param {number} x - Tile X
     * @param {number} y - Tile Y
     * @returns {number} Biome ID (from BIOMES), or -1 if out of bounds
     */
    getTerrainAt(x, y) {
        if (x < 0 || x >= this.width || y < 0 || y >= this.height) return -1;
        return this.terrain[y][x];
    }

    /**
     * Returns true if a tile is walkable (not water, deep water, cliff, or mountain).
     * @param {number} x - Tile X
     * @param {number} y - Tile Y
     * @returns {boolean}
     */
    isWalkable(x, y) {
        const biome = this.getTerrainAt(x, y);
        if (biome === -1) return false;
        return (
            biome !== BIOMES.WATER &&
            biome !== BIOMES.DEEP_WATER &&
            biome !== BIOMES.CLIFF &&
            biome !== BIOMES.MOUNTAIN
        );
    }

    /**
     * Returns the nation that controls a tile, or null for neutral/contested/out-of-bounds.
     * @param {number} x - Tile X
     * @param {number} y - Tile Y
     * @returns {string|null}
     */
    getNationAt(x, y) {
        if (x < 0 || x >= this.width || y < 0 || y >= this.height) return null;

        const centerX = this.halfW;
        const centerY = this.halfH;
        const borderBand = 8;
        const centerRadius = 10;

        // Center neutral zone
        const dx = x - centerX;
        const dy = y - centerY;
        if (Math.sqrt(dx * dx + dy * dy) < centerRadius) return null;

        // Border band check
        if (Math.abs(x - centerX) < borderBand || Math.abs(y - centerY) < borderBand) return null;

        return this._quadrantNation(x, y);
    }

    /**
     * Returns the center tile coordinate of a nation's settlement zone.
     * @param {string} nationId
     * @returns {{x: number, y: number}|null}
     */
    getSettlementCenter(nationId) {
        return this._settlementCenters[nationId] || null;
    }

    // ========================================================================
    // Utility helpers
    // ========================================================================

    /**
     * Returns the 8-neighbor biome values for a tile, used for autotile rendering.
     * Order: [N, NE, E, SE, S, SW, W, NW]
     * Out-of-bounds neighbors return the center tile's biome.
     * @param {number} x - Tile x
     * @param {number} y - Tile y
     * @returns {number[]} Array of 8 biome values
     */
    getNeighborBiomes(x, y) {
        if (!this.terrain) return [0, 0, 0, 0, 0, 0, 0, 0];
        const center = this.terrain[y] ? this.terrain[y][x] : 0;
        const get = (tx, ty) => {
            if (tx < 0 || tx >= this.width || ty < 0 || ty >= this.height) return center;
            return this.terrain[ty][tx];
        };
        return [
            get(x, y - 1),     // N
            get(x + 1, y - 1), // NE
            get(x + 1, y),     // E
            get(x + 1, y + 1), // SE
            get(x, y + 1),     // S
            get(x - 1, y + 1), // SW
            get(x - 1, y),     // W
            get(x - 1, y - 1), // NW
        ];
    }

    /**
     * Extract a rectangular subgrid of terrain biomes centered at (cx, cy).
     * Returns a 2D array [row][col] of biome values.
     * @param {number} cx - Center tile x
     * @param {number} cy - Center tile y
     * @param {number} size - Width and height of the subgrid in tiles
     * @returns {{ terrain: number[][], offsetX: number, offsetY: number, size: number }}
     */
    getTerrainSlice(cx, cy, size) {
        if (!this.terrain) return { terrain: [], offsetX: 0, offsetY: 0, size: 0 };
        const half = Math.floor(size / 2);
        const startX = cx - half;
        const startY = cy - half;
        const result = [];
        for (let dy = 0; dy < size; dy++) {
            const row = [];
            for (let dx = 0; dx < size; dx++) {
                const tx = startX + dx;
                const ty = startY + dy;
                if (tx >= 0 && tx < this.width && ty >= 0 && ty < this.height) {
                    row.push(this.terrain[ty][tx]);
                } else {
                    row.push(BIOMES.GRASS); // default for out-of-bounds
                }
            }
            result.push(row);
        }
        return { terrain: result, offsetX: startX, offsetY: startY, size };
    }

    /** Hermite smoothstep for smooth blending */
    _smoothstep(edge0, edge1, x) {
        const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
        return t * t * (3 - 2 * t);
    }
}
