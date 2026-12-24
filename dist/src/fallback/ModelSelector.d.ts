/**
 * Model selection logic based on fallback mode
 */
import type { FallbackModel, PluginConfig, OpenCodeClient } from '../types/index.js';
import type { CircuitBreaker } from '../circuitbreaker/index.js';
import type { HealthTracker } from '../health/HealthTracker.js';
import type { DynamicPrioritizer } from '../dynamic/DynamicPrioritizer.js';
import type { Logger } from '../../logger.js';
/**
 * Model Selector class for handling model selection strategies
 */
export declare class ModelSelector {
    private rateLimitedModels;
    private config;
    private client;
    private circuitBreaker?;
    private healthTracker?;
    private dynamicPrioritizer?;
    private logger?;
    constructor(config: PluginConfig, client: OpenCodeClient, circuitBreaker?: CircuitBreaker, healthTracker?: HealthTracker, dynamicPrioritizer?: DynamicPrioritizer, logger?: Logger);
    /**
     * Check if a model is currently rate limited
     */
    private isModelRateLimited;
    /**
     * Mark a model as rate limited
     */
    markModelRateLimited(providerID: string, modelID: string): void;
    /**
     * Find the next available model that is not rate limited
     */
    private findNextAvailableModel;
    /**
     * Check if a model is available (not rate limited and not blocked by circuit breaker)
     */
    private isModelAvailable;
    /**
     * Apply the fallback mode logic
     */
    private applyFallbackMode;
    /**
     * Select the next fallback model based on current state and fallback mode
     */
    selectFallbackModel(currentProviderID: string, currentModelID: string, attemptedModels: Set<string>): Promise<FallbackModel | null>;
    /**
     * Clean up stale rate-limited models
     */
    cleanupStaleEntries(): void;
    /**
     * Update configuration (for hot reload)
     */
    updateConfig(newConfig: PluginConfig): void;
    /**
     * Set circuit breaker (for hot reload)
     */
    setCircuitBreaker(circuitBreaker: CircuitBreaker | undefined): void;
    /**
     * Set dynamic prioritizer (for hot reload)
     */
    setDynamicPrioritizer(dynamicPrioritizer: DynamicPrioritizer | undefined): void;
}
