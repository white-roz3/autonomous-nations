// ============================================================================
// PathfindingManager.js - A* Pathfinding on the Tile Grid
// ============================================================================

/**
 * Binary min-heap keyed on `f` score, used as the open-set priority queue
 * for A* search.  Keeps a position-to-index map so `contains` / `updateKey`
 * are O(log n) instead of O(n).
 */
class MinHeap {
    constructor() {
        /** @type {Array<{x: number, y: number, f: number}>} */
        this.data = [];
        /** position key -> heap index */
        this._index = new Map();
    }

    get size() {
        return this.data.length;
    }

    /** @private */
    _key(x, y) {
        return (y << 16) | (x & 0xFFFF);
    }

    /** @private */
    _swap(i, j) {
        const a = this.data[i];
        const b = this.data[j];
        this.data[i] = b;
        this.data[j] = a;
        this._index.set(this._key(b.x, b.y), i);
        this._index.set(this._key(a.x, a.y), j);
    }

    /** @private */
    _bubbleUp(i) {
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (this.data[i].f < this.data[parent].f) {
                this._swap(i, parent);
                i = parent;
            } else {
                break;
            }
        }
    }

    /** @private */
    _sinkDown(i) {
        const length = this.data.length;
        while (true) {
            let smallest = i;
            const left = 2 * i + 1;
            const right = 2 * i + 2;
            if (left < length && this.data[left].f < this.data[smallest].f) smallest = left;
            if (right < length && this.data[right].f < this.data[smallest].f) smallest = right;
            if (smallest !== i) {
                this._swap(i, smallest);
                i = smallest;
            } else {
                break;
            }
        }
    }

    push(x, y, f) {
        const node = { x, y, f };
        this.data.push(node);
        const idx = this.data.length - 1;
        this._index.set(this._key(x, y), idx);
        this._bubbleUp(idx);
    }

    pop() {
        const top = this.data[0];
        const end = this.data.pop();
        this._index.delete(this._key(top.x, top.y));
        if (this.data.length > 0) {
            this.data[0] = end;
            this._index.set(this._key(end.x, end.y), 0);
            this._sinkDown(0);
        }
        return top;
    }

    contains(x, y) {
        return this._index.has(this._key(x, y));
    }

    /** Decrease the f-score of an existing node and re-heapify. */
    decreaseKey(x, y, newF) {
        const key = this._key(x, y);
        const idx = this._index.get(key);
        if (idx === undefined) return;
        if (newF < this.data[idx].f) {
            this.data[idx].f = newF;
            this._bubbleUp(idx);
        }
    }
}

// ============================================================================
// PathfindingManager class
// ============================================================================

export class PathfindingManager {
    /**
     * @param {import('./MapGenerator.js').MapGenerator} mapGenerator
     *   Reference to the map generator for walkability and bounds queries.
     */
    constructor(mapGenerator) {
        /** @type {import('./MapGenerator.js').MapGenerator} */
        this.map = mapGenerator;

        /** Maximum nodes expanded before giving up (prevents hanging). */
        this.maxSearchNodes = 2000;
    }

    // ========================================================================
    // A* pathfinding
    // ========================================================================

    /**
     * Find a path from (startX, startY) to (endX, endY) using A*.
     *
     * @param {number} startX - Start tile X
     * @param {number} startY - Start tile Y
     * @param {number} endX   - Goal tile X
     * @param {number} endY   - Goal tile Y
     * @returns {Array<{x: number, y: number}>|null}
     *   Array of tile coordinates forming the path (including start and end),
     *   or null if no path was found within the search budget.
     */
    findPath(startX, startY, endX, endY) {
        startX = Math.floor(startX);
        startY = Math.floor(startY);
        endX = Math.floor(endX);
        endY = Math.floor(endY);

        // Quick rejection checks
        if (!this.map.isWalkable(startX, startY) || !this.map.isWalkable(endX, endY)) {
            return null;
        }
        if (startX === endX && startY === endY) {
            return [{ x: startX, y: startY }];
        }

        const width = this.map.width;
        const height = this.map.height;

        // g-scores and parent pointers stored in flat arrays keyed by (y * width + x)
        const size = width * height;
        const gScore = new Float32Array(size).fill(Infinity);
        // Parent encoded as flat index, -1 = none
        const parent = new Int32Array(size).fill(-1);
        const closed = new Uint8Array(size); // 0 = open, 1 = closed

        const openSet = new MinHeap();

        const startIdx = startY * width + startX;
        gScore[startIdx] = 0;
        openSet.push(startX, startY, this._heuristic(startX, startY, endX, endY));

        // 4-directional neighbours (Manhattan heuristic is consistent for 4-dir)
        const dx = [1, -1, 0, 0];
        const dy = [0, 0, 1, -1];

        let expanded = 0;

        while (openSet.size > 0) {
            const current = openSet.pop();
            const cx = current.x;
            const cy = current.y;
            const cIdx = cy * width + cx;

            // Goal reached
            if (cx === endX && cy === endY) {
                return this._reconstructPath(parent, cIdx, width);
            }

            // Already visited (can happen with decrease-key updates)
            if (closed[cIdx]) continue;
            closed[cIdx] = 1;

            expanded++;
            if (expanded > this.maxSearchNodes) {
                return null; // Budget exhausted
            }

            const currentG = gScore[cIdx];

            for (let d = 0; d < 4; d++) {
                const nx = cx + dx[d];
                const ny = cy + dy[d];

                // Bounds check
                if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;

                const nIdx = ny * width + nx;

                // Already closed
                if (closed[nIdx]) continue;

                // Walkability
                if (!this.map.isWalkable(nx, ny)) continue;

                const tentativeG = currentG + 1; // Uniform cost for 4-dir

                if (tentativeG < gScore[nIdx]) {
                    gScore[nIdx] = tentativeG;
                    parent[nIdx] = cIdx;
                    const f = tentativeG + this._heuristic(nx, ny, endX, endY);

                    if (openSet.contains(nx, ny)) {
                        openSet.decreaseKey(nx, ny, f);
                    } else {
                        openSet.push(nx, ny, f);
                    }
                }
            }
        }

        // No path found
        return null;
    }

    // ========================================================================
    // Heuristic (Manhattan distance - admissible & consistent for 4-dir)
    // ========================================================================

    /** @private */
    _heuristic(ax, ay, bx, by) {
        return Math.abs(ax - bx) + Math.abs(ay - by);
    }

    // ========================================================================
    // Path reconstruction & compression
    // ========================================================================

    /**
     * Walk back through parent pointers to build the path, then compress
     * by removing intermediate points on straight lines.
     * @private
     */
    _reconstructPath(parent, endIdx, width) {
        const raw = [];
        let idx = endIdx;
        while (idx !== -1) {
            const x = idx % width;
            const y = (idx - x) / width;
            raw.push({ x, y });
            idx = parent[idx];
        }
        raw.reverse();

        // Compress: keep only waypoints where the direction changes
        if (raw.length <= 2) return raw;

        const compressed = [raw[0]];
        let prevDx = raw[1].x - raw[0].x;
        let prevDy = raw[1].y - raw[0].y;

        for (let i = 2; i < raw.length; i++) {
            const curDx = raw[i].x - raw[i - 1].x;
            const curDy = raw[i].y - raw[i - 1].y;

            if (curDx !== prevDx || curDy !== prevDy) {
                // Direction changed - emit the previous point as a waypoint
                compressed.push(raw[i - 1]);
                prevDx = curDx;
                prevDy = curDy;
            }
        }

        // Always include the final destination
        compressed.push(raw[raw.length - 1]);

        return compressed;
    }

    // ========================================================================
    // Find nearest walkable tile
    // ========================================================================

    /**
     * Spiral-search outward from (x, y) until a walkable tile is found.
     *
     * @param {number} x - Starting tile X
     * @param {number} y - Starting tile Y
     * @returns {{x: number, y: number}|null}
     *   The nearest walkable tile coordinate, or null if none exists within
     *   a reasonable search radius.
     */
    findNearestWalkable(x, y) {
        x = Math.floor(x);
        y = Math.floor(y);

        if (this.map.isWalkable(x, y)) return { x, y };

        const maxRadius = 20;

        // BFS ring expansion (Manhattan rings)
        for (let r = 1; r <= maxRadius; r++) {
            // Walk the perimeter of the Manhattan diamond at distance r
            // Top-right edge: from (x, y-r) moving (+1, +1)
            // Right-bottom edge: from (x+r, y) moving (-1, +1)
            // Bottom-left edge: from (x, y+r) moving (-1, -1)
            // Left-top edge: from (x-r, y) moving (+1, -1)
            let cx = x;
            let cy = y - r;
            const dirs = [
                [1, 1],   // top to right
                [-1, 1],  // right to bottom
                [-1, -1], // bottom to left
                [1, -1],  // left to top
            ];

            for (const [ddx, ddy] of dirs) {
                for (let step = 0; step < r; step++) {
                    if (
                        cx >= 0 && cx < this.map.width &&
                        cy >= 0 && cy < this.map.height &&
                        this.map.isWalkable(cx, cy)
                    ) {
                        return { x: cx, y: cy };
                    }
                    cx += ddx;
                    cy += ddy;
                }
            }
        }

        return null;
    }

    // ========================================================================
    // Line of sight (Bresenham)
    // ========================================================================

    /**
     * Check whether there is an unobstructed straight line between two tiles.
     * Uses Bresenham's line algorithm; every tile along the line must be walkable.
     *
     * @param {number} x1 - Start tile X
     * @param {number} y1 - Start tile Y
     * @param {number} x2 - End tile X
     * @param {number} y2 - End tile Y
     * @returns {boolean} True if every tile on the line is walkable.
     */
    isLineOfSight(x1, y1, x2, y2) {
        x1 = Math.floor(x1);
        y1 = Math.floor(y1);
        x2 = Math.floor(x2);
        y2 = Math.floor(y2);

        let dx = Math.abs(x2 - x1);
        let dy = Math.abs(y2 - y1);
        const sx = x1 < x2 ? 1 : -1;
        const sy = y1 < y2 ? 1 : -1;
        let err = dx - dy;

        let cx = x1;
        let cy = y1;

        while (true) {
            if (!this.map.isWalkable(cx, cy)) return false;

            if (cx === x2 && cy === y2) break;

            const e2 = 2 * err;
            if (e2 > -dy) {
                err -= dy;
                cx += sx;
            }
            if (e2 < dx) {
                err += dx;
                cy += sy;
            }
        }

        return true;
    }
}
