// ============================================================================
// NationUIScene.js - UI Overlay for the Detailed Nation View
// ============================================================================
//
// Displays an overlay HUD when viewing a single nation up close. Provides:
//   1. Top header bar with nation name, color indicator, and resource stats
//   2. Scrollable citizen list panel (left side)
//   3. Selected entity detail panel (right side)
//   4. Event log (bottom)
//   5. Back-to-World button
//
// Reads all data from SimulationScene via its public API. Launched alongside
// NationScene by WorldScene.enterNation().
// ============================================================================

import { NATIONS, JOBS } from '../config.js';
import { eventBus, EVENTS } from '../systems/EventBus.js';

// ============================================================================
// Layout Constants
// ============================================================================

const TOP_BAR_HEIGHT = 40;
const CITIZEN_PANEL_WIDTH = 200;
const DETAIL_PANEL_WIDTH = 220;
const EVENT_LOG_HEIGHT = 100;
const FONT_FAMILY = 'monospace';
const BG_COLOR = 0x000000;
const BG_ALPHA = 0.7;
const TEXT_COLOR = '#ffffff';
const TEXT_DIM = '#aaaaaa';
const TEXT_MUTED = '#666666';
const UPDATE_INTERVAL = 500; // ms between UI refreshes

// Resource display symbols and colors
const RESOURCE_DISPLAY = {
    food:  { symbol: 'F', color: '#8BC34A' },
    wood:  { symbol: 'W', color: '#8D6E63' },
    stone: { symbol: 'S', color: '#9E9E9E' },
    iron:  { symbol: 'I', color: '#78909C' },
    gold:  { symbol: 'G', color: '#FFD54F' },
};

// Job badge colors
const JOB_COLORS = {
    [JOBS.IDLE]:       '#666666',
    [JOBS.FARMER]:     '#8BC34A',
    [JOBS.MINER]:      '#9E9E9E',
    [JOBS.LUMBERJACK]: '#8D6E63',
    [JOBS.HUNTER]:     '#FF7043',
    [JOBS.FISHER]:     '#42A5F5',
    [JOBS.BUILDER]:    '#FFA726',
    [JOBS.SOLDIER]:    '#EF5350',
    [JOBS.TRADER]:     '#FFD54F',
    [JOBS.SCHOLAR]:    '#AB47BC',
};

// ============================================================================
// NationUIScene
// ============================================================================

export class NationUIScene extends Phaser.Scene {
    constructor() {
        super({ key: 'NationUIScene' });

        this.nationId = null;
        this.sim = null;
        this.nationScene = null;

        // UI containers
        this._topBar = null;
        this._citizenPanel = null;
        this._detailPanel = null;
        this._eventLog = null;

        // Top bar text references
        this._nationNameText = null;
        this._nationColorCircle = null;
        this._statTexts = {};
        this._backButton = null;
        this._backButtonBg = null;
        this._backButtonZone = null;

        // Citizen list state
        this._citizenEntries = [];     // { container, nameText, jobText, hpBar, hungerDot, restDot, citizenId }
        this._citizenScrollOffset = 0;
        this._citizenListMask = null;
        this._citizenListContainer = null;
        this._citizenTitleText = null;
        this._maxVisibleCitizens = 0;
        this._citizenEntryHeight = 36;

        // Detail panel state
        this._selectedEntityId = null;
        this._selectedEntityType = null; // 'citizen' | 'building'
        this._detailContainer = null;
        this._detailVisible = false;

        // Event log state
        this._eventEntries = [];
        this._maxEventEntries = 50;
        this._eventLogContainer = null;
        this._eventLogMask = null;
        this._eventScrollOffset = 0;

        // Update throttle
        this._lastUpdateTime = 0;

        // Event listener cleanup references
        this._eventUnsubscribers = [];
    }

    // ========================================================================
    // Lifecycle
    // ========================================================================

    init(data) {
        this.nationId = data.nationId;
    }

    create() {
        this.sim = this.scene.get('SimulationScene');
        this.nationScene = this.scene.get('NationScene');

        // Fix camera so UI stays in place
        this.cameras.main.setScroll(0, 0);

        const W = this.cameras.main.width;
        const H = this.cameras.main.height;

        // Build UI components
        this._createTopBar(W);
        this._createCitizenPanel(W, H);
        this._createDetailPanel(W, H);
        this._createEventLog(W, H);

        // Bring this scene to front so it renders above NationScene
        this.scene.bringToTop('NationUIScene');

        // Subscribe to events
        this._subscribeEvents();

        // Handle window resize
        this._resizeHandler = (gameSize) => {
            this._onResize(gameSize.width, gameSize.height);
        };
        this.scale.on('resize', this._resizeHandler);

        // Register shutdown cleanup (called when scene.stop() is invoked)
        this.events.once('shutdown', this.shutdown, this);

        console.log(`[NationUIScene] UI overlay created for nation: ${this.nationId}`);
    }

    update(time, delta) {
        // Throttle updates to every UPDATE_INTERVAL ms
        if (time - this._lastUpdateTime < UPDATE_INTERVAL) return;
        this._lastUpdateTime = time;

        if (!this.sim) return;

        this._refreshTopBar();
        this._refreshCitizenList();

        if (this._detailVisible && this._selectedEntityId) {
            this._refreshDetailPanel();
        }
    }

    // ========================================================================
    // Top Header Bar
    // ========================================================================

    _createTopBar(width) {
        this._topBar = this.add.container(0, 0).setDepth(1000).setScrollFactor(0);

        // Background
        const bg = this.add.graphics();
        bg.fillStyle(BG_COLOR, 0.85);
        bg.fillRect(0, 0, width, TOP_BAR_HEIGHT);
        bg.lineStyle(1, 0xffffff, 0.1);
        bg.lineBetween(0, TOP_BAR_HEIGHT, width, TOP_BAR_HEIGHT);
        this._topBar.add(bg);

        const nationDef = NATIONS[this.nationId];
        const nationColor = nationDef ? nationDef.colorHex : '#ffffff';

        // Nation color indicator circle
        this._nationColorCircle = this.add.graphics();
        this._nationColorCircle.fillStyle(nationDef ? nationDef.color : 0xffffff, 1);
        this._nationColorCircle.fillCircle(16, 20, 8);
        this._nationColorCircle.lineStyle(1, 0xffffff, 0.5);
        this._nationColorCircle.strokeCircle(16, 20, 8);
        this._topBar.add(this._nationColorCircle);

        // Nation name
        this._nationNameText = this.add.text(30, 6, nationDef ? nationDef.name : 'Unknown', {
            fontFamily: FONT_FAMILY,
            fontSize: '14px',
            fill: nationColor,
            fontStyle: 'bold',
        });
        this._topBar.add(this._nationNameText);

        // Stats row (below nation name)
        const statsX = 30;
        const statsY = 24;
        const resources = ['food', 'wood', 'stone', 'iron', 'gold'];
        let offsetX = statsX;

        // Population
        this._statTexts.population = this.add.text(offsetX, statsY, 'Pop: 0/0', {
            fontFamily: FONT_FAMILY,
            fontSize: '9px',
            fill: TEXT_DIM,
        });
        this._topBar.add(this._statTexts.population);
        offsetX += 70;

        // Resource stats
        for (const resKey of resources) {
            const display = RESOURCE_DISPLAY[resKey];

            // Colored rectangle indicator
            const indicator = this.add.graphics();
            const hexColor = parseInt(display.color.replace('#', ''), 16);
            indicator.fillStyle(hexColor, 1);
            indicator.fillRect(offsetX, statsY + 2, 6, 6);
            this._topBar.add(indicator);

            const resText = this.add.text(offsetX + 9, statsY, `${display.symbol}:0`, {
                fontFamily: FONT_FAMILY,
                fontSize: '9px',
                fill: display.color,
            });
            this._topBar.add(resText);
            this._statTexts[resKey] = resText;
            offsetX += 48;
        }

        // Back to World button (right side) — standalone, outside container for reliable input
        const btnWidth = 120;
        const btnHeight = 28;
        const btnX = width - btnWidth - 10;
        const btnY = 7;

        const btnBg = this.add.graphics();
        this._backButtonBg = btnBg;
        btnBg.setScrollFactor(0).setDepth(1001);
        btnBg.fillStyle(0x333333, 0.9);
        btnBg.fillRoundedRect(btnX, btnY, btnWidth, btnHeight, 4);
        btnBg.lineStyle(1, 0xffffff, 0.3);
        btnBg.strokeRoundedRect(btnX, btnY, btnWidth, btnHeight, 4);

        this._backButton = this.add.text(btnX + btnWidth / 2, btnY + btnHeight / 2, '\u2190 Back to World', {
            fontFamily: FONT_FAMILY,
            fontSize: '11px',
            fill: TEXT_COLOR,
            fontStyle: 'bold',
        }).setOrigin(0.5, 0.5).setScrollFactor(0).setDepth(1002);

        // Interactive zone — standalone, not in container, for reliable click detection
        const btnZone = this.add.zone(btnX + btnWidth / 2, btnY + btnHeight / 2, btnWidth, btnHeight)
            .setScrollFactor(0).setDepth(1003)
            .setInteractive({ useHandCursor: true });
        this._backButtonZone = btnZone;

        btnZone.on('pointerdown', () => {
            this._returnToWorld();
        });
        btnZone.on('pointerover', () => {
            this._backButton.setColor('#ffcc00');
            btnBg.clear();
            btnBg.fillStyle(0x555555, 0.95);
            btnBg.fillRoundedRect(btnX, btnY, btnWidth, btnHeight, 4);
            btnBg.lineStyle(1, 0xffcc00, 0.5);
            btnBg.strokeRoundedRect(btnX, btnY, btnWidth, btnHeight, 4);
        });
        btnZone.on('pointerout', () => {
            this._backButton.setColor(TEXT_COLOR);
            btnBg.clear();
            btnBg.fillStyle(0x333333, 0.9);
            btnBg.fillRoundedRect(btnX, btnY, btnWidth, btnHeight, 4);
            btnBg.lineStyle(1, 0xffffff, 0.3);
            btnBg.strokeRoundedRect(btnX, btnY, btnWidth, btnHeight, 4);
        });
    }

    _refreshTopBar() {
        const summary = this.sim.getNationSummary(this.nationId);
        if (!summary) return;

        this._statTexts.population.setText(`Pop: ${summary.population}/${summary.maxPopulation}`);

        const res = summary.resources;
        for (const resKey of ['food', 'wood', 'stone', 'iron', 'gold']) {
            const display = RESOURCE_DISPLAY[resKey];
            const val = Math.floor(res[resKey] || 0);
            this._statTexts[resKey].setText(`${display.symbol}:${val}`);
        }
    }

    // ========================================================================
    // Citizen List Panel (Left Side)
    // ========================================================================

    _createCitizenPanel(sceneWidth, sceneHeight) {
        const panelX = 0;
        const panelY = TOP_BAR_HEIGHT;
        const panelH = sceneHeight - TOP_BAR_HEIGHT - EVENT_LOG_HEIGHT;

        this._citizenPanel = this.add.container(panelX, panelY).setDepth(1000).setScrollFactor(0);

        // Background
        const bg = this.add.graphics();
        bg.fillStyle(BG_COLOR, BG_ALPHA);
        bg.fillRect(0, 0, CITIZEN_PANEL_WIDTH, panelH);
        bg.lineStyle(1, 0xffffff, 0.08);
        bg.lineBetween(CITIZEN_PANEL_WIDTH, 0, CITIZEN_PANEL_WIDTH, panelH);
        this._citizenPanel.add(bg);

        // Title
        this._citizenTitleText = this.add.text(8, 6, 'Citizens (0)', {
            fontFamily: FONT_FAMILY,
            fontSize: '11px',
            fill: TEXT_COLOR,
            fontStyle: 'bold',
        });
        this._citizenPanel.add(this._citizenTitleText);

        // Scrollable list container
        const listY = 24;
        const listH = panelH - listY;
        this._maxVisibleCitizens = Math.floor(listH / this._citizenEntryHeight);

        this._citizenListContainer = this.add.container(0, listY);
        this._citizenPanel.add(this._citizenListContainer);

        // Mask for clipping
        const maskShape = this.make.graphics({ x: panelX, y: panelY + listY });
        maskShape.fillStyle(0xffffff);
        maskShape.fillRect(0, 0, CITIZEN_PANEL_WIDTH, listH);
        this._citizenListMask = maskShape.createGeometryMask();
        this._citizenListContainer.setMask(this._citizenListMask);

        // Scroll wheel input for citizen panel area
        this.input.on('wheel', (pointer, gameObjects, deltaX, deltaY) => {
            if (pointer.x < CITIZEN_PANEL_WIDTH && pointer.y > TOP_BAR_HEIGHT && pointer.y < sceneHeight - EVENT_LOG_HEIGHT) {
                this._onCitizenScroll(deltaY);
            }
        });
    }

    _onCitizenScroll(deltaY) {
        const citizens = this._getNationCitizens();
        const maxScroll = Math.max(0, citizens.length - this._maxVisibleCitizens);

        if (deltaY > 0) {
            this._citizenScrollOffset = Math.min(this._citizenScrollOffset + 1, maxScroll);
        } else if (deltaY < 0) {
            this._citizenScrollOffset = Math.max(this._citizenScrollOffset - 1, 0);
        }

        this._rebuildCitizenEntries();
    }

    _getNationCitizens() {
        if (!this.sim || !this.sim.citizenManager) return [];
        return this.sim.citizenManager.citizens.filter(
            c => c.nationId === this.nationId && (c.alive !== false && c.isAlive !== false)
        );
    }

    _refreshCitizenList() {
        const citizens = this._getNationCitizens();
        this._citizenTitleText.setText(`Citizens (${citizens.length})`);

        // Check if entry count changed (citizens born/died)
        if (this._citizenEntries.length !== Math.min(citizens.length, this._maxVisibleCitizens)) {
            this._rebuildCitizenEntries();
            return;
        }

        // Update existing entries in place
        const visibleCitizens = citizens.slice(this._citizenScrollOffset, this._citizenScrollOffset + this._maxVisibleCitizens);
        for (let i = 0; i < this._citizenEntries.length && i < visibleCitizens.length; i++) {
            this._updateCitizenEntry(this._citizenEntries[i], visibleCitizens[i]);
        }
    }

    _rebuildCitizenEntries() {
        // Destroy old entries
        for (const entry of this._citizenEntries) {
            entry.container.destroy();
        }
        this._citizenEntries = [];

        const citizens = this._getNationCitizens();
        const visibleCitizens = citizens.slice(this._citizenScrollOffset, this._citizenScrollOffset + this._maxVisibleCitizens);
        const nationDef = NATIONS[this.nationId];
        const nationColor = nationDef ? nationDef.colorHex : TEXT_COLOR;

        for (let i = 0; i < visibleCitizens.length; i++) {
            const cit = visibleCitizens[i];
            const yPos = i * this._citizenEntryHeight;

            const container = this.add.container(0, yPos);
            this._citizenListContainer.add(container);

            // Hover background
            const hoverBg = this.add.graphics();
            hoverBg.fillStyle(0xffffff, 0);
            hoverBg.fillRect(0, 0, CITIZEN_PANEL_WIDTH, this._citizenEntryHeight - 2);
            container.add(hoverBg);

            // Name
            const nameText = this.add.text(8, 2, cit.name, {
                fontFamily: FONT_FAMILY,
                fontSize: '10px',
                fill: nationColor,
                fontStyle: 'bold',
            });
            container.add(nameText);

            // Job badge
            const jobColor = JOB_COLORS[cit.job] || TEXT_MUTED;
            const jobText = this.add.text(8, 14, cit.job, {
                fontFamily: FONT_FAMILY,
                fontSize: '8px',
                fill: jobColor,
                backgroundColor: '#111111',
                padding: { x: 2, y: 1 },
            });
            container.add(jobText);

            // HP bar
            const hpBar = this.add.graphics();
            container.add(hpBar);
            this._drawMiniHpBar(hpBar, cit.hp, cit.maxHp, 70, 4, CITIZEN_PANEL_WIDTH - 78, 4);

            // Hunger dot
            const hungerDot = this.add.graphics();
            container.add(hungerDot);

            // Rest dot
            const restDot = this.add.graphics();
            container.add(restDot);

            this._drawNeedDot(hungerDot, this._getNeedValue(cit, 'hunger'), CITIZEN_PANEL_WIDTH - 28, 16);
            this._drawNeedDot(restDot, this._getNeedValue(cit, 'rest'), CITIZEN_PANEL_WIDTH - 16, 16);

            // Interactive zone for clicking
            const zone = this.add.zone(0, 0, CITIZEN_PANEL_WIDTH, this._citizenEntryHeight - 2).setOrigin(0, 0).setInteractive({ useHandCursor: true });
            container.add(zone);

            zone.on('pointerdown', () => {
                this._selectCitizen(cit.id);
            });
            zone.on('pointerover', () => {
                hoverBg.clear();
                hoverBg.fillStyle(0xffffff, 0.05);
                hoverBg.fillRect(0, 0, CITIZEN_PANEL_WIDTH, this._citizenEntryHeight - 2);
            });
            zone.on('pointerout', () => {
                hoverBg.clear();
            });

            // Separator line
            const sep = this.add.graphics();
            sep.lineStyle(1, 0xffffff, 0.04);
            sep.lineBetween(4, this._citizenEntryHeight - 2, CITIZEN_PANEL_WIDTH - 4, this._citizenEntryHeight - 2);
            container.add(sep);

            this._citizenEntries.push({
                container,
                nameText,
                jobText,
                hpBar,
                hungerDot,
                restDot,
                citizenId: cit.id,
            });
        }
    }

    _updateCitizenEntry(entry, citizen) {
        if (!citizen) return;

        entry.citizenId = citizen.id;
        entry.nameText.setText(citizen.name);

        const jobColor = JOB_COLORS[citizen.job] || TEXT_MUTED;
        entry.jobText.setText(citizen.job);
        entry.jobText.setColor(jobColor);

        this._drawMiniHpBar(entry.hpBar, citizen.hp, citizen.maxHp, 70, 4, CITIZEN_PANEL_WIDTH - 78, 4);
        this._drawNeedDot(entry.hungerDot, this._getNeedValue(citizen, 'hunger'), CITIZEN_PANEL_WIDTH - 28, 16);
        this._drawNeedDot(entry.restDot, this._getNeedValue(citizen, 'rest'), CITIZEN_PANEL_WIDTH - 16, 16);
    }

    _getNeedValue(citizen, needType) {
        if (citizen.needs && citizen.needs[needType] !== undefined) return citizen.needs[needType];
        return citizen[needType] !== undefined ? citizen[needType] : 100;
    }

    _drawMiniHpBar(graphics, hp, maxHp, x, y, width, height) {
        graphics.clear();
        const ratio = Math.max(0, Math.min(1, hp / (maxHp || 1)));

        // Background track
        graphics.fillStyle(0x333333, 0.6);
        graphics.fillRect(x, y, width, height);

        // Fill
        const color = ratio > 0.5 ? 0x44CC44 : ratio > 0.25 ? 0xCCCC44 : 0xCC4444;
        graphics.fillStyle(color, 0.9);
        graphics.fillRect(x, y, width * ratio, height);
    }

    _drawNeedDot(graphics, value, x, y) {
        graphics.clear();
        let color;
        if (value > 60) {
            color = 0x44CC44; // green
        } else if (value > 30) {
            color = 0xCCCC44; // yellow
        } else {
            color = 0xCC4444; // red
        }
        graphics.fillStyle(color, 0.9);
        graphics.fillCircle(x, y, 3);
    }

    _selectCitizen(citizenId) {
        this._selectedEntityId = citizenId;
        this._selectedEntityType = 'citizen';
        this._detailVisible = true;
        this._showDetailPanel();
        this._refreshDetailPanel();

        // Emit event for NationScene to focus camera
        const citizen = this.sim.citizenManager.citizens.find(c => c.id === citizenId);
        if (citizen) {
            eventBus.emit(EVENTS.UI_CITIZEN_SELECTED, { citizen, nationId: this.nationId });
        }
    }

    // ========================================================================
    // Selected Entity Detail Panel (Right Side)
    // ========================================================================

    _createDetailPanel(sceneWidth, sceneHeight) {
        const panelX = sceneWidth - DETAIL_PANEL_WIDTH;
        const panelY = TOP_BAR_HEIGHT;
        const panelH = sceneHeight - TOP_BAR_HEIGHT - EVENT_LOG_HEIGHT;

        this._detailPanel = this.add.container(panelX, panelY).setDepth(1000).setScrollFactor(0);
        this._detailPanel.setVisible(false);

        // Background
        const bg = this.add.graphics();
        bg.fillStyle(BG_COLOR, BG_ALPHA);
        bg.fillRect(0, 0, DETAIL_PANEL_WIDTH, panelH);
        bg.lineStyle(1, 0xffffff, 0.08);
        bg.lineBetween(0, 0, 0, panelH);
        this._detailPanel.add(bg);
        this._detailPanel.setData('bg', bg);
        this._detailPanel.setData('panelH', panelH);

        // Close button
        const closeBtn = this.add.text(DETAIL_PANEL_WIDTH - 18, 4, '\u2715', {
            fontFamily: FONT_FAMILY,
            fontSize: '12px',
            fill: '#ff6666',
        }).setInteractive({ useHandCursor: true });

        closeBtn.on('pointerdown', () => {
            this._hideDetailPanel();
        });
        closeBtn.on('pointerover', () => closeBtn.setColor('#ffffff'));
        closeBtn.on('pointerout', () => closeBtn.setColor('#ff6666'));
        this._detailPanel.add(closeBtn);

        // Content container (replaced each refresh)
        this._detailContainer = this.add.container(0, 0);
        this._detailPanel.add(this._detailContainer);
    }

    _showDetailPanel() {
        this._detailPanel.setVisible(true);
    }

    _hideDetailPanel() {
        this._detailPanel.setVisible(false);
        this._detailVisible = false;
        this._selectedEntityId = null;
        this._selectedEntityType = null;
        eventBus.emit(EVENTS.UI_PANEL_CLOSED, {});
    }

    _refreshDetailPanel() {
        // Clear old content
        this._detailContainer.removeAll(true);

        if (this._selectedEntityType === 'citizen') {
            this._renderCitizenDetail();
        } else if (this._selectedEntityType === 'building') {
            this._renderBuildingDetail();
        }
    }

    _renderCitizenDetail() {
        const details = this.sim.getCitizenDetails(this._selectedEntityId);
        if (!details) {
            this._hideDetailPanel();
            return;
        }

        if (!details.alive) {
            this._hideDetailPanel();
            return;
        }

        const nationDef = NATIONS[details.nationId];
        const nationColor = nationDef ? nationDef.colorHex : TEXT_COLOR;
        let yPos = 8;

        // Name
        const nameText = this.add.text(8, yPos, details.name, {
            fontFamily: FONT_FAMILY,
            fontSize: '12px',
            fill: nationColor,
            fontStyle: 'bold',
        });
        this._detailContainer.add(nameText);
        yPos += 18;

        // Job
        const jobColor = JOB_COLORS[details.job] || TEXT_MUTED;
        const jobText = this.add.text(8, yPos, `Job: ${details.job}`, {
            fontFamily: FONT_FAMILY,
            fontSize: '10px',
            fill: jobColor,
        });
        this._detailContainer.add(jobText);
        yPos += 18;

        // HP bar
        const hpLabel = this.add.text(8, yPos, `HP: ${Math.floor(details.hp)}/${details.maxHp}`, {
            fontFamily: FONT_FAMILY,
            fontSize: '9px',
            fill: TEXT_DIM,
        });
        this._detailContainer.add(hpLabel);
        yPos += 12;

        const hpBar = this.add.graphics();
        this._drawDetailBar(hpBar, details.hp, details.maxHp, 8, yPos, DETAIL_PANEL_WIDTH - 24, 6);
        this._detailContainer.add(hpBar);
        yPos += 14;

        // Needs bars: hunger, rest, safety
        const needs = [
            { label: 'Hunger', value: details.hunger, max: 100 },
            { label: 'Rest', value: details.rest, max: 100 },
            { label: 'Safety', value: details.safety, max: 100 },
        ];

        for (const need of needs) {
            const needLabel = this.add.text(8, yPos, `${need.label}: ${Math.floor(need.value || 0)}`, {
                fontFamily: FONT_FAMILY,
                fontSize: '9px',
                fill: TEXT_DIM,
            });
            this._detailContainer.add(needLabel);
            yPos += 12;

            const needBar = this.add.graphics();
            this._drawDetailBar(needBar, need.value || 0, need.max, 8, yPos, DETAIL_PANEL_WIDTH - 24, 4);
            this._detailContainer.add(needBar);
            yPos += 10;
        }

        // Inventory
        yPos += 4;
        const invTitle = this.add.text(8, yPos, 'Inventory:', {
            fontFamily: FONT_FAMILY,
            fontSize: '9px',
            fill: TEXT_COLOR,
            fontStyle: 'bold',
        });
        this._detailContainer.add(invTitle);
        yPos += 14;

        const inv = details.inventory || {};
        const invParts = [];
        for (const [key, val] of Object.entries(inv)) {
            if (val > 0) {
                const display = RESOURCE_DISPLAY[key];
                invParts.push(`${display ? display.symbol : key}:${val}`);
            }
        }
        const invText = this.add.text(12, yPos, invParts.length > 0 ? invParts.join('  ') : '(empty)', {
            fontFamily: FONT_FAMILY,
            fontSize: '9px',
            fill: invParts.length > 0 ? TEXT_DIM : TEXT_MUTED,
        });
        this._detailContainer.add(invText);
        yPos += 16;

        // Current task
        const taskTitle = this.add.text(8, yPos, 'Task:', {
            fontFamily: FONT_FAMILY,
            fontSize: '9px',
            fill: TEXT_COLOR,
            fontStyle: 'bold',
        });
        this._detailContainer.add(taskTitle);
        yPos += 14;

        const taskStr = details.currentTask || 'idle';
        const taskText = this.add.text(12, yPos, taskStr, {
            fontFamily: FONT_FAMILY,
            fontSize: '9px',
            fill: TEXT_DIM,
            wordWrap: { width: DETAIL_PANEL_WIDTH - 28 },
        });
        this._detailContainer.add(taskText);
        yPos += Math.max(14, taskText.height + 4);

        // Recent thoughts (last 3)
        yPos += 4;
        const thoughtsTitle = this.add.text(8, yPos, 'Thoughts:', {
            fontFamily: FONT_FAMILY,
            fontSize: '9px',
            fill: TEXT_COLOR,
            fontStyle: 'bold',
        });
        this._detailContainer.add(thoughtsTitle);
        yPos += 14;

        const thoughts = (details.thoughts || []).slice(-3);
        if (thoughts.length === 0) {
            const noThoughts = this.add.text(12, yPos, '(none)', {
                fontFamily: FONT_FAMILY,
                fontSize: '8px',
                fill: TEXT_MUTED,
            });
            this._detailContainer.add(noThoughts);
        } else {
            for (const thought of thoughts) {
                const thoughtStr = typeof thought === 'string' ? thought : (thought.text || thought.thought || JSON.stringify(thought));
                const thoughtText = this.add.text(12, yPos, `\u2022 ${thoughtStr}`, {
                    fontFamily: FONT_FAMILY,
                    fontSize: '8px',
                    fill: TEXT_DIM,
                    wordWrap: { width: DETAIL_PANEL_WIDTH - 32 },
                });
                this._detailContainer.add(thoughtText);
                yPos += Math.max(12, thoughtText.height + 2);
            }
        }
    }

    _renderBuildingDetail() {
        const building = this.sim.buildingManager.buildings.find(b => b.id === this._selectedEntityId);
        if (!building || building.destroyed) {
            this._hideDetailPanel();
            return;
        }

        let yPos = 8;

        // Building name
        const config = building.config || {};
        const buildingName = config.name || building.buildingType || 'Building';
        const nameText = this.add.text(8, yPos, buildingName, {
            fontFamily: FONT_FAMILY,
            fontSize: '12px',
            fill: TEXT_COLOR,
            fontStyle: 'bold',
        });
        this._detailContainer.add(nameText);
        yPos += 18;

        // Type
        const typeText = this.add.text(8, yPos, `Type: ${building.buildingType}`, {
            fontFamily: FONT_FAMILY,
            fontSize: '10px',
            fill: TEXT_DIM,
        });
        this._detailContainer.add(typeText);
        yPos += 16;

        // Construction status
        let statusStr;
        let statusColor;
        if (building.isConstructed) {
            statusStr = 'Completed';
            statusColor = '#44CC44';
        } else if (building.underConstruction) {
            const progress = building.constructionTime > 0
                ? Math.floor((building.constructionElapsed / building.constructionTime) * 100)
                : 0;
            statusStr = `Under Construction (${progress}%)`;
            statusColor = '#CCCC44';
        } else {
            statusStr = 'Planned';
            statusColor = TEXT_MUTED;
        }

        const statusText = this.add.text(8, yPos, `Status: ${statusStr}`, {
            fontFamily: FONT_FAMILY,
            fontSize: '10px',
            fill: statusColor,
        });
        this._detailContainer.add(statusText);
        yPos += 16;

        // Tier
        const tierText = this.add.text(8, yPos, `Tier: ${building.tier || 1}`, {
            fontFamily: FONT_FAMILY,
            fontSize: '10px',
            fill: TEXT_DIM,
        });
        this._detailContainer.add(tierText);
        yPos += 16;

        // Production info
        if (config.produces) {
            const prodTitle = this.add.text(8, yPos, 'Produces:', {
                fontFamily: FONT_FAMILY,
                fontSize: '9px',
                fill: TEXT_COLOR,
                fontStyle: 'bold',
            });
            this._detailContainer.add(prodTitle);
            yPos += 14;

            for (const [resKey, amount] of Object.entries(config.produces)) {
                const display = RESOURCE_DISPLAY[resKey] || { symbol: resKey, color: TEXT_DIM };
                const prodLine = this.add.text(12, yPos, `${display.symbol}: +${amount} per tick`, {
                    fontFamily: FONT_FAMILY,
                    fontSize: '9px',
                    fill: display.color,
                });
                this._detailContainer.add(prodLine);
                yPos += 12;
            }
        }

        // Pop cap info
        if (config.popCap) {
            yPos += 4;
            const popText = this.add.text(8, yPos, `Housing: +${config.popCap} population`, {
                fontFamily: FONT_FAMILY,
                fontSize: '9px',
                fill: '#8BC34A',
            });
            this._detailContainer.add(popText);
        }
    }

    _drawDetailBar(graphics, value, max, x, y, width, height) {
        graphics.clear();
        const ratio = Math.max(0, Math.min(1, (value || 0) / (max || 1)));

        // Background track
        graphics.fillStyle(0x222222, 0.8);
        graphics.fillRect(x, y, width, height);

        // Fill
        const color = ratio > 0.5 ? 0x44CC44 : ratio > 0.25 ? 0xCCCC44 : 0xCC4444;
        graphics.fillStyle(color, 0.9);
        graphics.fillRect(x, y, Math.floor(width * ratio), height);

        // Border
        graphics.lineStyle(1, 0xffffff, 0.1);
        graphics.strokeRect(x, y, width, height);
    }

    // ========================================================================
    // Event Log (Bottom)
    // ========================================================================

    _createEventLog(sceneWidth, sceneHeight) {
        const logX = 0;
        const logY = sceneHeight - EVENT_LOG_HEIGHT;
        const logW = sceneWidth;

        this._eventLog = this.add.container(logX, logY).setDepth(1000).setScrollFactor(0);

        // Background
        const bg = this.add.graphics();
        bg.fillStyle(BG_COLOR, 0.8);
        bg.fillRect(0, 0, logW, EVENT_LOG_HEIGHT);
        bg.lineStyle(1, 0xffffff, 0.08);
        bg.lineBetween(0, 0, logW, 0);
        this._eventLog.add(bg);

        // Title
        const title = this.add.text(8, 4, 'Event Log', {
            fontFamily: FONT_FAMILY,
            fontSize: '9px',
            fill: TEXT_COLOR,
            fontStyle: 'bold',
        });
        this._eventLog.add(title);

        // Scrollable log content
        const contentY = 18;
        const contentH = EVENT_LOG_HEIGHT - contentY;

        this._eventLogContainer = this.add.container(0, contentY);
        this._eventLog.add(this._eventLogContainer);

        // Mask for clipping
        const maskShape = this.make.graphics({ x: logX, y: logY + contentY });
        maskShape.fillStyle(0xffffff);
        maskShape.fillRect(0, 0, logW, contentH);
        this._eventLogMask = maskShape.createGeometryMask();
        this._eventLogContainer.setMask(this._eventLogMask);

        // Scroll wheel on event log area
        this.input.on('wheel', (pointer, gameObjects, deltaX, deltaY) => {
            if (pointer.y > sceneHeight - EVENT_LOG_HEIGHT) {
                this._onEventLogScroll(deltaY);
            }
        });
    }

    _onEventLogScroll(deltaY) {
        const lineHeight = 12;
        const visibleLines = Math.floor((EVENT_LOG_HEIGHT - 18) / lineHeight);
        const maxScroll = Math.max(0, this._eventEntries.length - visibleLines);

        if (deltaY > 0) {
            this._eventScrollOffset = Math.min(this._eventScrollOffset + 2, maxScroll);
        } else if (deltaY < 0) {
            this._eventScrollOffset = Math.max(this._eventScrollOffset - 2, 0);
        }

        this._repositionEventEntries();
    }

    _addEventEntry(text) {
        const now = new Date();
        const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const entry = `[${timeStr}] ${text}`;

        this._eventEntries.push(entry);

        // Trim to max
        while (this._eventEntries.length > this._maxEventEntries) {
            this._eventEntries.shift();
        }

        // Auto-scroll to bottom
        const lineHeight = 12;
        const visibleLines = Math.floor((EVENT_LOG_HEIGHT - 18) / lineHeight);
        this._eventScrollOffset = Math.max(0, this._eventEntries.length - visibleLines);

        this._rebuildEventLog();
    }

    _rebuildEventLog() {
        this._eventLogContainer.removeAll(true);

        const lineHeight = 12;
        const visibleLines = Math.floor((EVENT_LOG_HEIGHT - 18) / lineHeight);
        const startIdx = this._eventScrollOffset;
        const endIdx = Math.min(startIdx + visibleLines, this._eventEntries.length);

        for (let i = startIdx; i < endIdx; i++) {
            const yPos = (i - startIdx) * lineHeight;
            const entryText = this.add.text(8, yPos, this._eventEntries[i], {
                fontFamily: FONT_FAMILY,
                fontSize: '8px',
                fill: TEXT_DIM,
            });
            this._eventLogContainer.add(entryText);
        }
    }

    _repositionEventEntries() {
        this._rebuildEventLog();
    }

    // ========================================================================
    // Event Subscriptions
    // ========================================================================

    _subscribeEvents() {
        // Citizen thought
        const unsubThought = eventBus.on(EVENTS.CITIZEN_THOUGHT, (data) => {
            if (data.citizen && data.citizen.nationId === this.nationId) {
                const thought = data.thought || (data.citizen ? data.citizen.name + ' is thinking' : 'thought');
                this._addEventEntry(`${data.citizen.name}: ${typeof thought === 'string' ? thought.slice(0, 60) : thought}`);
            }
        }, this);
        this._eventUnsubscribers.push(unsubThought);

        // Citizen died
        const unsubDeath = eventBus.on(EVENTS.NATION_CITIZEN_DIED, (data) => {
            if (data.nationId === this.nationId) {
                this._addEventEntry(`${data.name || 'Citizen'} has died (${data.cause || 'unknown'})`);
            }
        }, this);
        this._eventUnsubscribers.push(unsubDeath);

        // Building built
        const unsubBuilt = eventBus.on(EVENTS.NATION_BUILDING_BUILT, (data) => {
            if (data.nationId === this.nationId) {
                this._addEventEntry(`${data.buildingType || 'Building'} construction complete`);
            }
        }, this);
        this._eventUnsubscribers.push(unsubBuilt);

        // Combat damage
        const unsubDamage = eventBus.on(EVENTS.COMBAT_DAMAGE, (data) => {
            if (data.nationId === this.nationId || data.defenderNationId === this.nationId || data.attackerNationId === this.nationId) {
                this._addEventEntry(`${data.target || 'Entity'} took ${data.damage || '?'} damage from ${data.source || data.attacker || 'unknown'}`);
            }
        }, this);
        this._eventUnsubscribers.push(unsubDamage);

        // Task started
        const unsubTask = eventBus.on(EVENTS.CITIZEN_TASK_STARTED, (data) => {
            if (data.citizen && data.citizen.nationId === this.nationId) {
                this._addEventEntry(`${data.citizen.name} started: ${data.task || 'task'}`);
            }
        }, this);
        this._eventUnsubscribers.push(unsubTask);

        // Building selected (from NationScene click)
        const unsubBldgSelect = eventBus.on(EVENTS.UI_BUILDING_SELECTED, (data) => {
            if (data.building && data.building.nationId === this.nationId) {
                this._selectedEntityId = data.building.id;
                this._selectedEntityType = 'building';
                this._detailVisible = true;
                this._showDetailPanel();
                this._refreshDetailPanel();
            }
        }, this);
        this._eventUnsubscribers.push(unsubBldgSelect);

        // Panel closed
        const unsubClose = eventBus.on(EVENTS.UI_PANEL_CLOSED, () => {
            // External close request
        }, this);
        this._eventUnsubscribers.push(unsubClose);
    }

    // ========================================================================
    // Navigation
    // ========================================================================

    _returnToWorld() {
        const nationScene = this.scene.get('NationScene');
        if (nationScene && typeof nationScene.returnToWorld === 'function') {
            nationScene.returnToWorld();
        }
    }

    // ========================================================================
    // Resize Handler
    // ========================================================================

    _onResize(width, height) {
        // Rebuild all UI for new dimensions
        // Destroy current UI
        if (this._topBar) this._topBar.destroy();
        if (this._citizenPanel) this._citizenPanel.destroy();
        if (this._detailPanel) this._detailPanel.destroy();
        if (this._eventLog) this._eventLog.destroy();
        if (this._backButtonBg) this._backButtonBg.destroy();
        if (this._backButton) this._backButton.destroy();
        if (this._backButtonZone) this._backButtonZone.destroy();

        // Reset entries
        this._citizenEntries = [];

        // Rebuild
        this._createTopBar(width);
        this._createCitizenPanel(width, height);
        this._createDetailPanel(width, height);
        this._createEventLog(width, height);

        // Restore detail panel visibility
        if (this._detailVisible) {
            this._showDetailPanel();
            this._refreshDetailPanel();
        }
    }

    // ========================================================================
    // Cleanup
    // ========================================================================

    shutdown() {
        // Unsubscribe from all events
        for (const unsub of this._eventUnsubscribers) {
            if (typeof unsub === 'function') unsub();
        }
        this._eventUnsubscribers = [];

        // Remove resize listener
        if (this._resizeHandler) {
            this.scale.off('resize', this._resizeHandler);
            this._resizeHandler = null;
        }

        // Destroy UI containers
        if (this._topBar) this._topBar.destroy();
        if (this._citizenPanel) this._citizenPanel.destroy();
        if (this._detailPanel) this._detailPanel.destroy();
        if (this._eventLog) this._eventLog.destroy();

        // Destroy standalone back button elements
        if (this._backButtonBg) this._backButtonBg.destroy();
        if (this._backButton) this._backButton.destroy();
        if (this._backButtonZone) this._backButtonZone.destroy();

        this._topBar = null;
        this._citizenPanel = null;
        this._detailPanel = null;
        this._eventLog = null;
        this._backButtonBg = null;
        this._backButton = null;
        this._backButtonZone = null;
        this._citizenEntries = [];
        this._eventEntries = [];

        console.log('[NationUIScene] Shutdown complete');
    }
}
