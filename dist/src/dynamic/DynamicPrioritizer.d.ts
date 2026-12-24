/**
 * Dynamic Prioritizer
 * Dynamically prioritizes fallback models based on performance metrics
 */
import type { Logger } from '../../logger.js';
import type { FallbackModel, DynamicPrioritizationConfig } from '../types/index.js';
import type { HealthTracker } from '../health/HealthTracker.js';
import type { MetricsManager } from '../metrics/MetricsManager.js';
/**
 * Dynamic Prioritizer class for calculating dynamic model scores
 */
export declare class DynamicPrioritizer {
    private config;
    private healthTracker;
    private logger;
    private metricsManager?;
    private modelScores;
    private modelUsageHistory;
    private requestCount;
    constructor(config: DynamicPrioritizationConfig, healthTracker: HealthTracker, logger: Logger, metricsManager?: MetricsManager);
    /**
     * Record usage of a model for tracking recent activity
     */
    recordUsage(providerID: string, modelID: string): void;
    /**
     * Calculate dynamic score for a model
     * Score is 0-1, higher is better
     */
    calculateScore(providerID: string, modelID: string): number;
    /**
     * Get prioritized models based on dynamic scores
     * Returns models sorted by score (highest first)
     */
    getPrioritizedModels(candidates: FallbackModel[]): FallbackModel[];
    /**
     * Check if dynamic ordering should be used
     * Returns true if dynamic prioritization is enabled and we have enough data for reliable ordering
     */
    shouldUseDynamicOrdering(): boolean;
    /**
     * Update configuration
     */
    updateConfig(newConfig: DynamicPrioritizationConfig): void;
    /**
     * Get current scores for all tracked models
     */
    getAllScores(): Map<string, number>;
    /**
     * Check if dynamic prioritization is enabled
     */
    isEnabled(): boolean;
    /**
     * Get number of models with calculated scores
     */
    getModelsWithDynamicScores(): number;
    /**
     * Update metrics with current dynamic prioritization state
     */
    updateMetrics(): void;
    /**
     * Reset all scores and usage history
     */
    reset(): void;
    /**
     * Normalize response time (inverse - faster is better)
     * Returns 0-1, higher is better
     */
    private normalizeResponseTime;
    /**
     * Calculate recent usage score
     * Returns 0-1, higher for more recent usage
     */
    private calculateRecentUsageScore;
}
