/**
 * Confidence Scorer for calculating confidence scores for learned patterns
 */
import type { ErrorPattern, LearnedPattern, PatternLearningConfig } from '../types/index.js';
/**
 * Confidence Scorer class
 * Calculates confidence scores for learned patterns
 */
export declare class ConfidenceScorer {
    private config;
    /**
     * Constructor
     */
    constructor(config: PatternLearningConfig);
    /**
     * Update configuration
     */
    updateConfig(config: PatternLearningConfig): void;
    /**
     * Calculate frequency score (50% weight)
     */
    private calculateFrequencyScore;
    /**
     * Calculate similarity score (30% weight)
     */
    private calculateSimilarityScore;
    /**
     * Calculate recency score (20% weight)
     */
    private calculateRecencyScore;
    /**
     * Calculate overall confidence score
     */
    calculateConfidence(pattern: ErrorPattern, frequency: number, firstSeen: number, existingPatterns?: ErrorPattern[]): number;
    /**
     * Check if a pattern should be auto-approved
     */
    shouldAutoApprove(confidence: number): boolean;
    /**
     * Get confidence level category
     */
    getConfidenceLevel(confidence: number): 'high' | 'medium' | 'low';
    /**
     * Calculate pattern statistics
     */
    calculatePatternStats(patterns: LearnedPattern[]): {
        totalPatterns: number;
        avgConfidence: number;
        confidenceDistribution: {
            high: number;
            medium: number;
            low: number;
        };
    };
}
