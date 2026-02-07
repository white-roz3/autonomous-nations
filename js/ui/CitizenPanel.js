// ============================================================================
// CitizenPanel.js - Detailed Info Panel for a Selected Citizen
// ============================================================================

import { NATIONS, NEEDS } from '../config.js';

export class CitizenPanel {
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
        this._citizenRef = null;

        this._buildLayout();
    }

    _buildLayout() {
        const pad = 10;
        const w = this.width;
        let yOff = pad;

        // --- Header section: portrait placeholder + name + nation badge ---
        // Portrait frame
        this.texts.portraitBg = this.scene.add.graphics();
        this.texts.portraitBg.fillStyle(0x222222, 1);
        this.texts.portraitBg.fillRect(pad, yOff, 36, 36);
        this.texts.portraitBg.lineStyle(1, 0x555555, 1);
        this.texts.portraitBg.strokeRect(pad, yOff, 36, 36);
        this.container.add(this.texts.portraitBg);

        // Portrait sprite placeholder (will show character idle frame)
        this.texts.portrait = this.scene.add.text(pad + 18, yOff + 18, '?', {
            fontFamily: 'monospace',
            fontSize: '18px',
            fill: '#666666',
        }).setOrigin(0.5, 0.5);
        this.container.add(this.texts.portrait);

        // Name
        this.texts.name = this.scene.add.text(pad + 44, yOff + 2, '', {
            fontFamily: 'monospace',
            fontSize: '13px',
            fill: '#ffffff',
            fontStyle: 'bold',
        }).setOrigin(0, 0);
        this.container.add(this.texts.name);

        // Nation badge
        this.texts.nationBadgeBg = this.scene.add.graphics();
        this.container.add(this.texts.nationBadgeBg);

        this.texts.nationBadge = this.scene.add.text(pad + 44, yOff + 18, '', {
            fontFamily: 'monospace',
            fontSize: '9px',
            fill: '#ffffff',
        }).setOrigin(0, 0);
        this.container.add(this.texts.nationBadge);

        // Job title
        this.texts.job = this.scene.add.text(pad + 44, yOff + 30, '', {
            fontFamily: 'monospace',
            fontSize: '9px',
            fill: '#aaaaaa',
        }).setOrigin(0, 0);
        this.container.add(this.texts.job);

        yOff += 44;

        // Separator
        this._addSeparator(yOff);
        yOff += 8;

        // --- Stats section: HP, Hunger, Rest bars ---
        this._addLabel(pad, yOff, 'Stats', '#ffffff', '11px');
        yOff += 16;

        // HP bar
        this.texts.hpLabel = this._addLabel(pad + 4, yOff, 'HP', '#cccccc', '9px');
        this.texts.hpValue = this._addValue(w - pad, yOff, '#cccccc', '9px');
        yOff += 12;
        this.texts.hpBarBg = this.scene.add.graphics();
        this.texts.hpBarFg = this.scene.add.graphics();
        this.container.add(this.texts.hpBarBg);
        this.container.add(this.texts.hpBarFg);
        this._hpBarY = yOff;
        yOff += 10;

        // Hunger bar
        this.texts.hungerLabel = this._addLabel(pad + 4, yOff, 'Hunger', '#cccccc', '9px');
        this.texts.hungerValue = this._addValue(w - pad, yOff, '#cccccc', '9px');
        yOff += 12;
        this.texts.hungerBarBg = this.scene.add.graphics();
        this.texts.hungerBarFg = this.scene.add.graphics();
        this.container.add(this.texts.hungerBarBg);
        this.container.add(this.texts.hungerBarFg);
        this._hungerBarY = yOff;
        yOff += 10;

        // Rest bar
        this.texts.restLabel = this._addLabel(pad + 4, yOff, 'Rest', '#cccccc', '9px');
        this.texts.restValue = this._addValue(w - pad, yOff, '#cccccc', '9px');
        yOff += 12;
        this.texts.restBarBg = this.scene.add.graphics();
        this.texts.restBarFg = this.scene.add.graphics();
        this.container.add(this.texts.restBarBg);
        this.container.add(this.texts.restBarFg);
        this._restBarY = yOff;
        yOff += 12;

        // Separator
        this._addSeparator(yOff);
        yOff += 8;

        // --- Inventory ---
        this._addLabel(pad, yOff, 'Inventory', '#ffffff', '11px');
        yOff += 16;

        this.texts.inventory = this.scene.add.text(pad + 4, yOff, 'Empty', {
            fontFamily: 'monospace',
            fontSize: '9px',
            fill: '#aaaaaa',
            wordWrap: { width: w - pad * 2 - 8 },
        }).setOrigin(0, 0);
        this.container.add(this.texts.inventory);
        yOff += 28;

        // Separator
        this._addSeparator(yOff);
        yOff += 8;

        // --- Current Task / State ---
        this._addLabel(pad, yOff, 'Current Task', '#ffffff', '11px');
        yOff += 16;

        this.texts.task = this.scene.add.text(pad + 4, yOff, 'Idle', {
            fontFamily: 'monospace',
            fontSize: '9px',
            fill: '#ffd54f',
            wordWrap: { width: w - pad * 2 - 8 },
        }).setOrigin(0, 0);
        this.container.add(this.texts.task);
        yOff += 26;

        // Separator
        this._addSeparator(yOff);
        yOff += 8;

        // --- Recent Thoughts ---
        this._addLabel(pad, yOff, 'Recent Thoughts', '#ffffff', '11px');
        yOff += 16;

        this.texts.thoughts = [];
        for (let i = 0; i < 5; i++) {
            const t = this.scene.add.text(pad + 4, yOff, '', {
                fontFamily: 'monospace',
                fontSize: '8px',
                fill: '#bbbbbb',
                wordWrap: { width: w - pad * 2 - 8 },
            }).setOrigin(0, 0);
            t.setVisible(false);
            this.container.add(t);
            this.texts.thoughts.push(t);
            yOff += 22;
        }

        // Separator
        this._addSeparator(yOff);
        yOff += 8;

        // --- Soul Summary ---
        this._addLabel(pad, yOff, 'Soul', '#ffffff', '11px');
        yOff += 16;

        this.texts.personality = this.scene.add.text(pad + 4, yOff, '', {
            fontFamily: 'monospace',
            fontSize: '9px',
            fill: '#ce93d8',
            wordWrap: { width: w - pad * 2 - 8 },
        }).setOrigin(0, 0);
        this.container.add(this.texts.personality);
        yOff += 16;

        this.texts.goals = this.scene.add.text(pad + 4, yOff, '', {
            fontFamily: 'monospace',
            fontSize: '8px',
            fill: '#aaaaaa',
            wordWrap: { width: w - pad * 2 - 8 },
        }).setOrigin(0, 0);
        this.container.add(this.texts.goals);
        yOff += 28;

        // Separator
        this._addSeparator(yOff);
        yOff += 8;

        // --- Memory Highlights ---
        this._addLabel(pad, yOff, 'Memory Highlights', '#ffffff', '11px');
        yOff += 16;

        this.texts.memories = [];
        for (let i = 0; i < 3; i++) {
            const t = this.scene.add.text(pad + 4, yOff, '', {
                fontFamily: 'monospace',
                fontSize: '8px',
                fill: '#90caf9',
                wordWrap: { width: w - pad * 2 - 8 },
            }).setOrigin(0, 0);
            t.setVisible(false);
            this.container.add(t);
            this.texts.memories.push(t);
            yOff += 20;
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

    _drawBar(bgGraphics, fgGraphics, y, pct, fgColor) {
        const barX = 14;
        const barW = this.width - 28;
        const barH = 5;

        bgGraphics.clear();
        bgGraphics.fillStyle(0x333333, 1);
        bgGraphics.fillRect(barX, y, barW, barH);

        fgGraphics.clear();
        fgGraphics.fillStyle(fgColor, 1);
        fgGraphics.fillRect(barX, y, barW * Math.max(0, Math.min(1, pct)), barH);
    }

    /**
     * Show the panel with citizen data.
     * @param {Citizen} citizen
     */
    show(citizen) {
        if (!citizen) return;
        this._citizenRef = citizen;
        this.container.setVisible(true);
        this.update(citizen);
    }

    /**
     * Hide the panel.
     */
    hide() {
        this.container.setVisible(false);
        this._citizenRef = null;
    }

    /**
     * Refresh all displayed values.
     * @param {Citizen} citizen
     */
    update(citizen) {
        if (!citizen || !this.container.visible) return;

        const def = NATIONS[citizen.nationId];
        const colorHex = def ? def.colorHex : '#ffffff';

        // Name
        this.texts.name.setText(citizen.name || 'Unknown Citizen');

        // Portrait text fallback
        const initial = citizen.name ? citizen.name.charAt(0).toUpperCase() : '?';
        this.texts.portrait.setText(initial);
        this.texts.portrait.setColor(colorHex);

        // Nation badge
        const nationName = def ? def.name : citizen.nationId;
        this.texts.nationBadge.setText(nationName);

        this.texts.nationBadgeBg.clear();
        this.texts.nationBadgeBg.fillStyle(def ? def.color : 0x444444, 0.3);
        const badgeW = this.texts.nationBadge.width + 8;
        this.texts.nationBadgeBg.fillRoundedRect(
            this.texts.nationBadge.x - 4,
            this.texts.nationBadge.y - 1,
            badgeW, 13, 3
        );

        // Job
        const jobText = citizen.job ? citizen.job.charAt(0).toUpperCase() + citizen.job.slice(1) : 'Idle';
        this.texts.job.setText(`Job: ${jobText}`);

        // Stats
        const hpPct = citizen.hp / citizen.maxHp;
        this.texts.hpValue.setText(`${Math.ceil(citizen.hp)} / ${citizen.maxHp}`);
        const hpColor = hpPct > 0.6 ? 0x4caf50 : hpPct > 0.3 ? 0xff9800 : 0xf44336;
        this._drawBar(this.texts.hpBarBg, this.texts.hpBarFg, this._hpBarY, hpPct, hpColor);

        const hungerPct = (citizen.needs ? citizen.needs.hunger : 100) / NEEDS.HUNGER_MAX;
        this.texts.hungerValue.setText(`${Math.ceil(citizen.needs ? citizen.needs.hunger : 0)} / ${NEEDS.HUNGER_MAX}`);
        const hungerColor = hungerPct > 0.5 ? 0x66bb6a : hungerPct > 0.2 ? 0xffa726 : 0xef5350;
        this._drawBar(this.texts.hungerBarBg, this.texts.hungerBarFg, this._hungerBarY, hungerPct, hungerColor);

        const restPct = (citizen.needs ? citizen.needs.rest : 100) / NEEDS.REST_MAX;
        this.texts.restValue.setText(`${Math.ceil(citizen.needs ? citizen.needs.rest : 0)} / ${NEEDS.REST_MAX}`);
        const restColor = restPct > 0.5 ? 0x42a5f5 : restPct > 0.2 ? 0xffa726 : 0xef5350;
        this._drawBar(this.texts.restBarBg, this.texts.restBarFg, this._restBarY, restPct, restColor);

        // Inventory
        const inv = citizen.inventory || {};
        const invItems = Object.entries(inv).filter(([, v]) => v > 0);
        if (invItems.length === 0) {
            this.texts.inventory.setText('Empty');
        } else {
            this.texts.inventory.setText(invItems.map(([k, v]) => `${k}: ${v}`).join('  '));
        }

        // Current task / state
        const stateText = citizen.state || 'idle';
        const targetText = citizen.targetEntity
            ? ` -> ${citizen.targetEntity.type || citizen.targetEntity.name || 'target'}`
            : '';
        this.texts.task.setText(`${stateText}${targetText}`);

        // Recent thoughts (last 5)
        const thoughts = citizen.thoughts || [];
        const recentThoughts = thoughts.slice(-5).reverse();
        for (let i = 0; i < this.texts.thoughts.length; i++) {
            if (i < recentThoughts.length) {
                // Truncate to fit
                const text = recentThoughts[i].length > 60
                    ? recentThoughts[i].substring(0, 57) + '...'
                    : recentThoughts[i];
                this.texts.thoughts[i].setText(`"${text}"`);
                this.texts.thoughts[i].setVisible(true);
                // Fade older thoughts
                this.texts.thoughts[i].setAlpha(1 - i * 0.15);
            } else {
                this.texts.thoughts[i].setVisible(false);
            }
        }

        // Soul summary
        const agent = citizen.agent;
        const soul = agent && agent.soul ? agent.soul : null;
        if (soul) {
            const traits = soul.personality
                ? (Array.isArray(soul.personality) ? soul.personality.join(', ') : soul.personality)
                : 'unknown';
            this.texts.personality.setText(`Traits: ${traits}`);

            const goalText = soul.primaryGoal
                ? `Goal: ${soul.primaryGoal.substring(0, 80)}`
                : '';
            this.texts.goals.setText(goalText);
        } else {
            this.texts.personality.setText('Traits: not yet assigned');
            this.texts.goals.setText('');
        }

        // Memory highlights
        const memory = agent && agent.memory ? agent.memory : null;
        if (memory && typeof memory.getRecentMemories === 'function') {
            const recentMem = memory.getRecentMemories(3);
            for (let i = 0; i < this.texts.memories.length; i++) {
                if (i < recentMem.length) {
                    const memText = recentMem[i].description || recentMem[i].text || JSON.stringify(recentMem[i]);
                    const truncated = memText.length > 55 ? memText.substring(0, 52) + '...' : memText;
                    this.texts.memories[i].setText(`\u2022 ${truncated}`);
                    this.texts.memories[i].setVisible(true);
                } else {
                    this.texts.memories[i].setVisible(false);
                }
            }
        } else {
            // Try agent.memories array fallback
            const memArray = (agent && agent.memories) ? agent.memories : [];
            const lastThree = memArray.slice(-3).reverse();
            for (let i = 0; i < this.texts.memories.length; i++) {
                if (i < lastThree.length) {
                    const memText = lastThree[i].description || lastThree[i].text || String(lastThree[i]);
                    const truncated = memText.length > 55 ? memText.substring(0, 52) + '...' : memText;
                    this.texts.memories[i].setText(`\u2022 ${truncated}`);
                    this.texts.memories[i].setVisible(true);
                } else {
                    this.texts.memories[i].setVisible(false);
                }
            }
        }
    }

    /**
     * @returns {boolean}
     */
    isVisible() {
        return this.container && this.container.visible;
    }

    /**
     * @returns {Citizen|null}
     */
    getCurrentCitizen() {
        return this._citizenRef;
    }

    destroy() {
        if (this.container) {
            this.container.destroy(true);
            this.container = null;
        }
    }
}
