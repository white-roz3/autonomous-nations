// ============================================================================
// config.js - Game Constants, Nation Definitions, Tuning Parameters
// ============================================================================

export const TILE_SIZE = 16;
export const MAP_WIDTH = 128;   // tiles
export const MAP_HEIGHT = 128;  // tiles
export const WORLD_WIDTH = MAP_WIDTH * TILE_SIZE;
export const WORLD_HEIGHT = MAP_HEIGHT * TILE_SIZE;
export const NATION_MAP_SIZE = 48;   // tiles per side for nation detail view
export const DECORATION_DENSITY = 0.35;

// Simulation timing (in ms)
export const NATION_DECISION_INTERVAL = 120000;  // 2 minutes
export const CITIZEN_DECISION_INTERVAL = 60000;   // 1 minute
export const RESOURCE_TICK_INTERVAL = 5000;        // 5 seconds
export const COMBAT_TICK_INTERVAL = 1000;          // 1 second
export const MEMORY_REFLECTION_THRESHOLD = 500;    // importance points before reflection

// Game speed multiplier (adjusted by UI)
export let gameSpeed = 1;
export function setGameSpeed(s) { gameSpeed = s; }

// Citizen needs thresholds
export const NEEDS = {
    HUNGER_MAX: 100,
    HUNGER_CRITICAL: 20,
    REST_MAX: 100,
    REST_CRITICAL: 15,
    SAFETY_MAX: 100,
    SAFETY_CRITICAL: 25,
    HUNGER_DECAY_RATE: 0.5,   // per resource tick
    REST_DECAY_RATE: 0.3,
};

// Resource types
export const RESOURCE_TYPES = {
    FOOD: 'food',
    WOOD: 'wood',
    STONE: 'stone',
    IRON: 'iron',
    GOLD: 'gold',
    KNOWLEDGE: 'knowledge',
};

// Resource node types on the map
export const NODE_TYPES = {
    TREE: 'tree',
    ROCK: 'rock',
    ORE: 'ore',
    GOLD_DEPOSIT: 'gold_deposit',
    FISH_SPOT: 'fish_spot',
    BERRY_BUSH: 'berry_bush',
    FARM_PLOT: 'farm_plot',
    HUNT_ZONE: 'hunt_zone',
};

// Building definitions
export const BUILDINGS = {
    HOUSE: {
        id: 'house', name: 'House',
        cost: { wood: 20 }, popCap: 2,
        upgrades: ['big_house', 'manor'],
        spriteKey: 'building_house',
    },
    BIG_HOUSE: {
        id: 'big_house', name: 'Big House',
        cost: { wood: 30, stone: 10 }, popCap: 4,
        upgrades: ['manor'],
        spriteKey: 'building_house_big',
    },
    FARM: {
        id: 'farm', name: 'Farm',
        cost: { wood: 15, stone: 5 },
        produces: { food: 2 }, productionInterval: 10000,
        upgrades: ['big_farm', 'plantation'],
        spriteKey: 'building_farm',
    },
    BIG_FARM: {
        id: 'big_farm', name: 'Big Farm',
        cost: { wood: 25, stone: 10 },
        produces: { food: 5 }, productionInterval: 10000,
        upgrades: ['plantation'],
        spriteKey: 'building_farm_big',
    },
    MINE: {
        id: 'mine', name: 'Mine',
        cost: { stone: 20, wood: 10 },
        produces: { stone: 1, iron: 1 }, productionInterval: 15000,
        upgrades: ['deep_mine'],
        spriteKey: 'building_mine',
    },
    BARRACKS: {
        id: 'barracks', name: 'Barracks',
        cost: { wood: 30, stone: 20 },
        trainUnits: true,
        spriteKey: 'building_barracks',
    },
    MARKET: {
        id: 'market', name: 'Market',
        cost: { wood: 25, gold: 15 },
        enablesTrade: true,
        spriteKey: 'building_market',
    },
    LIBRARY: {
        id: 'library', name: 'Library',
        cost: { wood: 20, stone: 20, gold: 10 },
        produces: { knowledge: 1 }, productionInterval: 20000,
        spriteKey: 'building_library',
    },
    DOCK: {
        id: 'dock', name: 'Dock',
        cost: { wood: 30, stone: 10 },
        produces: { food: 3 }, productionInterval: 12000,
        spriteKey: 'building_dock',
    },
    WALL: {
        id: 'wall', name: 'Wall',
        cost: { stone: 10 },
        defense: 20,
        spriteKey: 'building_wall',
    },
    SILO: {
        id: 'silo', name: 'Silo',
        cost: { wood: 15, stone: 10 },
        storageBonus: { food: 200 },
        spriteKey: 'building_silo',
    },
    STABLE: {
        id: 'stable', name: 'Stable',
        cost: { wood: 25, stone: 15 },
        speedBonus: 1.5,
        spriteKey: 'building_stable',
    },
};

// Military unit types
export const UNIT_TYPES = {
    SWORDSMAN: {
        id: 'swordsman', name: 'Swordsman',
        hp: 100, attack: 15, defense: 10, range: 1, speed: 1.0,
        cost: { food: 20, iron: 5 },
        animKey: 'sword_attack',
    },
    ARCHER: {
        id: 'archer', name: 'Archer',
        hp: 70, attack: 12, defense: 5, range: 5, speed: 1.2,
        cost: { food: 15, wood: 10 },
        animKey: 'archer_attack',
    },
    MAGE: {
        id: 'mage', name: 'Mage',
        hp: 60, attack: 20, defense: 3, range: 4, speed: 0.8,
        cost: { food: 15, gold: 10, knowledge: 5 },
        animKey: 'mage_attack',
    },
};

// Diplomacy states
export const DIPLO_STATES = {
    UNKNOWN: 'unknown',
    NEUTRAL: 'neutral',
    FRIENDLY: 'friendly',
    ALLIED: 'allied',
    RIVAL: 'rival',
    HOSTILE: 'hostile',
    AT_WAR: 'at_war',
    TRADE_PARTNER: 'trade_partner',
};

// Nation definitions
export const NATIONS = {
    verdantia: {
        id: 'verdantia',
        name: 'Verdantia',
        color: 0x4CAF50,
        colorHex: '#4CAF50',
        colorLight: 0x81C784,
        quadrant: 'NW',    // top-left
        tilesetKey: 'tiles_spring',
        characterKey: 'char_josh',
        specialty: 'farming',
        startResources: { food: 100, wood: 60, stone: 30, iron: 10, gold: 5, knowledge: 0 },
        startCitizens: 8,
        disposition: 'peaceful',
        description: 'An agrarian commune that values harmony with nature and community.',
    },
    ironhold: {
        id: 'ironhold',
        name: 'Ironhold',
        color: 0x78909C,
        colorHex: '#78909C',
        colorLight: 0xB0BEC5,
        quadrant: 'NE',    // top-right
        tilesetKey: 'tiles_fall',
        characterKey: 'char_manu',
        specialty: 'mining',
        startResources: { food: 50, wood: 40, stone: 80, iron: 30, gold: 10, knowledge: 0 },
        startCitizens: 8,
        disposition: 'aggressive',
        description: 'An industrial militaristic society built on the strength of steel and stone.',
    },
    azuremist: {
        id: 'azuremist',
        name: 'Azuremist',
        color: 0x42A5F5,
        colorHex: '#42A5F5',
        colorLight: 0x90CAF9,
        quadrant: 'SW',    // bottom-left
        tilesetKey: 'tiles_deep_forest',
        characterKey: 'char_alex',
        specialty: 'fishing',
        startResources: { food: 70, wood: 50, stone: 20, iron: 5, gold: 20, knowledge: 10 },
        startCitizens: 8,
        disposition: 'diplomatic',
        description: 'Scholar merchants who prize knowledge, trade, and the bounty of the sea.',
    },
    embercrown: {
        id: 'embercrown',
        name: 'Embercrown',
        color: 0xEF5350,
        colorHex: '#EF5350',
        colorLight: 0xEF9A9A,
        quadrant: 'SE',    // bottom-right
        tilesetKey: 'tiles_summer',
        characterKey: 'char_lyria',
        specialty: 'hunting',
        startResources: { food: 80, wood: 50, stone: 40, iron: 15, gold: 10, knowledge: 0 },
        startCitizens: 8,
        disposition: 'competitive',
        description: 'An ambitious empire that believes in strength through conquest and expansion.',
    },
};

// Citizen job types
export const JOBS = {
    IDLE: 'idle',
    FARMER: 'farmer',
    MINER: 'miner',
    LUMBERJACK: 'lumberjack',
    HUNTER: 'hunter',
    FISHER: 'fisher',
    BUILDER: 'builder',
    SOLDIER: 'soldier',
    TRADER: 'trader',
    SCHOLAR: 'scholar',
};

// Biome types for map generation
export const BIOMES = {
    GRASS: 0,
    FOREST: 1,
    WATER: 2,
    MOUNTAIN: 3,
    SAND: 4,
    DEEP_WATER: 5,
    CLIFF: 6,
    PATH: 7,
};

// LLM Provider configs
export const LLM_PROVIDERS = {
    CLAUDE: {
        id: 'claude',
        name: 'Claude (Anthropic)',
        baseUrl: 'https://api.anthropic.com/v1/messages',
        model: 'claude-sonnet-4-20250514',
        headerKey: 'x-api-key',
    },
    OPENAI: {
        id: 'openai',
        name: 'OpenAI',
        baseUrl: 'https://api.openai.com/v1/chat/completions',
        model: 'gpt-4o-mini',
        headerKey: 'Authorization',
        headerPrefix: 'Bearer ',
    },
    OLLAMA: {
        id: 'ollama',
        name: 'Ollama (Local)',
        baseUrl: 'http://localhost:11434/api/chat',
        model: 'llama3',
    },
};

// Tilemap indices for terrain painting
export const TILE_INDICES = {
    GRASS: [0, 1, 2, 3],
    WATER: [16, 17, 18, 19],
    CLIFF: [32, 33, 34, 35],
    PATH: [48, 49, 50, 51],
    SAND: [64, 65, 66, 67],
};

// Season-matched biome transition tilesets
// Each grass tileset has matching water, cliff, and forest transition tilesets
export const BIOME_TILESETS = {
    tiles_spring:      { water: 'tiles_water_spring',      cliff: 'tiles_cliff_spring',      forest: 'tiles_deep_forest' },
    tiles_summer:      { water: 'tiles_water_summer',      cliff: 'tiles_cliff_summer',      forest: 'tiles_deep_forest' },
    tiles_fall:        { water: 'tiles_water_fall',         cliff: 'tiles_cliff_fall',         forest: 'tiles_deep_forest' },
    tiles_deep_forest: { water: 'tiles_water_deep_forest', cliff: 'tiles_cliff_deep_forest', forest: 'tiles_deep_forest' },
};

// Asset base path
export const ASSET_BASE = './assets';
