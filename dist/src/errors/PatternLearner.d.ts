/**
 * Pattern Learner for orchestrating error pattern learning
 */
import type { ErrorPattern, LearnedPattern, PatternLearningConfig, PatternLearningMetricsSink, PatternLearningStats } from '../types/index.js';
import type { Logger } from '../../logger.js';
type PatternsUpdatedCallback = (patterns: readonly LearnedPattern[]) => void;
/**
 * Pattern Learner class
 * Orchestrates the learning process
 */
export declare class PatternLearner {
    private extractor;
    private scorer;
    private storage;
    private config;
    private logger;
    private metricsSink?;
    private onPatternsUpdated?;
    private patternTracking;
    private pendingPatternKeys;
    private saveQueue;
    private stats;
    /**
     * Constructor
     */
    constructor(config: PatternLearningConfig, logger?: Logger, onPatternsUpdated?: PatternsUpdatedCallback, metricsSink?: PatternLearningMetricsSink);
    /**
     * Update configuration
     */
    updateConfig(config: PatternLearningConfig): void;
    /**
     * Set the config file path for storage
     */
    setConfigFilePath(path: string): void;
    setMetricsSink(metricsSink?: PatternLearningMetricsSink): void;
    /**
     * Process an error and learn from it
     */
    processError(error: unknown, providerHint?: string, existingPatterns?: ErrorPattern[]): Promise<LearnedPattern | null>;
    /**
     * Load learned patterns from storage
     */
    loadLearnedPatterns(): Promise<LearnedPattern[]>;
    /**
     * Save learned patterns
     */
    saveLearnedPatterns(patterns: LearnedPattern[]): Promise<LearnedPattern[]>;
    private persistPatterns;
    /**
     * Get statistics
     */
    getStats(): PatternLearningStats;
    /**
     * Reset statistics
     */
    resetStats(): void;
    /**
     * Clear all pattern tracking
     */
    clearTracking(): void;
    /**
     * Create a pattern key for tracking
     */
    private createPatternKey;
    /**
     * Get or create pattern tracking
     */
    private getOrCreateTracking;
    /**
     * Save a single learned pattern
     */
    private saveLearnedPattern;
    private enqueueSave;
    private pruneExpiredTracking;
    private ensureTrackingCapacity;
}
export {};
