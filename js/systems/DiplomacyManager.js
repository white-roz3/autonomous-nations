// ============================================================================
// DiplomacyManager.js - Diplomatic Relations, Trade, War, Alliances
// ============================================================================

import { eventBus, EVENTS } from './EventBus.js';
import { DIPLO_STATES, NATIONS } from '../config.js';

// Valid state transitions.
// Key = current state, value = set of states that can be transitioned to.
// TRADE_PARTNER is a parallel track and can be added from most states.
const VALID_TRANSITIONS = {
    [DIPLO_STATES.UNKNOWN]:   new Set([DIPLO_STATES.NEUTRAL]),
    [DIPLO_STATES.NEUTRAL]:   new Set([DIPLO_STATES.FRIENDLY, DIPLO_STATES.RIVAL, DIPLO_STATES.TRADE_PARTNER]),
    [DIPLO_STATES.FRIENDLY]:  new Set([DIPLO_STATES.ALLIED, DIPLO_STATES.NEUTRAL, DIPLO_STATES.TRADE_PARTNER]),
    [DIPLO_STATES.ALLIED]:    new Set([DIPLO_STATES.FRIENDLY, DIPLO_STATES.TRADE_PARTNER]),
    [DIPLO_STATES.RIVAL]:     new Set([DIPLO_STATES.HOSTILE, DIPLO_STATES.NEUTRAL, DIPLO_STATES.TRADE_PARTNER]),
    [DIPLO_STATES.HOSTILE]:   new Set([DIPLO_STATES.AT_WAR, DIPLO_STATES.RIVAL]),
    [DIPLO_STATES.AT_WAR]:    new Set([DIPLO_STATES.NEUTRAL]),
    [DIPLO_STATES.TRADE_PARTNER]: new Set([DIPLO_STATES.FRIENDLY, DIPLO_STATES.NEUTRAL, DIPLO_STATES.RIVAL]),
};

export class DiplomacyManager {
    /**
     * @param {EventBus} eventBus
     */
    constructor(eventBus) {
        this.eventBus = eventBus;

        /**
         * Relations matrix: nested map keyed by sorted pair.
         * Structure: { "nationA|nationB": DIPLO_STATES.* }
         * @type {Map<string, string>}
         */
        this.relations = new Map();

        /**
         * Pending trade proposals.
         * @type {Map<number, object>}
         */
        this.trades = new Map();
        this._nextTradeId = 1;

        /**
         * Pending peace proposals.
         * @type {Map<string, object>}
         */
        this.peaceProposals = new Map();

        /** All nation ids being tracked */
        this.nationIds = [];
    }

    // ------------------------------------------------------------------
    // Initialisation
    // ------------------------------------------------------------------

    /**
     * Set up the relations matrix for all nation ids. All start as UNKNOWN.
     * @param {string[]} nationIds
     */
    init(nationIds) {
        this.nationIds = [...nationIds];

        for (let i = 0; i < nationIds.length; i++) {
            for (let j = i + 1; j < nationIds.length; j++) {
                const key = this._pairKey(nationIds[i], nationIds[j]);
                this.relations.set(key, DIPLO_STATES.UNKNOWN);
            }
        }
    }

    // ------------------------------------------------------------------
    // Relations
    // ------------------------------------------------------------------

    /**
     * Get the diplomatic state between two nations.
     * @param {string} nationA
     * @param {string} nationB
     * @returns {string} DIPLO_STATES value
     */
    getRelation(nationA, nationB) {
        if (nationA === nationB) return DIPLO_STATES.ALLIED; // self
        const key = this._pairKey(nationA, nationB);
        return this.relations.get(key) || DIPLO_STATES.UNKNOWN;
    }

    /**
     * Set the diplomatic state between two nations (bidirectional).
     * Validates the transition. If transitioning from UNKNOWN, emits first contact.
     *
     * @param {string} nationA
     * @param {string} nationB
     * @param {string} state - target DIPLO_STATES value
     * @returns {boolean} true if transition was valid and applied
     */
    setRelation(nationA, nationB, state) {
        if (nationA === nationB) return false;

        const key = this._pairKey(nationA, nationB);
        const current = this.relations.get(key) || DIPLO_STATES.UNKNOWN;

        // Validate transition
        const allowed = VALID_TRANSITIONS[current];
        if (!allowed || !allowed.has(state)) {
            console.warn(
                `DiplomacyManager: invalid transition ${current} -> ${state} ` +
                `for (${nationA}, ${nationB})`
            );
            return false;
        }

        const previous = current;
        this.relations.set(key, state);

        // First contact event
        if (previous === DIPLO_STATES.UNKNOWN && state === DIPLO_STATES.NEUTRAL) {
            this.eventBus.emit(EVENTS.DIPLO_FIRST_CONTACT, {
                nationA,
                nationB,
            });
        }

        this.eventBus.emit(EVENTS.DIPLO_STATE_CHANGED, {
            nationA,
            nationB,
            previousState: previous,
            newState: state,
        });

        return true;
    }

    // ------------------------------------------------------------------
    // Trade
    // ------------------------------------------------------------------

    /**
     * Create a trade proposal from one nation to another.
     *
     * @param {string} from    - proposing nation id
     * @param {string} to      - target nation id
     * @param {object} offer   - { wood: 10, food: 20, ... }
     * @param {object} request - { iron: 5, ... }
     * @returns {number} tradeId
     */
    proposeTradeRoute(from, to, offer, request) {
        if (!this.canTrade(from, to)) {
            // Need at least FRIENDLY, TRADE_PARTNER, or ALLIED
            // If neutral, first must become trade partner
            console.warn(
                `DiplomacyManager: ${from} cannot trade with ${to} (relation: ${this.getRelation(from, to)})`
            );
            return null;
        }

        const tradeId = this._nextTradeId++;
        const trade = {
            id: tradeId,
            from,
            to,
            offer: { ...offer },
            request: { ...request },
            status: 'pending',
            proposedAt: Date.now(),
        };

        this.trades.set(tradeId, trade);

        this.eventBus.emit(EVENTS.DIPLO_TRADE_PROPOSED, {
            tradeId,
            from,
            to,
            offer,
            request,
        });

        return tradeId;
    }

    /**
     * Accept a pending trade proposal.
     * @param {number} tradeId
     * @returns {boolean}
     */
    acceptTrade(tradeId) {
        const trade = this.trades.get(tradeId);
        if (!trade || trade.status !== 'pending') return false;

        trade.status = 'accepted';

        this.eventBus.emit(EVENTS.DIPLO_TRADE_ACCEPTED, {
            tradeId,
            from: trade.from,
            to: trade.to,
            offer: trade.offer,
            request: trade.request,
        });

        return true;
    }

    /**
     * Reject a pending trade proposal.
     * @param {number} tradeId
     * @returns {boolean}
     */
    rejectTrade(tradeId) {
        const trade = this.trades.get(tradeId);
        if (!trade || trade.status !== 'pending') return false;

        trade.status = 'rejected';

        this.eventBus.emit(EVENTS.DIPLO_TRADE_REJECTED, {
            tradeId,
            from: trade.from,
            to: trade.to,
        });

        return true;
    }

    // ------------------------------------------------------------------
    // War and Peace
    // ------------------------------------------------------------------

    /**
     * Declare war from aggressor to target. Forces the relation to AT_WAR
     * by stepping through any necessary intermediate states.
     *
     * @param {string} aggressor
     * @param {string} target
     */
    declareWar(aggressor, target) {
        const key = this._pairKey(aggressor, target);
        const current = this.relations.get(key) || DIPLO_STATES.UNKNOWN;

        // Force transition path to AT_WAR
        // UNKNOWN -> NEUTRAL -> RIVAL -> HOSTILE -> AT_WAR
        const pathToWar = {
            [DIPLO_STATES.UNKNOWN]:   [DIPLO_STATES.NEUTRAL, DIPLO_STATES.RIVAL, DIPLO_STATES.HOSTILE, DIPLO_STATES.AT_WAR],
            [DIPLO_STATES.NEUTRAL]:   [DIPLO_STATES.RIVAL, DIPLO_STATES.HOSTILE, DIPLO_STATES.AT_WAR],
            [DIPLO_STATES.FRIENDLY]:  [DIPLO_STATES.NEUTRAL, DIPLO_STATES.RIVAL, DIPLO_STATES.HOSTILE, DIPLO_STATES.AT_WAR],
            [DIPLO_STATES.ALLIED]:    [DIPLO_STATES.FRIENDLY, DIPLO_STATES.NEUTRAL, DIPLO_STATES.RIVAL, DIPLO_STATES.HOSTILE, DIPLO_STATES.AT_WAR],
            [DIPLO_STATES.RIVAL]:     [DIPLO_STATES.HOSTILE, DIPLO_STATES.AT_WAR],
            [DIPLO_STATES.HOSTILE]:   [DIPLO_STATES.AT_WAR],
            [DIPLO_STATES.AT_WAR]:    [],
            [DIPLO_STATES.TRADE_PARTNER]: [DIPLO_STATES.NEUTRAL, DIPLO_STATES.RIVAL, DIPLO_STATES.HOSTILE, DIPLO_STATES.AT_WAR],
        };

        const steps = pathToWar[current] || [];
        for (const step of steps) {
            this.relations.set(key, step);
        }

        // If we weren't already at war, emit the specific war event
        if (current !== DIPLO_STATES.AT_WAR) {
            this.eventBus.emit(EVENTS.DIPLO_WAR_DECLARED, {
                aggressor,
                target,
                previousState: current,
            });

            this.eventBus.emit(EVENTS.DIPLO_STATE_CHANGED, {
                nationA: aggressor,
                nationB: target,
                previousState: current,
                newState: DIPLO_STATES.AT_WAR,
            });
        }
    }

    /**
     * Propose peace between two warring nations. Must be accepted by target.
     * @param {string} from
     * @param {string} to
     * @returns {string|null} proposalKey or null if not at war
     */
    proposePeace(from, to) {
        if (!this.isAtWar(from, to)) return null;

        const proposalKey = this._pairKey(from, to);
        const proposal = {
            from,
            to,
            proposedAt: Date.now(),
            status: 'pending',
        };

        this.peaceProposals.set(proposalKey, proposal);

        this.eventBus.emit(EVENTS.DIPLO_PEACE_PROPOSED, {
            from,
            to,
        });

        return proposalKey;
    }

    /**
     * Accept a pending peace proposal, setting relation to NEUTRAL.
     * @param {string} proposalKey
     * @returns {boolean}
     */
    acceptPeace(proposalKey) {
        const proposal = this.peaceProposals.get(proposalKey);
        if (!proposal || proposal.status !== 'pending') return false;

        proposal.status = 'accepted';
        this.peaceProposals.delete(proposalKey);

        // AT_WAR -> NEUTRAL is a valid transition
        const key = this._pairKey(proposal.from, proposal.to);
        this.relations.set(key, DIPLO_STATES.NEUTRAL);

        this.eventBus.emit(EVENTS.DIPLO_STATE_CHANGED, {
            nationA: proposal.from,
            nationB: proposal.to,
            previousState: DIPLO_STATES.AT_WAR,
            newState: DIPLO_STATES.NEUTRAL,
        });

        return true;
    }

    // ------------------------------------------------------------------
    // Alliance
    // ------------------------------------------------------------------

    /**
     * Form a mutual alliance between two nations.
     * Requires FRIENDLY relation first, or forces it.
     *
     * @param {string} nationA
     * @param {string} nationB
     * @returns {boolean}
     */
    formAlliance(nationA, nationB) {
        const current = this.getRelation(nationA, nationB);

        // Must be FRIENDLY to form alliance
        if (current !== DIPLO_STATES.FRIENDLY) {
            console.warn(
                `DiplomacyManager: cannot form alliance between ${nationA} and ${nationB} ` +
                `(current: ${current}, need FRIENDLY)`
            );
            return false;
        }

        const key = this._pairKey(nationA, nationB);
        this.relations.set(key, DIPLO_STATES.ALLIED);

        this.eventBus.emit(EVENTS.DIPLO_ALLIANCE_FORMED, {
            nationA,
            nationB,
        });

        this.eventBus.emit(EVENTS.DIPLO_STATE_CHANGED, {
            nationA,
            nationB,
            previousState: DIPLO_STATES.FRIENDLY,
            newState: DIPLO_STATES.ALLIED,
        });

        return true;
    }

    // ------------------------------------------------------------------
    // Queries
    // ------------------------------------------------------------------

    /**
     * Get all diplomatic relations for a nation.
     * @param {string} nationId
     * @returns {object} { otherNationId: diploState, ... }
     */
    getRelationsForNation(nationId) {
        const result = {};
        for (const otherId of this.nationIds) {
            if (otherId === nationId) continue;
            result[otherId] = this.getRelation(nationId, otherId);
        }
        return result;
    }

    /**
     * Can two nations trade? Requires TRADE_PARTNER, FRIENDLY, or ALLIED.
     * @param {string} nationA
     * @param {string} nationB
     * @returns {boolean}
     */
    canTrade(nationA, nationB) {
        const state = this.getRelation(nationA, nationB);
        return (
            state === DIPLO_STATES.TRADE_PARTNER ||
            state === DIPLO_STATES.FRIENDLY ||
            state === DIPLO_STATES.ALLIED
        );
    }

    /**
     * Are two nations currently at war?
     * @param {string} nationA
     * @param {string} nationB
     * @returns {boolean}
     */
    isAtWar(nationA, nationB) {
        return this.getRelation(nationA, nationB) === DIPLO_STATES.AT_WAR;
    }

    /**
     * Get all pairs of nations currently at war.
     * @returns {Array<{nationA: string, nationB: string}>}
     */
    getAllWars() {
        const wars = [];
        for (const [key, state] of this.relations.entries()) {
            if (state === DIPLO_STATES.AT_WAR) {
                const [nationA, nationB] = key.split('|');
                wars.push({ nationA, nationB });
            }
        }
        return wars;
    }

    /**
     * Get all nations that can trade with the given nation.
     * @param {string} nationId
     * @returns {string[]}
     */
    getTradePartners(nationId) {
        const partners = [];
        for (const otherId of this.nationIds) {
            if (otherId === nationId) continue;
            if (this.canTrade(nationId, otherId)) {
                partners.push(otherId);
            }
        }
        return partners;
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    /**
     * Produce a canonical sorted key for a pair of nation ids.
     * @param {string} a
     * @param {string} b
     * @returns {string}
     */
    _pairKey(a, b) {
        return a < b ? `${a}|${b}` : `${b}|${a}`;
    }
}
