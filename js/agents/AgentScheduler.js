// ============================================================================
// AgentScheduler.js - Rate-Limited LLM Call Queue with Fallback Heuristics
// ============================================================================

export class AgentScheduler {
    /**
     * @param {import('./LLMClient.js').LLMClient} llmClient
     * @param {object} eventBus - Phaser event emitter
     */
    constructor(llmClient, eventBus) {
        this.llmClient = llmClient;
        this.eventBus = eventBus;

        // Queue of pending requests sorted by priority
        this.queue = [];
        this.processing = false;

        // Rate limiting
        this.requestsPerMinute = 10;
        this.requestTimestamps = [];

        // Fallback mode auto-enabled when API fails repeatedly
        this.fallbackMode = false;
        this._consecutiveFailures = 0;
        this._fallbackThreshold = 3; // failures before auto-fallback

        // Statistics
        this._requestCount = 0;
        this._fallbackCount = 0;
        this._totalResponseTime = 0;

        // Start the processing loop (every 500ms)
        this._processingInterval = setInterval(() => this.processQueue(), 500);
    }

    /**
     * Schedule an LLM request. Returns a Promise that resolves with the
     * LLM response text or the fallback result.
     *
     * @param {string} agentId - ID of the requesting agent
     * @param {string} systemPrompt - System prompt for the LLM
     * @param {string} userMessage - User message for the LLM
     * @param {number} priority - 1 = highest, 10 = lowest
     * @param {function} fallbackFn - Heuristic fallback when API unavailable
     * @returns {Promise<string|*>}
     */
    scheduleRequest(agentId, systemPrompt, userMessage, priority = 5, fallbackFn = null) {
        return new Promise((resolve, reject) => {
            const request = {
                id: `${agentId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                agentId,
                systemPrompt,
                userMessage,
                priority,
                fallbackFn,
                resolve,
                reject,
                timestamp: Date.now(),
            };

            // Insert into queue sorted by priority (lower number = higher priority)
            let inserted = false;
            for (let i = 0; i < this.queue.length; i++) {
                if (priority < this.queue[i].priority) {
                    this.queue.splice(i, 0, request);
                    inserted = true;
                    break;
                }
            }
            if (!inserted) {
                this.queue.push(request);
            }

            console.log(
                `[AgentScheduler] Queued request from ${agentId} ` +
                `(priority: ${priority}, queue length: ${this.queue.length})`
            );

            this.eventBus.emit('agent:request-queued', {
                agentId,
                priority,
                queueLength: this.queue.length,
            });
        });
    }

    /**
     * Process the next item in the queue if rate limit allows.
     * Called automatically every 500ms.
     */
    async processQueue() {
        if (this.processing || this.queue.length === 0) return;
        if (this.isRateLimited()) return;

        this.processing = true;
        const request = this.queue.shift();

        try {
            let result;
            const startTime = Date.now();

            // Check if we should use fallback
            if (this.fallbackMode || !this.llmClient.isConfigured()) {
                if (request.fallbackFn) {
                    result = this.executeFallback(request.fallbackFn);
                    this._fallbackCount++;
                    console.log(
                        `[AgentScheduler] Fallback executed for ${request.agentId}`
                    );
                } else {
                    result = null;
                    console.warn(
                        `[AgentScheduler] No fallback for ${request.agentId}, returning null`
                    );
                }
            } else {
                // Try LLM request
                result = await this.llmClient.sendMessageWithRetry(
                    request.systemPrompt,
                    request.userMessage
                );

                // Track the timestamp for rate limiting
                this.requestTimestamps.push(Date.now());

                if (result === null) {
                    // LLM failed
                    this._consecutiveFailures++;
                    console.warn(
                        `[AgentScheduler] LLM failed for ${request.agentId} ` +
                        `(failures: ${this._consecutiveFailures}/${this._fallbackThreshold})`
                    );

                    // Auto-enable fallback mode after repeated failures
                    if (this._consecutiveFailures >= this._fallbackThreshold) {
                        this.fallbackMode = true;
                        console.warn(
                            '[AgentScheduler] Auto-enabling fallback mode after ' +
                            `${this._consecutiveFailures} consecutive failures`
                        );
                        this.eventBus.emit('agent:fallback-mode-enabled');
                    }

                    // Use fallback for this request
                    if (request.fallbackFn) {
                        result = this.executeFallback(request.fallbackFn);
                        this._fallbackCount++;
                    }
                } else {
                    // Success - reset failure counter
                    this._consecutiveFailures = 0;
                    if (this.fallbackMode) {
                        this.fallbackMode = false;
                        console.log('[AgentScheduler] Fallback mode disabled - LLM responding again');
                        this.eventBus.emit('agent:fallback-mode-disabled');
                    }
                }
            }

            const elapsed = Date.now() - startTime;
            this._requestCount++;
            this._totalResponseTime += elapsed;

            this.eventBus.emit('agent:request-completed', {
                agentId: request.agentId,
                elapsed,
                usedFallback: result !== null && this.fallbackMode,
                queueLength: this.queue.length,
            });

            request.resolve(result);
        } catch (error) {
            console.error(
                `[AgentScheduler] Error processing request for ${request.agentId}:`,
                error
            );

            // Try fallback on error
            if (request.fallbackFn) {
                try {
                    const fallbackResult = this.executeFallback(request.fallbackFn);
                    this._fallbackCount++;
                    request.resolve(fallbackResult);
                } catch (fallbackError) {
                    console.error('[AgentScheduler] Fallback also failed:', fallbackError);
                    request.resolve(null);
                }
            } else {
                request.resolve(null);
            }
        } finally {
            this.processing = false;
        }
    }

    /**
     * Check if we have exceeded the rate limit (requestsPerMinute in the last 60s).
     * @returns {boolean}
     */
    isRateLimited() {
        const now = Date.now();
        const oneMinuteAgo = now - 60000;

        // Clean up old timestamps
        this.requestTimestamps = this.requestTimestamps.filter(t => t > oneMinuteAgo);

        return this.requestTimestamps.length >= this.requestsPerMinute;
    }

    /**
     * Execute a fallback heuristic function.
     * @param {function} fallbackFn
     * @returns {*}
     */
    executeFallback(fallbackFn) {
        try {
            return fallbackFn();
        } catch (error) {
            console.error('[AgentScheduler] Fallback function error:', error);
            return null;
        }
    }

    /**
     * Get the current number of pending requests.
     * @returns {number}
     */
    getQueueLength() {
        return this.queue.length;
    }

    /**
     * Get scheduler statistics.
     * @returns {object}
     */
    getStats() {
        return {
            requestCount: this._requestCount,
            fallbackCount: this._fallbackCount,
            avgResponseTime: this._requestCount > 0
                ? Math.round(this._totalResponseTime / this._requestCount)
                : 0,
            queueLength: this.queue.length,
            fallbackMode: this.fallbackMode,
            consecutiveFailures: this._consecutiveFailures,
            requestsPerMinute: this.requestsPerMinute,
            currentRateUsage: this.requestTimestamps.filter(
                t => t > Date.now() - 60000
            ).length,
        };
    }

    /**
     * Adjust the rate limit.
     * @param {number} rpm - Requests per minute
     */
    setRateLimit(rpm) {
        this.requestsPerMinute = Math.max(1, Math.floor(rpm));
        console.log(`[AgentScheduler] Rate limit set to ${this.requestsPerMinute} RPM`);
    }

    /**
     * Empty the queue, rejecting all pending requests.
     */
    clearQueue() {
        const count = this.queue.length;
        for (const request of this.queue) {
            request.resolve(null);
        }
        this.queue = [];
        console.log(`[AgentScheduler] Queue cleared (${count} requests discarded)`);
    }

    /**
     * Manually toggle fallback mode.
     * @param {boolean} enabled
     */
    setFallbackMode(enabled) {
        this.fallbackMode = enabled;
        this._consecutiveFailures = 0;
        console.log(`[AgentScheduler] Fallback mode ${enabled ? 'enabled' : 'disabled'} manually`);
        this.eventBus.emit(enabled ? 'agent:fallback-mode-enabled' : 'agent:fallback-mode-disabled');
    }

    /**
     * Stop the processing loop. Call when shutting down.
     */
    destroy() {
        if (this._processingInterval) {
            clearInterval(this._processingInterval);
            this._processingInterval = null;
        }
        this.clearQueue();
        console.log('[AgentScheduler] Destroyed');
    }
}
