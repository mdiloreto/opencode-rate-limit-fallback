/**
 * Diagnostic Reporter
 * Generates and reports diagnostic information about the plugin
 */
import { Logger } from '../../logger.js';
import type { PluginConfig, ModelHealth, LearnedPattern, PatternLearningStats } from '../types/index.js';
import type { HealthTracker } from '../health/HealthTracker.js';
import type { CircuitBreaker } from '../circuitbreaker/index.js';
import { ErrorPatternRegistry } from '../errors/PatternRegistry.js';
/**
 * Active fallback information
 */
export interface ActiveFallbackInfo {
    sessionID: string;
    currentProviderID: string;
    currentModelID: string;
    targetProviderID: string;
    targetModelID: string;
    startTime: number;
}
/**
 * Circuit breaker status for a model
 */
export interface CircuitBreakerStatus {
    modelKey: string;
    providerID: string;
    modelID: string;
    state: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
    failureCount: number;
    successCount: number;
    lastFailureTime?: number;
    lastSuccessTime?: number;
}
/**
 * Complete diagnostic report
 */
export interface DiagnosticReport {
    timestamp: number;
    config: {
        source: string;
        data: PluginConfig;
    };
    health: {
        enabled: boolean;
        stats: {
            totalTracked: number;
            totalRequests: number;
            totalSuccesses: number;
            totalFailures: number;
            avgHealthScore: number;
            modelsWithReliableData: number;
        };
        models: ModelHealth[];
    };
    errorPatterns: {
        stats: {
            total: number;
            default: number;
            learned: number;
            byProvider: Record<string, number>;
            byPriority: Record<string, number>;
        };
        learnedPatterns: LearnedPattern[];
        learning: {
            enabled: boolean;
            stats: PatternLearningStats;
        };
    };
    circuitBreaker: {
        enabled: boolean;
        models: CircuitBreakerStatus[];
    };
    activeFallbacks: ActiveFallbackInfo[];
}
/**
 * Report format type
 */
export type ReportFormat = 'text' | 'json';
/**
 * Diagnostic Reporter class
 */
export declare class DiagnosticReporter {
    private config;
    private configSource;
    private healthTracker?;
    private circuitBreaker?;
    private errorPatternRegistry;
    private activeFallbacks;
    private logger;
    constructor(config: PluginConfig, configSource: string, healthTracker?: HealthTracker, circuitBreaker?: CircuitBreaker, errorPatternRegistry?: ErrorPatternRegistry, logger?: Logger);
    /**
     * Generate a complete diagnostic report
     */
    generateReport(): DiagnosticReport;
    /**
     * Generate health tracking report
     */
    private generateHealthReport;
    /**
     * Generate error pattern registry report
     */
    private generateErrorPatternsReport;
    /**
     * Generate circuit breaker report
     */
    private generateCircuitBreakerReport;
    /**
     * Get circuit breaker statuses for all tracked models
     */
    private getCircuitBreakerStatuses;
    /**
     * Format a report as text or JSON
     */
    formatReport(report: DiagnosticReport, format?: ReportFormat): string;
    /**
     * Format report as human-readable text
     */
    private formatReportAsText;
    /**
     * Log current configuration to console
     */
    logCurrentConfig(): void;
    /**
     * Register an active fallback
     */
    registerActiveFallback(info: ActiveFallbackInfo): void;
    /**
     * Unregister an active fallback
     */
    unregisterActiveFallback(sessionID: string): void;
    /**
     * Get active fallbacks count
     */
    getActiveFallbacksCount(): number;
}
