// ============================================================================
// LLMClient.js - Multi-Provider LLM API Abstraction Layer
// Supports Claude (Anthropic), OpenAI, and Ollama
// ============================================================================

import { LLM_PROVIDERS } from '../config.js';

export class LLMClient {
    constructor() {
        this.provider = null;
        this.apiKey = null;
        this.providerConfig = null;

        // Usage tracking
        this.requestCount = 0;
        this.lastRequestTime = 0;
        this.totalTokensEstimate = 0;
    }

    /**
     * Configure the LLM client with a provider and API key.
     * @param {string} provider - 'claude' | 'openai' | 'ollama'
     * @param {string} apiKey - API key (not needed for Ollama)
     */
    configure(provider, apiKey) {
        this.provider = provider;
        this.apiKey = apiKey || null;

        switch (provider) {
            case 'claude':
                this.providerConfig = LLM_PROVIDERS.CLAUDE;
                break;
            case 'openai':
                this.providerConfig = LLM_PROVIDERS.OPENAI;
                break;
            case 'ollama':
                this.providerConfig = LLM_PROVIDERS.OLLAMA;
                break;
            default:
                console.warn(`[LLMClient] Unknown provider: ${provider}`);
                this.providerConfig = null;
        }
    }

    /**
     * Check if the client is properly configured.
     * @returns {boolean}
     */
    isConfigured() {
        if (!this.provider || !this.providerConfig) return false;
        // Ollama doesn't need an API key
        if (this.provider === 'ollama') return true;
        return !!this.apiKey;
    }

    /**
     * Send a message to the configured LLM and return the response text.
     * @param {string} systemPrompt - System-level instructions
     * @param {string} userMessage - The user/game message
     * @param {number} maxTokens - Maximum tokens in the response
     * @returns {Promise<string|null>} Response text or null on failure
     */
    async sendMessage(systemPrompt, userMessage, maxTokens = 500) {
        if (!this.isConfigured()) {
            console.warn('[LLMClient] Not configured. Call configure() first.');
            return null;
        }

        const startTime = Date.now();

        try {
            let response;

            switch (this.provider) {
                case 'claude':
                    response = await this._sendClaude(systemPrompt, userMessage, maxTokens);
                    break;
                case 'openai':
                    response = await this._sendOpenAI(systemPrompt, userMessage, maxTokens);
                    break;
                case 'ollama':
                    response = await this._sendOllama(systemPrompt, userMessage, maxTokens);
                    break;
                default:
                    console.error(`[LLMClient] Unknown provider: ${this.provider}`);
                    return null;
            }

            // Update usage tracking
            this.requestCount++;
            this.lastRequestTime = Date.now();
            const elapsed = this.lastRequestTime - startTime;

            // Rough token estimate: ~4 chars per token
            if (response) {
                const estimatedTokens = Math.ceil(
                    (systemPrompt.length + userMessage.length + response.length) / 4
                );
                this.totalTokensEstimate += estimatedTokens;
            }

            console.log(
                `[LLMClient] ${this.provider} responded in ${elapsed}ms ` +
                `(request #${this.requestCount}, ~${this.totalTokensEstimate} total tokens)`
            );

            return response;
        } catch (error) {
            console.error(`[LLMClient] Error sending message to ${this.provider}:`, error);
            return null;
        }
    }

    /**
     * Send message with automatic retry and exponential backoff.
     * @param {string} systemPrompt
     * @param {string} userMessage
     * @param {number} maxRetries
     * @returns {Promise<string|null>}
     */
    async sendMessageWithRetry(systemPrompt, userMessage, maxRetries = 2) {
        let lastError = null;

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                const result = await this.sendMessage(systemPrompt, userMessage);
                if (result !== null) {
                    return result;
                }
                lastError = new Error('sendMessage returned null');
            } catch (error) {
                lastError = error;
                console.warn(
                    `[LLMClient] Attempt ${attempt + 1}/${maxRetries + 1} failed:`,
                    error.message
                );
            }

            // Exponential backoff: 1s, 2s, 4s...
            if (attempt < maxRetries) {
                const delay = Math.pow(2, attempt) * 1000;
                console.log(`[LLMClient] Retrying in ${delay}ms...`);
                await this._sleep(delay);
            }
        }

        console.error(
            `[LLMClient] All ${maxRetries + 1} attempts failed. Last error:`,
            lastError
        );
        return null;
    }

    // ========================================================================
    // Provider-specific implementations
    // ========================================================================

    /**
     * Send message to Claude (Anthropic) API.
     * @private
     */
    async _sendClaude(systemPrompt, userMessage, maxTokens) {
        const response = await fetch(this.providerConfig.baseUrl, {
            method: 'POST',
            headers: {
                'x-api-key': this.apiKey,
                'anthropic-version': '2023-06-01',
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                model: this.providerConfig.model,
                max_tokens: maxTokens,
                system: systemPrompt,
                messages: [
                    { role: 'user', content: userMessage }
                ],
            }),
        });

        if (!response.ok) {
            const errorBody = await response.text();
            throw new Error(
                `Claude API error ${response.status}: ${errorBody}`
            );
        }

        const data = await response.json();

        if (data.content && data.content.length > 0) {
            return data.content[0].text;
        }

        console.warn('[LLMClient] Claude returned empty content:', data);
        return null;
    }

    /**
     * Send message to OpenAI API.
     * @private
     */
    async _sendOpenAI(systemPrompt, userMessage, maxTokens) {
        const response = await fetch(this.providerConfig.baseUrl, {
            method: 'POST',
            headers: {
                'Authorization': 'Bearer ' + this.apiKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                model: this.providerConfig.model,
                max_tokens: maxTokens,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userMessage },
                ],
            }),
        });

        if (!response.ok) {
            const errorBody = await response.text();
            throw new Error(
                `OpenAI API error ${response.status}: ${errorBody}`
            );
        }

        const data = await response.json();

        if (data.choices && data.choices.length > 0 && data.choices[0].message) {
            return data.choices[0].message.content;
        }

        console.warn('[LLMClient] OpenAI returned empty choices:', data);
        return null;
    }

    /**
     * Send message to local Ollama instance.
     * @private
     */
    async _sendOllama(systemPrompt, userMessage, maxTokens) {
        const response = await fetch(this.providerConfig.baseUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                model: this.providerConfig.model,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userMessage },
                ],
                stream: false,
            }),
        });

        if (!response.ok) {
            const errorBody = await response.text();
            throw new Error(
                `Ollama API error ${response.status}: ${errorBody}`
            );
        }

        const data = await response.json();

        if (data.message && data.message.content) {
            return data.message.content;
        }

        console.warn('[LLMClient] Ollama returned empty message:', data);
        return null;
    }

    // ========================================================================
    // Utility
    // ========================================================================

    /**
     * Sleep helper for retry backoff.
     * @private
     */
    _sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Get usage statistics.
     * @returns {object}
     */
    getStats() {
        return {
            provider: this.provider,
            configured: this.isConfigured(),
            requestCount: this.requestCount,
            lastRequestTime: this.lastRequestTime,
            totalTokensEstimate: this.totalTokensEstimate,
        };
    }

    /**
     * Reset usage counters.
     */
    resetStats() {
        this.requestCount = 0;
        this.lastRequestTime = 0;
        this.totalTokensEstimate = 0;
    }
}
