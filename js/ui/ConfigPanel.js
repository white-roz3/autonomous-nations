// ============================================================================
// ConfigPanel.js - Settings Panel: API Keys, Game Config, Soul Editor
// Uses HTML DOM elements overlaid on the Phaser canvas for text inputs.
// ============================================================================

import { NATIONS, LLM_PROVIDERS, gameSpeed, setGameSpeed } from '../config.js';
import { eventBus, EVENTS } from '../systems/EventBus.js';

export class ConfigPanel {
    /**
     * @param {Phaser.Scene} scene
     * @param {number} x - Left edge (screen coords)
     * @param {number} y - Top edge (screen coords)
     * @param {number} width
     * @param {number} height
     */
    constructor(scene, x, y, width, height) {
        this.scene = scene;
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;

        // Current settings state
        this._provider = 'claude';
        this._apiKey = '';
        this._connectionStatus = 'disconnected'; // 'disconnected' | 'connecting' | 'connected' | 'error'
        this._showThoughts = true;
        this._showTerritory = true;
        this._autoFollow = false;
        this._selectedSoulId = null;

        // DOM overlay container
        this._domContainer = null;
        this._domCreated = false;

        // Phaser overlay for the darkened background
        this.container = scene.add.container(0, 0);
        this.container.setScrollFactor(0);
        this.container.setDepth(2000);
        this.container.setVisible(false);

        // Full-screen darkened backdrop for modal effect
        const cam = scene.cameras.main;
        this.backdrop = scene.add.graphics();
        this.backdrop.fillStyle(0x000000, 0.6);
        this.backdrop.fillRect(0, 0, cam.width, cam.height);
        this.backdrop.setInteractive(
            new Phaser.Geom.Rectangle(0, 0, cam.width, cam.height),
            Phaser.Geom.Rectangle.Contains
        );
        this.backdrop.on('pointerdown', () => {
            // Click outside panel = close
            this.hide();
        });
        this.container.add(this.backdrop);

        // Soul manager reference (set from UIScene)
        this._soulManager = null;

        // Callbacks
        this._onConnect = null;
        this._onSettingChanged = null;
    }

    /**
     * Set the soul manager reference for the soul editor.
     * @param {SoulManager} soulManager
     */
    setSoulManager(soulManager) {
        this._soulManager = soulManager;
    }

    /**
     * Register a callback for connect button.
     * @param {function({provider, apiKey})} callback
     */
    onConnect(callback) {
        this._onConnect = callback;
    }

    /**
     * Register a callback for when any setting changes.
     * @param {function(settingName, value)} callback
     */
    onSettingChanged(callback) {
        this._onSettingChanged = callback;
    }

    /**
     * Show the config panel.
     */
    show() {
        this.container.setVisible(true);
        this._createDOM();
        this._updateDOM();
    }

    /**
     * Hide the config panel.
     */
    hide() {
        this.container.setVisible(false);
        this._removeDOM();
    }

    /**
     * @returns {boolean}
     */
    isVisible() {
        return this.container && this.container.visible;
    }

    /**
     * Get current API configuration.
     * @returns {{ provider: string, apiKey: string }}
     */
    getApiConfig() {
        return {
            provider: this._provider,
            apiKey: this._apiKey,
        };
    }

    /**
     * Get all toggle settings.
     * @returns {object}
     */
    getSettings() {
        return {
            showThoughts: this._showThoughts,
            showTerritory: this._showTerritory,
            autoFollow: this._autoFollow,
        };
    }

    // ========================================================================
    // DOM Management
    // ========================================================================

    _createDOM() {
        if (this._domCreated) return;

        // Find the Phaser canvas to position relative to it
        const canvas = this.scene.game.canvas;
        const canvasRect = canvas.getBoundingClientRect();

        // Create DOM container
        this._domContainer = document.createElement('div');
        this._domContainer.id = 'config-panel-overlay';
        this._domContainer.style.cssText = `
            position: fixed;
            left: ${canvasRect.left + this.x}px;
            top: ${canvasRect.top + this.y}px;
            width: ${this.width}px;
            max-height: ${this.height}px;
            overflow-y: auto;
            background: rgba(10, 10, 15, 0.95);
            border: 1px solid rgba(255, 255, 255, 0.2);
            border-radius: 8px;
            padding: 16px;
            font-family: monospace;
            font-size: 12px;
            color: #cccccc;
            z-index: 10000;
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
        `;

        // Prevent clicks from propagating to the Phaser canvas
        this._domContainer.addEventListener('pointerdown', (e) => e.stopPropagation());
        this._domContainer.addEventListener('mousedown', (e) => e.stopPropagation());

        // Build HTML content
        this._domContainer.innerHTML = this._buildHTML();

        document.body.appendChild(this._domContainer);
        this._domCreated = true;

        // Bind event handlers
        this._bindEvents();
    }

    _buildHTML() {
        const providerOptions = Object.values(LLM_PROVIDERS).map(p =>
            `<option value="${p.id}" ${p.id === this._provider ? 'selected' : ''}>${p.name}</option>`
        ).join('');

        const statusColor = {
            disconnected: '#888888',
            connecting: '#ffd54f',
            connected: '#66bb6a',
            error: '#ef5350',
        }[this._connectionStatus] || '#888888';

        // Soul editor options
        let soulOptions = '<option value="">-- Select --</option>';
        // Nation souls
        for (const [id, def] of Object.entries(NATIONS)) {
            soulOptions += `<option value="nation:${id}">Nation: ${def.name}</option>`;
        }
        // Archetype souls
        const archetypes = ['farmer', 'miner', 'hunter', 'soldier', 'builder', 'trader', 'scholar', 'leader'];
        for (const arch of archetypes) {
            soulOptions += `<option value="archetype:${arch}">Archetype: ${arch.charAt(0).toUpperCase() + arch.slice(1)}</option>`;
        }

        return `
            <!-- Title -->
            <div style="text-align: center; font-size: 15px; font-weight: bold; color: #ffffff; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.15);">
                Settings
                <span id="cfg-close" style="float: right; cursor: pointer; color: #888; font-size: 18px; line-height: 1;">&times;</span>
            </div>

            <!-- API Configuration -->
            <div style="margin-bottom: 16px;">
                <div style="color: #ffffff; font-size: 12px; font-weight: bold; margin-bottom: 8px;">API Configuration</div>

                <label style="display: block; color: #888; font-size: 10px; margin-bottom: 2px;">Provider</label>
                <select id="cfg-provider" style="
                    width: 100%;
                    background: #1a1a2e;
                    border: 1px solid #333;
                    color: #ffffff;
                    padding: 6px 8px;
                    border-radius: 4px;
                    font-family: monospace;
                    font-size: 11px;
                    margin-bottom: 8px;
                    outline: none;
                ">
                    ${providerOptions}
                </select>

                <label style="display: block; color: #888; font-size: 10px; margin-bottom: 2px;">API Key</label>
                <input id="cfg-apikey" type="password" placeholder="Enter API key..." value="${this._apiKey}" style="
                    width: 100%;
                    box-sizing: border-box;
                    background: #1a1a2e;
                    border: 1px solid #333;
                    color: #ffffff;
                    padding: 6px 8px;
                    border-radius: 4px;
                    font-family: monospace;
                    font-size: 11px;
                    margin-bottom: 8px;
                    outline: none;
                " />

                <div style="display: flex; align-items: center; gap: 8px;">
                    <button id="cfg-connect" style="
                        background: #1a5a2e;
                        border: 1px solid #2e7d32;
                        color: #ffffff;
                        padding: 6px 14px;
                        border-radius: 4px;
                        font-family: monospace;
                        font-size: 11px;
                        cursor: pointer;
                    ">Connect</button>
                    <span style="font-size: 10px;">
                        Status: <span id="cfg-status" style="color: ${statusColor}; font-weight: bold;">${this._connectionStatus}</span>
                    </span>
                </div>
            </div>

            <div style="border-top: 1px solid rgba(255,255,255,0.1); margin: 8px 0;"></div>

            <!-- Game Settings -->
            <div style="margin-bottom: 16px;">
                <div style="color: #ffffff; font-size: 12px; font-weight: bold; margin-bottom: 8px;">Game Settings</div>

                <label style="display: block; color: #888; font-size: 10px; margin-bottom: 4px;">
                    Game Speed: <span id="cfg-speed-val">${gameSpeed}x</span>
                </label>
                <input id="cfg-speed" type="range" min="0.5" max="10" step="0.5" value="${gameSpeed}" style="
                    width: 100%;
                    margin-bottom: 10px;
                    accent-color: #4CAF50;
                " />

                <div style="margin-bottom: 6px;">
                    <label style="display: flex; align-items: center; gap: 6px; cursor: pointer; font-size: 11px;">
                        <input id="cfg-thoughts" type="checkbox" ${this._showThoughts ? 'checked' : ''} style="accent-color: #4CAF50;" />
                        Show thought bubbles
                    </label>
                </div>

                <div style="margin-bottom: 6px;">
                    <label style="display: flex; align-items: center; gap: 6px; cursor: pointer; font-size: 11px;">
                        <input id="cfg-territory" type="checkbox" ${this._showTerritory ? 'checked' : ''} style="accent-color: #4CAF50;" />
                        Show territory overlay
                    </label>
                </div>

                <div style="margin-bottom: 6px;">
                    <label style="display: flex; align-items: center; gap: 6px; cursor: pointer; font-size: 11px;">
                        <input id="cfg-autofollow" type="checkbox" ${this._autoFollow ? 'checked' : ''} style="accent-color: #4CAF50;" />
                        Auto-camera follow
                    </label>
                </div>
            </div>

            <div style="border-top: 1px solid rgba(255,255,255,0.1); margin: 8px 0;"></div>

            <!-- Soul Editor -->
            <div style="margin-bottom: 8px;">
                <div style="color: #ffffff; font-size: 12px; font-weight: bold; margin-bottom: 8px;">Soul Editor</div>

                <label style="display: block; color: #888; font-size: 10px; margin-bottom: 2px;">Select Entity</label>
                <select id="cfg-soul-select" style="
                    width: 100%;
                    background: #1a1a2e;
                    border: 1px solid #333;
                    color: #ffffff;
                    padding: 6px 8px;
                    border-radius: 4px;
                    font-family: monospace;
                    font-size: 11px;
                    margin-bottom: 8px;
                    outline: none;
                ">
                    ${soulOptions}
                </select>

                <label style="display: block; color: #888; font-size: 10px; margin-bottom: 2px;">Soul Content</label>
                <textarea id="cfg-soul-text" rows="10" placeholder="Select an entity to view/edit its soul..." style="
                    width: 100%;
                    box-sizing: border-box;
                    background: #1a1a2e;
                    border: 1px solid #333;
                    color: #ce93d8;
                    padding: 8px;
                    border-radius: 4px;
                    font-family: monospace;
                    font-size: 10px;
                    resize: vertical;
                    outline: none;
                    min-height: 100px;
                "></textarea>

                <button id="cfg-soul-save" style="
                    background: #1a3a5e;
                    border: 1px solid #1565c0;
                    color: #ffffff;
                    padding: 6px 14px;
                    border-radius: 4px;
                    font-family: monospace;
                    font-size: 11px;
                    cursor: pointer;
                    margin-top: 6px;
                ">Save Soul</button>
                <span id="cfg-soul-status" style="font-size: 10px; color: #888; margin-left: 8px;"></span>
            </div>
        `;
    }

    _bindEvents() {
        if (!this._domContainer) return;

        // Close button
        const closeBtn = this._domContainer.querySelector('#cfg-close');
        if (closeBtn) {
            closeBtn.addEventListener('click', () => this.hide());
        }

        // Provider dropdown
        const providerSelect = this._domContainer.querySelector('#cfg-provider');
        if (providerSelect) {
            providerSelect.addEventListener('change', (e) => {
                this._provider = e.target.value;
                this._emitSetting('provider', this._provider);
            });
        }

        // API key input
        const apiKeyInput = this._domContainer.querySelector('#cfg-apikey');
        if (apiKeyInput) {
            apiKeyInput.addEventListener('input', (e) => {
                this._apiKey = e.target.value;
            });
        }

        // Connect button
        const connectBtn = this._domContainer.querySelector('#cfg-connect');
        if (connectBtn) {
            connectBtn.addEventListener('click', () => {
                this._setConnectionStatus('connecting');
                if (this._onConnect) {
                    const result = this._onConnect({
                        provider: this._provider,
                        apiKey: this._apiKey,
                    });
                    // If it returns a Promise, handle it
                    if (result && typeof result.then === 'function') {
                        result.then(() => {
                            this._setConnectionStatus('connected');
                        }).catch(() => {
                            this._setConnectionStatus('error');
                        });
                    }
                }
            });
        }

        // Speed slider
        const speedSlider = this._domContainer.querySelector('#cfg-speed');
        const speedVal = this._domContainer.querySelector('#cfg-speed-val');
        if (speedSlider) {
            speedSlider.addEventListener('input', (e) => {
                const speed = parseFloat(e.target.value);
                setGameSpeed(speed);
                if (speedVal) speedVal.textContent = `${speed}x`;
                this._emitSetting('gameSpeed', speed);
                eventBus.emit(EVENTS.GAME_SPEED_CHANGED, { speed });
            });
        }

        // Toggle: thoughts
        const thoughtsCheckbox = this._domContainer.querySelector('#cfg-thoughts');
        if (thoughtsCheckbox) {
            thoughtsCheckbox.addEventListener('change', (e) => {
                this._showThoughts = e.target.checked;
                this._emitSetting('showThoughts', this._showThoughts);
            });
        }

        // Toggle: territory
        const territoryCheckbox = this._domContainer.querySelector('#cfg-territory');
        if (territoryCheckbox) {
            territoryCheckbox.addEventListener('change', (e) => {
                this._showTerritory = e.target.checked;
                this._emitSetting('showTerritory', this._showTerritory);
            });
        }

        // Toggle: auto-follow
        const autoFollowCheckbox = this._domContainer.querySelector('#cfg-autofollow');
        if (autoFollowCheckbox) {
            autoFollowCheckbox.addEventListener('change', (e) => {
                this._autoFollow = e.target.checked;
                this._emitSetting('autoFollow', this._autoFollow);
            });
        }

        // Soul select
        const soulSelect = this._domContainer.querySelector('#cfg-soul-select');
        if (soulSelect) {
            soulSelect.addEventListener('change', (e) => {
                this._onSoulSelected(e.target.value);
            });
        }

        // Soul save
        const soulSaveBtn = this._domContainer.querySelector('#cfg-soul-save');
        if (soulSaveBtn) {
            soulSaveBtn.addEventListener('click', () => {
                this._onSoulSave();
            });
        }
    }

    _onSoulSelected(value) {
        if (!value || !this._soulManager) {
            this._selectedSoulId = null;
            const textarea = this._domContainer.querySelector('#cfg-soul-text');
            if (textarea) textarea.value = '';
            return;
        }

        this._selectedSoulId = value;
        const [type, id] = value.split(':');

        let soul = null;
        if (type === 'nation') {
            soul = this._soulManager.getNationSoul(id);
        } else if (type === 'archetype') {
            soul = this._soulManager.getCitizenSoul(id);
        }

        const textarea = this._domContainer.querySelector('#cfg-soul-text');
        if (textarea && soul) {
            textarea.value = this._soulManager.formatSoulForPrompt(soul);
        } else if (textarea) {
            textarea.value = 'Soul not found.';
        }
    }

    _onSoulSave() {
        if (!this._selectedSoulId || !this._soulManager) return;

        const textarea = this._domContainer.querySelector('#cfg-soul-text');
        const statusEl = this._domContainer.querySelector('#cfg-soul-status');
        if (!textarea) return;

        const content = textarea.value;
        const [type, id] = this._selectedSoulId.split(':');

        try {
            // Parse the markdown-formatted soul back into structured data
            // For simplicity, we store as a custom override with the raw text
            // The SoulManager.updateSoul can handle partial merges
            if (type === 'nation') {
                this._soulManager.updateSoul(id, { _rawOverride: content });
            } else if (type === 'archetype') {
                this._soulManager.updateSoul(`archetype_${id}`, { _rawOverride: content });
            }

            if (statusEl) {
                statusEl.textContent = 'Saved!';
                statusEl.style.color = '#66bb6a';
                setTimeout(() => {
                    if (statusEl) {
                        statusEl.textContent = '';
                    }
                }, 2000);
            }
        } catch (e) {
            console.error('[ConfigPanel] Soul save error:', e);
            if (statusEl) {
                statusEl.textContent = 'Error saving';
                statusEl.style.color = '#ef5350';
            }
        }
    }

    _setConnectionStatus(status) {
        this._connectionStatus = status;
        const statusEl = this._domContainer
            ? this._domContainer.querySelector('#cfg-status')
            : null;
        if (statusEl) {
            statusEl.textContent = status;
            const color = {
                disconnected: '#888888',
                connecting: '#ffd54f',
                connected: '#66bb6a',
                error: '#ef5350',
            }[status] || '#888888';
            statusEl.style.color = color;
        }
    }

    /**
     * Externally set the connection status (e.g., after LLMClient test).
     * @param {string} status
     */
    setConnectionStatus(status) {
        this._setConnectionStatus(status);
    }

    _emitSetting(name, value) {
        if (this._onSettingChanged) {
            this._onSettingChanged(name, value);
        }
    }

    _updateDOM() {
        if (!this._domContainer) return;

        // Update position relative to canvas
        const canvas = this.scene.game.canvas;
        const canvasRect = canvas.getBoundingClientRect();
        this._domContainer.style.left = `${canvasRect.left + this.x}px`;
        this._domContainer.style.top = `${canvasRect.top + this.y}px`;
    }

    _removeDOM() {
        if (this._domContainer && this._domContainer.parentNode) {
            this._domContainer.parentNode.removeChild(this._domContainer);
        }
        this._domContainer = null;
        this._domCreated = false;
    }

    destroy() {
        this._removeDOM();
        if (this.container) {
            this.container.destroy(true);
            this.container = null;
        }
    }
}
