/**
 * Circuit Breaker - Manages circuit breakers for multiple models
 */
import type { Logger } from '../../logger.js';
import type { CircuitBreakerConfig, CircuitBreakerState, OpenCodeClient } from '../types/index.js';
import type { MetricsManager } from '../metrics/MetricsManager.js';
/**
 * CircuitBreaker class - Manages circuit breaker logic for models
 */
export declare class CircuitBreaker {
    private circuits;
    private config;
    private logger;
    private metricsManager?;
    private client?;
    constructor(config: CircuitBreakerConfig, logger: Logger, metricsManager?: MetricsManager, client?: OpenCodeClient);
    /**
     * Check if a request should be allowed for a model
     * @param modelKey - The model key (providerID/modelID)
     * @returns true if request is allowed, false otherwise
     */
    canExecute(modelKey: string): boolean;
    /**
     * Record a successful request for a model
     * @param modelKey - The model key (providerID/modelID)
     */
    recordSuccess(modelKey: string): void;
    /**
     * Record a failed request for a model
     * @param modelKey - The model key (providerID/modelID)
     * @param isRateLimit - true if the failure was due to rate limiting
     */
    recordFailure(modelKey: string, isRateLimit: boolean): void;
    /**
     * Get the current state of a circuit
     * @param modelKey - The model key (providerID/modelID)
     * @returns The current circuit state
     */
    getState(modelKey: string): CircuitBreakerState;
    /**
     * Show toast notification for circuit state transition
     * @private
     */
    private showStateTransitionToast;
    /**
     * Clean up stale entries from the circuits map
     */
    cleanupStaleEntries(): void;
    /**
     * Get or create a circuit for a model
     * @private
     */
    private getOrCreateCircuit;
    /**
     * Get all circuit states
     */
    getAllStates(): {
        modelKey: string;
        state: CircuitBreakerState;
    }[];
    /**
     * Destroy circuit breaker and clean up resources
     */
    destroy(): void;
}
