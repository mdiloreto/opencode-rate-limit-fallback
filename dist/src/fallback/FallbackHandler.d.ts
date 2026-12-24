/**
 * Fallback orchestration logic
 */
import type { Logger } from '../../logger.js';
import type { FallbackModel, PluginConfig, OpenCodeClient, MessagePart, SessionHierarchy } from '../types/index.js';
import { MetricsManager } from '../metrics/MetricsManager.js';
import type { SubagentTracker } from '../session/SubagentTracker.js';
import type { HealthTracker } from '../health/HealthTracker.js';
/**
 * Fallback Handler class for orchestrating the fallback retry flow
 */
export declare class FallbackHandler {
    private config;
    private client;
    private logger;
    private modelSelector;
    private currentSessionModel;
    private modelRequestStartTimes;
    private retryState;
    private fallbackInProgress;
    private fallbackMessages;
    private sessionLock;
    private pendingQuotaWaits;
    private deletedQuotaSessions;
    private destroyed;
    private metricsManager;
    private subagentTracker;
    private retryManager;
    private circuitBreaker?;
    private healthTracker?;
    private dynamicPrioritizer?;
    constructor(config: PluginConfig, client: OpenCodeClient, logger: Logger, metricsManager: MetricsManager, subagentTracker: SubagentTracker, healthTracker?: HealthTracker);
    /**
     * Wait for a quota cooldown while allowing plugin cleanup, session deletion,
     * or a disabling config reload to cancel the pending replay.
     */
    private waitForQuotaCooldown;
    /** Cancel a pending quota wait for one session. */
    cancelQuotaWait(sessionID: string): void;
    private cancelPendingQuotaWait;
    private cancelAllQuotaWaits;
    /**
     * Check and mark fallback in progress for deduplication
     */
    private checkAndMarkFallbackInProgress;
    /**
     * Get or create retry state for a specific message
     */
    private getOrCreateRetryState;
    /**
     * Get current model for a session
     */
    getSessionModel(sessionID: string): {
        providerID: string;
        modelID: string;
    } | null;
    /**
     * Abort current session, wait for server to settle, then queue fallback prompt.
     * Abort stops the retry loop for permanent errors (e.g. "Free usage exceeded").
     * The delay allows the server to reset session state / AbortController before
     * the new promptAsync creates a fresh stream.
     */
    retryWithModel(targetSessionID: string, model: FallbackModel, parts: MessagePart[], hierarchy: SessionHierarchy | null, agent?: string): Promise<void>;
    /**
     * Handle the rate limit fallback process
     */
    handleRateLimitFallback(sessionID: string, currentProviderID: string, currentModelID: string): Promise<void>;
    /**
     * Handle message updated events for metrics recording
     */
    handleMessageUpdated(sessionID: string, messageID: string, hasError: boolean, isError: boolean): void;
    /**
     * Set model for a session
     */
    setSessionModel(sessionID: string, providerID: string, modelID: string): void;
    /**
     * Clean up stale entries
     */
    cleanupStaleEntries(): void;
    /**
     * Clean up all resources
     */
    destroy(): void;
    /**
     * Update configuration (for hot reload)
     */
    updateConfig(newConfig: PluginConfig): void;
}
