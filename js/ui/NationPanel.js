// ============================================================================
// NationPanel.js - Detailed Info Panel for a Selected Nation
// ============================================================================

import { NATIONS, JOBS } from '../config.js';

// Resource display config: label, icon tint color
const RESOURCE_DISPLAY = {
    food:      { label: 'Food',      color: '#66bb6a' },
    wood:      { label: 'Wood',      color: '#8d6e63' },
    stone:     { label: 'Stone',     color: '#bdbdbd' },
    iron:      { label: 'Iron',      color: '#90a4ae' },
    gold:      { label: 'Gold',      color: '#ffd54f' },
    knowledge: { label: 'Knowledge', color: '#7e57c2' },
};

export class NationPanel {
    /**
     * @param {Phaser.Scene} scene
     * @param {number} x - Left edge position
     * @param {number} y - Top edge position
     * @param {number} width
     * @param {number} height
     */
    constructor(scene, x, y, width, height) {
        this.scene = scene;
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;

        // Container holds all panel elements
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

        // Scrollable content offset
        this._scrollY = 0;
        this._contentHeight = 0;

        // Text elements
        this.texts = {};
        this._nationId = null;

        // Build static layout
        this._buildLayout();
    }

    _buildLayout() {
        const pad = 10;
        let yOff = pad;
        const w = this.width;

        // Banner / Nation Name
        this.texts.banner = this.scene.add.graphics();
        this.container.add(this.texts.banner);

        this.texts.name = this.scene.add.text(w / 2, yOff + 14, '', {
            fontFamily: 'monospace',
            fontSize: '14px',
            fill: '#ffffff',
            fontStyle: 'bold',
            align: 'center',
        }).setOrigin(0.5, 0.5);
        this.container.add(this.texts.name);
        yOff += 32;

        // Disposition subtitle
        this.texts.disposition = this.scene.add.text(w / 2, yOff, '', {
            fontFamily: 'monospace',
            fontSize: '10px',
            fill: '#aaaaaa',
            align: 'center',
        }).setOrigin(0.5, 0);
        this.container.add(this.texts.disposition);
        yOff += 18;

        // Separator
        this.texts.sep1 = this._addSeparator(yOff);
        yOff += 6;

        // Population
        this.texts.popLabel = this._addLabel(pad, yOff, 'Population');
        this.texts.popValue = this._addValue(w - pad, yOff);
        yOff += 16;

        // Military
        this.texts.milLabel = this._addLabel(pad, yOff, 'Military');
        this.texts.milValue = this._addValue(w - pad, yOff);
        yOff += 16;

        // Military strength bar
        this.texts.milBarBg = this.scene.add.graphics();
        this.texts.milBarFg = this.scene.add.graphics();
        this.container.add(this.texts.milBarBg);
        this.container.add(this.texts.milBarFg);
        this._milBarY = yOff;
        yOff += 12;

        // Separator
        this.texts.sep2 = this._addSeparator(yOff);
        yOff += 6;

        // Resources header
        this._addLabel(pad, yOff, 'Resources', '#ffffff', '11px');
        yOff += 16;

        // Resource rows
        this.texts.resources = {};
        for (const [type, config] of Object.entries(RESOURCE_DISPLAY)) {
            const dot = this.scene.add.text(pad + 4, yOff + 1, '\u25cf', {
                fontFamily: 'monospace',
                fontSize: '8px',
                fill: config.color,
            }).setOrigin(0, 0);
            this.container.add(dot);

            const label = this._addLabel(pad + 16, yOff, config.label, '#cccccc', '10px');
            const value = this._addValue(w - pad, yOff, '#cccccc', '10px');

            this.texts.resources[type] = { dot, label, value };
            yOff += 14;
        }

        // Separator
        this.texts.sep3 = this._addSeparator(yOff);
        yOff += 6;

        // Buildings header
        this._addLabel(pad, yOff, 'Buildings', '#ffffff', '11px');
        yOff += 16;

        // Buildings list (dynamic - up to 10 rows)
        this.texts.buildings = [];
        for (let i = 0; i < 10; i++) {
            const label = this._addLabel(pad + 8, yOff, '', '#cccccc', '10px');
            const value = this._addValue(w - pad, yOff, '#cccccc', '10px');
            label.setVisible(false);
            value.setVisible(false);
            this.texts.buildings.push({ label, value });
            yOff += 14;
        }

        // Separator
        this.texts.sep4 = this._addSeparator(yOff);
        yOff += 6;

        // Citizens by Job header
        this._addLabel(pad, yOff, 'Citizens by Job', '#ffffff', '11px');
        yOff += 16;

        // Job rows (dynamic - up to 10)
        this.texts.jobs = [];
        for (let i = 0; i < 10; i++) {
            const label = this._addLabel(pad + 8, yOff, '', '#cccccc', '10px');
            const value = this._addValue(w - pad, yOff, '#cccccc', '10px');
            label.setVisible(false);
            value.setVisible(false);
            this.texts.jobs.push({ label, value });
            yOff += 14;
        }

        // Separator
        this.texts.sep5 = this._addSeparator(yOff);
        yOff += 6;

        // Strategy / last decision
        this._addLabel(pad, yOff, 'Current Strategy', '#ffffff', '11px');
        yOff += 16;

        this.texts.strategy = this.scene.add.text(pad + 4, yOff, 'None', {
            fontFamily: 'monospace',
            fontSize: '9px',
            fill: '#aaaaaa',
            wordWrap: { width: this.width - pad * 2 - 8 },
        }).setOrigin(0, 0);
        this.container.add(this.texts.strategy);
        yOff += 50;

        // Separator
        this.texts.sep6 = this._addSeparator(yOff);
        yOff += 6;

        // Diplomacy summary header
        this._addLabel(pad, yOff, 'Diplomatic Stance', '#ffffff', '11px');
        yOff += 16;

        // Diplomacy rows (up to 4)
        this.texts.diplo = [];
        for (let i = 0; i < 4; i++) {
            const label = this._addLabel(pad + 8, yOff, '', '#cccccc', '10px');
            const value = this._addValue(w - pad, yOff, '#cccccc', '10px');
            label.setVisible(false);
            value.setVisible(false);
            this.texts.diplo.push({ label, value });
            yOff += 14;
        }

        this._contentHeight = yOff + pad;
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

    _addValue(x, y, color = '#ffffff', size = '10px') {
        const t = this.scene.add.text(x, y, '', {
            fontFamily: 'monospace',
            fontSize: size,
            fill: color,
        }).setOrigin(1, 0);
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
     * Show the panel with data for a specific nation.
     * @param {object} nationData - From NationManager.getNation()
     * @param {object} [diplomacyInfo] - { otherNationId: diploState }
     */
    show(nationData, diplomacyInfo) {
        if (!nationData) return;
        this._nationId = nationData.id;
        this.container.setVisible(true);
        this.update(nationData, diplomacyInfo);
    }

    /**
     * Hide the panel.
     */
    hide() {
        this.container.setVisible(false);
        this._nationId = null;
    }

    /**
     * Refresh all displayed values.
     * @param {object} nationData
     * @param {object} [diplomacyInfo]
     */
    update(nationData, diplomacyInfo) {
        if (!nationData || !this.container.visible) return;

        const def = NATIONS[nationData.id];
        const colorHex = def ? def.colorHex : '#ffffff';

        // Banner background
        this.texts.banner.clear();
        this.texts.banner.fillStyle(def ? def.color : 0xffffff, 0.15);
        this.texts.banner.fillRoundedRect(0, 0, this.width, 48, { tl: 6, tr: 6, bl: 0, br: 0 });

        // Name
        this.texts.name.setText(nationData.name || 'Unknown');
        this.texts.name.setColor(colorHex);

        // Disposition
        const dispoText = def ? `${def.disposition} / ${def.specialty}` : '';
        this.texts.disposition.setText(dispoText.toUpperCase());

        // Population
        this.texts.popValue.setText(`${nationData.population || 0} / ${nationData.maxPopulation || 10}`);

        // Military
        const mil = nationData.militaryStrength || 0;
        this.texts.milValue.setText(`${mil}`);

        // Military bar
        this.texts.milBarBg.clear();
        this.texts.milBarBg.fillStyle(0x333333, 1);
        this.texts.milBarBg.fillRect(10, this._milBarY, this.width - 20, 6);

        this.texts.milBarFg.clear();
        const milPct = Math.min(mil / 200, 1); // 200 = rough max reference
        const milColor = mil > 100 ? 0xff4444 : mil > 50 ? 0xffaa44 : 0x44aa44;
        this.texts.milBarFg.fillStyle(milColor, 1);
        this.texts.milBarFg.fillRect(10, this._milBarY, (this.width - 20) * milPct, 6);

        // Resources
        const resources = nationData.resources || {};
        const storage = nationData.storage || {};
        for (const [type, config] of Object.entries(RESOURCE_DISPLAY)) {
            const row = this.texts.resources[type];
            if (!row) continue;
            const amount = Math.floor(resources[type] || 0);
            const cap = storage[type] || '?';
            row.value.setText(`${amount} / ${cap}`);
        }

        // Buildings
        const buildingCounts = {};
        for (const b of (nationData.buildings || [])) {
            const name = (b.config && b.config.name) ? b.config.name : (b.type || 'Unknown');
            buildingCounts[name] = (buildingCounts[name] || 0) + 1;
        }
        const buildingEntries = Object.entries(buildingCounts);
        for (let i = 0; i < this.texts.buildings.length; i++) {
            const row = this.texts.buildings[i];
            if (i < buildingEntries.length) {
                row.label.setText(buildingEntries[i][0]);
                row.value.setText(`x${buildingEntries[i][1]}`);
                row.label.setVisible(true);
                row.value.setVisible(true);
            } else {
                row.label.setVisible(false);
                row.value.setVisible(false);
            }
        }

        // Citizens by job
        const jobCounts = {};
        for (const c of (nationData.citizens || [])) {
            if (c.isAlive) {
                const jobName = c.job || JOBS.IDLE;
                jobCounts[jobName] = (jobCounts[jobName] || 0) + 1;
            }
        }
        const jobEntries = Object.entries(jobCounts);
        for (let i = 0; i < this.texts.jobs.length; i++) {
            const row = this.texts.jobs[i];
            if (i < jobEntries.length) {
                row.label.setText(jobEntries[i][0]);
                row.value.setText(`${jobEntries[i][1]}`);
                row.label.setVisible(true);
                row.value.setVisible(true);
            } else {
                row.label.setVisible(false);
                row.value.setVisible(false);
            }
        }

        // Strategy / last decision
        const lastOrder = (nationData.orders && nationData.orders.length > 0)
            ? nationData.orders[nationData.orders.length - 1]
            : null;
        if (lastOrder) {
            const orderText = lastOrder.type
                ? `${lastOrder.type}: ${lastOrder.description || JSON.stringify(lastOrder.params || {})}`
                : JSON.stringify(lastOrder).substring(0, 120);
            this.texts.strategy.setText(orderText);
        } else {
            this.texts.strategy.setText('No recent decisions');
        }

        // Diplomacy summary
        if (diplomacyInfo) {
            const diploEntries = Object.entries(diplomacyInfo).filter(
                ([otherId]) => otherId !== nationData.id
            );
            for (let i = 0; i < this.texts.diplo.length; i++) {
                const row = this.texts.diplo[i];
                if (i < diploEntries.length) {
                    const [otherId, state] = diploEntries[i];
                    const otherDef = NATIONS[otherId];
                    const otherName = otherDef ? otherDef.name : otherId;
                    row.label.setText(otherName);
                    row.value.setText(state);
                    row.value.setColor(this._diploColor(state));
                    row.label.setVisible(true);
                    row.value.setVisible(true);
                } else {
                    row.label.setVisible(false);
                    row.value.setVisible(false);
                }
            }
        }
    }

    _diploColor(state) {
        switch (state) {
            case 'allied':        return '#4CAF50';
            case 'friendly':      return '#8BC34A';
            case 'trade_partner': return '#CDDC39';
            case 'neutral':       return '#ffffff';
            case 'unknown':       return '#888888';
            case 'rival':         return '#FF9800';
            case 'hostile':       return '#FF5722';
            case 'at_war':        return '#f44336';
            default:              return '#ffffff';
        }
    }

    /**
     * @returns {boolean}
     */
    isVisible() {
        return this.container && this.container.visible;
    }

    /**
     * @returns {string|null}
     */
    getCurrentNationId() {
        return this._nationId;
    }

    destroy() {
        if (this.container) {
            this.container.destroy(true);
            this.container = null;
        }
    }
}
