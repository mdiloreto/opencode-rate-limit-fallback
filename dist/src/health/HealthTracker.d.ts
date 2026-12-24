/**
 * Model Health Tracker
 * Tracks model success rates and response times for health-based selection
 */
import { Logger } from '../../logger.js';
import type { FallbackModel, PluginConfig, ModelHealth } from '../types/index.js';
/**
 * Model Health Tracker class
 */
export declare class HealthTracker {
    private healthData;
    private persistenceEnabled;
    private persistencePath;
    private healthBasedSelectionEnabled;
    private logger;
    private savePending;
    private saveTimeout?;
    private responseTimeThreshold;
    private responseTimePenaltyDivisor;
    private failurePenaltyMultiplier;
    private minRequestsForReliableScore;
    private persistenceDebounceMs;
    constructor(config: PluginConfig, logger: Logger);
    /**
     * Record a successful request for a model
     */
    recordSuccess(providerID: string, modelID: string, responseTime: number): void;
    /**
     * Record a failed request for a model
     */
    recordFailure(providerID: string, modelID: string): void;
    /**
     * Get the health score for a model (0-100)
     */
    getHealthScore(providerID: string, modelID: string): number;
    /**
     * Get full health data for a model
     */
    getModelHealth(providerID: string, modelID: string): ModelHealth | null;
    /**
     * Get all health data
     */
    getAllHealthData(): ModelHealth[];
    /**
     * Get healthiest models from a list of candidates
     * Returns models sorted by health score (highest first)
     */
    getHealthiestModels(candidates: FallbackModel[], limit?: number): FallbackModel[];
    /**
     * Calculate health score based on metrics
     * Score is 0-100, higher is healthier
     */
    private calculateHealthScore;
    /**
     * Save health state to file (with debouncing)
     */
    saveState(): void;
    /**
     * Perform the actual save operation
     */
    private performSave;
    /**
     * Load health state from file
     */
    loadState(): void;
    /**
     * Reset health data for a specific model
     */
    resetModelHealth(providerID: string, modelID: string): void;
    /**
     * Reset all health data
     */
    resetAllHealth(): void;
    /**
     * Check if health-based selection is enabled
     */
    isEnabled(): boolean;
    /**
     * Get statistics about tracked models
     */
    getStats(): {
        totalTracked: number;
        totalRequests: number;
        totalSuccesses: number;
        totalFailures: number;
        avgHealthScore: number;
        modelsWithReliableData: number;
    };
    /**
     * Clean up old health data (models not used recently)
     */
    cleanupOldEntries(maxAgeMs?: number): number;
    /**
     * Destroy the health tracker
     */
    destroy(): void;
}
