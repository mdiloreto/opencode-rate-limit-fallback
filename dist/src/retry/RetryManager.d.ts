/**
 * Retry Manager - Manages retry attempts with exponential backoff
 */
import type { Logger } from '../../logger.js';
import type { RetryPolicy, RetryAttempt, RetryStats } from '../types/index.js';
/**
 * Retry Manager class for managing retry attempts with configurable backoff strategies
 */
export declare class RetryManager {
    private retryAttempts;
    private config;
    private logger;
    private retryStats;
    constructor(config: Partial<RetryPolicy> | undefined, logger: Logger);
    /**
     * Validate retry policy configuration
     */
    private validateConfig;
    /**
     * Generate a unique key for session and message combination
     */
    private getKey;
    /**
     * Check if retry should be attempted
     */
    canRetry(sessionID: string, messageID: string): boolean;
    /**
     * Get delay for next retry attempt based on strategy
     */
    getRetryDelay(sessionID: string, messageID: string): number;
    /**
     * Calculate exponential backoff delay
     */
    private calculateExponentialDelay;
    /**
     * Calculate linear backoff delay
     */
    private calculateLinearDelay;
    /**
     * Calculate polynomial backoff delay
     */
    private calculatePolynomialDelay;
    /**
     * Calculate custom backoff delay
     */
    private calculateCustomDelay;
    /**
     * Apply jitter to delay
     */
    private applyJitter;
    /**
     * Record a retry attempt
     */
    recordRetry(sessionID: string, messageID: string, modelID: string, delay: number): void;
    /**
     * Update retry statistics
     */
    private updateStats;
    /**
     * Record a successful retry
     */
    recordSuccess(sessionID: string, modelID: string): void;
    /**
     * Record a failed retry
     */
    recordFailure(sessionID: string): void;
    /**
     * Get retry statistics for a session
     */
    getRetryStats(sessionID: string): RetryStats | null;
    /**
     * Get retry attempt information
     */
    getRetryAttempt(sessionID: string, messageID: string): RetryAttempt | null;
    /**
     * Reset retry state for a specific session/message
     */
    reset(sessionID: string, messageID?: string): void;
    /**
     * Clean up stale retry entries
     */
    cleanupStaleEntries(maxAge?: number): void;
    /**
     * Get current retry configuration
     */
    getConfig(): RetryPolicy;
    /**
     * Update retry configuration
     */
    updateConfig(config: Partial<RetryPolicy>): void;
    /**
     * Clean up all resources
     */
    destroy(): void;
}
