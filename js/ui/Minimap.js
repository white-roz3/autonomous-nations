// ============================================================================
// Minimap.js - 200x200 Overview of the 128x128 Tile World
// ============================================================================

import { MAP_WIDTH, MAP_HEIGHT, TILE_SIZE, BIOMES, NATIONS } from '../config.js';

// Terrain biome to color mapping
const BIOME_COLORS = {
    [BIOMES.GRASS]:      { r: 76,  g: 153, b: 76  },
    [BIOMES.FOREST]:     { r: 34,  g: 102, b: 34  },
    [BIOMES.WATER]:      { r: 51,  g: 136, b: 204 },
    [BIOMES.DEEP_WATER]: { r: 25,  g: 76,  b: 153 },
    [BIOMES.MOUNTAIN]:   { r: 140, g: 140, b: 140 },
    [BIOMES.CLIFF]:      { r: 110, g: 100, b: 90  },
    [BIOMES.SAND]:       { r: 210, g: 190, b: 110 },
    [BIOMES.PATH]:       { r: 160, g: 140, b: 100 },
};

// Nation color lookup (hex int to RGB)
function hexToRgb(hex) {
    return {
        r: (hex >> 16) & 0xff,
        g: (hex >> 8) & 0xff,
        b: hex & 0xff,
    };
}

export class Minimap {
    /**
     * @param {Phaser.Scene} scene - The UI scene
     * @param {number} x - Top-left x position on screen
     * @param {number} y - Top-left y position on screen
     */
    constructor(scene, x, y) {
        this.scene = scene;
        this.x = x;
        this.y = y;
        this.width = 200;
        this.height = 200;

        // Scale: each tile maps to ~1.5625 pixels (200 / 128)
        this.scaleX = this.width / MAP_WIDTH;
        this.scaleY = this.height / MAP_HEIGHT;

        // Container for grouping
        this.container = scene.add.container(x, y);
        this.container.setScrollFactor(0);
        this.container.setDepth(1000);

        // Background border
        this.border = scene.add.graphics();
        this.border.fillStyle(0x000000, 0.85);
        this.border.fillRoundedRect(-4, -4, this.width + 8, this.height + 8, 4);
        this.border.lineStyle(1, 0xffffff, 0.2);
        this.border.strokeRoundedRect(-4, -4, this.width + 8, this.height + 8, 4);
        this.container.add(this.border);

        // Label
        this.label = scene.add.text(this.width / 2, -18, 'MAP', {
            fontFamily: 'monospace',
            fontSize: '10px',
            fill: '#aaaaaa',
            align: 'center',
        }).setOrigin(0.5, 0.5);
        this.container.add(this.label);

        // RenderTexture for the minimap image
        this.rt = scene.add.renderTexture(0, 0, this.width, this.height);
        this.rt.setOrigin(0, 0);
        this.container.add(this.rt);

        // Canvas for pixel-level drawing
        this.canvas = document.createElement('canvas');
        this.canvas.width = this.width;
        this.canvas.height = this.height;
        this.ctx = this.canvas.getContext('2d');

        // Phaser texture from canvas
        this.texKey = 'minimap_canvas_' + Date.now();
        scene.textures.addCanvas(this.texKey, this.canvas);
        this.canvasImage = scene.add.image(0, 0, this.texKey).setOrigin(0, 0);
        this.container.add(this.canvasImage);

        // Remove the RT since we use canvas directly
        this.rt.setVisible(false);

        // Camera viewport indicator
        this.viewRect = scene.add.graphics();
        this.container.add(this.viewRect);

        // Selected entity marker
        this.selectedMarker = scene.add.graphics();
        this.container.add(this.selectedMarker);

        // Click handler
        this._clickCallback = null;
        this.hitZone = scene.add.zone(0, 0, this.width, this.height)
            .setOrigin(0, 0)
            .setInteractive({ useHandCursor: true });
        this.container.add(this.hitZone);

        this.hitZone.on('pointerdown', (pointer) => {
            const localX = pointer.x - this.x;
            const localY = pointer.y - this.y;
            const tileX = Math.floor(localX / this.scaleX);
            const tileY = Math.floor(localY / this.scaleY);
            const worldX = tileX * TILE_SIZE + TILE_SIZE / 2;
            const worldY = tileY * TILE_SIZE + TILE_SIZE / 2;
            if (this._clickCallback) {
                this._clickCallback(worldX, worldY, tileX, tileY);
            }
        });

        // Track selected entity position
        this._selectedPos = null;

        // Throttle update
        this._lastUpdateTime = 0;
        this._updateInterval = 500; // ms between redraws
    }

    /**
     * Register a callback for when the minimap is clicked.
     * @param {function(worldX, worldY, tileX, tileY)} callback
     */
    onClick(callback) {
        this._clickCallback = callback;
    }

    /**
     * Set a selected entity position to highlight on the minimap.
     * @param {number|null} tileX
     * @param {number|null} tileY
     */
    setSelected(tileX, tileY) {
        if (tileX === null || tileY === null) {
            this._selectedPos = null;
        } else {
            this._selectedPos = { x: tileX, y: tileY };
        }
    }

    /**
     * Full redraw of the minimap.
     * @param {MapGenerator} mapGenerator
     * @param {object} nations - { nationId: nationData } from NationManager
     * @param {Array} citizens - Array of Citizen entities
     * @param {Phaser.Cameras.Scene2D.Camera} gameCamera - The main game camera
     */
    update(mapGenerator, nations, citizens, gameCamera) {
        const now = Date.now();
        if (now - this._lastUpdateTime < this._updateInterval) {
            // Only update viewport rect and selected marker every frame
            this._drawViewport(gameCamera);
            this._drawSelectedMarker();
            return;
        }
        this._lastUpdateTime = now;

        if (!mapGenerator || !mapGenerator.terrain) return;

        const ctx = this.ctx;
        const imgData = ctx.createImageData(this.width, this.height);
        const data = imgData.data;

        // Pre-compute nation territory color map (tile coords -> nation color)
        const nationColorMap = {};
        if (nations) {
            for (const [nationId, nationData] of Object.entries(nations)) {
                const def = NATIONS[nationId];
                if (!def) continue;
                const rgb = hexToRgb(def.color);
                const territory = nationData.territory || [];
                for (const tile of territory) {
                    nationColorMap[`${tile.x},${tile.y}`] = rgb;
                }
            }
        }

        // Draw terrain
        for (let ty = 0; ty < MAP_HEIGHT; ty++) {
            for (let tx = 0; tx < MAP_WIDTH; tx++) {
                const biome = mapGenerator.terrain[ty][tx];
                const color = BIOME_COLORS[biome] || { r: 50, g: 50, b: 50 };

                // Pixel coordinates on minimap
                const px = Math.floor(tx * this.scaleX);
                const py = Math.floor(ty * this.scaleY);

                // Check for nation territory overlay
                const nationKey = `${tx},${ty}`;
                const nationColor = nationColorMap[nationKey];

                let r = color.r;
                let g = color.g;
                let b = color.b;

                if (nationColor) {
                    // Blend terrain with nation color (30% nation overlay)
                    r = Math.floor(r * 0.7 + nationColor.r * 0.3);
                    g = Math.floor(g * 0.7 + nationColor.g * 0.3);
                    b = Math.floor(b * 0.7 + nationColor.b * 0.3);
                }

                // Set pixel (may set multiple pixels due to scale > 1)
                const px2 = Math.floor((tx + 1) * this.scaleX);
                const py2 = Math.floor((ty + 1) * this.scaleY);

                for (let sy = py; sy < py2 && sy < this.height; sy++) {
                    for (let sx = px; sx < px2 && sx < this.width; sx++) {
                        const idx = (sy * this.width + sx) * 4;
                        data[idx] = r;
                        data[idx + 1] = g;
                        data[idx + 2] = b;
                        data[idx + 3] = 255;
                    }
                }
            }
        }

        // Draw buildings as 2x2 colored squares
        if (nations) {
            for (const [nationId, nationData] of Object.entries(nations)) {
                const def = NATIONS[nationId];
                if (!def) continue;
                const rgb = hexToRgb(def.color);
                const buildings = nationData.buildings || [];

                for (const building of buildings) {
                    if (!building || !building.tileX === undefined) continue;
                    const bx = Math.floor((building.tileX || 0) * this.scaleX);
                    const by = Math.floor((building.tileY || 0) * this.scaleY);

                    for (let sy = by; sy < by + 2 && sy < this.height; sy++) {
                        for (let sx = bx; sx < bx + 2 && sx < this.width; sx++) {
                            if (sx < 0 || sy < 0) continue;
                            const idx = (sy * this.width + sx) * 4;
                            data[idx] = Math.min(255, rgb.r + 80);
                            data[idx + 1] = Math.min(255, rgb.g + 80);
                            data[idx + 2] = Math.min(255, rgb.b + 80);
                            data[idx + 3] = 255;
                        }
                    }
                }
            }
        }

        // Draw citizens as bright dots
        if (citizens) {
            for (const citizen of citizens) {
                if (!citizen || !citizen.isAlive) continue;
                const cx = Math.floor(citizen.tileX * this.scaleX);
                const cy = Math.floor(citizen.tileY * this.scaleY);

                if (cx < 0 || cx >= this.width || cy < 0 || cy >= this.height) continue;

                // Color based on nation
                const def = NATIONS[citizen.nationId];
                let cr = 255, cg = 255, cb = 255;
                if (def) {
                    const rgb = hexToRgb(def.color);
                    cr = Math.min(255, rgb.r + 100);
                    cg = Math.min(255, rgb.g + 100);
                    cb = Math.min(255, rgb.b + 100);
                }

                const idx = (cy * this.width + cx) * 4;
                data[idx] = cr;
                data[idx + 1] = cg;
                data[idx + 2] = cb;
                data[idx + 3] = 255;
            }
        }

        ctx.putImageData(imgData, 0, 0);

        // Refresh Phaser texture from canvas
        this.scene.textures.get(this.texKey).getSourceImage();
        this.canvasImage.setTexture(this.texKey);
        if (this.scene.textures.get(this.texKey)) {
            this.scene.textures.get(this.texKey).update();
        }

        // Draw viewport and selected marker
        this._drawViewport(gameCamera);
        this._drawSelectedMarker();
    }

    /**
     * Draw the camera viewport rectangle on the minimap.
     * @param {Phaser.Cameras.Scene2D.Camera} gameCamera
     */
    _drawViewport(gameCamera) {
        this.viewRect.clear();

        if (!gameCamera) return;

        const vx = (gameCamera.scrollX / (MAP_WIDTH * TILE_SIZE)) * this.width;
        const vy = (gameCamera.scrollY / (MAP_HEIGHT * TILE_SIZE)) * this.height;
        const vw = (gameCamera.width / gameCamera.zoom / (MAP_WIDTH * TILE_SIZE)) * this.width;
        const vh = (gameCamera.height / gameCamera.zoom / (MAP_HEIGHT * TILE_SIZE)) * this.height;

        this.viewRect.lineStyle(1, 0xffffff, 0.8);
        this.viewRect.strokeRect(vx, vy, vw, vh);
    }

    /**
     * Draw a pulsing marker for the selected entity.
     */
    _drawSelectedMarker() {
        this.selectedMarker.clear();

        if (!this._selectedPos) return;

        const mx = Math.floor(this._selectedPos.x * this.scaleX);
        const my = Math.floor(this._selectedPos.y * this.scaleY);

        // Pulsing circle
        const pulse = Math.sin(Date.now() / 200) * 0.3 + 0.7;
        this.selectedMarker.lineStyle(2, 0xffff00, pulse);
        this.selectedMarker.strokeCircle(mx, my, 4);
    }

    /**
     * Set visibility.
     * @param {boolean} visible
     */
    setVisible(visible) {
        this.container.setVisible(visible);
    }

    /**
     * Clean up.
     */
    destroy() {
        if (this.container) {
            this.container.destroy(true);
            this.container = null;
        }
        if (this.canvas) {
            this.canvas = null;
            this.ctx = null;
        }
    }
}
