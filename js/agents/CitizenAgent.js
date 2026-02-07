// ============================================================================
// CitizenAgent.js - Citizen-Level AI Agent with Personality-Driven Decisions
// ============================================================================

import {
    CITIZEN_DECISION_INTERVAL,
    NEEDS,
    JOBS,
    NODE_TYPES,
} from '../config.js';

export class CitizenAgent {
    /**
     * @param {object} citizen - Entity reference with id, nationId, job, needs, position, etc.
     * @param {import('./NationAgent.js').NationAgent} nationAgent
     * @param {import('./AgentScheduler.js').AgentScheduler} agentScheduler
     * @param {import('./SoulManager.js').SoulManager} soulManager
     * @param {import('./MemorySystem.js').MemorySystem} memorySystem
     * @param {object} eventBus - Phaser event emitter
     */
    constructor(citizen, nationAgent, agentScheduler, soulManager, memorySystem, eventBus) {
        this.citizen = citizen;
        this.nationAgent = nationAgent;
        this.agentScheduler = agentScheduler;
        this.soulManager = soulManager;
        this.memorySystem = memorySystem;
        this.eventBus = eventBus;

        this.soul = null;
        this.decisionTimer = null;
        this.currentTask = null;
        this.taskQueue = [];

        // Agent ID for memory system
        this.agentId = `citizen_${citizen.id}`;

        // Track conversation history for social interactions
        this._recentConversations = [];
        this._maxConversations = 10;
    }

    /**
     * Generate personalized soul and start decision loop.
     */
    init() {
        // Generate or retrieve personalized soul
        this.soul = this.soulManager.getOrCreateCitizenSoul(
            this.citizen.id,
            this.citizen.nationId,
            this.citizen.job || JOBS.IDLE
        );

        // Start decision loop with slight randomization to avoid all citizens deciding simultaneously
        const jitter = Math.random() * 10000; // 0-10s random offset
        this.decisionTimer = setInterval(() => {
            this.makeDecision();
        }, CITIZEN_DECISION_INTERVAL);

        // Initial decision after a short delay
        setTimeout(() => this.makeDecision(), 2000 + jitter);

        console.log(
            `[CitizenAgent:${this.citizen.id}] Initialized as ${this.soul.role} ` +
            `in ${this.soul.nation} (${this.soul.personality.join(', ')})`
        );
    }

    // ========================================================================
    // Core Decision Loop
    // ========================================================================

    /**
     * The main citizen decision-making method.
     */
    async makeDecision() {
        // 1. Check critical needs - override with survival behavior
        const urgentAction = this._checkCriticalNeeds();
        if (urgentAction) {
            this.currentTask = urgentAction;
            this.executeAction(urgentAction);
            this.addThought(urgentAction.thought || `I need to ${urgentAction.type.toLowerCase()} urgently!`);
            return;
        }

        // 2. Check nation orders - directives from the nation agent
        const nationOrder = this._checkNationOrders();

        // 3. Gather context about surroundings
        const contextDesc = this.getContextDescription();

        // 4. Build system prompt from citizen soul + nation context
        const systemPrompt = this._buildSystemPrompt();

        // 5. Build user prompt with available actions
        const userMessage = this._buildUserMessage(contextDesc, nationOrder);

        // Determine priority based on urgency
        let priority = 5; // self-directed default
        if (nationOrder) priority = 3; // nation order
        // Survival priorities are handled above

        // 6. Send to LLM via scheduler
        const response = await this.agentScheduler.scheduleRequest(
            this.agentId,
            systemPrompt,
            userMessage,
            priority,
            () => this.getFallbackAction() // heuristic fallback
        );

        if (!response) {
            console.log(`[CitizenAgent:${this.citizen.id}] No response, using idle behavior`);
            return;
        }

        // 7. Parse and execute action
        const action = this.parseAction(response);
        if (action) {
            this.currentTask = action;
            this.executeAction(action);

            // 8. Store decision and outcome as memory
            this.memorySystem.addMemory(
                this.agentId,
                `Decided to ${action.type}: ${action.args.join(' ')}. ${response.slice(0, 100)}`,
                'episodic',
                3 + (priority <= 3 ? 2 : 0), // higher importance for urgent decisions
                [],
                ['decision', action.type.toLowerCase()]
            );

            // 9. Add thought to citizen's thought bubble
            this.addThought(action.thought || this._generateThought(action));
        }
    }

    /**
     * Build system prompt from citizen soul.
     * @private
     * @returns {string}
     */
    _buildSystemPrompt() {
        const soulText = this.soulManager.formatSoulForPrompt(this.soul);
        const nationSoul = this.soulManager.getNationSoul(this.citizen.nationId);
        const nationName = nationSoul ? nationSoul.name : this.citizen.nationId;

        return `You are a citizen living in ${nationName}, a nation in a simulation game. You have your own personality, goals, and fears that drive your decisions.

${soulText}

You must respond with exactly ONE action command. Prefix it with "ACTION:" on its own line. You may include a brief thought or reasoning (1-2 sentences) before the action, which will appear as your thought bubble in the game.

Example:
The crops look ready for harvest and my stomach is growling.
ACTION: HARVEST food

Rules:
- You are a ${this.soul.role}. Stay in character.
- Consider your personality traits: ${this.soul.personality.join(', ')}.
- Prioritize survival (hunger, rest, safety) when needs are low.
- Follow nation directives when given, but your personality may influence how eagerly you comply.
- Social interactions build relationships and morale.
- Only issue ONE action per response.`;
    }

    /**
     * Build user message with context and available actions.
     * @private
     */
    _buildUserMessage(contextDesc, nationOrder) {
        const needs = this._getNeeds();
        const memories = this.memorySystem.formatMemoriesForPrompt(this.agentId, 5);

        let orderText = '';
        if (nationOrder) {
            orderText = `\n## Nation Directive\nYour nation has ordered: ${nationOrder}\nYou should follow this unless survival needs override it.\n`;
        }

        return `## Your Current State
**Job:** ${this.citizen.job || 'idle'}
**Hunger:** ${needs.hunger}/100 ${needs.hunger < NEEDS.HUNGER_CRITICAL ? '[CRITICAL - FIND FOOD!]' : needs.hunger < 40 ? '[Getting hungry]' : ''}
**Rest:** ${needs.rest}/100 ${needs.rest < NEEDS.REST_CRITICAL ? '[CRITICAL - MUST REST!]' : needs.rest < 30 ? '[Tired]' : ''}
**Safety:** ${needs.safety}/100 ${needs.safety < NEEDS.SAFETY_CRITICAL ? '[IN DANGER!]' : ''}
**Current Task:** ${this.currentTask ? this.currentTask.type : 'None'}
${orderText}
## Surroundings
${contextDesc}

${memories}

## Available Actions
- MOVE_TO [x] [y] - Walk to a location
- HARVEST [resource_type] - Go to nearest resource and harvest (food, wood, stone, iron, gold)
- BUILD [building_type] - Help construct a building
- FIGHT [target_id] - Attack an enemy
- REST - Go to nearest house to rest
- EAT - Consume food from inventory or go find food
- TRADE [citizen_id] [offer_item] [request_item] - Trade with another citizen
- TALK [citizen_id] [message] - Social interaction with another citizen
- PATROL [area] - Guard an area (for soldiers)
- RESEARCH - Work at the library (for scholars)

What do you do? Respond with your thought and one ACTION: command.`;
    }

    // ========================================================================
    // Need Checking
    // ========================================================================

    /**
     * Get current citizen needs.
     * @private
     * @returns {object}
     */
    _getNeeds() {
        if (this.citizen.needs) {
            return {
                hunger: this.citizen.needs.hunger ?? 80,
                rest: this.citizen.needs.rest ?? 80,
                safety: this.citizen.needs.safety ?? 80,
            };
        }
        return { hunger: 80, rest: 80, safety: 80 };
    }

    /**
     * Check for critical needs that override normal decision-making.
     * @private
     * @returns {object|null} An urgent action or null
     */
    _checkCriticalNeeds() {
        const needs = this._getNeeds();

        // Starvation: immediate food seeking
        if (needs.hunger < NEEDS.HUNGER_CRITICAL) {
            return {
                type: 'EAT',
                args: [],
                thought: 'I am starving... I must find food immediately!',
                priority: 'survival',
            };
        }

        // Exhaustion: must rest
        if (needs.rest < NEEDS.REST_CRITICAL) {
            return {
                type: 'REST',
                args: [],
                thought: 'I can barely keep my eyes open... need to rest.',
                priority: 'survival',
            };
        }

        // Under direct attack
        if (needs.safety < NEEDS.SAFETY_CRITICAL) {
            // Personality determines flee vs fight
            const isBrave = this.soul && (
                this.soul.personality.includes('brave') ||
                this.soul.personality.includes('bold') ||
                this.soul.personality.includes('protective') ||
                this.soul.role === 'soldier'
            );

            if (isBrave) {
                return {
                    type: 'FIGHT',
                    args: ['nearest_threat'],
                    thought: 'Danger! I will stand and fight!',
                    priority: 'survival',
                };
            } else {
                return {
                    type: 'MOVE_TO',
                    args: ['safe_zone'],
                    thought: 'Danger! I need to get to safety!',
                    priority: 'survival',
                };
            }
        }

        return null;
    }

    /**
     * Check if the nation agent has issued orders relevant to this citizen.
     * @private
     * @returns {string|null}
     */
    _checkNationOrders() {
        if (!this.nationAgent) return null;

        // Check pending orders that match this citizen's job
        const orders = this.nationAgent.pendingOrders || [];
        for (const order of orders) {
            if (order.type === 'ASSIGN_JOBS' && order.args[0] === this.citizen.job) {
                return `Reassigned to ${order.args[0]} duty. Focus on ${order.args[0]} tasks.`;
            }
            if (order.type === 'FOCUS') {
                const focus = order.args[0];
                if (focus === 'military' && this.citizen.job === JOBS.SOLDIER) {
                    return 'Military alert! Increase patrol frequency and readiness.';
                }
                if (focus === 'economy' && [JOBS.FARMER, JOBS.MINER, JOBS.LUMBERJACK].includes(this.citizen.job)) {
                    return 'Economic priority! Maximize resource production.';
                }
            }
        }

        return null;
    }

    // ========================================================================
    // Action Parsing
    // ========================================================================

    /**
     * Parse an LLM response into a structured action.
     * @param {string} response
     * @returns {object|null}
     */
    parseAction(response) {
        if (!response || typeof response !== 'string') return null;

        const lines = response.split('\n');
        let thought = '';
        let actionLine = null;

        for (const line of lines) {
            const trimmed = line.trim();

            // Look for explicit ACTION: prefix
            const actionMatch = trimmed.match(/^ACTION:\s*(.+)/i);
            if (actionMatch) {
                actionLine = actionMatch[1].trim();
                break;
            }

            // Look for implicit action keywords at line start
            const implicitMatch = trimmed.match(
                /^(MOVE_TO|HARVEST|BUILD|FIGHT|REST|EAT|TRADE|TALK|PATROL|RESEARCH)\b\s*(.*)/i
            );
            if (implicitMatch) {
                actionLine = trimmed;
                break;
            }

            // Accumulate thought text
            if (trimmed.length > 0) {
                thought += (thought ? ' ' : '') + trimmed;
            }
        }

        if (!actionLine) return null;

        const parts = actionLine.split(/\s+/).filter(p => p.length > 0);
        if (parts.length === 0) return null;

        const type = parts[0].toUpperCase();
        const args = parts.slice(1);

        const validTypes = [
            'MOVE_TO', 'HARVEST', 'BUILD', 'FIGHT', 'REST', 'EAT',
            'TRADE', 'TALK', 'PATROL', 'RESEARCH',
        ];

        if (!validTypes.includes(type)) return null;

        return {
            type,
            args,
            thought: thought.slice(0, 150), // cap thought length
        };
    }

    // ========================================================================
    // Action Execution
    // ========================================================================

    /**
     * Translate a parsed action into game commands.
     * @param {object} action - { type, args, thought }
     */
    executeAction(action) {
        if (!action) return;

        this.eventBus.emit('citizen:action', {
            citizenId: this.citizen.id,
            nationId: this.citizen.nationId,
            action,
        });

        try {
            switch (action.type) {
                case 'MOVE_TO':
                    this._executeMoveTo(action.args);
                    break;

                case 'HARVEST':
                    this._executeHarvest(action.args);
                    break;

                case 'BUILD':
                    this._executeBuild(action.args);
                    break;

                case 'FIGHT':
                    this._executeFight(action.args);
                    break;

                case 'REST':
                    this._executeRest();
                    break;

                case 'EAT':
                    this._executeEat();
                    break;

                case 'TRADE':
                    this._executeTrade(action.args);
                    break;

                case 'TALK':
                    this._executeTalk(action.args);
                    break;

                case 'PATROL':
                    this._executePatrol(action.args);
                    break;

                case 'RESEARCH':
                    this._executeResearch();
                    break;

                default:
                    console.warn(`[CitizenAgent:${this.citizen.id}] Unknown action type: ${action.type}`);
            }
        } catch (error) {
            console.error(`[CitizenAgent:${this.citizen.id}] Action execution error:`, error);
        }
    }

    /** @private */
    _executeMoveTo(args) {
        if (args[0] === 'safe_zone') {
            // Move toward nation center / nearest house
            this.eventBus.emit('citizen:move-to-safety', {
                citizenId: this.citizen.id,
                nationId: this.citizen.nationId,
            });
        } else {
            const x = parseInt(args[0], 10);
            const y = parseInt(args[1], 10);
            if (!isNaN(x) && !isNaN(y)) {
                this.eventBus.emit('citizen:move-to', {
                    citizenId: this.citizen.id,
                    x,
                    y,
                });
            }
        }
    }

    /** @private */
    _executeHarvest(args) {
        const resourceType = args[0] || 'food';
        this.eventBus.emit('citizen:harvest', {
            citizenId: this.citizen.id,
            nationId: this.citizen.nationId,
            resourceType,
        });
    }

    /** @private */
    _executeBuild(args) {
        const buildingType = args[0] || 'house';
        this.eventBus.emit('citizen:build', {
            citizenId: this.citizen.id,
            nationId: this.citizen.nationId,
            buildingType,
        });
    }

    /** @private */
    _executeFight(args) {
        const targetId = args[0] || 'nearest_threat';
        this.eventBus.emit('citizen:fight', {
            citizenId: this.citizen.id,
            nationId: this.citizen.nationId,
            targetId,
        });
    }

    /** @private */
    _executeRest() {
        this.eventBus.emit('citizen:rest', {
            citizenId: this.citizen.id,
            nationId: this.citizen.nationId,
        });
    }

    /** @private */
    _executeEat() {
        this.eventBus.emit('citizen:eat', {
            citizenId: this.citizen.id,
            nationId: this.citizen.nationId,
        });
    }

    /** @private */
    _executeTrade(args) {
        if (args.length < 3) return;
        const targetCitizenId = args[0];
        const offerItem = args[1];
        const requestItem = args[2];
        this.eventBus.emit('citizen:trade', {
            citizenId: this.citizen.id,
            targetCitizenId,
            offerItem,
            requestItem,
        });

        // Store relationship memory
        this.memorySystem.addMemory(
            this.agentId,
            `Traded ${offerItem} for ${requestItem} with citizen ${targetCitizenId}.`,
            'relationship',
            4,
            [`citizen_${targetCitizenId}`],
            ['trade', 'social']
        );
    }

    /** @private */
    _executeTalk(args) {
        if (args.length < 1) return;
        const targetCitizenId = args[0];
        const message = args.slice(1).join(' ') || 'Hello there!';

        this.eventBus.emit('citizen:talk', {
            citizenId: this.citizen.id,
            targetCitizenId,
            message,
        });

        // Store as relationship memory
        this.memorySystem.addMemory(
            this.agentId,
            `Spoke with citizen ${targetCitizenId}: "${message}"`,
            'relationship',
            3,
            [`citizen_${targetCitizenId}`],
            ['conversation', 'social']
        );

        this._recentConversations.push({
            targetId: targetCitizenId,
            message,
            timestamp: Date.now(),
        });
        if (this._recentConversations.length > this._maxConversations) {
            this._recentConversations.shift();
        }
    }

    /** @private */
    _executePatrol(args) {
        const area = args[0] || 'border';
        this.eventBus.emit('citizen:patrol', {
            citizenId: this.citizen.id,
            nationId: this.citizen.nationId,
            area,
        });
    }

    /** @private */
    _executeResearch() {
        this.eventBus.emit('citizen:research', {
            citizenId: this.citizen.id,
            nationId: this.citizen.nationId,
        });
    }

    // ========================================================================
    // Fallback Heuristic Behavior Tree
    // ========================================================================

    /**
     * Heuristic fallback when LLM is unavailable.
     * Returns a formatted string mimicking LLM response.
     * @returns {string}
     */
    getFallbackAction() {
        const needs = this._getNeeds();
        const job = this.citizen.job || JOBS.IDLE;

        // Survival priorities
        if (needs.hunger < NEEDS.HUNGER_CRITICAL) {
            return 'I am so hungry I can barely think.\nACTION: EAT';
        }

        if (needs.rest < NEEDS.REST_CRITICAL) {
            return 'My body is giving out, I need sleep.\nACTION: REST';
        }

        if (needs.safety < NEEDS.SAFETY_CRITICAL) {
            if (job === JOBS.SOLDIER || (this.soul && this.soul.personality.includes('brave'))) {
                return 'Danger approaches! I will defend my people!\nACTION: FIGHT nearest_threat';
            }
            return 'Something dangerous is near, I must get to safety!\nACTION: MOVE_TO safe_zone';
        }

        // Hunger getting low but not critical
        if (needs.hunger < 40) {
            return 'Getting hungry, better eat soon.\nACTION: EAT';
        }

        // Rest getting low but not critical
        if (needs.rest < 30) {
            return 'Feeling drowsy, should rest a bit.\nACTION: REST';
        }

        // Check for nation orders
        const nationOrder = this._checkNationOrders();
        if (nationOrder) {
            // Follow order based on job
            return this._fallbackFollowOrder(nationOrder);
        }

        // Job-based behavior
        switch (job) {
            case JOBS.FARMER:
                return 'Time to tend the fields and bring in the harvest.\nACTION: HARVEST food';

            case JOBS.MINER:
                return 'The rock face awaits. There is ore to extract.\nACTION: HARVEST stone';

            case JOBS.LUMBERJACK:
                return 'These trees will not chop themselves.\nACTION: HARVEST wood';

            case JOBS.HUNTER:
                return 'The wilderness calls. Time to track some game.\nACTION: HARVEST food';

            case JOBS.FISHER:
                return 'The tide is right. Good fishing ahead.\nACTION: HARVEST food';

            case JOBS.BUILDER:
                return 'There is always something that needs building or repairing.\nACTION: BUILD house';

            case JOBS.SOLDIER:
                return 'Duty calls. I will patrol the borders and keep watch.\nACTION: PATROL border';

            case JOBS.TRADER:
                return 'Markets do not visit themselves. Time to seek a trade.\nACTION: MOVE_TO market';

            case JOBS.SCHOLAR:
                return 'Knowledge awaits in the library. So much to discover.\nACTION: RESEARCH';

            case JOBS.IDLE:
            default:
                // Wander randomly within territory
                return 'Nothing pressing to do. I will take a walk and see what needs doing.\nACTION: MOVE_TO random';
        }
    }

    /**
     * Generate a fallback action to follow a nation order.
     * @private
     * @param {string} order
     * @returns {string}
     */
    _fallbackFollowOrder(order) {
        const job = this.citizen.job || JOBS.IDLE;

        if (order.includes('military') || order.includes('patrol')) {
            if (job === JOBS.SOLDIER) {
                return 'The nation calls for heightened vigilance.\nACTION: PATROL border';
            }
        }

        if (order.includes('economic') || order.includes('production') || order.includes('resource')) {
            switch (job) {
                case JOBS.FARMER: return 'The nation needs food. I will work extra hard.\nACTION: HARVEST food';
                case JOBS.MINER: return 'More stone and iron needed for the nation.\nACTION: HARVEST stone';
                case JOBS.LUMBERJACK: return 'The builders need more wood.\nACTION: HARVEST wood';
                default: return 'I will do my part for the economy.\nACTION: HARVEST food';
            }
        }

        // Generic order following
        return `The nation has orders. I will do my duty as a ${job}.\nACTION: HARVEST food`;
    }

    // ========================================================================
    // Context & Thought Generation
    // ========================================================================

    /**
     * Format the citizen's surroundings as text for LLM prompts.
     * @returns {string}
     */
    getContextDescription() {
        const lines = [];

        // Position
        const pos = this.citizen.position || this.citizen;
        const x = pos.x ?? 0;
        const y = pos.y ?? 0;
        lines.push(`**Position:** (${Math.round(x)}, ${Math.round(y)})`);

        // Nearby citizens (from event bus query or cached data)
        if (this.citizen.nearbyCitizens && this.citizen.nearbyCitizens.length > 0) {
            lines.push('', '**Nearby Citizens:**');
            for (const c of this.citizen.nearbyCitizens.slice(0, 5)) {
                const relation = this._getRelationshipDescription(c.id);
                lines.push(`  - ${c.name || c.id} (${c.job || 'unknown'})${relation}`);
            }
        } else {
            lines.push('', 'No other citizens nearby.');
        }

        // Nearby resources
        if (this.citizen.nearbyResources && this.citizen.nearbyResources.length > 0) {
            lines.push('', '**Nearby Resources:**');
            for (const r of this.citizen.nearbyResources.slice(0, 5)) {
                lines.push(`  - ${r.type} at (${Math.round(r.x)}, ${Math.round(r.y)})`);
            }
        }

        // Nearby buildings
        if (this.citizen.nearbyBuildings && this.citizen.nearbyBuildings.length > 0) {
            lines.push('', '**Nearby Buildings:**');
            for (const b of this.citizen.nearbyBuildings.slice(0, 5)) {
                lines.push(`  - ${b.type || b.name} (${b.nationId || 'neutral'})`);
            }
        }

        // Threats
        if (this.citizen.nearbyThreats && this.citizen.nearbyThreats.length > 0) {
            lines.push('', '**Threats Detected:**');
            for (const t of this.citizen.nearbyThreats.slice(0, 3)) {
                lines.push(`  - ${t.type || 'enemy'} at (${Math.round(t.x)}, ${Math.round(t.y)})`);
            }
        }

        // Inventory
        if (this.citizen.inventory) {
            const items = Object.entries(this.citizen.inventory).filter(([k, v]) => v > 0);
            if (items.length > 0) {
                lines.push('', '**Inventory:**');
                for (const [item, count] of items) {
                    lines.push(`  - ${item}: ${count}`);
                }
            }
        }

        return lines.join('\n');
    }

    /**
     * Get a brief relationship description for another citizen.
     * @private
     */
    _getRelationshipDescription(otherId) {
        const memories = this.memorySystem.getMemoriesAbout(this.agentId, `citizen_${otherId}`);
        if (memories.length === 0) return '';
        if (memories.length > 3) return ' [well-known]';
        return ' [acquaintance]';
    }

    /**
     * Generate a thought based on an action (when LLM didn't provide one).
     * @private
     * @param {object} action
     * @returns {string}
     */
    _generateThought(action) {
        const thoughts = {
            'MOVE_TO': 'Time to get moving.',
            'HARVEST': 'There are resources to gather.',
            'BUILD': 'Something needs building.',
            'FIGHT': 'I must defend myself!',
            'REST': 'A short rest will do me good.',
            'EAT': 'Time to eat something.',
            'TRADE': 'A good trade benefits everyone.',
            'TALK': 'It is nice to have a chat.',
            'PATROL': 'Keeping watch over the borders.',
            'RESEARCH': 'So much to learn and discover.',
        };

        return thoughts[action.type] || 'Just going about my day.';
    }

    // ========================================================================
    // Social Interactions
    // ========================================================================

    /**
     * Add a thought to the citizen's thought bubble and chat log.
     * @param {string} text
     */
    addThought(text) {
        this.eventBus.emit('citizen:thought', {
            citizenId: this.citizen.id,
            nationId: this.citizen.nationId,
            text,
            timestamp: Date.now(),
        });
    }

    /**
     * Handle receiving a conversation from another citizen.
     * Stores relationship memory and may generate a response.
     * @param {object} otherCitizen - { id, name, job, nationId }
     * @param {string} message - What the other citizen said
     */
    onConversation(otherCitizen, message) {
        const otherId = otherCitizen.id;

        // Store as relationship memory
        this.memorySystem.addMemory(
            this.agentId,
            `${otherCitizen.name || otherId} (${otherCitizen.job || 'citizen'}) said to me: "${message}"`,
            'relationship',
            4,
            [`citizen_${otherId}`],
            ['conversation', 'social', 'incoming']
        );

        // Update soul relationships
        if (this.soul) {
            const existingRelation = this.soul.relationships[otherId];
            if (!existingRelation) {
                this.soul.relationships[otherId] = `Met ${otherCitizen.name || otherId}, a ${otherCitizen.job || 'citizen'}`;
            } else {
                // Deepen relationship description based on interaction count
                const memories = this.memorySystem.getMemoriesAbout(this.agentId, `citizen_${otherId}`);
                if (memories.length > 5) {
                    this.soul.relationships[otherId] = `Good acquaintance with ${otherCitizen.name || otherId}. Spoken many times.`;
                }
            }
        }

        // Track conversation
        this._recentConversations.push({
            targetId: otherId,
            message,
            direction: 'received',
            timestamp: Date.now(),
        });
        if (this._recentConversations.length > this._maxConversations) {
            this._recentConversations.shift();
        }

        // Add thought about the conversation
        this.addThought(`${otherCitizen.name || 'Someone'} spoke to me...`);

        // Emit event for the game to potentially show dialog
        this.eventBus.emit('citizen:conversation-received', {
            citizenId: this.citizen.id,
            fromCitizenId: otherId,
            message,
        });
    }

    // ========================================================================
    // Lifecycle
    // ========================================================================

    /**
     * Update the citizen reference (if entity changes).
     * @param {object} citizen
     */
    updateCitizen(citizen) {
        this.citizen = citizen;
    }

    /**
     * Update the citizen's job and regenerate soul if needed.
     * @param {string} newJob
     */
    changeJob(newJob) {
        const oldJob = this.citizen.job;
        this.citizen.job = newJob;

        // Regenerate soul with new archetype blended in
        this.soul = this.soulManager.getOrCreateCitizenSoul(
            this.citizen.id,
            this.citizen.nationId,
            newJob
        );

        this.memorySystem.addMemory(
            this.agentId,
            `Changed job from ${oldJob || 'idle'} to ${newJob}. A new chapter begins.`,
            'episodic',
            5,
            [],
            ['job-change']
        );

        this.addThought(`I have been reassigned to ${newJob} duty.`);
    }

    /**
     * Get current task info.
     * @returns {object|null}
     */
    getCurrentTask() {
        return this.currentTask;
    }

    /**
     * Get agent statistics.
     * @returns {object}
     */
    getStats() {
        return {
            agentId: this.agentId,
            job: this.citizen.job,
            personality: this.soul ? this.soul.personality : [],
            currentTask: this.currentTask ? this.currentTask.type : 'none',
            memoryCount: this.memorySystem.getMemoryCount(this.agentId),
            conversationCount: this._recentConversations.length,
        };
    }

    /**
     * Stop the decision loop and clean up.
     */
    destroy() {
        if (this.decisionTimer) {
            clearInterval(this.decisionTimer);
            this.decisionTimer = null;
        }
        this.currentTask = null;
        this.taskQueue = [];
        this._recentConversations = [];
        console.log(`[CitizenAgent:${this.citizen.id}] Destroyed`);
    }
}
