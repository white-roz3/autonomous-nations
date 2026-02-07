// ============================================================================
// DiplomacyPanel.js - Diplomatic Relations Matrix Between All Nations
// ============================================================================

import { NATIONS, DIPLO_STATES } from '../config.js';

// Color mapping for diplomatic states
const DIPLO_COLORS = {
    [DIPLO_STATES.ALLIED]:        { hex: '#4CAF50', int: 0x4CAF50 },
    [DIPLO_STATES.FRIENDLY]:      { hex: '#8BC34A', int: 0x8BC34A },
    [DIPLO_STATES.TRADE_PARTNER]: { hex: '#CDDC39', int: 0xCDDC39 },
    [DIPLO_STATES.NEUTRAL]:       { hex: '#ffffff', int: 0xffffff },
    [DIPLO_STATES.UNKNOWN]:       { hex: '#666666', int: 0x666666 },
    [DIPLO_STATES.RIVAL]:         { hex: '#FF9800', int: 0xFF9800 },
    [DIPLO_STATES.HOSTILE]:       { hex: '#FF5722', int: 0xFF5722 },
    [DIPLO_STATES.AT_WAR]:        { hex: '#f44336', int: 0xf44336 },
};

// Short labels for the matrix cells
const DIPLO_SHORT = {
    [DIPLO_STATES.ALLIED]:        'ALLY',
    [DIPLO_STATES.FRIENDLY]:      'FRND',
    [DIPLO_STATES.TRADE_PARTNER]: 'TRAD',
    [DIPLO_STATES.NEUTRAL]:       'NTRL',
    [DIPLO_STATES.UNKNOWN]:       '????',
    [DIPLO_STATES.RIVAL]:         'RIVL',
    [DIPLO_STATES.HOSTILE]:       'HOST',
    [DIPLO_STATES.AT_WAR]:        'WAR!',
};

export class DiplomacyPanel {
    /**
     * @param {Phaser.Scene} scene
     * @param {number} x
     * @param {number} y
     * @param {number} width
     * @param {number} height
     */
    constructor(scene, x, y, width, height) {
        this.scene = scene;
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;

        this.container = scene.add.container(x, y);
        this.container.setScrollFactor(0);
        this.container.setDepth(1000);
        this.container.setVisible(false);

        // Background
        this.bg = scene.add.graphics();
        this.bg.fillStyle(0x000000, 0.85);
        this.bg.fillRoundedRect(0, 0, width, height, 6);
        this.bg.lineStyle(1, 0xffffff, 0.2);
        this.bg.strokeRoundedRect(0, 0, width, height, 6);
        this.container.add(this.bg);

        this.texts = {};
        this.nationIds = Object.keys(NATIONS);

        this._buildLayout();
    }

    _buildLayout() {
        const pad = 10;
        const w = this.width;
        let yOff = pad;

        // Title
        this.texts.title = this.scene.add.text(w / 2, yOff, 'Diplomacy', {
            fontFamily: 'monospace',
            fontSize: '13px',
            fill: '#ffffff',
            fontStyle: 'bold',
        }).setOrigin(0.5, 0);
        this.container.add(this.texts.title);
        yOff += 22;

        // Separator
        this._addSeparator(yOff);
        yOff += 8;

        // --- Relations Matrix ---
        // Header: "Relations" label
        this._addLabel(pad, yOff, 'Relations Matrix', '#ffffff', '11px');
        yOff += 18;

        // Matrix layout:
        // Columns are spaced evenly. Row 0 = column headers (nation name abbreviations).
        // Rows 1-4 = each nation's relations.
        const cellW = Math.floor((w - pad * 2 - 50) / this.nationIds.length); // space for row labels
        const cellH = 20;
        const matrixX = pad + 50; // left margin for row labels

        // Column headers
        this.texts.colHeaders = [];
        for (let c = 0; c < this.nationIds.length; c++) {
            const nDef = NATIONS[this.nationIds[c]];
            const abbr = nDef ? nDef.name.substring(0, 4).toUpperCase() : '????';
            const t = this.scene.add.text(matrixX + c * cellW + cellW / 2, yOff, abbr, {
                fontFamily: 'monospace',
                fontSize: '8px',
                fill: nDef ? nDef.colorHex : '#ffffff',
                align: 'center',
            }).setOrigin(0.5, 0);
            this.container.add(t);
            this.texts.colHeaders.push(t);
        }
        yOff += 16;

        // Matrix cells
        this.texts.matrixBgs = this.scene.add.graphics();
        this.container.add(this.texts.matrixBgs);

        this.texts.matrixCells = [];
        this.texts.rowLabels = [];

        for (let r = 0; r < this.nationIds.length; r++) {
            const nDef = NATIONS[this.nationIds[r]];
            const rowLabel = this.scene.add.text(pad, yOff + r * cellH + cellH / 2, nDef ? nDef.name.substring(0, 5) : '???', {
                fontFamily: 'monospace',
                fontSize: '8px',
                fill: nDef ? nDef.colorHex : '#ffffff',
            }).setOrigin(0, 0.5);
            this.container.add(rowLabel);
            this.texts.rowLabels.push(rowLabel);

            const row = [];
            for (let c = 0; c < this.nationIds.length; c++) {
                const cellText = this.scene.add.text(
                    matrixX + c * cellW + cellW / 2,
                    yOff + r * cellH + cellH / 2,
                    '',
                    {
                        fontFamily: 'monospace',
                        fontSize: '7px',
                        fill: '#ffffff',
                        align: 'center',
                    }
                ).setOrigin(0.5, 0.5);
                this.container.add(cellText);
                row.push(cellText);
            }
            this.texts.matrixCells.push(row);
        }

        this._matrixY = yOff;
        this._matrixX = matrixX;
        this._cellW = cellW;
        this._cellH = cellH;

        yOff += this.nationIds.length * cellH + 8;

        // Separator
        this._addSeparator(yOff);
        yOff += 8;

        // --- Legend ---
        this._addLabel(pad, yOff, 'Legend', '#ffffff', '10px');
        yOff += 14;

        const legendItems = [
            { state: DIPLO_STATES.ALLIED,        label: 'Allied' },
            { state: DIPLO_STATES.FRIENDLY,      label: 'Friendly' },
            { state: DIPLO_STATES.TRADE_PARTNER, label: 'Trade' },
            { state: DIPLO_STATES.NEUTRAL,       label: 'Neutral' },
            { state: DIPLO_STATES.UNKNOWN,       label: 'Unknown' },
            { state: DIPLO_STATES.RIVAL,         label: 'Rival' },
            { state: DIPLO_STATES.HOSTILE,       label: 'Hostile' },
            { state: DIPLO_STATES.AT_WAR,        label: 'At War' },
        ];

        // Two columns
        const colWidth = Math.floor((w - pad * 2) / 2);
        for (let i = 0; i < legendItems.length; i++) {
            const col = i % 2;
            const row = Math.floor(i / 2);
            const lx = pad + col * colWidth;
            const ly = yOff + row * 12;

            const dc = DIPLO_COLORS[legendItems[i].state] || { hex: '#ffffff' };

            // Colored dot
            const dot = this.scene.add.text(lx, ly, '\u25a0', {
                fontFamily: 'monospace',
                fontSize: '8px',
                fill: dc.hex,
            }).setOrigin(0, 0);
            this.container.add(dot);

            const label = this.scene.add.text(lx + 12, ly, legendItems[i].label, {
                fontFamily: 'monospace',
                fontSize: '8px',
                fill: '#aaaaaa',
            }).setOrigin(0, 0);
            this.container.add(label);
        }
        yOff += Math.ceil(legendItems.length / 2) * 12 + 8;

        // Separator
        this._addSeparator(yOff);
        yOff += 8;

        // --- Active Trade Routes ---
        this._addLabel(pad, yOff, 'Active Trade Routes', '#ffffff', '11px');
        yOff += 16;

        this.texts.trades = [];
        for (let i = 0; i < 5; i++) {
            const t = this.scene.add.text(pad + 4, yOff, '', {
                fontFamily: 'monospace',
                fontSize: '8px',
                fill: '#cddc39',
            }).setOrigin(0, 0);
            t.setVisible(false);
            this.container.add(t);
            this.texts.trades.push(t);
            yOff += 14;
        }

        // --- Active Wars ---
        this._addSeparator(yOff);
        yOff += 8;

        this._addLabel(pad, yOff, 'Active Wars', '#ffffff', '11px');
        yOff += 16;

        this.texts.wars = [];
        for (let i = 0; i < 4; i++) {
            const t = this.scene.add.text(pad + 4, yOff, '', {
                fontFamily: 'monospace',
                fontSize: '9px',
                fill: '#f44336',
                fontStyle: 'bold',
            }).setOrigin(0, 0);
            t.setVisible(false);
            this.container.add(t);
            this.texts.wars.push(t);
            yOff += 14;
        }

        // Separator
        this._addSeparator(yOff);
        yOff += 8;

        // --- Recent Diplomatic Events ---
        this._addLabel(pad, yOff, 'Recent Events', '#ffffff', '11px');
        yOff += 16;

        this.texts.events = [];
        for (let i = 0; i < 6; i++) {
            const t = this.scene.add.text(pad + 4, yOff, '', {
                fontFamily: 'monospace',
                fontSize: '8px',
                fill: '#aaaaaa',
                wordWrap: { width: w - pad * 2 - 8 },
            }).setOrigin(0, 0);
            t.setVisible(false);
            this.container.add(t);
            this.texts.events.push(t);
            yOff += 18;
        }
    }

    _addLabel(x, y, text, color = '#888888', size = '10px') {
        const t = this.scene.add.text(x, y, text, {
            fontFamily: 'monospace',
            fontSize: size,
            fill: color,
        }).setOrigin(0, 0);
        this.container.add(t);
        return t;
    }

    _addSeparator(y) {
        const g = this.scene.add.graphics();
        g.lineStyle(1, 0xffffff, 0.1);
        g.lineBetween(10, y, this.width - 10, y);
        this.container.add(g);
        return g;
    }

    /**
     * Show the panel.
     * @param {DiplomacyManager} diplomacyManager
     * @param {Array} [recentEvents] - Array of recent diplomatic event objects
     */
    show(diplomacyManager, recentEvents) {
        this.container.setVisible(true);
        this.update(diplomacyManager, recentEvents);
    }

    /**
     * Hide the panel.
     */
    hide() {
        this.container.setVisible(false);
    }

    /**
     * Refresh all values.
     * @param {DiplomacyManager} diplomacyManager
     * @param {Array} [recentEvents]
     */
    update(diplomacyManager, recentEvents) {
        if (!diplomacyManager || !this.container.visible) return;

        // Update matrix
        this.texts.matrixBgs.clear();

        for (let r = 0; r < this.nationIds.length; r++) {
            for (let c = 0; c < this.nationIds.length; c++) {
                const cellText = this.texts.matrixCells[r][c];
                const cellX = this._matrixX + c * this._cellW;
                const cellY = this._matrixY + r * this._cellH;

                if (r === c) {
                    // Self - diagonal
                    cellText.setText('SELF');
                    cellText.setColor('#555555');
                    this.texts.matrixBgs.fillStyle(0x222222, 0.5);
                    this.texts.matrixBgs.fillRect(cellX, cellY, this._cellW, this._cellH);
                } else {
                    const state = diplomacyManager.getRelation(this.nationIds[r], this.nationIds[c]);
                    const dc = DIPLO_COLORS[state] || { hex: '#ffffff', int: 0xffffff };
                    const shortLabel = DIPLO_SHORT[state] || state.substring(0, 4).toUpperCase();

                    cellText.setText(shortLabel);
                    cellText.setColor(dc.hex);

                    // Background tint
                    this.texts.matrixBgs.fillStyle(dc.int, 0.12);
                    this.texts.matrixBgs.fillRect(cellX, cellY, this._cellW, this._cellH);
                }

                // Cell border
                this.texts.matrixBgs.lineStyle(1, 0xffffff, 0.05);
                this.texts.matrixBgs.strokeRect(cellX, cellY, this._cellW, this._cellH);
            }
        }

        // Active trade routes
        const activeTrades = [];
        if (diplomacyManager.trades) {
            for (const [, trade] of diplomacyManager.trades) {
                if (trade.status === 'accepted' || trade.status === 'pending') {
                    const fromDef = NATIONS[trade.from];
                    const toDef = NATIONS[trade.to];
                    const fromName = fromDef ? fromDef.name : trade.from;
                    const toName = toDef ? toDef.name : trade.to;
                    const offerStr = Object.entries(trade.offer || {}).map(([k, v]) => `${v} ${k}`).join(', ');
                    const reqStr = Object.entries(trade.request || {}).map(([k, v]) => `${v} ${k}`).join(', ');
                    activeTrades.push(
                        `${fromName} -> ${toName}: ${offerStr} for ${reqStr} [${trade.status}]`
                    );
                }
            }
        }
        for (let i = 0; i < this.texts.trades.length; i++) {
            if (i < activeTrades.length) {
                this.texts.trades[i].setText(activeTrades[i]);
                this.texts.trades[i].setVisible(true);
            } else {
                this.texts.trades[i].setVisible(false);
            }
        }
        if (activeTrades.length === 0 && this.texts.trades.length > 0) {
            this.texts.trades[0].setText('No active trades');
            this.texts.trades[0].setColor('#555555');
            this.texts.trades[0].setVisible(true);
        }

        // Active wars
        const wars = diplomacyManager.getAllWars ? diplomacyManager.getAllWars() : [];
        for (let i = 0; i < this.texts.wars.length; i++) {
            if (i < wars.length) {
                const aDef = NATIONS[wars[i].nationA];
                const bDef = NATIONS[wars[i].nationB];
                const aName = aDef ? aDef.name : wars[i].nationA;
                const bName = bDef ? bDef.name : wars[i].nationB;
                this.texts.wars[i].setText(`\u2694 ${aName} vs ${bName}`);
                this.texts.wars[i].setVisible(true);
            } else {
                this.texts.wars[i].setVisible(false);
            }
        }
        if (wars.length === 0 && this.texts.wars.length > 0) {
            this.texts.wars[0].setText('Peace reigns... for now');
            this.texts.wars[0].setColor('#555555');
            this.texts.wars[0].setStyle({ fontStyle: '' });
            this.texts.wars[0].setVisible(true);
        }

        // Recent events
        const events = recentEvents || [];
        const displayEvents = events.slice(-6).reverse();
        for (let i = 0; i < this.texts.events.length; i++) {
            if (i < displayEvents.length) {
                const evt = displayEvents[i];
                let text = '';
                if (typeof evt === 'string') {
                    text = evt;
                } else if (evt.text) {
                    text = evt.text;
                } else if (evt.event) {
                    text = `${evt.event}: ${JSON.stringify(evt.data || {}).substring(0, 60)}`;
                }
                this.texts.events[i].setText(text);
                this.texts.events[i].setVisible(true);
            } else {
                this.texts.events[i].setVisible(false);
            }
        }
    }

    /**
     * @returns {boolean}
     */
    isVisible() {
        return this.container && this.container.visible;
    }

    destroy() {
        if (this.container) {
            this.container.destroy(true);
            this.container = null;
        }
    }
}
