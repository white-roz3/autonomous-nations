// ============================================================================
// NationAgent.js - Nation-Level AI Agent for Strategic Decisions via LLM
// ============================================================================

import { NATION_DECISION_INTERVAL, BUILDINGS, UNIT_TYPES, DIPLO_STATES } from '../config.js';

export class NationAgent {
    /**
     * @param {string} nationId
     * @param {import('./AgentScheduler.js').AgentScheduler} agentScheduler
     * @param {import('./SoulManager.js').SoulManager} soulManager
     * @param {import('./MemorySystem.js').MemorySystem} memorySystem
     * @param {object} eventBus - Phaser event emitter
     */
    constructor(nationId, agentScheduler, soulManager, memorySystem, eventBus) {
        this.nationId = nationId;
        this.agentScheduler = agentScheduler;
        this.soulManager = soulManager;
        this.memorySystem = memorySystem;
        this.eventBus = eventBus;

        this.soul = soulManager.getNationSoul(nationId);
        this.decisionTimer = null;
        this.lastDecision = null;
        this.lastDecisionTime = 0;
        this.pendingOrders = [];

        // References to game managers (set via init)
        this._nationManager = null;
        this._diplomacyManager = null;
        this._citizenManager = null;
        this._buildingManager = null;

        // Agent ID for memory system
        this.agentId = `nation_${nationId}`;
    }

    /**
     * Bind to game managers and start the decision loop.
     * @param {object} nationManager
     * @param {object} diplomacyManager
     * @param {object} citizenManager
     * @param {object} buildingManager
     */
    init(nationManager, diplomacyManager, citizenManager, buildingManager) {
        this._nationManager = nationManager;
        this._diplomacyManager = diplomacyManager;
        this._citizenManager = citizenManager;
        this._buildingManager = buildingManager;

        // Start decision loop
        this.decisionTimer = setInterval(() => {
            this.makeDecision();
        }, NATION_DECISION_INTERVAL);

        // Make an initial decision shortly after game start
        setTimeout(() => this.makeDecision(), 5000 + Math.random() * 5000);

        console.log(`[NationAgent:${this.nationId}] Initialized and decision loop started`);
    }

    // ========================================================================
    // Core Decision Loop
    // ========================================================================

    /**
     * The main decision-making method. Gathers context, sends to LLM,
     * parses response into game actions.
     */
    async makeDecision() {
        console.log(`[NationAgent:${this.nationId}] Making decision...`);

        // 1. Gather nation state
        const stateDesc = this.getStateDescription();

        // 2. Gather diplomatic context
        const diploDesc = this.getDiplomaticContext();

        // 3. Gather recent memories
        const memoriesDesc = this.memorySystem.formatMemoriesForPrompt(this.agentId, 5);

        // 4. Build system prompt from nation soul + world context
        const systemPrompt = this._buildSystemPrompt();

        // 5. Build user prompt with available actions and current state
        const userMessage = this._buildUserMessage(stateDesc, diploDesc, memoriesDesc);

        // 6. Send to LLM via scheduler (priority 1 - highest for nation decisions)
        const response = await this.agentScheduler.scheduleRequest(
            this.agentId,
            systemPrompt,
            userMessage,
            1, // highest priority
            () => this.getFallbackDecision() // fallback heuristic
        );

        if (!response) {
            console.warn(`[NationAgent:${this.nationId}] No response received, skipping decision`);
            return;
        }

        // 7. Parse response into game actions
        const actions = this.parseDecision(response);

        if (actions.length > 0) {
            // Queue the actions
            for (const action of actions) {
                this.pendingOrders.push({
                    ...action,
                    timestamp: Date.now(),
                    source: 'llm',
                });
            }

            this.lastDecision = response;
            this.lastDecisionTime = Date.now();

            // 8. Store decision as memory
            const actionSummary = actions.map(a => `${a.type} ${a.args.join(' ')}`).join('; ');
            this.memorySystem.addMemory(
                this.agentId,
                `Made strategic decision: ${actionSummary}. Reasoning: ${response.slice(0, 200)}`,
                'episodic',
                7,
                [],
                ['decision', 'strategy']
            );

            this.eventBus.emit('nation:decision-made', {
                nationId: this.nationId,
                actions,
                rawResponse: response,
            });

            console.log(
                `[NationAgent:${this.nationId}] Decision made: ${actions.length} actions queued`
            );
        } else {
            console.log(`[NationAgent:${this.nationId}] No actionable commands parsed from response`);
        }
    }

    /**
     * Build the system prompt from the nation soul.
     * @private
     * @returns {string}
     */
    _buildSystemPrompt() {
        const soulText = this.soulManager.formatSoulForPrompt(this.soul);

        return `You are the ruling intelligence of a nation in a strategy game. You make high-level decisions for your nation each turn.

${soulText}

You must respond with one or more ACTION COMMANDS from the available list. Each command should be on its own line, prefixed with "ACTION:". You may include brief reasoning before each action, but every response MUST contain at least one ACTION line.

Example response format:
Our food reserves are running low and winter approaches.
ACTION: BUILD farm
We need defenses on the eastern border.
ACTION: TRAIN swordsman 3
The Azuremist traders offered good terms.
ACTION: TRADE azuremist food 50 iron 20

Rules:
- Be strategic and consistent with your nation's values and priorities.
- Consider both short-term survival and long-term growth.
- You may issue 1-4 actions per decision. Do not over-commit resources.
- If at war, military actions should take priority.
- Always consider your diplomatic relationships before aggressive actions.`;
    }

    /**
     * Build the user message with current state and available actions.
     * @private
     */
    _buildUserMessage(stateDesc, diploDesc, memoriesDesc) {
        const buildingTypes = Object.keys(BUILDINGS).map(k => BUILDINGS[k].id).join(', ');
        const unitTypes = Object.keys(UNIT_TYPES).map(k => UNIT_TYPES[k].id).join(', ');

        return `## Current Nation State
${stateDesc}

## Diplomatic Situation
${diploDesc}

${memoriesDesc}

## Available Actions
- BUILD [type] - Construct a building. Types: ${buildingTypes}
- TRAIN [type] [count] - Train military units. Types: ${unitTypes}
- TRADE [nation] [offer_resource] [offer_amount] [request_resource] [request_amount] - Propose trade
- DECLARE_WAR [nation] - Declare war on another nation
- PROPOSE_PEACE [nation] - Offer peace to a nation you are at war with
- PROPOSE_ALLIANCE [nation] - Propose a military alliance
- ASSIGN_JOBS [job] [count] - Reassign citizens to a job
- FOCUS [priority] - Change strategic focus (economy, military, expansion, diplomacy, research)
- EXPAND - Claim new territory adjacent to current borders

What actions should ${this.soul ? this.soul.name : this.nationId} take now? Respond with ACTION: commands.`;
    }

    // ========================================================================
    // Decision Parsing
    // ========================================================================

    /**
     * Parse LLM response text into structured game actions.
     * Flexible parsing: looks for ACTION: prefix or recognizes command keywords
     * even in natural language.
     * @param {string} response
     * @returns {Array<{type: string, args: string[]}>}
     */
    parseDecision(response) {
        if (!response || typeof response !== 'string') return [];

        const actions = [];
        const lines = response.split('\n');

        for (const line of lines) {
            const trimmed = line.trim();

            // Try to match explicit ACTION: prefix
            const actionMatch = trimmed.match(/^ACTION:\s*(.+)/i);
            if (actionMatch) {
                const parsed = this._parseActionLine(actionMatch[1].trim());
                if (parsed) actions.push(parsed);
                continue;
            }

            // Try to match action keywords even without ACTION: prefix
            // This handles LLMs that don't follow the format exactly
            const implicitMatch = trimmed.match(
                /^(BUILD|TRAIN|TRADE|DECLARE_WAR|PROPOSE_PEACE|PROPOSE_ALLIANCE|ASSIGN_JOBS|FOCUS|EXPAND)\b\s*(.*)/i
            );
            if (implicitMatch) {
                const parsed = this._parseActionLine(trimmed);
                if (parsed) actions.push(parsed);
            }
        }

        return actions;
    }

    /**
     * Parse a single action command line into a structured action.
     * @private
     * @param {string} line
     * @returns {{type: string, args: string[]}|null}
     */
    _parseActionLine(line) {
        const parts = line.split(/\s+/).filter(p => p.length > 0);
        if (parts.length === 0) return null;

        const type = parts[0].toUpperCase();
        const args = parts.slice(1).map(a => a.toLowerCase());

        const validTypes = [
            'BUILD', 'TRAIN', 'TRADE', 'DECLARE_WAR', 'PROPOSE_PEACE',
            'PROPOSE_ALLIANCE', 'ASSIGN_JOBS', 'FOCUS', 'EXPAND',
        ];

        if (!validTypes.includes(type)) return null;

        // Validate minimum args
        switch (type) {
            case 'BUILD':
                if (args.length < 1) return null;
                break;
            case 'TRAIN':
                if (args.length < 1) return null;
                if (args.length < 2) args.push('1'); // default count
                break;
            case 'TRADE':
                if (args.length < 5) return null;
                break;
            case 'DECLARE_WAR':
            case 'PROPOSE_PEACE':
            case 'PROPOSE_ALLIANCE':
                if (args.length < 1) return null;
                break;
            case 'ASSIGN_JOBS':
                if (args.length < 2) return null;
                break;
            case 'FOCUS':
                if (args.length < 1) return null;
                break;
            case 'EXPAND':
                // No args needed
                break;
        }

        return { type, args };
    }

    // ========================================================================
    // Order Execution
    // ========================================================================

    /**
     * Called each game tick to process queued orders.
     * Executes one order per tick to avoid overwhelming the game systems.
     */
    executePendingOrders() {
        if (this.pendingOrders.length === 0) return;

        const order = this.pendingOrders.shift();
        const success = this._executeOrder(order);

        if (success) {
            this.eventBus.emit('nation:order-executed', {
                nationId: this.nationId,
                order,
            });
        } else {
            console.warn(
                `[NationAgent:${this.nationId}] Failed to execute order:`,
                order.type, order.args
            );

            // Store failure as memory
            this.memorySystem.addMemory(
                this.agentId,
                `Failed to execute order: ${order.type} ${order.args.join(' ')}. May lack resources or prerequisites.`,
                'episodic',
                4,
                [],
                ['failure', 'order']
            );
        }
    }

    /**
     * Execute a single order against the game managers.
     * @private
     * @param {object} order
     * @returns {boolean} success
     */
    _executeOrder(order) {
        try {
            switch (order.type) {
                case 'BUILD': {
                    if (!this._buildingManager) return false;
                    const buildingType = order.args[0];
                    // Check if building type exists
                    const buildingDef = Object.values(BUILDINGS).find(
                        b => b.id === buildingType
                    );
                    if (!buildingDef) {
                        console.warn(`[NationAgent] Unknown building type: ${buildingType}`);
                        return false;
                    }
                    if (typeof this._buildingManager.requestBuild === 'function') {
                        return this._buildingManager.requestBuild(this.nationId, buildingType);
                    }
                    return false;
                }

                case 'TRAIN': {
                    if (!this._nationManager) return false;
                    const unitType = order.args[0];
                    const count = parseInt(order.args[1], 10) || 1;
                    const unitDef = Object.values(UNIT_TYPES).find(
                        u => u.id === unitType
                    );
                    if (!unitDef) {
                        console.warn(`[NationAgent] Unknown unit type: ${unitType}`);
                        return false;
                    }
                    if (typeof this._nationManager.trainUnits === 'function') {
                        return this._nationManager.trainUnits(this.nationId, unitType, count);
                    }
                    return false;
                }

                case 'TRADE': {
                    if (!this._diplomacyManager) return false;
                    const [targetNation, offerResource, offerAmount, requestResource, requestAmount] = order.args;
                    if (typeof this._diplomacyManager.proposeTrade === 'function') {
                        return this._diplomacyManager.proposeTrade(
                            this.nationId, targetNation,
                            offerResource, parseInt(offerAmount, 10),
                            requestResource, parseInt(requestAmount, 10)
                        );
                    }
                    return false;
                }

                case 'DECLARE_WAR': {
                    if (!this._diplomacyManager) return false;
                    const warTarget = order.args[0];
                    if (typeof this._diplomacyManager.declareWar === 'function') {
                        return this._diplomacyManager.declareWar(this.nationId, warTarget);
                    }
                    return false;
                }

                case 'PROPOSE_PEACE': {
                    if (!this._diplomacyManager) return false;
                    const peaceTarget = order.args[0];
                    if (typeof this._diplomacyManager.proposePeace === 'function') {
                        return this._diplomacyManager.proposePeace(this.nationId, peaceTarget);
                    }
                    return false;
                }

                case 'PROPOSE_ALLIANCE': {
                    if (!this._diplomacyManager) return false;
                    const allyTarget = order.args[0];
                    if (typeof this._diplomacyManager.proposeAlliance === 'function') {
                        return this._diplomacyManager.proposeAlliance(this.nationId, allyTarget);
                    }
                    return false;
                }

                case 'ASSIGN_JOBS': {
                    if (!this._citizenManager) return false;
                    const job = order.args[0];
                    const jobCount = parseInt(order.args[1], 10) || 1;
                    if (typeof this._citizenManager.reassignJobs === 'function') {
                        return this._citizenManager.reassignJobs(this.nationId, job, jobCount);
                    }
                    return false;
                }

                case 'FOCUS': {
                    if (!this._nationManager) return false;
                    const priority = order.args[0];
                    if (typeof this._nationManager.setStrategicFocus === 'function') {
                        this._nationManager.setStrategicFocus(this.nationId, priority);
                        return true;
                    }
                    return false;
                }

                case 'EXPAND': {
                    if (!this._nationManager) return false;
                    if (typeof this._nationManager.expandTerritory === 'function') {
                        return this._nationManager.expandTerritory(this.nationId);
                    }
                    return false;
                }

                default:
                    console.warn(`[NationAgent] Unknown order type: ${order.type}`);
                    return false;
            }
        } catch (error) {
            console.error(`[NationAgent:${this.nationId}] Order execution error:`, error);
            return false;
        }
    }

    // ========================================================================
    // Fallback Heuristics
    // ========================================================================

    /**
     * Heuristic fallback decision when LLM is unavailable.
     * Returns a formatted string that mimics LLM response for parsing.
     * @returns {string}
     */
    getFallbackDecision() {
        const actions = [];
        const state = this._getNationState();

        if (!state) {
            // Cannot access state, do something safe
            return 'ACTION: FOCUS economy';
        }

        const { resources, population, militaryStrength, buildingCount, atWar } = state;

        // Critical: low food
        if (resources.food < 30) {
            actions.push('ACTION: BUILD farm');
            if (population > 4) {
                actions.push('ACTION: ASSIGN_JOBS farmer 2');
            }
        }

        // Low on housing
        if (population > buildingCount.house * 2) {
            actions.push('ACTION: BUILD house');
        }

        // At war: military priority
        if (atWar) {
            if (militaryStrength < 5) {
                actions.push('ACTION: TRAIN swordsman 3');
                actions.push('ACTION: BUILD barracks');
            } else {
                actions.push('ACTION: TRAIN swordsman 2');
            }
        }

        // Low defense and not at war
        if (!atWar && militaryStrength < 3) {
            actions.push('ACTION: TRAIN swordsman 2');
        }

        // Economy focus when stable
        if (resources.food > 80 && resources.wood > 40 && !atWar) {
            if (!buildingCount.market) {
                actions.push('ACTION: BUILD market');
            } else if (!buildingCount.library) {
                actions.push('ACTION: BUILD library');
            } else {
                actions.push('ACTION: EXPAND');
            }
        }

        // Need materials
        if (resources.stone < 15 && resources.iron < 10) {
            actions.push('ACTION: BUILD mine');
        }

        // Default if nothing else triggered
        if (actions.length === 0) {
            actions.push('ACTION: FOCUS economy');
        }

        // Limit to 3 actions
        return actions.slice(0, 3).join('\n');
    }

    // ========================================================================
    // State Description Helpers
    // ========================================================================

    /**
     * Get raw nation state from game managers.
     * @private
     * @returns {object|null}
     */
    _getNationState() {
        try {
            const nm = this._nationManager;
            const dm = this._diplomacyManager;
            const cm = this._citizenManager;
            const bm = this._buildingManager;

            const resources = nm && typeof nm.getResources === 'function'
                ? nm.getResources(this.nationId)
                : { food: 50, wood: 50, stone: 30, iron: 10, gold: 5, knowledge: 0 };

            const population = cm && typeof cm.getPopulation === 'function'
                ? cm.getPopulation(this.nationId)
                : 8;

            const militaryStrength = nm && typeof nm.getMilitaryStrength === 'function'
                ? nm.getMilitaryStrength(this.nationId)
                : 0;

            const buildings = bm && typeof bm.getBuildingsByNation === 'function'
                ? bm.getBuildingsByNation(this.nationId)
                : [];

            const buildingCount = {};
            for (const b of buildings) {
                buildingCount[b.type || b.id] = (buildingCount[b.type || b.id] || 0) + 1;
            }

            // Check war status
            let atWar = false;
            let warTargets = [];
            if (dm && typeof dm.getRelationships === 'function') {
                const rels = dm.getRelationships(this.nationId);
                for (const [nId, state] of Object.entries(rels || {})) {
                    if (state === DIPLO_STATES.AT_WAR) {
                        atWar = true;
                        warTargets.push(nId);
                    }
                }
            }

            return {
                resources,
                population,
                militaryStrength,
                buildings,
                buildingCount,
                atWar,
                warTargets,
            };
        } catch (error) {
            console.error(`[NationAgent:${this.nationId}] Error getting state:`, error);
            return null;
        }
    }

    /**
     * Format current nation state as readable text for LLM prompts.
     * @returns {string}
     */
    getStateDescription() {
        const state = this._getNationState();
        if (!state) return 'Unable to assess current state.';

        const { resources, population, militaryStrength, buildingCount } = state;

        const lines = [
            `**Nation:** ${this.soul ? this.soul.name : this.nationId}`,
            `**Population:** ${population} citizens`,
            `**Military Strength:** ${militaryStrength} combat units`,
            '',
            '**Resources:**',
        ];

        for (const [key, val] of Object.entries(resources)) {
            const status = val < 20 ? ' [LOW!]' : val > 100 ? ' [abundant]' : '';
            lines.push(`  - ${key}: ${val}${status}`);
        }

        lines.push('', '**Buildings:**');
        if (Object.keys(buildingCount).length === 0) {
            lines.push('  - None yet');
        } else {
            for (const [type, count] of Object.entries(buildingCount)) {
                lines.push(`  - ${type}: ${count}`);
            }
        }

        return lines.join('\n');
    }

    /**
     * Format diplomatic situation as text for LLM prompts.
     * @returns {string}
     */
    getDiplomaticContext() {
        if (!this._diplomacyManager) return 'No diplomatic information available.';

        try {
            const lines = [];
            const rels = typeof this._diplomacyManager.getRelationships === 'function'
                ? this._diplomacyManager.getRelationships(this.nationId)
                : {};

            if (!rels || Object.keys(rels).length === 0) {
                return 'No established diplomatic relationships.';
            }

            for (const [nationId, state] of Object.entries(rels)) {
                let statusEmoji = '';
                switch (state) {
                    case DIPLO_STATES.ALLIED: statusEmoji = '[ALLIED]'; break;
                    case DIPLO_STATES.FRIENDLY: statusEmoji = '[Friendly]'; break;
                    case DIPLO_STATES.TRADE_PARTNER: statusEmoji = '[Trade Partner]'; break;
                    case DIPLO_STATES.NEUTRAL: statusEmoji = '[Neutral]'; break;
                    case DIPLO_STATES.RIVAL: statusEmoji = '[RIVAL]'; break;
                    case DIPLO_STATES.HOSTILE: statusEmoji = '[HOSTILE]'; break;
                    case DIPLO_STATES.AT_WAR: statusEmoji = '[AT WAR]'; break;
                    default: statusEmoji = `[${state}]`;
                }
                lines.push(`- ${nationId}: ${statusEmoji}`);
            }

            // Add trade info if available
            if (typeof this._diplomacyManager.getActiveTradeDeals === 'function') {
                const trades = this._diplomacyManager.getActiveTradeDeals(this.nationId);
                if (trades && trades.length > 0) {
                    lines.push('', '**Active Trade Deals:**');
                    for (const trade of trades) {
                        lines.push(`  - Trading ${trade.offer} with ${trade.partner} for ${trade.receive}`);
                    }
                }
            }

            return lines.join('\n');
        } catch (error) {
            console.error(`[NationAgent:${this.nationId}] Error getting diplomatic context:`, error);
            return 'Diplomatic information unavailable.';
        }
    }

    // ========================================================================
    // Event Handling
    // ========================================================================

    /**
     * Record a significant event as a memory.
     * @param {string} description
     * @param {number} importance
     * @param {string[]} tags
     */
    recordEvent(description, importance = 5, tags = []) {
        this.memorySystem.addMemory(
            this.agentId,
            description,
            'episodic',
            importance,
            [],
            tags
        );
    }

    /**
     * Record a diplomatic event as a relationship memory.
     * @param {string} otherNationId
     * @param {string} description
     * @param {number} importance
     */
    recordDiplomaticEvent(otherNationId, description, importance = 6) {
        this.memorySystem.addMemory(
            this.agentId,
            description,
            'relationship',
            importance,
            [`nation_${otherNationId}`],
            ['diplomacy', otherNationId]
        );
    }

    // ========================================================================
    // Lifecycle
    // ========================================================================

    /**
     * Get the last decision response.
     * @returns {string|null}
     */
    getLastDecision() {
        return this.lastDecision;
    }

    /**
     * Get pending order count.
     * @returns {number}
     */
    getPendingOrderCount() {
        return this.pendingOrders.length;
    }

    /**
     * Stop the decision loop and clean up.
     */
    destroy() {
        if (this.decisionTimer) {
            clearInterval(this.decisionTimer);
            this.decisionTimer = null;
        }
        this.pendingOrders = [];
        console.log(`[NationAgent:${this.nationId}] Destroyed`);
    }
}
