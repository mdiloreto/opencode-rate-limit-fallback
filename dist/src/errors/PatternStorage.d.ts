/**
 * Pattern Storage for persisting learned patterns
 */
import type { LearnedPattern, PatternLearningConfig, ErrorPattern } from '../types/index.js';
/**
 * Pattern Storage class
 * Manages persistence of learned patterns
 */
export declare class PatternStorage {
    private config;
    private configFilePath;
    /**
     * Constructor
     */
    constructor(config: PatternLearningConfig);
    /**
     * Update configuration
     */
    updateConfig(config: PatternLearningConfig): void;
    /**
     * Set the config file path
     */
    setConfigFilePath(path: string): void;
    hasConfigFilePath(): boolean;
    /**
     * Merge similar patterns (Jaccard similarity > 0.8)
     */
    mergeSimilarPatterns(patterns: LearnedPattern[]): LearnedPattern[];
    /**
     * Clean up old patterns when exceeding limit
     */
    cleanupPatterns(patterns: LearnedPattern[]): LearnedPattern[];
    /**
     * Save learned patterns to config file
     */
    saveLearnedPatterns(patterns: LearnedPattern[]): Promise<boolean>;
    /**
     * Add patterns with a lock-protected read-modify-write transaction.
     */
    appendLearnedPatterns(patterns: LearnedPattern[]): Promise<LearnedPattern[] | null>;
    /**
     * Validate and load learned patterns from config
     */
    loadLearnedPatterns(): Promise<LearnedPattern[]>;
    /**
     * Create a learned pattern from an error pattern
     */
    createLearnedPattern(basePattern: ErrorPattern, confidence: number, sampleCount: number): LearnedPattern;
    private resolveConfigFilePath;
    private readConfigData;
    private extractLearnedPatterns;
    private writeConfigData;
    private withConfigLock;
    private acquireConfigLock;
}
