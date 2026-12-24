/**
 * Type definitions for Rate Limit Fallback Plugin
 */
import type { LogConfig } from '../../logger.js';
import type { TextPartInput, FilePartInput } from "@opencode-ai/sdk";
/**
 * Represents a fallback model configuration
 */
export interface FallbackModel {
    providerID: string;
    modelID: string;
    /** OpenCode v2 only: models sharing a group share one quota and cool down together. */
    group?: string;
    /** OpenCode v2 only: reasoning-effort variant used when switching to this entry. */
    variant?: string;
    /**
     * OpenCode v2 only: SHA-256 (hex) of the API key this entry must be using. The
     * entry is skipped while OpenCode would send a different key, or when it cannot be told.
     */
    credentialFingerprint?: string;
}
/**
 * Fallback mode when all models are exhausted:
 * - "cycle": Reset and retry from the first model (default)
 * - "stop": Stop and show error message
 * - "retry-last": Try the last model once, then reset to first on next prompt
 * - "wait": Keep retrying the current model after cooldown until quota recovers
 */
export type FallbackMode = "cycle" | "stop" | "retry-last" | "wait";
/**
 * OpenCode v2: what happens to a session whose model is not in
 * fallbackModels (with a fallbackMode other than "wait"). "ignore" leaves the
 * failure to OpenCode's own retries; "wait" retries the same model after a
 * cooldown, as in "wait" mode.
 */
export type OtherModelsMode = "ignore" | "wait";
/**
 * Which sessions the OpenCode v2 entry acts on:
 * - "all": every session (default)
 * - "subagents": only sessions that have a parent session
 */
export type FallbackScope = "all" | "subagents";
/**
 * Headless mode behavior on rate limit:
 * - "ignore": Do nothing, let server handle retries (default)
 * - "abort": Abort the session to terminate the prompt immediately
 */
export type HeadlessOnRateLimit = "ignore" | "abort";
/**
 * Retry strategy type
 * - "immediate": Retry immediately without delay
 * - "exponential": Exponential backoff (baseDelayMs * 2^attempt)
 * - "linear": Linear backoff (baseDelayMs * (attempt + 1))
 * - "polynomial": Polynomial backoff (polynomialBase ^ polynomialExponent * attempt * baseDelayMs)
 * - "custom": Use custom function (TypeScript/JS configuration only, not JSON)
 */
export type RetryStrategy = "immediate" | "exponential" | "linear" | "polynomial" | "custom";
/**
 * Custom retry strategy function (for TypeScript/JavaScript configuration only)
 * Note: This only works when configured programmatically in TypeScript/JS, not in JSON files.
 * For JSON configuration, use named strategies like "polynomial".
 * @param attemptCount - The current attempt count (0-indexed)
 * @returns The delay in milliseconds before the next retry
 */
export type CustomRetryStrategyFn = (attemptCount: number) => number;
/**
 * Retry policy configuration
 */
export interface RetryPolicy {
    maxRetries: number;
    strategy: RetryStrategy;
    baseDelayMs: number;
    maxDelayMs: number;
    jitterEnabled: boolean;
    jitterFactor: number;
    timeoutMs?: number;
    polynomialBase?: number;
    polynomialExponent?: number;
    customStrategy?: CustomRetryStrategyFn;
}
/**
 * Circuit breaker state
 */
export type CircuitBreakerStateType = 'CLOSED' | 'OPEN' | 'HALF_OPEN';
/**
 * Circuit breaker configuration
 */
export interface CircuitBreakerConfig {
    enabled: boolean;
    failureThreshold: number;
    recoveryTimeoutMs: number;
    halfOpenMaxCalls: number;
    successThreshold: number;
}
/**
 * Circuit breaker state data
 */
export interface CircuitBreakerState {
    state: CircuitBreakerStateType;
    failureCount: number;
    successCount: number;
    lastFailureTime: number;
    lastSuccessTime: number;
    nextAttemptTime: number;
}
/**
 * Metrics output configuration
 */
export interface MetricsOutputConfig {
    console: boolean;
    file?: string;
    format: "pretty" | "json" | "csv";
}
/**
 * Metrics configuration
 */
export interface MetricsConfig {
    enabled: boolean;
    output: MetricsOutputConfig;
    resetInterval: "hourly" | "daily" | "weekly";
}
/**
 * Configuration validation options
 */
export interface ConfigValidationOptions {
    strict?: boolean;
    logWarnings?: boolean;
}
/**
 * Health tracker configuration
 */
export interface HealthTrackerConfig {
    enabled: boolean;
    path?: string;
    responseTimeThreshold?: number;
    responseTimePenaltyDivisor?: number;
    failurePenaltyMultiplier?: number;
    minRequestsForReliableScore?: number;
}
/**
 * Health persistence configuration (alias for HealthTrackerConfig)
 * Use this for backward compatibility.
 */
export type HealthPersistenceConfig = HealthTrackerConfig;
/**
 * Dynamic prioritization configuration
 */
export interface DynamicPrioritizationConfig {
    enabled: boolean;
    updateInterval: number;
    successRateWeight: number;
    responseTimeWeight: number;
    recentUsageWeight: number;
    minSamples: number;
    maxHistorySize: number;
}
/**
 * Dynamic prioritization metrics
 */
export interface DynamicPrioritizationMetrics {
    enabled: boolean;
    reorders: number;
    modelsWithDynamicScores: number;
}
/**
 * Health metrics for a model
 */
export interface ModelHealth {
    modelKey: string;
    providerID: string;
    modelID: string;
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    consecutiveFailures: number;
    avgResponseTime: number;
    lastUsed: number;
    lastSuccess: number;
    lastFailure: number;
    healthScore: number;
}
/**
 * Error pattern definition
 */
export interface ErrorPattern {
    name: string;
    provider?: string;
    patterns: (string | RegExp)[];
    priority: number;
}
/**
 * Error pattern configuration
 */
export interface ErrorPatternsConfig {
    custom?: ErrorPattern[];
    ignorePatterns?: readonly (string | RegExp)[];
    enableLearning?: boolean;
    learnedPatterns?: LearnedPattern[];
    autoApproveThreshold?: number;
    maxLearnedPatterns?: number;
    minErrorFrequency?: number;
    learningWindowMs?: number;
}
/**
 * Pattern learning configuration
 */
export interface PatternLearningConfig {
    enabled: boolean;
    autoApproveThreshold: number;
    maxLearnedPatterns: number;
    minErrorFrequency: number;
    learningWindowMs: number;
}
/**
 * Runtime statistics for automatic pattern learning.
 */
export interface PatternLearningStats {
    totalErrorsProcessed: number;
    patternsLearned: number;
    patternsRejected: number;
    persistenceFailures: number;
}
/**
 * Aggregated pattern learning metrics, including confidence and live usage.
 */
export interface PatternLearningMetrics extends PatternLearningStats {
    averageConfidence: number;
    learnedPatternMatches: number;
}
/**
 * Optional metrics sink used by the learner without coupling it to MetricsManager.
 */
export interface PatternLearningMetricsSink {
    recordPatternErrorProcessed(): void;
    recordPatternLearned(confidence: number): void;
    recordPatternRejected(): void;
    recordPatternPersistenceFailure(): void;
    recordLearnedPatternMatch(): void;
}
/**
 * Learned pattern with confidence metadata
 */
export interface LearnedPattern extends ErrorPattern {
    confidence: number;
    learnedAt: string;
    sampleCount: number;
}
/**
 * Extracted pattern from an error
 */
export interface PatternCandidate {
    provider: string | null;
    statusCode: string | null;
    phrases: string[];
    errorCodes: string[];
    rawText: string;
}
/**
 * Configuration hot reload settings
 */
export interface ConfigReloadConfig {
    enabled: boolean;
    watchFile: boolean;
    debounceMs: number;
    notifyOnReload: boolean;
}
/**
 * Result of a configuration reload operation
 */
export interface ReloadResult {
    success: boolean;
    error?: string;
    timestamp: number;
}
/**
 * Metrics for configuration reload operations
 */
export interface ReloadMetrics {
    totalReloads: number;
    successfulReloads: number;
    failedReloads: number;
    lastReloadTime?: number;
    lastReloadSuccess?: boolean;
}
/**
 * Plugin configuration
 */
export interface PluginConfig {
    fallbackModels: FallbackModel[];
    cooldownMs: number;
    enabled: boolean;
    fallbackMode: FallbackMode;
    otherModels?: OtherModelsMode;
    fallbackScope?: FallbackScope;
    /** OpenCode v2 only: agent name globs (`*` matches any run of characters) left untouched. */
    excludeAgents?: string[];
    /** OpenCode v2 only: a credential or billing failure (401/402/403, "provider.auth") also falls back. */
    fallbackOnAuthError?: boolean;
    /** OpenCode v2 only: a new subagent starts on the first usable fallback model. */
    pinSubagents?: boolean;
    /** Personal config file only: when `true`, a worktree or project config file replaces this one. Default `false`. */
    allowProjectConfig?: boolean;
    headlessOnRateLimit?: HeadlessOnRateLimit;
    maxSubagentDepth?: number;
    enableSubagentFallback?: boolean;
    retryPolicy?: RetryPolicy;
    circuitBreaker?: CircuitBreakerConfig;
    log?: LogConfig;
    metrics?: MetricsConfig;
    configValidation?: ConfigValidationOptions;
    enableHealthBasedSelection?: boolean;
    healthPersistence?: HealthPersistenceConfig;
    verbose?: boolean;
    errorPatterns?: ErrorPatternsConfig;
    configReload?: ConfigReloadConfig;
    dynamicPrioritization?: DynamicPrioritizationConfig;
}
/**
 * Fallback state for tracking progress
 */
export type FallbackState = "none" | "in_progress" | "completed";
/**
 * Retry attempt information
 */
export interface RetryAttempt {
    attemptCount: number;
    startTime: number;
    delays: number[];
    lastAttemptTime: number;
    modelIDs: string[];
}
/**
 * Retry statistics for tracking retry behavior
 */
export interface RetryStats {
    totalRetries: number;
    successful: number;
    failed: number;
    averageDelay: number;
    byModel: Map<string, {
        attempts: number;
        successes: number;
    }>;
    startTime: number;
    lastAttemptTime: number;
}
/**
 * Subagent session information
 */
export interface SubagentSession {
    sessionID: string;
    parentSessionID: string;
    depth: number;
    fallbackState: FallbackState;
    createdAt: number;
    lastActivity: number;
}
/**
 * Session hierarchy for managing subagents
 */
export interface SessionHierarchy {
    rootSessionID: string;
    subagents: Map<string, SubagentSession>;
    sharedFallbackState: FallbackState;
    sharedConfig: PluginConfig;
    createdAt: number;
    lastActivity: number;
}
/**
 * Session error event properties
 */
export interface SessionErrorEventProperties {
    sessionID: string;
    error: unknown;
}
/**
 * Session creation event properties. OpenCode marks child sessions with parentID.
 */
export interface SessionCreatedEventProperties {
    sessionID?: string;
    info: {
        id: string;
        parentID?: string;
        [key: string]: unknown;
    };
    [key: string]: unknown;
}
/**
 * Message updated event info
 */
export interface MessageUpdatedEventInfo {
    sessionID: string;
    providerID?: string;
    modelID?: string;
    error?: unknown;
    id?: string;
    status?: string;
    role?: string;
    [key: string]: unknown;
}
/**
 * Message updated event properties
 */
export interface MessageUpdatedEventProperties {
    info: MessageUpdatedEventInfo;
    [key: string]: unknown;
}
/**
 * Session retry status
 */
export interface SessionRetryStatus {
    type: string;
    message: string;
    [key: string]: unknown;
}
/**
 * Session status event properties
 */
export interface SessionStatusEventProperties {
    sessionID: string;
    status?: SessionRetryStatus;
    [key: string]: unknown;
}
/**
 * Rate limit metrics for a model
 */
export interface RateLimitMetrics {
    count: number;
    lastOccurrence: number;
    firstOccurrence: number;
    averageInterval?: number;
}
/**
 * Fallback target metrics
 */
export interface FallbackTargetMetrics {
    usedAsFallback: number;
    successful: number;
    failed: number;
}
/**
 * Model performance metrics
 */
export interface ModelPerformanceMetrics {
    requests: number;
    successes: number;
    failures: number;
    averageResponseTime?: number;
}
/**
 * Circuit breaker metrics
 */
export interface CircuitBreakerMetrics {
    stateTransitions: number;
    opens: number;
    closes: number;
    halfOpens: number;
    currentOpen: number;
    currentHalfOpen: number;
    currentClosed: number;
}
/**
 * Retry metrics
 */
export interface RetryMetrics {
    total: number;
    successful: number;
    failed: number;
    averageDelay: number;
    byModel: Map<string, {
        attempts: number;
        successes: number;
    }>;
}
/**
 * Complete metrics data
 */
export interface MetricsData {
    rateLimits: Map<string, RateLimitMetrics>;
    fallbacks: {
        total: number;
        successful: number;
        failed: number;
        averageDuration: number;
        byTargetModel: Map<string, FallbackTargetMetrics>;
    };
    retries: RetryMetrics;
    modelPerformance: Map<string, ModelPerformanceMetrics>;
    circuitBreaker: {
        total: CircuitBreakerMetrics;
        byModel: Map<string, CircuitBreakerMetrics>;
    };
    dynamicPrioritization: DynamicPrioritizationMetrics;
    patternLearning: PatternLearningMetrics;
    startedAt: number;
    generatedAt: number;
}
/**
 * Text message part
 */
export type TextPart = {
    type: "text";
    text: string;
};
/**
 * File message part
 */
export type FilePart = {
    type: "file";
    path: string;
    mediaType: string;
};
/**
 * Message part (text or file)
 */
export type MessagePart = TextPart | FilePart;
/**
 * SDK-compatible message part input
 */
export type SDKMessagePartInput = TextPartInput | FilePartInput;
/**
 * Toast variant type
 */
export type ToastVariant = "info" | "success" | "warning" | "error";
/**
 * Toast body content
 */
export interface ToastBody {
    title: string;
    message: string;
    variant: ToastVariant;
    duration?: number;
}
/**
 * Toast message structure
 */
export interface ToastMessage {
    body?: ToastBody;
    title?: string;
    message?: string;
    variant?: ToastVariant;
    duration?: number;
}
/**
 * OpenCode client interface
 */
export type OpenCodeClient = {
    session: {
        abort: (args: {
            path: {
                id: string;
            };
        }) => Promise<unknown>;
        messages: (args: {
            path: {
                id: string;
            };
        }) => Promise<{
            data?: Array<{
                info: {
                    id: string;
                    role: string;
                    agent?: string;
                };
                parts: unknown[];
            }>;
        }>;
        prompt: (args: {
            path: {
                id: string;
            };
            body: {
                parts: SDKMessagePartInput[];
                model: {
                    providerID: string;
                    modelID: string;
                };
                agent?: string;
            };
        }) => Promise<unknown>;
        promptAsync: (args: {
            path: {
                id: string;
            };
            body: {
                parts: SDKMessagePartInput[];
                model: {
                    providerID: string;
                    modelID: string;
                };
                agent?: string;
            };
        }) => Promise<unknown>;
    };
    tui?: {
        showToast: (toast: ToastMessage) => Promise<unknown>;
    };
};
/**
 * Plugin context
 */
export type PluginContext = {
    client: OpenCodeClient;
    directory: string;
};
/**
 * Default fallback models
 *
 * NOTE: This is intentionally empty to force users to explicitly configure
 * their fallback models. This prevents unintended model usage (e.g., gemini
 * when not wanted) and makes configuration errors obvious immediately.
 *
 * Users must create a config file in one of these locations:
 * - ~/.opencode/rate-limit-fallback.json
 * - ~/rate-limit-fallback.json
 * - $XDG_CONFIG_HOME/opencode/rate-limit-fallback.json
 * - $XDG_CONFIG_HOME/rate-limit-fallback.json
 *
 * Worktree and project files are read only when the personal file sets
 * `allowProjectConfig: true`.
 */
export declare const DEFAULT_FALLBACK_MODELS: FallbackModel[];
/**
 * Default retry policy
 */
export declare const DEFAULT_RETRY_POLICY: RetryPolicy;
/**
 * Default circuit breaker configuration
 */
export declare const DEFAULT_CIRCUIT_BREAKER_CONFIG: CircuitBreakerConfig;
/**
 * Valid fallback modes
 */
export declare const VALID_FALLBACK_MODES: FallbackMode[];
/**
 * Valid otherModels options (OpenCode v2)
 */
export declare const VALID_OTHER_MODELS: OtherModelsMode[];
/**
 * Valid fallbackScope options (OpenCode v2)
 */
export declare const VALID_FALLBACK_SCOPES: FallbackScope[];
/**
 * Valid headless on rate limit options
 */
export declare const VALID_HEADLESS_ON_RATE_LIMIT: HeadlessOnRateLimit[];
/**
 * Valid retry strategies
 */
export declare const VALID_RETRY_STRATEGIES: RetryStrategy[];
/**
 * Valid reset intervals
 */
export declare const VALID_RESET_INTERVALS: readonly ["hourly", "daily", "weekly"];
export type ResetInterval = typeof VALID_RESET_INTERVALS[number];
/**
 * Reset interval values in milliseconds
 */
export declare const RESET_INTERVAL_MS: Record<ResetInterval, number>;
/**
 * Deduplication window for fallback processing
 */
export declare const DEDUP_WINDOW_MS = 5000;
/**
 * State timeout for retry state
 */
export declare const STATE_TIMEOUT_MS = 30000;
/**
 * Cleanup interval for stale entries
 */
export declare const CLEANUP_INTERVAL_MS = 300000;
/**
 * TTL for session entries
 */
export declare const SESSION_ENTRY_TTL_MS = 3600000;
