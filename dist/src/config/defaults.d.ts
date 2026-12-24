/**
 * Default configuration constants
 */
/**
 * Default health persistence path
 */
export declare const DEFAULT_HEALTH_PERSISTENCE_PATH: string;
/**
 * Default health tracker configuration
 */
export declare const DEFAULT_HEALTH_TRACKER_CONFIG: {
    readonly enabled: true;
    readonly path: string;
    readonly responseTimeThreshold: 2000;
    readonly responseTimePenaltyDivisor: 200;
    readonly failurePenaltyMultiplier: 15;
    readonly minRequestsForReliableScore: 3;
};
/**
 * Default retry policy configuration
 */
export declare const DEFAULT_RETRY_POLICY_CONFIG: {
    readonly maxRetries: 3;
    readonly strategy: "immediate";
    readonly baseDelayMs: 1000;
    readonly maxDelayMs: 30000;
    readonly jitterEnabled: false;
    readonly jitterFactor: 0.1;
};
/**
 * Default polynomial retry parameters
 */
export declare const DEFAULT_POLYNOMIAL_BASE = 1.5;
export declare const DEFAULT_POLYNOMIAL_EXPONENT = 2;
/**
 * Default circuit breaker configuration
 */
export declare const DEFAULT_CIRCUIT_BREAKER_CONFIG: {
    readonly enabled: false;
    readonly failureThreshold: 5;
    readonly recoveryTimeoutMs: 60000;
    readonly halfOpenMaxCalls: 1;
    readonly successThreshold: 2;
};
/**
 * Default cooldown period (ms)
 */
export declare const DEFAULT_COOLDOWN_MS: number;
/**
 * Default fallback mode
 */
export declare const DEFAULT_FALLBACK_MODE: "cycle";
/**
 * Default log configuration
 */
export declare const DEFAULT_LOG_CONFIG: {
    readonly level: "warn";
    readonly format: "simple";
    readonly enableTimestamp: true;
};
/**
 * Default metrics configuration
 */
export declare const DEFAULT_METRICS_CONFIG: {
    readonly enabled: false;
    readonly output: {
        readonly console: true;
        readonly format: "pretty";
    };
    readonly resetInterval: "daily";
};
/**
 * Default config reload configuration
 */
export declare const DEFAULT_CONFIG_RELOAD_CONFIG: {
    readonly enabled: false;
    readonly watchFile: true;
    readonly debounceMs: 1000;
    readonly notifyOnReload: true;
};
/**
 * Default dynamic prioritization configuration
 */
export declare const DEFAULT_DYNAMIC_PRIORITIZATION_CONFIG: {
    readonly enabled: false;
    readonly updateInterval: 10;
    readonly successRateWeight: 0.6;
    readonly responseTimeWeight: 0.3;
    readonly recentUsageWeight: 0.1;
    readonly minSamples: 3;
    readonly maxHistorySize: 100;
};
/**
 * Default pattern learning configuration
 */
export declare const DEFAULT_PATTERN_LEARNING_CONFIG: {
    readonly enabled: false;
    readonly autoApproveThreshold: 0.8;
    readonly maxLearnedPatterns: 20;
    readonly minErrorFrequency: 3;
    readonly learningWindowMs: 86400000;
};
/**
 * Default error pattern configuration
 */
export declare const DEFAULT_ERROR_PATTERNS_CONFIG: {
    readonly custom: undefined;
    readonly ignorePatterns: readonly ["not your plan limits", "draw from your extra usage"];
    readonly enableLearning: false;
    readonly autoApproveThreshold: 0.8;
    readonly maxLearnedPatterns: 20;
    readonly minErrorFrequency: 3;
    readonly learningWindowMs: 86400000;
};
