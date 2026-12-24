/**
 * Error Pattern Registry for rate limit error detection
 */
import type { ErrorPattern, LearnedPattern, PatternLearningConfig, PatternLearningMetricsSink } from '../types/index.js';
import type { Logger } from '../../logger.js';
import { PatternLearner } from './PatternLearner.js';
export type ErrorClassification = 'rate-limit' | 'provider-error' | 'ignored' | 'other';
/**
 * Error Pattern Registry class
 * Manages and matches error patterns for rate limit detection
 */
export declare class ErrorPatternRegistry {
    private patterns;
    private ignorePatterns;
    private learnedPatterns;
    private customPatternNames;
    private overriddenPatterns;
    private patternLearner;
    private learningConfig;
    private patternLearningMetricsSink?;
    private _logger;
    constructor(logger?: Logger, ignorePatterns?: readonly (string | RegExp)[] | null);
    /**
     * Register default rate limit error patterns
     */
    registerDefaultPatterns(): void;
    /**
     * Register a new error pattern
     */
    register(pattern: ErrorPattern): void;
    /**
     * Register multiple error patterns
     */
    registerMany(patterns: ErrorPattern[]): void;
    /**
     * Replace file-configured patterns so removals take effect during hot reload.
     */
    replaceCustomPatterns(patterns: readonly ErrorPattern[]): void;
    registerIgnorePatterns(patterns: readonly (string | RegExp)[] | null | undefined): void;
    getIgnorePatterns(): (string | RegExp)[];
    /**
     * Initialize pattern learning
     */
    initializePatternLearning(config: PatternLearningConfig, configFilePath: string): void;
    /**
     * Apply pattern learning settings, creating a learner only when enabled.
     */
    configurePatternLearning(config: PatternLearningConfig, configFilePath?: string): void;
    /**
     * Check if pattern learning is enabled
     */
    isLearningEnabled(): boolean;
    /**
     * Get the pattern learner instance
     */
    getPatternLearner(): PatternLearner | null;
    setPatternLearningMetricsSink(metricsSink?: PatternLearningMetricsSink): void;
    learnFromError(error: unknown, providerHint?: string): Promise<LearnedPattern | null>;
    /**
     * Add a learned pattern
     */
    addLearnedPattern(pattern: LearnedPattern): void;
    /**
     * Get all learned patterns
     */
    getLearnedPatterns(): LearnedPattern[];
    /**
     * Clear all learned patterns
     */
    clearLearnedPatterns(): void;
    /**
     * Update learned patterns
     */
    updateLearnedPatterns(patterns: LearnedPattern[]): void;
    private limitLearnedPatterns;
    /**
     * Check if an error matches any registered rate limit pattern
     */
    isRateLimitError(error: unknown, providerHint?: string): boolean;
    /**
     * Classify an error so ignored notices are not counted as model failures.
     */
    classifyError(error: unknown, providerHint?: string): ErrorClassification;
    /**
     * Get the matched pattern for an error, or null if no match
     * Checks default patterns first, then learned patterns
     */
    getMatchedPattern(error: unknown, providerHint?: string): ErrorPattern | null;
    private analyzeError;
    private isProviderErrorShape;
    /**
     * Get all registered patterns (including learned patterns)
     */
    getAllPatterns(): ErrorPattern[];
    /**
     * Get patterns for a specific provider
     */
    getPatternsForProvider(provider: string): ErrorPattern[];
    /**
     * Get patterns by name
     */
    getPatternByName(name: string): ErrorPattern | undefined;
    /**
     * Remove a pattern by name
     */
    removePattern(name: string): boolean;
    /**
     * Clear all patterns (including default ones)
     */
    clearAllPatterns(): void;
    /**
     * Reset to default patterns only
     */
    resetToDefaults(): void;
    /**
     * Get statistics about registered patterns
     */
    getStats(): {
        total: number;
        default: number;
        learned: number;
        byProvider: Record<string, number>;
        byPriority: Record<string, number>;
    };
    /**
     * Get a readable priority range string
     */
    private getPriorityRange;
    private matchesIgnorePattern;
    private hasStrongRateLimitSignal;
    private inferProvider;
    private matchesPattern;
}
