// ============================================================================
// UIScene.js - HUD Overlay Scene (runs in parallel, reads data from SimulationScene)
// ============================================================================

import { NATIONS, RESOURCE_TYPES, gameSpeed, setGameSpeed } from '../config.js';
import { eventBus, EVENTS } from '../systems/EventBus.js';
import { Minimap } from '../ui/Minimap.js';
import { NationPanel } from '../ui/NationPanel.js';
import { CitizenPanel } from '../ui/CitizenPanel.js';
import { DiplomacyPanel } from '../ui/DiplomacyPanel.js';
import { ChatLog } from '../ui/ChatLog.js';
import { ConfigPanel } from '../ui/ConfigPanel.js';

// Resource icon symbols (text fallback when sprite icons unavailable)
const RESOURCE_ICONS = {
    food:      '\u{1F33E}',
    wood:      '\u{1FAB5}',
    stone:     '\u{1FAA8}',
    iron:      '\u2699',
    gold:      '\u2B50',
    knowledge: '\u{1F4D6}',
};

// Resource icon text fallback (monospace-safe)
const RESOURCE_SYMBOLS = {
    food:      'F',
    wood:      'W',
    stone:     'S',
    iron:      'I',
    gold:      'G',
    knowledge: 'K',
};

export class UIScene extends Phaser.Scene {
    constructor() {
        super({ key: 'UIScene' });

        // Panel references
        this.minimap = null;
        this.nationPanel = null;
        this.citizenPanel = null;
        this.diplomacyPanel = null;
        this.chatLog = null;
        this.configPanel = null;

        // Top bar resource display
        this._topBarTexts = {};

        // Currently selected entity
        this._selectedEntity = null;
        this._selectedType = null; // 'citizen' | 'nation' | 'building'

        // Speed buttons
        this._speedButtons = [];
        this._currentSpeed = 1;
        this._paused = false;

        // Diplomacy events buffer for the diplomacy panel
        this._diploEvents = [];
        this._maxDiploEvents = 20;
    }

    // ========================================================================
    // Lifecycle
    // ========================================================================

    create() {
        const cam = this.cameras.main;
        const W = cam.width;
        const H = cam.height;

        // ---- Layout Constants ----
        const TOP_BAR_HEIGHT = 32;
        const CHAT_HEIGHT = 140;
        const SIDE_PANEL_WIDTH = 240;
        const MINIMAP_SIZE = 200;
        const MINIMAP_MARGIN = 8;

        // ---- Top Bar: Nation Resource Summary ----
        this._createTopBar(W, TOP_BAR_HEIGHT);

        // ---- Speed Controls (top-left, below top bar) ----
        this._createSpeedControls(8, TOP_BAR_HEIGHT + 8);

        // ---- Minimap (top-right) ----
        this.minimap = new Minimap(
            this,
            W - MINIMAP_SIZE - MINIMAP_MARGIN,
            TOP_BAR_HEIGHT + MINIMAP_MARGIN + 24, // +24 for label
            MINIMAP_SIZE,
            MINIMAP_SIZE
        );
        this.minimap.onClick((worldX, worldY) => {
            // Move the WorldScene camera to clicked position
            const worldScene = this.scene.get('WorldScene');
            if (worldScene && worldScene.cameras && worldScene.cameras.main) {
                worldScene.cameras.main.centerOn(worldX, worldY);
            }
        });

        // ---- Context Panels (right side, below minimap) ----
        const contextX = W - SIDE_PANEL_WIDTH - MINIMAP_MARGIN;
        const contextY = TOP_BAR_HEIGHT + MINIMAP_MARGIN + MINIMAP_SIZE + 40;
        const contextH = H - contextY - CHAT_HEIGHT - 10;

        this.nationPanel = new NationPanel(
            this, contextX, contextY, SIDE_PANEL_WIDTH, contextH
        );

        this.citizenPanel = new CitizenPanel(
            this, contextX, contextY, SIDE_PANEL_WIDTH, contextH
        );

        this.diplomacyPanel = new DiplomacyPanel(
            this, contextX, contextY, SIDE_PANEL_WIDTH, contextH
        );

        // ---- Chat Log (bottom) ----
        const chatW = W - SIDE_PANEL_WIDTH - MINIMAP_MARGIN * 2 - 4;
        this.chatLog = new ChatLog(
            this, 4, H - CHAT_HEIGHT - 4, chatW, CHAT_HEIGHT
        );

        // ---- Config Panel (modal overlay, centered) ----
        const configW = 360;
        const configH = H - 60;
        this.configPanel = new ConfigPanel(
            this,
            Math.floor((W - configW) / 2),
            30,
            configW,
            configH
        );

        // ---- Config Gear Button (bottom-right) ----
        this._createConfigButton(W - 36, H - 36);

        // ---- Diplomacy Button (top-left, next to speed controls) ----
        this._createDiploButton(8, TOP_BAR_HEIGHT + 40);

        // ---- Subscribe to Events ----
        this._subscribeEvents();

        // Log startup
        console.log('[UIScene] HUD overlay created');
    }

    update(time, delta) {
        // Get references to GameScene managers
        const gameScene = this.scene.get('SimulationScene');
        if (!gameScene) return;

        const nationManager = gameScene.nationManager || null;
        const citizenManager = gameScene.citizenManager || null;
        const mapGenerator = gameScene.mapGenerator || null;
        const diplomacyManager = gameScene.diplomacyManager || null;

        // ---- Refresh top bar resource counts ----
        if (nationManager) {
            this._updateTopBar(nationManager);
        }

        // ---- Update minimap ----
        if (this.minimap && mapGenerator) {
            const nations = nationManager ? nationManager.nations : {};
            const citizens = citizenManager ? (citizenManager.citizens || []) : [];
            const worldScene = this.scene.get('WorldScene');
            const gameCam = worldScene && worldScene.cameras ? worldScene.cameras.main : null;
            this.minimap.update(mapGenerator, nations, citizens, gameCam);
        }

        // ---- Update active context panel ----
        if (this._selectedType === 'citizen' && this._selectedEntity && this.citizenPanel.isVisible()) {
            this.citizenPanel.update(this._selectedEntity);
        } else if (this._selectedType === 'nation' && this._selectedEntity && this.nationPanel.isVisible()) {
            const nationData = nationManager ? nationManager.getNation(this._selectedEntity) : null;
            if (nationData) {
                const diploInfo = diplomacyManager
                    ? diplomacyManager.getRelationsForNation(this._selectedEntity)
                    : {};
                this.nationPanel.update(nationData, diploInfo);
            }
        } else if (this._selectedType === 'diplomacy' && this.diplomacyPanel.isVisible() && diplomacyManager) {
            this.diplomacyPanel.update(diplomacyManager, this._diploEvents);
        }

        // ---- Update minimap selected marker ----
        if (this.minimap) {
            if (this._selectedType === 'citizen' && this._selectedEntity) {
                this.minimap.setSelected(this._selectedEntity.tileX, this._selectedEntity.tileY);
            } else {
                this.minimap.setSelected(null, null);
            }
        }
    }

    // ========================================================================
    // Top Bar
    // ========================================================================

    _createTopBar(width, height) {
        // Background
        const bg = this.add.graphics();
        bg.setScrollFactor(0);
        bg.setDepth(999);
        bg.fillStyle(0x000000, 0.85);
        bg.fillRect(0, 0, width, height);
        bg.lineStyle(1, 0xffffff, 0.1);
        bg.lineBetween(0, height, width, height);

        // Calculate column widths for 4 nations
        const nationIds = Object.keys(NATIONS);
        const colWidth = Math.floor(width / nationIds.length);

        for (let i = 0; i < nationIds.length; i++) {
            const nationId = nationIds[i];
            const def = NATIONS[nationId];
            const x = i * colWidth;

            // Nation color indicator bar (thin line at top)
            const indicator = this.add.graphics();
            indicator.setScrollFactor(0);
            indicator.setDepth(1001);
            indicator.fillStyle(def.color, 0.8);
            indicator.fillRect(x + 2, 0, colWidth - 4, 3);

            // Nation name
            const nameText = this.add.text(x + 6, 4, def.name, {
                fontFamily: 'monospace',
                fontSize: '10px',
                fill: def.colorHex,
                fontStyle: 'bold',
            }).setScrollFactor(0).setDepth(1001);

            // Resource values (compact line under the name)
            const resText = this.add.text(x + 6, 17, '', {
                fontFamily: 'monospace',
                fontSize: '8px',
                fill: '#aaaaaa',
            }).setScrollFactor(0).setDepth(1001);

            this._topBarTexts[nationId] = {
                name: nameText,
                resources: resText,
            };

            // Clickable hit zone over entire nation column — enters nation detail view
            const hitZone = this.add.zone(x + colWidth / 2, 15, colWidth - 4, 28)
                .setScrollFactor(0).setDepth(1002)
                .setInteractive({ useHandCursor: true });

            hitZone.on('pointerdown', () => {
                const worldScene = this.scene.get('WorldScene');
                if (worldScene && typeof worldScene.enterNation === 'function') {
                    worldScene.enterNation(nationId);
                }
            });
            hitZone.on('pointerover', () => {
                nameText.setColor('#ffffff');
                indicator.clear();
                indicator.fillStyle(def.color, 1.0);
                indicator.fillRect(x + 2, 0, colWidth - 4, 3);
            });
            hitZone.on('pointerout', () => {
                nameText.setColor(def.colorHex);
                indicator.clear();
                indicator.fillStyle(def.color, 0.8);
                indicator.fillRect(x + 2, 0, colWidth - 4, 3);
            });
        }
    }

    _updateTopBar(nationManager) {
        for (const [nationId, texts] of Object.entries(this._topBarTexts)) {
            const nation = nationManager.getNation(nationId);
            if (!nation) continue;

            const res = nation.resources || {};
            // Compact format: F:50 W:30 S:20 I:10 G:5 K:0
            const parts = [];
            for (const type of ['food', 'wood', 'stone', 'iron', 'gold', 'knowledge']) {
                const sym = RESOURCE_SYMBOLS[type];
                const val = Math.floor(res[type] || 0);
                parts.push(`${sym}:${val}`);
            }
            texts.resources.setText(parts.join(' '));
        }
    }

    // ========================================================================
    // Speed Controls
    // ========================================================================

    _createSpeedControls(x, y) {
        const container = this.add.container(x, y);
        container.setScrollFactor(0);
        container.setDepth(1001);

        // Background
        const bg = this.add.graphics();
        bg.fillStyle(0x000000, 0.8);
        bg.fillRoundedRect(0, 0, 160, 24, 4);
        bg.lineStyle(1, 0xffffff, 0.15);
        bg.strokeRoundedRect(0, 0, 160, 24, 4);
        container.add(bg);

        const speeds = [
            { label: '\u23F8', speed: 0, isPause: true },
            { label: '1x', speed: 1 },
            { label: '2x', speed: 2 },
            { label: '5x', speed: 5 },
            { label: '10x', speed: 10 },
        ];

        let bx = 4;
        for (const spd of speeds) {
            const btn = this.add.text(bx, 4, spd.label, {
                fontFamily: 'monospace',
                fontSize: '10px',
                fill: spd.speed === gameSpeed ? '#ffffff' : '#666666',
                fontStyle: spd.speed === gameSpeed ? 'bold' : '',
                padding: { x: 4, y: 2 },
            }).setOrigin(0, 0).setInteractive({ useHandCursor: true });

            btn.on('pointerdown', () => {
                if (spd.isPause) {
                    this._togglePause();
                } else {
                    this._setSpeed(spd.speed);
                }
            });

            btn.on('pointerover', () => btn.setColor('#ffffff'));
            btn.on('pointerout', () => {
                const active = spd.isPause
                    ? this._paused
                    : (!this._paused && spd.speed === this._currentSpeed);
                btn.setColor(active ? '#ffffff' : '#666666');
            });

            container.add(btn);
            this._speedButtons.push({ btn, speed: spd.speed, isPause: spd.isPause });
            bx += spd.label.length * 7 + 12;
        }
    }

    _setSpeed(speed) {
        this._paused = false;
        this._currentSpeed = speed;
        setGameSpeed(speed);
        eventBus.emit(EVENTS.GAME_SPEED_CHANGED, { speed });
        this._updateSpeedButtons();
    }

    _togglePause() {
        this._paused = !this._paused;
        if (this._paused) {
            setGameSpeed(0);
            eventBus.emit(EVENTS.GAME_PAUSED, {});
        } else {
            setGameSpeed(this._currentSpeed);
            eventBus.emit(EVENTS.GAME_RESUMED, { speed: this._currentSpeed });
        }
        this._updateSpeedButtons();
    }

    _updateSpeedButtons() {
        for (const { btn, speed, isPause } of this._speedButtons) {
            if (isPause) {
                btn.setColor(this._paused ? '#ffd54f' : '#666666');
                btn.setFontStyle(this._paused ? 'bold' : '');
            } else {
                const active = !this._paused && speed === this._currentSpeed;
                btn.setColor(active ? '#ffffff' : '#666666');
                btn.setFontStyle(active ? 'bold' : '');
            }
        }
    }

    // ========================================================================
    // Config Button
    // ========================================================================

    _createConfigButton(x, y) {
        const btn = this.add.text(x, y, '\u2699', {
            fontFamily: 'monospace',
            fontSize: '22px',
            fill: '#888888',
        }).setOrigin(0.5, 0.5).setScrollFactor(0).setDepth(1001);

        btn.setInteractive({ useHandCursor: true });
        btn.on('pointerdown', () => {
            if (this.configPanel.isVisible()) {
                this.configPanel.hide();
            } else {
                this.configPanel.show();
            }
        });
        btn.on('pointerover', () => btn.setColor('#ffffff'));
        btn.on('pointerout', () => btn.setColor('#888888'));
    }

    // ========================================================================
    // Diplomacy Button
    // ========================================================================

    _createDiploButton(x, y) {
        const container = this.add.container(x, y);
        container.setScrollFactor(0);
        container.setDepth(1001);

        const bg = this.add.graphics();
        bg.fillStyle(0x000000, 0.8);
        bg.fillRoundedRect(0, 0, 88, 20, 3);
        bg.lineStyle(1, 0x42a5f5, 0.3);
        bg.strokeRoundedRect(0, 0, 88, 20, 3);
        container.add(bg);

        const btn = this.add.text(44, 10, '\u2694 Diplomacy', {
            fontFamily: 'monospace',
            fontSize: '9px',
            fill: '#42a5f5',
        }).setOrigin(0.5, 0.5);
        container.add(btn);

        const zone = this.add.zone(0, 0, 88, 20).setOrigin(0, 0).setInteractive({ useHandCursor: true });
        container.add(zone);

        zone.on('pointerdown', () => {
            if (this._selectedType === 'diplomacy' && this.diplomacyPanel.isVisible()) {
                this._hideAllContextPanels();
                this._selectedType = null;
            } else {
                this._showDiplomacyPanel();
            }
        });
        zone.on('pointerover', () => btn.setColor('#ffffff'));
        zone.on('pointerout', () => btn.setColor('#42a5f5'));
    }

    // ========================================================================
    // Event Subscriptions
    // ========================================================================

    _subscribeEvents() {
        // Citizen selected (from GameScene click)
        eventBus.on(EVENTS.UI_CITIZEN_SELECTED, (data) => {
            if (data.citizen) {
                this._selectCitizen(data.citizen);
            }
        }, this);

        // Nation selected (from GameScene click or top bar)
        eventBus.on(EVENTS.UI_NATION_SELECTED, (data) => {
            if (data.nationId) {
                this._selectNation(data.nationId);
            }
        }, this);

        // Building selected
        eventBus.on(EVENTS.UI_BUILDING_SELECTED, (data) => {
            if (data.building && data.building.nationId) {
                // Show nation panel when building is clicked
                this._selectNation(data.building.nationId);
            }
        }, this);

        // Diplomacy events for the diplo panel buffer
        const diploEvents = [
            EVENTS.DIPLO_FIRST_CONTACT,
            EVENTS.DIPLO_STATE_CHANGED,
            EVENTS.DIPLO_TRADE_PROPOSED,
            EVENTS.DIPLO_TRADE_ACCEPTED,
            EVENTS.DIPLO_TRADE_REJECTED,
            EVENTS.DIPLO_WAR_DECLARED,
            EVENTS.DIPLO_PEACE_PROPOSED,
            EVENTS.DIPLO_ALLIANCE_FORMED,
        ];

        for (const evt of diploEvents) {
            eventBus.on(evt, (data) => {
                this._diploEvents.push({
                    event: evt,
                    data,
                    text: this._formatDiploEvent(evt, data),
                    time: Date.now(),
                });
                while (this._diploEvents.length > this._maxDiploEvents) {
                    this._diploEvents.shift();
                }
            }, this);
        }
    }

    _formatDiploEvent(event, data) {
        const getName = (id) => {
            const def = NATIONS[id];
            return def ? def.name : (id || '?');
        };

        switch (event) {
            case EVENTS.DIPLO_FIRST_CONTACT:
                return `First contact: ${getName(data.nationA)} and ${getName(data.nationB)}`;
            case EVENTS.DIPLO_STATE_CHANGED:
                return `${getName(data.nationA)} <-> ${getName(data.nationB)}: ${data.previousState} -> ${data.newState}`;
            case EVENTS.DIPLO_TRADE_PROPOSED:
                return `Trade proposal: ${getName(data.from)} -> ${getName(data.to)}`;
            case EVENTS.DIPLO_TRADE_ACCEPTED:
                return `Trade accepted: ${getName(data.from)} <-> ${getName(data.to)}`;
            case EVENTS.DIPLO_TRADE_REJECTED:
                return `Trade rejected: ${getName(data.from)} -> ${getName(data.to)}`;
            case EVENTS.DIPLO_WAR_DECLARED:
                return `WAR: ${getName(data.aggressor)} attacks ${getName(data.target)}!`;
            case EVENTS.DIPLO_PEACE_PROPOSED:
                return `Peace proposed: ${getName(data.from)} -> ${getName(data.to)}`;
            case EVENTS.DIPLO_ALLIANCE_FORMED:
                return `Alliance: ${getName(data.nationA)} & ${getName(data.nationB)}`;
            default:
                return `${event}: ${JSON.stringify(data).substring(0, 50)}`;
        }
    }

    // ========================================================================
    // Selection Handling
    // ========================================================================

    _selectCitizen(citizen) {
        this._selectedEntity = citizen;
        this._selectedType = 'citizen';
        this._hideAllContextPanels();
        this.citizenPanel.show(citizen);
    }

    _selectNation(nationId) {
        this._selectedEntity = nationId;
        this._selectedType = 'nation';
        this._hideAllContextPanels();

        const gameScene = this.scene.get('SimulationScene');
        const nationManager = gameScene ? gameScene.nationManager : null;
        const diplomacyManager = gameScene ? gameScene.diplomacyManager : null;

        if (nationManager) {
            const nationData = nationManager.getNation(nationId);
            const diploInfo = diplomacyManager
                ? diplomacyManager.getRelationsForNation(nationId)
                : {};
            this.nationPanel.show(nationData, diploInfo);
        }
    }

    _showDiplomacyPanel() {
        this._selectedType = 'diplomacy';
        this._selectedEntity = null;
        this._hideAllContextPanels();

        const gameScene = this.scene.get('SimulationScene');
        const diplomacyManager = gameScene ? gameScene.diplomacyManager : null;

        if (diplomacyManager) {
            this.diplomacyPanel.show(diplomacyManager, this._diploEvents);
        }
    }

    _hideAllContextPanels() {
        this.nationPanel.hide();
        this.citizenPanel.hide();
        this.diplomacyPanel.hide();
    }

    // ========================================================================
    // Public API
    // ========================================================================

    /**
     * Set the soul manager on the config panel for the soul editor.
     * @param {SoulManager} soulManager
     */
    setSoulManager(soulManager) {
        if (this.configPanel) {
            this.configPanel.setSoulManager(soulManager);
        }
    }

    /**
     * Register a connect handler for the config panel.
     * @param {function} callback
     */
    onApiConnect(callback) {
        if (this.configPanel) {
            this.configPanel.onConnect(callback);
        }
    }

    /**
     * Register a settings change handler.
     * @param {function} callback
     */
    onSettingChanged(callback) {
        if (this.configPanel) {
            this.configPanel.onSettingChanged(callback);
        }
    }

    /**
     * Get the current API config from the settings panel.
     * @returns {{ provider: string, apiKey: string }}
     */
    getApiConfig() {
        return this.configPanel ? this.configPanel.getApiConfig() : { provider: 'claude', apiKey: '' };
    }

    /**
     * Get all UI toggle settings.
     * @returns {object}
     */
    getSettings() {
        return this.configPanel ? this.configPanel.getSettings() : {};
    }

    /**
     * Programmatically add a message to the chat log.
     * @param {object} message
     */
    logMessage(message) {
        if (this.chatLog) {
            this.chatLog.addMessage(message);
        }
    }

    // ========================================================================
    // Cleanup
    // ========================================================================

    shutdown() {
        if (this.minimap) this.minimap.destroy();
        if (this.nationPanel) this.nationPanel.destroy();
        if (this.citizenPanel) this.citizenPanel.destroy();
        if (this.diplomacyPanel) this.diplomacyPanel.destroy();
        if (this.chatLog) this.chatLog.destroy();
        if (this.configPanel) this.configPanel.destroy();
    }
}
