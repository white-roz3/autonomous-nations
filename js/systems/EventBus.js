// ============================================================================
// EventBus.js - Pub/Sub Event System connecting all game managers
// ============================================================================

export class EventBus {
    constructor() {
        this.listeners = {};
        this.history = [];
        this.maxHistory = 200;
    }

    on(event, callback, context = null) {
        if (!this.listeners[event]) {
            this.listeners[event] = [];
        }
        this.listeners[event].push({ callback, context });
        return () => this.off(event, callback);
    }

    off(event, callback) {
        if (!this.listeners[event]) return;
        this.listeners[event] = this.listeners[event].filter(l => l.callback !== callback);
    }

    emit(event, data = {}) {
        const entry = {
            event,
            data,
            timestamp: Date.now(),
        };
        this.history.push(entry);
        if (this.history.length > this.maxHistory) {
            this.history.shift();
        }

        if (this.listeners[event]) {
            for (const listener of this.listeners[event]) {
                try {
                    listener.callback.call(listener.context, data);
                } catch (e) {
                    console.error(`EventBus error on "${event}":`, e);
                }
            }
        }
    }

    getRecentEvents(count = 20, filter = null) {
        let events = this.history;
        if (filter) {
            events = events.filter(e => e.event.includes(filter));
        }
        return events.slice(-count);
    }

    clear() {
        this.listeners = {};
        this.history = [];
    }
}

// Event name constants
export const EVENTS = {
    // Nation events
    NATION_RESOURCE_CHANGED: 'nation:resource_changed',
    NATION_BUILDING_BUILT: 'nation:building_built',
    NATION_BUILDING_UPGRADED: 'nation:building_upgraded',
    NATION_CITIZEN_BORN: 'nation:citizen_born',
    NATION_CITIZEN_DIED: 'nation:citizen_died',
    NATION_DECISION: 'nation:decision',
    NATION_ORDER: 'nation:order',

    // Diplomacy events
    DIPLO_FIRST_CONTACT: 'diplomacy:first_contact',
    DIPLO_STATE_CHANGED: 'diplomacy:state_changed',
    DIPLO_TRADE_PROPOSED: 'diplomacy:trade_proposed',
    DIPLO_TRADE_ACCEPTED: 'diplomacy:trade_accepted',
    DIPLO_TRADE_REJECTED: 'diplomacy:trade_rejected',
    DIPLO_WAR_DECLARED: 'diplomacy:war_declared',
    DIPLO_PEACE_PROPOSED: 'diplomacy:peace_proposed',
    DIPLO_ALLIANCE_FORMED: 'diplomacy:alliance_formed',

    // Citizen events
    CITIZEN_TASK_STARTED: 'citizen:task_started',
    CITIZEN_TASK_COMPLETED: 'citizen:task_completed',
    CITIZEN_HARVESTED: 'citizen:harvested',
    CITIZEN_BUILT: 'citizen:built',
    CITIZEN_THOUGHT: 'citizen:thought',
    CITIZEN_CONVERSATION: 'citizen:conversation',
    CITIZEN_MOVED: 'citizen:moved',

    // Combat events
    COMBAT_ATTACK: 'combat:attack',
    COMBAT_DAMAGE: 'combat:damage',
    COMBAT_DEATH: 'combat:death',
    COMBAT_BATTLE_START: 'combat:battle_start',
    COMBAT_BATTLE_END: 'combat:battle_end',
    COMBAT_RAID: 'combat:raid',

    // Resource events
    RESOURCE_DEPLETED: 'resource:depleted',
    RESOURCE_REGENERATED: 'resource:regenerated',
    RESOURCE_DISCOVERED: 'resource:discovered',

    // Agent events
    AGENT_LLM_REQUEST: 'agent:llm_request',
    AGENT_LLM_RESPONSE: 'agent:llm_response',
    AGENT_DECISION: 'agent:decision',
    AGENT_MEMORY_ADDED: 'agent:memory_added',
    AGENT_REFLECTION: 'agent:reflection',

    // UI events
    UI_CITIZEN_SELECTED: 'ui:citizen_selected',
    UI_NATION_SELECTED: 'ui:nation_selected',
    UI_BUILDING_SELECTED: 'ui:building_selected',
    UI_PANEL_OPENED: 'ui:panel_opened',
    UI_PANEL_CLOSED: 'ui:panel_closed',

    // Game events
    GAME_TICK: 'game:tick',
    GAME_SPEED_CHANGED: 'game:speed_changed',
    GAME_PAUSED: 'game:paused',
    GAME_RESUMED: 'game:resumed',
};

// Singleton
export const eventBus = new EventBus();
