// ============================================================================
// MemorySystem.js - Three-Tier Memory System (Episodic, Reflection, Relationship)
// Inspired by ai-town architecture
// ============================================================================

export class MemorySystem {
    /**
     * @param {object} eventBus - Phaser event emitter
     */
    constructor(eventBus) {
        this.eventBus = eventBus;

        // Memories keyed by agentId, each value is an array of memory objects
        this.memories = {};

        // Configuration
        this.maxMemoriesPerAgent = 100;
        this.reflectionThreshold = 500;

        // Track which memories have been reflected upon
        this._reflectedMemoryIds = new Set();

        // Internal counter for unique IDs
        this._idCounter = 0;
    }

    // ========================================================================
    // Core Memory Operations
    // ========================================================================

    /**
     * Store a new memory for an agent.
     * @param {string} agentId
     * @param {string} content - Description of the memory
     * @param {'episodic'|'reflection'|'relationship'} type
     * @param {number} importance - 1-10
     * @param {string[]} relatedAgentIds - Other agents involved
     * @param {string[]} tags - Searchable tags
     * @returns {object} The created memory object
     */
    addMemory(agentId, content, type, importance, relatedAgentIds = [], tags = []) {
        if (!this.memories[agentId]) {
            this.memories[agentId] = [];
        }

        const memory = {
            id: `mem_${agentId}_${++this._idCounter}_${Date.now()}`,
            type,
            content,
            importance: Math.max(1, Math.min(10, importance)),
            timestamp: Date.now(),
            lastAccessed: Date.now(),
            accessCount: 0,
            relatedAgentIds: [...relatedAgentIds],
            relatedMemoryIds: [],
            tags: [...tags],
            reflected: false,
        };

        this.memories[agentId].push(memory);

        // Emit event for other systems to react
        this.eventBus.emit('memory:added', {
            agentId,
            memory,
        });

        // Check if cleanup is needed
        if (this.memories[agentId].length > this.maxMemoriesPerAgent) {
            this.cleanup(agentId);
        }

        // Check if reflection is needed
        if (this.needsReflection(agentId)) {
            this.eventBus.emit('memory:reflection-needed', { agentId });
        }

        return memory;
    }

    /**
     * Get the top memories for an agent, scored by a combination of
     * importance, recency, and access frequency.
     * @param {string} agentId
     * @param {number} count - Number of memories to return
     * @param {string|null} type - Filter by memory type, or null for all
     * @returns {object[]}
     */
    getMemories(agentId, count = 10, type = null) {
        const agentMemories = this.memories[agentId];
        if (!agentMemories || agentMemories.length === 0) return [];

        let pool = type
            ? agentMemories.filter(m => m.type === type)
            : [...agentMemories];

        // Score each memory
        const now = Date.now();
        const scored = pool.map(memory => {
            const importanceScore = memory.importance / 10; // normalize to 0-1
            const recencyScore = this._calculateRecencyScore(memory.timestamp, now);
            const accessScore = this._calculateAccessScore(memory.accessCount);

            const totalScore =
                importanceScore * 0.4 +
                recencyScore * 0.3 +
                accessScore * 0.3;

            return { memory, score: totalScore };
        });

        // Sort by score descending
        scored.sort((a, b) => b.score - a.score);

        // Take the top N and update lastAccessed
        const results = scored.slice(0, count).map(s => {
            s.memory.lastAccessed = now;
            s.memory.accessCount++;
            return s.memory;
        });

        return results;
    }

    /**
     * Get all relationship memories an agent has about a specific target agent.
     * @param {string} agentId
     * @param {string} targetAgentId
     * @returns {object[]}
     */
    getMemoriesAbout(agentId, targetAgentId) {
        const agentMemories = this.memories[agentId];
        if (!agentMemories) return [];

        return agentMemories.filter(m =>
            m.relatedAgentIds.includes(targetAgentId)
        ).sort((a, b) => b.timestamp - a.timestamp);
    }

    /**
     * Get memories from the last N hours.
     * @param {string} agentId
     * @param {number} hours
     * @returns {object[]}
     */
    getRecentMemories(agentId, hours = 1) {
        const agentMemories = this.memories[agentId];
        if (!agentMemories) return [];

        const cutoff = Date.now() - (hours * 60 * 60 * 1000);

        return agentMemories
            .filter(m => m.timestamp >= cutoff)
            .sort((a, b) => b.timestamp - a.timestamp);
    }

    /**
     * Simple keyword search in memory content.
     * @param {string} agentId
     * @param {string[]} keywords - Words to search for
     * @returns {object[]}
     */
    searchMemories(agentId, keywords) {
        const agentMemories = this.memories[agentId];
        if (!agentMemories || keywords.length === 0) return [];

        const lowerKeywords = keywords.map(k => k.toLowerCase());

        const results = agentMemories.filter(memory => {
            const lowerContent = memory.content.toLowerCase();
            const lowerTags = memory.tags.map(t => t.toLowerCase());

            return lowerKeywords.some(keyword =>
                lowerContent.includes(keyword) ||
                lowerTags.some(tag => tag.includes(keyword))
            );
        });

        return results.sort((a, b) => b.importance - a.importance);
    }

    /**
     * Format the top memories for an agent as a readable string for LLM prompts.
     * @param {string} agentId
     * @param {number} count
     * @returns {string}
     */
    formatMemoriesForPrompt(agentId, count = 8) {
        const memories = this.getMemories(agentId, count);
        if (memories.length === 0) {
            return 'No significant memories yet.';
        }

        const lines = ['## Recent Memories'];

        for (const memory of memories) {
            const ageMinutes = Math.round((Date.now() - memory.timestamp) / 60000);
            const ageStr = ageMinutes < 60
                ? `${ageMinutes}m ago`
                : `${Math.round(ageMinutes / 60)}h ago`;

            const typeTag = memory.type === 'reflection'
                ? '[Reflection]'
                : memory.type === 'relationship'
                    ? '[Relationship]'
                    : '[Event]';

            const importanceStars = '*'.repeat(Math.min(memory.importance, 5));

            lines.push(
                `- ${typeTag} (${ageStr}, importance: ${importanceStars}) ${memory.content}`
            );
        }

        return lines.join('\n');
    }

    // ========================================================================
    // Reflection System
    // ========================================================================

    /**
     * Get the accumulated importance of memories that haven't been reflected upon.
     * @param {string} agentId
     * @returns {number}
     */
    getAccumulatedImportance(agentId) {
        const agentMemories = this.memories[agentId];
        if (!agentMemories) return 0;

        return agentMemories
            .filter(m => !m.reflected && m.type !== 'reflection')
            .reduce((sum, m) => sum + m.importance, 0);
    }

    /**
     * Check if enough important events have accumulated to warrant a reflection.
     * @param {string} agentId
     * @returns {boolean}
     */
    needsReflection(agentId) {
        return this.getAccumulatedImportance(agentId) >= this.reflectionThreshold;
    }

    /**
     * Mark all current unreflected memories as reflected upon.
     * Typically called after an LLM generates a reflection memory.
     * @param {string} agentId
     */
    markReflected(agentId) {
        const agentMemories = this.memories[agentId];
        if (!agentMemories) return;

        let count = 0;
        for (const memory of agentMemories) {
            if (!memory.reflected && memory.type !== 'reflection') {
                memory.reflected = true;
                this._reflectedMemoryIds.add(memory.id);
                count++;
            }
        }

        console.log(`[MemorySystem] Marked ${count} memories as reflected for ${agentId}`);
    }

    /**
     * Create a reflection memory that synthesizes recent experiences.
     * The relatedMemoryIds field links back to the source memories.
     * @param {string} agentId
     * @param {string} reflectionContent - The reflection text (from LLM or heuristic)
     * @param {string[]} sourceMemoryIds - IDs of memories this reflects upon
     * @returns {object}
     */
    addReflection(agentId, reflectionContent, sourceMemoryIds = []) {
        const memory = this.addMemory(
            agentId,
            reflectionContent,
            'reflection',
            8, // reflections are high importance
            [],
            ['reflection', 'synthesis']
        );

        memory.relatedMemoryIds = [...sourceMemoryIds];
        this.markReflected(agentId);

        this.eventBus.emit('memory:reflection-created', {
            agentId,
            reflection: memory,
        });

        return memory;
    }

    // ========================================================================
    // Maintenance
    // ========================================================================

    /**
     * Remove the lowest-scored memories when an agent exceeds the max.
     * Preserves reflection memories longer than episodic ones.
     * @param {string} agentId
     */
    cleanup(agentId) {
        const agentMemories = this.memories[agentId];
        if (!agentMemories || agentMemories.length <= this.maxMemoriesPerAgent) return;

        const now = Date.now();

        // Score all memories
        const scored = agentMemories.map(memory => {
            const importanceScore = memory.importance / 10;
            const recencyScore = this._calculateRecencyScore(memory.timestamp, now);
            const accessScore = this._calculateAccessScore(memory.accessCount);

            // Reflections get a bonus to survive cleanup
            const typeBonus = memory.type === 'reflection' ? 0.2 : 0;

            const totalScore =
                importanceScore * 0.4 +
                recencyScore * 0.3 +
                accessScore * 0.3 +
                typeBonus;

            return { memory, score: totalScore };
        });

        // Sort by score descending and keep only the top maxMemoriesPerAgent
        scored.sort((a, b) => b.score - a.score);
        const kept = scored.slice(0, this.maxMemoriesPerAgent).map(s => s.memory);
        const removed = agentMemories.length - kept.length;

        this.memories[agentId] = kept;

        if (removed > 0) {
            console.log(
                `[MemorySystem] Cleaned up ${removed} memories for ${agentId} ` +
                `(${kept.length} remaining)`
            );
        }
    }

    // ========================================================================
    // Scoring Helpers
    // ========================================================================

    /**
     * Calculate recency score using exponential decay.
     * Score of 1.0 for just now, decaying with half-life of ~24 hours.
     * @private
     * @param {number} timestamp
     * @param {number} now
     * @returns {number} 0-1
     */
    _calculateRecencyScore(timestamp, now) {
        const ageHours = (now - timestamp) / (1000 * 60 * 60);
        return Math.exp(-ageHours / 24);
    }

    /**
     * Calculate access frequency score, capped at 1.0.
     * Uses logarithmic scaling so diminishing returns on frequent access.
     * @private
     * @param {number} accessCount
     * @returns {number} 0-1
     */
    _calculateAccessScore(accessCount) {
        if (accessCount === 0) return 0;
        return Math.min(1, Math.log(accessCount + 1) / Math.log(20));
    }

    // ========================================================================
    // Utility
    // ========================================================================

    /**
     * Get total memory count for an agent.
     * @param {string} agentId
     * @returns {number}
     */
    getMemoryCount(agentId) {
        return (this.memories[agentId] || []).length;
    }

    /**
     * Get statistics for the entire memory system.
     * @returns {object}
     */
    getStats() {
        const agentIds = Object.keys(this.memories);
        let totalMemories = 0;
        let totalReflections = 0;

        for (const id of agentIds) {
            totalMemories += this.memories[id].length;
            totalReflections += this.memories[id].filter(m => m.type === 'reflection').length;
        }

        return {
            agentCount: agentIds.length,
            totalMemories,
            totalReflections,
            reflectedMemoryIds: this._reflectedMemoryIds.size,
        };
    }

    /**
     * Clear all memories for a specific agent.
     * @param {string} agentId
     */
    clearMemories(agentId) {
        delete this.memories[agentId];
        console.log(`[MemorySystem] Cleared all memories for ${agentId}`);
    }

    /**
     * Clear all memories in the system.
     */
    clearAll() {
        this.memories = {};
        this._reflectedMemoryIds.clear();
        this._idCounter = 0;
        console.log('[MemorySystem] All memories cleared');
    }

    /**
     * Export all memory data for serialization.
     * @returns {object}
     */
    exportData() {
        return {
            memories: this.memories,
            reflectedMemoryIds: [...this._reflectedMemoryIds],
            idCounter: this._idCounter,
        };
    }

    /**
     * Import memory data from a saved state.
     * @param {object} data
     */
    importData(data) {
        if (data.memories) this.memories = data.memories;
        if (data.reflectedMemoryIds) {
            this._reflectedMemoryIds = new Set(data.reflectedMemoryIds);
        }
        if (data.idCounter) this._idCounter = data.idCounter;
        console.log('[MemorySystem] Memory data imported');
    }
}
