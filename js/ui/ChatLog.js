// ============================================================================
// ChatLog.js - Scrolling Log of Agent Thoughts and World Events
// ============================================================================

import { NATIONS } from '../config.js';
import { eventBus, EVENTS } from '../systems/EventBus.js';

// Message type color mapping
const TYPE_COLORS = {
    thought:   '#cccccc',
    decision:  '#ffd54f',
    combat:    '#ef5350',
    diplomacy: '#42a5f5',
    event:     '#66bb6a',
    system:    '#b0bec5',
};

// Max messages in the buffer
const MAX_MESSAGES = 200;

export class ChatLog {
    /**
     * @param {Phaser.Scene} scene
     * @param {number} x - Left edge
     * @param {number} y - Top edge
     * @param {number} width
     * @param {number} height
     */
    constructor(scene, x, y, width, height) {
        this.scene = scene;
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;

        // Message buffer
        this.messages = [];

        // Container
        this.container = scene.add.container(x, y);
        this.container.setScrollFactor(0);
        this.container.setDepth(1000);

        // Background
        this.bg = scene.add.graphics();
        this.bg.fillStyle(0x000000, 0.85);
        this.bg.fillRoundedRect(0, 0, width, height, 4);
        this.bg.lineStyle(1, 0xffffff, 0.15);
        this.bg.strokeRoundedRect(0, 0, width, height, 4);
        this.container.add(this.bg);

        // Title bar
        this.titleBar = scene.add.graphics();
        this.titleBar.fillStyle(0x111111, 0.9);
        this.titleBar.fillRoundedRect(0, 0, width, 18, { tl: 4, tr: 4, bl: 0, br: 0 });
        this.container.add(this.titleBar);

        this.titleText = scene.add.text(6, 2, 'Event Log', {
            fontFamily: 'monospace',
            fontSize: '10px',
            fill: '#aaaaaa',
            fontStyle: 'bold',
        }).setOrigin(0, 0);
        this.container.add(this.titleText);

        // Filter indicator
        this._activeFilter = null;
        this.filterText = scene.add.text(width - 6, 2, 'ALL', {
            fontFamily: 'monospace',
            fontSize: '9px',
            fill: '#666666',
        }).setOrigin(1, 0);
        this.container.add(this.filterText);

        // Mask for clipping text to panel bounds
        const maskShape = scene.make.graphics({ x: x, y: y + 20 });
        maskShape.fillStyle(0xffffff);
        maskShape.fillRect(0, 0, width, height - 20);
        this.mask = maskShape.createGeometryMask();

        // Text content area
        this.contentContainer = scene.add.container(0, 20);
        this.contentContainer.setMask(this.mask);
        this.container.add(this.contentContainer);

        // Pre-allocate text objects for visible lines
        this._lineHeight = 13;
        this._maxVisibleLines = Math.floor((height - 20) / this._lineHeight);
        this._padding = 4;

        this.textLines = [];
        for (let i = 0; i < this._maxVisibleLines; i++) {
            const line = scene.add.text(this._padding, i * this._lineHeight, '', {
                fontFamily: 'monospace',
                fontSize: '9px',
                fill: '#cccccc',
                wordWrap: { width: width - this._padding * 2 },
            }).setOrigin(0, 0);
            this.contentContainer.add(line);
            this.textLines.push(line);
        }

        // Scroll position (0 = bottom, positive = scrolled up)
        this._scrollOffset = 0;

        // Scroll zone interaction
        this.scrollZone = scene.add.zone(0, 20, width, height - 20)
            .setOrigin(0, 0)
            .setInteractive();
        this.container.add(this.scrollZone);

        this.scrollZone.on('wheel', (pointer, dx, dy) => {
            if (dy > 0) {
                this._scrollOffset = Math.max(0, this._scrollOffset - 1);
            } else {
                this._scrollOffset = Math.min(
                    Math.max(0, this.messages.length - this._maxVisibleLines),
                    this._scrollOffset + 1
                );
            }
            this._renderMessages();
        });

        // Auto-scroll flag: if true, always show newest messages
        this._autoScroll = true;

        // Subscribe to events
        this._subscribeEvents();

        // Add initial system message
        this.addMessage({
            text: 'Simulation started. Watching nations grow...',
            type: 'system',
        });
    }

    /**
     * Subscribe to game events for automatic logging.
     */
    _subscribeEvents() {
        // Citizen thoughts
        eventBus.on(EVENTS.CITIZEN_THOUGHT, (data) => {
            this.addMessage({
                text: data.thought || data.text || 'thinking...',
                type: 'thought',
                nationId: data.nationId,
                citizenName: data.citizenName || data.name,
            });
        });

        // Nation decisions
        eventBus.on(EVENTS.NATION_DECISION, (data) => {
            const def = NATIONS[data.nationId];
            const name = def ? def.name : data.nationId;
            this.addMessage({
                text: `${name}: ${data.decision || data.description || 'made a decision'}`,
                type: 'decision',
                nationId: data.nationId,
            });
        });

        // Combat events
        eventBus.on(EVENTS.COMBAT_BATTLE_START, (data) => {
            this.addMessage({
                text: `Battle started between ${data.attacker || '?'} and ${data.defender || '?'}`,
                type: 'combat',
            });
        });

        eventBus.on(EVENTS.COMBAT_DEATH, (data) => {
            this.addMessage({
                text: `${data.name || 'A citizen'} has fallen in combat`,
                type: 'combat',
                nationId: data.nationId,
            });
        });

        // Diplomacy events
        eventBus.on(EVENTS.DIPLO_FIRST_CONTACT, (data) => {
            const aDef = NATIONS[data.nationA];
            const bDef = NATIONS[data.nationB];
            this.addMessage({
                text: `First contact: ${aDef ? aDef.name : data.nationA} meets ${bDef ? bDef.name : data.nationB}`,
                type: 'diplomacy',
            });
        });

        eventBus.on(EVENTS.DIPLO_STATE_CHANGED, (data) => {
            const aDef = NATIONS[data.nationA];
            const bDef = NATIONS[data.nationB];
            this.addMessage({
                text: `${aDef ? aDef.name : data.nationA} <-> ${bDef ? bDef.name : data.nationB}: ${data.previousState} -> ${data.newState}`,
                type: 'diplomacy',
            });
        });

        eventBus.on(EVENTS.DIPLO_WAR_DECLARED, (data) => {
            const aggDef = NATIONS[data.aggressor];
            const targDef = NATIONS[data.target];
            this.addMessage({
                text: `WAR! ${aggDef ? aggDef.name : data.aggressor} declares war on ${targDef ? targDef.name : data.target}!`,
                type: 'combat',
            });
        });

        eventBus.on(EVENTS.DIPLO_ALLIANCE_FORMED, (data) => {
            const aDef = NATIONS[data.nationA];
            const bDef = NATIONS[data.nationB];
            this.addMessage({
                text: `Alliance formed: ${aDef ? aDef.name : data.nationA} & ${bDef ? bDef.name : data.nationB}`,
                type: 'diplomacy',
            });
        });

        eventBus.on(EVENTS.DIPLO_TRADE_ACCEPTED, (data) => {
            const fromDef = NATIONS[data.from];
            const toDef = NATIONS[data.to];
            this.addMessage({
                text: `Trade accepted: ${fromDef ? fromDef.name : data.from} <-> ${toDef ? toDef.name : data.to}`,
                type: 'diplomacy',
            });
        });

        // Building events
        eventBus.on(EVENTS.NATION_BUILDING_BUILT, (data) => {
            const def = NATIONS[data.nationId];
            const name = def ? def.name : data.nationId;
            this.addMessage({
                text: `${name} built a ${data.buildingName || data.type || 'building'}`,
                type: 'event',
                nationId: data.nationId,
            });
        });

        // Citizen birth/death
        eventBus.on(EVENTS.NATION_CITIZEN_BORN, (data) => {
            const def = NATIONS[data.nationId];
            const name = def ? def.name : data.nationId;
            this.addMessage({
                text: `New citizen born in ${name}: ${data.citizenName || 'unnamed'}`,
                type: 'event',
                nationId: data.nationId,
            });
        });

        eventBus.on(EVENTS.NATION_CITIZEN_DIED, (data) => {
            const def = NATIONS[data.nationId];
            const name = def ? def.name : data.nationId;
            this.addMessage({
                text: `Citizen of ${name} has died: ${data.citizenName || 'unnamed'}`,
                type: 'event',
                nationId: data.nationId,
            });
        });

        // Agent decisions
        eventBus.on(EVENTS.AGENT_DECISION, (data) => {
            this.addMessage({
                text: `[AI] ${data.agentType || ''}: ${data.summary || data.decision || '...'}`,
                type: 'decision',
                nationId: data.nationId,
            });
        });
    }

    /**
     * Add a message to the log.
     * @param {object} message - { text, type, nationId?, citizenName? }
     */
    addMessage(message) {
        const now = new Date();
        const timestamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

        const entry = {
            text: message.text || '',
            type: message.type || 'event',
            nationId: message.nationId || null,
            citizenName: message.citizenName || null,
            timestamp,
            time: now.getTime(),
        };

        this.messages.push(entry);

        // FIFO: remove oldest if exceeding max
        while (this.messages.length > MAX_MESSAGES) {
            this.messages.shift();
        }

        // Auto-scroll to bottom if enabled
        if (this._autoScroll) {
            this._scrollOffset = 0;
        }

        this._renderMessages();
    }

    /**
     * Re-render visible messages based on scroll position.
     */
    _renderMessages() {
        const filtered = this._activeFilter
            ? this.messages.filter(m => m.type === this._activeFilter)
            : this.messages;

        // Calculate which messages to show
        const total = filtered.length;
        const startIdx = Math.max(0, total - this._maxVisibleLines - this._scrollOffset);
        const endIdx = Math.min(total, startIdx + this._maxVisibleLines);

        for (let i = 0; i < this._maxVisibleLines; i++) {
            const msgIdx = startIdx + i;
            const line = this.textLines[i];

            if (msgIdx < endIdx && msgIdx < total) {
                const msg = filtered[msgIdx];
                const color = TYPE_COLORS[msg.type] || '#cccccc';

                // Format: [HH:MM:SS] optional_prefix: text
                let prefix = '';
                if (msg.citizenName) {
                    prefix = `${msg.citizenName}: `;
                } else if (msg.nationId) {
                    const def = NATIONS[msg.nationId];
                    if (def && msg.type !== 'decision') {
                        prefix = `[${def.name.substring(0, 4)}] `;
                    }
                }

                const displayText = `[${msg.timestamp}] ${prefix}${msg.text}`;

                // Truncate if too long for a single line display
                const maxChars = Math.floor((this.width - this._padding * 2) / 5.5);
                const truncated = displayText.length > maxChars
                    ? displayText.substring(0, maxChars - 3) + '...'
                    : displayText;

                line.setText(truncated);
                line.setColor(color);
                line.setVisible(true);
            } else {
                line.setText('');
                line.setVisible(false);
            }
        }

        // Update auto-scroll state
        this._autoScroll = this._scrollOffset === 0;
    }

    /**
     * Set a type filter for the log.
     * @param {string|null} type - null for all, or 'thought', 'decision', 'combat', 'diplomacy', 'event'
     */
    setFilter(type) {
        this._activeFilter = type;
        this._scrollOffset = 0;
        this.filterText.setText(type ? type.toUpperCase() : 'ALL');
        this._renderMessages();
    }

    /**
     * Clear all messages.
     */
    clear() {
        this.messages = [];
        this._scrollOffset = 0;
        this._renderMessages();
    }

    /**
     * Set visibility.
     * @param {boolean} visible
     */
    setVisible(visible) {
        this.container.setVisible(visible);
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
