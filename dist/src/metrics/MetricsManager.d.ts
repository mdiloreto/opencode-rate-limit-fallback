/**
 * Metrics Manager - Handles metrics collection, aggregation, and reporting
 */
import type { Logger } from '../../logger.js';
import type { MetricsConfig, MetricsData, RateLimitMetrics, FallbackTargetMetrics, ModelPerformanceMetrics, CircuitBreakerStateType, PluginConfig } from '../types/index.js';
/**
 * Metrics Manager class for collecting and reporting metrics
 */
export declare class MetricsManager {
    private metrics;
    private config;
    private logger;
    private resetTimer;
    constructor(config: MetricsConfig, logger: Logger);
    /**
     * Start the automatic reset timer
     */
    private startResetTimer;
    /**
     * Reset all metrics data
     */
    reset(): void;
    /**
     * Record a rate limit event
     */
    recordRateLimit(providerID: string, modelID: string): void;
    recordPatternErrorProcessed(): void;
    recordPatternLearned(confidence: number): void;
    recordPatternRejected(): void;
    recordPatternPersistenceFailure(): void;
    recordLearnedPatternMatch(): void;
    /**
     * Record the start of a fallback operation
     * @returns timestamp for tracking duration
     */
    recordFallbackStart(): number;
    /**
     * Record a successful fallback operation
     */
    recordFallbackSuccess(targetProviderID: string, targetModelID: string, startTime: number): void;
    /**
     * Record a failed fallback operation
     */
    recordFallbackFailure(): void;
    /**
     * Record a model request
     */
    recordModelRequest(providerID: string, modelID: string): void;
    /**
     * Record a successful model request
     */
    recordModelSuccess(providerID: string, modelID: string, responseTime: number): void;
    /**
     * Record a failed model request
     */
    recordModelFailure(providerID: string, modelID: string): void;
    /**
     * Record a retry attempt
     */
    recordRetryAttempt(modelID: string, delay: number): void;
    /**
     * Record a successful retry
     */
    recordRetrySuccess(modelID: string): void;
    /**
     * Record a failed retry
     */
    recordRetryFailure(): void;
    /**
     * Record a circuit breaker state transition
     */
    recordCircuitBreakerStateTransition(modelKey: string, oldState: CircuitBreakerStateType, newState: CircuitBreakerStateType): void;
    /**
     * Update dynamic prioritization metrics
     */
    updateDynamicPrioritizationMetrics(enabled: boolean, reorders: number, modelsWithDynamicScores: number): void;
    /**
     * Record a model reorder event
     */
    recordDynamicPrioritizationReorder(): void;
    /**
     * Helper method to update circuit breaker state counts
     * @private
     */
    private updateCircuitBreakerStateCounts;
    /**
     * Get a copy of the current metrics
     */
    getMetrics(): MetricsData;
    /**
     * Export metrics in the specified format
     */
    export(format?: "pretty" | "json" | "csv"): string;
    /**
     * Convert metrics to a plain object (converts Maps to Objects)
     */
    private toPlainObject;
    /**
     * Export metrics in pretty-printed text format
     */
    private exportPretty;
    /**
     * Export metrics in CSV format
     */
    private exportCSV;
    /**
     * Report metrics to configured outputs
     */
    report(): Promise<void>;
    /**
     * Clean up resources
     */
    destroy(): void;
    /**
     * Update configuration (for hot reload)
     */
    updateConfig(newConfig: PluginConfig): void;
}
export type { MetricsConfig, MetricsData, RateLimitMetrics, FallbackTargetMetrics, ModelPerformanceMetrics };
