/**
 * ============================================================================
 * SimulationScene.js - Headless Simulation Scene (No Rendering)
 * ============================================================================
 *
 * Runs the entire game simulation without creating any sprites, render
 * textures, or visual elements. All game data and logic from GameScene is
 * extracted and executed here as a parallel Phaser 3 scene.
 *
 * View scenes (WorldScene, UIScene) read data from this scene's managers
 * and render accordingly.
 *
 * @module SimulationScene
 */

import {
    TILE_SIZE, MAP_WIDTH, MAP_HEIGHT, WORLD_WIDTH, WORLD_HEIGHT,
    NATIONS, JOBS, BUILDINGS, BIOMES, NODE_TYPES,
    RESOURCE_TICK_INTERVAL, NATION_DECISION_INTERVAL, CITIZEN_DECISION_INTERVAL,
    gameSpeed,
} from '../config.js';
import { eventBus, EVENTS } from '../systems/EventBus.js';
import { MapGenerator } from '../systems/MapGenerator.js';
import { PathfindingManager } from '../systems/PathfindingManager.js';
import { NationManager } from '../systems/NationManager.js';
import { ResourceManager } from '../systems/ResourceManager.js';
import { BuildingManager } from '../systems/BuildingManager.js';
import { CitizenManager } from '../systems/CitizenManager.js';
import { CombatManager } from '../systems/CombatManager.js';
import { DiplomacyManager } from '../systems/DiplomacyManager.js';
import { LLMClient } from '../agents/LLMClient.js';
import { AgentScheduler } from '../agents/AgentScheduler.js';
import { SoulManager } from '../agents/SoulManager.js';
import { MemorySystem } from '../agents/MemorySystem.js';
import { NationAgent } from '../agents/NationAgent.js';
import { CitizenAgent } from '../agents/CitizenAgent.js';

// ============================================================================
// Fantasy Name Generator (inline)
// ============================================================================

const NAME_PREFIXES = [
    'Ael', 'Bran', 'Cor', 'Dael', 'Eld', 'Fen', 'Gal', 'Hel',
    'Ith', 'Jas', 'Kel', 'Lor', 'Myr', 'Nor', 'Oth', 'Pyr',
    'Quen', 'Ral', 'Sar', 'Thal', 'Ulf', 'Val', 'Wyn', 'Xan',
    'Yar', 'Zeph', 'Ash', 'Bel', 'Cael', 'Dor', 'Eira', 'Fin',
    'Grim', 'Hal', 'Ivy', 'Jun', 'Kira', 'Lun', 'Mael', 'Nyx',
];

const NAME_SUFFIXES = [
    'ric', 'wen', 'dor', 'mir', 'ius', 'ath', 'iel', 'rin',
    'oth', 'wyn', 'ar', 'en', 'is', 'on', 'uk', 'ax',
    'ora', 'ene', 'isa', 'ana', 'eth', 'lyn', 'ara', 'ane',
    'ith', 'orn', 'eld', 'ard',
];

function generateFantasyName() {
    const pre = NAME_PREFIXES[Math.floor(Math.random() * NAME_PREFIXES.length)];
    const suf = NAME_SUFFIXES[Math.floor(Math.random() * NAME_SUFFIXES.length)];
    return pre + suf;
}

// ============================================================================
// Nation Character Sprite Key Mapping
// ============================================================================

const NATION_CHAR_MAP = {
    verdantia:  'josh',
    ironhold:   'manu',
    azuremist:  'alex',
    embercrown: 'lyria',
};

// ============================================================================
// Starting Citizen Configurations Per Nation
// ============================================================================

const STARTING_CITIZENS = [
    { job: JOBS.FARMER,     count: 3 },
    { job: JOBS.LUMBERJACK, count: 1 },
    { job: JOBS.MINER,      count: 1 },
    { job: JOBS.HUNTER,     count: 1 },
    { job: JOBS.BUILDER,    count: 1 },
    { job: JOBS.SOLDIER,    count: 1 },
];

// ============================================================================
// Building Placement Offsets Relative to Settlement Center
// ============================================================================

const BUILDING_LAYOUT = [
    { def: BUILDINGS.HOUSE, offsetX: -2, offsetY: -2 },
    { def: BUILDINGS.HOUSE, offsetX:  0, offsetY: -2 },
    { def: BUILDINGS.HOUSE, offsetX:  2, offsetY: -2 },
    { def: BUILDINGS.FARM,  offsetX: -2, offsetY:  1 },
    { def: BUILDINGS.SILO,  offsetX:  2, offsetY:  1 },
];

// ============================================================================
// SimulationScene
// ============================================================================

export class SimulationScene extends Phaser.Scene {
    constructor() {
        super({ key: 'SimulationScene' });

        // Systems
        this.mapGenerator = null;
        this.pathfinding = null;
        this.nationManager = null;
        this.resourceManager = null;
        this.buildingManager = null;
        this.citizenManager = null;
        this.combatManager = null;
        this.diplomacyManager = null;

        // AI agents
        this.llmClient = null;
        this.agentScheduler = null;
        this.soulManager = null;
        this.memorySystem = null;
        this.nationAgents = {};
        this.citizenAgents = [];

        // Map data cache
        this.mapData = null;

        // Tick tracking
        this.simulationTime = 0;
        this.tickAccumulator = 0;
    }

    // ========================================================================
    // Phaser Lifecycle: create
    // ========================================================================

    create() {
        console.log('[SimulationScene] Creating headless simulation...');

        // a. Generate the world map
        this.mapGenerator = new MapGenerator();
        this.mapData = this.mapGenerator.generate();
        console.log(
            `[SimulationScene] Map generated: ${MAP_WIDTH}x${MAP_HEIGHT} tiles, ` +
            `${this.mapData.resources.length} resource nodes`
        );

        // b. Initialize all game managers
        this._initManagers();

        // c. Spawn initial buildings (DATA ONLY, no sprites)
        this._spawnInitialBuildings();

        // d. Spawn initial citizens (DATA ONLY, no sprites)
        this._spawnInitialCitizens();

        // e. Spawn resource nodes (DATA ONLY, no sprites)
        this._spawnResourceNodes();

        // f. Initialize AI agent system
        this._initAgentSystem();

        // g. Launch view scenes
        this.scene.launch('WorldScene');
        this.scene.launch('UIScene');
        console.log('[SimulationScene] Simulation ready, launching WorldScene + UIScene');
    }

    // ========================================================================
    // Manager Initialization
    // ========================================================================

    _initManagers() {
        // Pathfinding needs the map generator for walkability queries
        this.pathfinding = new PathfindingManager(this.mapGenerator);

        // Nation manager tracks all nation state
        this.nationManager = new NationManager(this);
        this.nationManager.init(this.mapGenerator);

        // Resource manager handles resource node lifecycle
        this.resourceManager = new ResourceManager(this, eventBus);

        // Building manager handles construction and production
        this.buildingManager = new BuildingManager(this, eventBus);

        // Citizen manager handles citizen spawning, needs, and movement
        this.citizenManager = new CitizenManager(this, eventBus, this.pathfinding);

        // Combat manager handles battles and wild enemies
        this.combatManager = new CombatManager(this, eventBus, this.citizenManager);

        // Diplomacy manager handles inter-nation relations
        this.diplomacyManager = new DiplomacyManager(eventBus);
        this.diplomacyManager.init(Object.keys(NATIONS));

        // Establish initial diplomatic state: all nations start as NEUTRAL
        const nationIds = Object.keys(NATIONS);
        for (let i = 0; i < nationIds.length; i++) {
            for (let j = i + 1; j < nationIds.length; j++) {
                this.diplomacyManager.setRelation(nationIds[i], nationIds[j], 'neutral');
            }
        }

        console.log('[SimulationScene] All managers initialized');
    }

    // ========================================================================
    // Initial Building Spawning (DATA ONLY)
    // ========================================================================

    _spawnInitialBuildings() {
        for (const [nationId, nationDef] of Object.entries(NATIONS)) {
            const center = this.mapGenerator.getSettlementCenter(nationId);
            if (!center) continue;

            for (const layout of BUILDING_LAYOUT) {
                const tileX = center.x + layout.offsetX;
                const tileY = center.y + layout.offsetY;
                const worldX = tileX * TILE_SIZE + TILE_SIZE / 2;
                const worldY = tileY * TILE_SIZE + TILE_SIZE / 2;
                const def = layout.def;

                let spriteKey = def.spriteKey;
                if (def.id === 'house') {
                    spriteKey = this._getHouseVariant(nationId, layout.offsetX);
                }

                const buildingRecord = {
                    id: `building_${nationId}_${tileX}_${tileY}`,
                    nationId,
                    buildingType: def.id,
                    config: def,
                    tileX,
                    tileY,
                    worldX,
                    worldY,
                    spriteKey,          // store for view scenes to use
                    sprite: null,       // NO sprite - headless
                    isConstructed: true,
                    underConstruction: false,
                    constructionElapsed: 0,
                    constructionTime: 0,
                    productionTimer: 0,
                    tier: 1,
                    destroyed: false,
                };

                this.buildingManager.buildings.push(buildingRecord);
                this.buildingManager.tileIndex[`${tileX},${tileY}`] = buildingRecord;
                this.nationManager.addBuilding(nationId, buildingRecord);
            }
        }

        console.log(`[SimulationScene] Initial buildings spawned: ${this.buildingManager.buildings.length}`);
    }

    // ========================================================================
    // Initial Citizen Spawning (DATA ONLY)
    // ========================================================================

    _spawnInitialCitizens() {
        for (const [nationId, nationDef] of Object.entries(NATIONS)) {
            const center = this.mapGenerator.getSettlementCenter(nationId);
            if (!center) continue;

            const charLabel = NATION_CHAR_MAP[nationId];
            let citizenIndex = 0;

            for (const config of STARTING_CITIZENS) {
                for (let i = 0; i < config.count; i++) {
                    // Spread citizens around the settlement center
                    const angle = (citizenIndex / 8) * Math.PI * 2;
                    const radius = 2 + Math.random() * 2;
                    const tileX = Math.floor(center.x + Math.cos(angle) * radius);
                    const tileY = Math.floor(center.y + Math.sin(angle) * radius);
                    const worldX = tileX * TILE_SIZE + TILE_SIZE / 2;
                    const worldY = tileY * TILE_SIZE + TILE_SIZE / 2;

                    const name = generateFantasyName();

                    const citizenData = {
                        id: `citizen_${nationId}_${citizenIndex}`,
                        nationId,
                        name,
                        tileX,
                        tileY,
                        worldX,
                        worldY,
                        job: config.job,
                        spriteKey: `char_${charLabel}`,
                        charLabel,

                        hp: 100,
                        maxHp: 100,
                        attack: config.job === JOBS.SOLDIER ? 15 : 5,
                        defense: config.job === JOBS.SOLDIER ? 10 : 3,
                        speed: 1.0,

                        hunger: 100,
                        rest: 100,
                        safety: 100,
                        needs: { hunger: 100, rest: 100, safety: 100 },

                        inventory: { food: 0, wood: 0, stone: 0, iron: 0, gold: 0 },

                        path: null,
                        pathIndex: 0,
                        targetTileX: null,
                        targetTileY: null,
                        moving: false,
                        currentTask: null,

                        alive: true,
                        isAlive: true,
                        state: 'idle',
                        thoughts: [],
                        sprite: null,   // NO sprite - headless

                        // Agent binding slot
                        agent: null,
                    };

                    this.citizenManager.citizens.push(citizenData);
                    this.nationManager.addCitizen(nationId, citizenData);

                    citizenIndex++;
                }
            }
        }

        console.log(`[SimulationScene] Initial citizens spawned: ${this.citizenManager.citizens.length}`);
    }

    // ========================================================================
    // Resource Node Spawning (DATA ONLY)
    // ========================================================================

    _spawnResourceNodes() {
        for (const res of this.mapData.resources) {
            const worldX = res.x * TILE_SIZE + TILE_SIZE / 2;
            const worldY = res.y * TILE_SIZE + TILE_SIZE / 2;

            const resourceData = {
                type: res.type,
                tileX: res.x,
                tileY: res.y,
                worldX,
                worldY,
                sprite: null,   // NO sprite - headless
                amount: this._getBaseResourceAmount(res.type),
                maxAmount: this._getBaseResourceAmount(res.type),
                depleted: false,
                depletedAt: null,
                resourceType: this._getResourceTypeForNode(res.type),
                nationId: this.mapGenerator.getNationAt(res.x, res.y),
            };

            this.resourceManager.resources.push(resourceData);
            this.resourceManager.tileIndex[`${res.x},${res.y}`] = resourceData;
        }

        console.log(`[SimulationScene] Resource nodes spawned: ${this.resourceManager.resources.length}`);
    }

    // ========================================================================
    // AI Agent System Initialization
    // ========================================================================

    _initAgentSystem() {
        // LLM Client (unconfigured by default -- user sets API key via UI)
        this.llmClient = new LLMClient();

        // Memory system
        this.memorySystem = new MemorySystem(eventBus);

        // Soul manager (personality/culture definitions)
        this.soulManager = new SoulManager();
        this.soulManager.init();

        // Agent scheduler (rate-limited LLM call queue)
        this.agentScheduler = new AgentScheduler(this.llmClient, eventBus);
        // Start in fallback mode since no API key is configured yet
        this.agentScheduler.setFallbackMode(true);

        // Create a NationAgent for each nation
        for (const nationId of Object.keys(NATIONS)) {
            const agent = new NationAgent(
                nationId,
                this.agentScheduler,
                this.soulManager,
                this.memorySystem,
                eventBus
            );
            agent.init(
                this.nationManager,
                this.diplomacyManager,
                this.citizenManager,
                this.buildingManager
            );
            this.nationAgents[nationId] = agent;
        }

        // Create a CitizenAgent for each citizen
        for (const citizen of this.citizenManager.citizens) {
            const nationAgent = this.nationAgents[citizen.nationId];
            const agent = new CitizenAgent(
                citizen,
                nationAgent,
                this.agentScheduler,
                this.soulManager,
                this.memorySystem,
                eventBus
            );
            agent.init();
            citizen.agent = agent;
            this.citizenAgents.push(agent);
        }

        console.log(
            `[SimulationScene] Agent system initialized: ` +
            `${Object.keys(this.nationAgents).length} nation agents, ` +
            `${this.citizenAgents.length} citizen agents`
        );
    }

    // ========================================================================
    // Phaser Lifecycle: update (Simulation Loop)
    // ========================================================================

    update(time, delta) {
        const scaledDelta = delta * gameSpeed;
        this.simulationTime += scaledDelta;

        // 1. Resource Manager: regeneration ticks
        if (this.resourceManager) this.resourceManager.update(scaledDelta);

        // 2. Building Manager: construction and production
        if (this.buildingManager) this.buildingManager.update(scaledDelta);

        // 3. Citizen Manager: needs decay, movement, death
        if (this.citizenManager) this.citizenManager.update(scaledDelta);

        // 4. Combat Manager: encounters, battles, wild enemies
        if (this.combatManager) this.combatManager.update(scaledDelta);

        // 5. Nation Manager: resource ticks, population tracking
        if (this.nationManager) this.nationManager.update(scaledDelta);

        // 6. Nation agent order execution (one per tick per nation)
        for (const nationId of Object.keys(this.nationAgents)) {
            const agent = this.nationAgents[nationId];
            if (agent && typeof agent.executePendingOrders === 'function') {
                agent.executePendingOrders();
            }
        }

        // Emit game tick event periodically
        this.tickAccumulator += scaledDelta;
        if (this.tickAccumulator >= RESOURCE_TICK_INTERVAL) {
            this.tickAccumulator -= RESOURCE_TICK_INTERVAL;
            eventBus.emit(EVENTS.GAME_TICK, {
                time: this.simulationTime,
                delta: RESOURCE_TICK_INTERVAL,
            });
        }
    }

    // ========================================================================
    // Helper Methods
    // ========================================================================

    /**
     * Return a house sprite key based on the nation.
     * Each nation gets a different house style (1-8 variants available).
     * @param {string} nationId - The nation identifier
     * @param {number} offsetX - The x offset used to deterministically pick a variant
     * @returns {string} The sprite key for the house variant
     */
    _getHouseVariant(nationId, offsetX) {
        const nationHouseMap = {
            verdantia:  [1, 2, 3],
            ironhold:   [4, 5, 6],
            azuremist:  [7, 8, 1],
            embercrown: [2, 4, 6],
        };
        const variants = nationHouseMap[nationId] || [1, 2, 3];
        // Use offsetX to deterministically pick a variant
        const idx = Math.abs(offsetX) % variants.length;
        return `building_house_${variants[idx]}`;
    }

    /**
     * Get the base resource amount for a given node type.
     * @param {string} nodeType - The resource node type from NODE_TYPES
     * @returns {number} The base amount of resources the node contains
     */
    _getBaseResourceAmount(nodeType) {
        const amounts = {
            [NODE_TYPES.TREE]: 50,
            [NODE_TYPES.ROCK]: 40,
            [NODE_TYPES.ORE]: 30,
            [NODE_TYPES.GOLD_DEPOSIT]: 15,
            [NODE_TYPES.FISH_SPOT]: 100,
            [NODE_TYPES.BERRY_BUSH]: 25,
            [NODE_TYPES.FARM_PLOT]: 0,
            [NODE_TYPES.HUNT_ZONE]: 60,
        };
        return amounts[nodeType] || 10;
    }

    /**
     * Map a node type to the resource type it produces.
     * @param {string} nodeType - The resource node type from NODE_TYPES
     * @returns {string} The resource type string (e.g., 'wood', 'stone', 'food')
     */
    _getResourceTypeForNode(nodeType) {
        const map = {
            [NODE_TYPES.TREE]: 'wood',
            [NODE_TYPES.ROCK]: 'stone',
            [NODE_TYPES.ORE]: 'iron',
            [NODE_TYPES.GOLD_DEPOSIT]: 'gold',
            [NODE_TYPES.FISH_SPOT]: 'food',
            [NODE_TYPES.BERRY_BUSH]: 'food',
            [NODE_TYPES.FARM_PLOT]: 'food',
            [NODE_TYPES.HUNT_ZONE]: 'food',
        };
        return map[nodeType] || 'food';
    }

    // ========================================================================
    // Public API (for UI scene or external control)
    // ========================================================================

    /**
     * Configure the LLM client with an API provider and key.
     * Called from the UI settings panel.
     * @param {string} provider - The LLM provider name
     * @param {string} apiKey - The API key for the provider
     */
    configureLLM(provider, apiKey) {
        if (this.llmClient) {
            this.llmClient.configure(provider, apiKey);
            if (this.agentScheduler) {
                this.agentScheduler.setFallbackMode(!this.llmClient.isConfigured());
            }
            console.log(`[SimulationScene] LLM configured: ${provider} (${this.llmClient.isConfigured() ? 'active' : 'fallback mode'})`);
        }
    }

    /**
     * Get the full state summary for a nation (used by UI panels).
     * @param {string} nationId - The nation identifier
     * @returns {object|null} The nation summary object, or null if not found
     */
    getNationSummary(nationId) {
        const nation = this.nationManager ? this.nationManager.getNation(nationId) : null;
        if (!nation) return null;

        return {
            id: nation.id,
            name: nation.name,
            color: nation.colorHex,
            population: nation.population,
            maxPopulation: nation.maxPopulation,
            resources: { ...nation.resources },
            militaryStrength: nation.militaryStrength,
            buildingCount: nation.buildings.length,
            stats: { ...nation.stats },
            disposition: nation.disposition,
            specialty: nation.specialty,
            lastDecision: this.nationAgents[nationId]
                ? this.nationAgents[nationId].getLastDecision()
                : null,
        };
    }

    /**
     * Get citizen details for a UI panel.
     * @param {string} citizenId - The citizen identifier
     * @returns {object|null} The citizen details object, or null if not found
     */
    getCitizenDetails(citizenId) {
        const citizen = this.citizenManager
            ? this.citizenManager.citizens.find(c => c.id === citizenId)
            : null;
        if (!citizen) return null;

        return {
            id: citizen.id,
            name: citizen.name,
            nationId: citizen.nationId,
            job: citizen.job,
            hp: citizen.hp,
            maxHp: citizen.maxHp,
            hunger: citizen.needs ? citizen.needs.hunger : citizen.hunger,
            rest: citizen.needs ? citizen.needs.rest : citizen.rest,
            safety: citizen.needs ? citizen.needs.safety : citizen.safety,
            inventory: citizen.inventory,
            alive: citizen.alive && citizen.isAlive,
            currentTask: citizen.currentTask,
            thoughts: citizen.thoughts || [],
            personality: citizen.agent && citizen.agent.soul
                ? citizen.agent.soul.personality
                : [],
        };
    }

    /**
     * Get diplomacy state between all nations.
     * @returns {object} An object mapping each nation to its diplomatic relations
     */
    getDiplomacyOverview() {
        if (!this.diplomacyManager) return {};

        const overview = {};
        const nationIds = Object.keys(NATIONS);
        for (const nId of nationIds) {
            overview[nId] = this.diplomacyManager.getRelationsForNation(nId);
        }
        return overview;
    }

    /**
     * Emit a focus event for a nation (no camera control since headless).
     * View scenes listen for this event to pan their cameras.
     * @param {string} nationId - The nation identifier to focus on
     */
    focusOnNation(nationId) {
        eventBus.emit('FOCUS_NATION', { nationId });
    }

    /**
     * Emit a focus event for a citizen (no camera control since headless).
     * View scenes listen for this event to pan their cameras.
     * @param {string} citizenId - The citizen identifier to focus on
     */
    focusOnCitizen(citizenId) {
        eventBus.emit('FOCUS_CITIZEN', { citizenId });
    }

    // ========================================================================
    // Cleanup
    // ========================================================================

    /**
     * Shutdown the simulation scene, destroying all agents and clearing events.
     */
    shutdown() {
        console.log('[SimulationScene] Shutting down...');

        // Destroy citizen agents
        for (const agent of this.citizenAgents) {
            agent.destroy();
        }

        // Destroy nation agents
        for (const nationId of Object.keys(this.nationAgents)) {
            this.nationAgents[nationId].destroy();
        }

        // Destroy the agent scheduler
        if (this.agentScheduler) {
            this.agentScheduler.destroy();
        }

        // Clear event listeners
        eventBus.clear();
    }
}
