/**
 * Confidence Scorer for calculating confidence scores for learned patterns
 */
import { calculateJaccardSimilarity } from '../utils/similarity.js';
/**
 * Confidence Scorer class
 * Calculates confidence scores for learned patterns
 */
export class ConfidenceScorer {
    config;
    /**
     * Constructor
     */
    constructor(config) {
        this.config = config;
    }
    /**
     * Update configuration
     */
    updateConfig(config) {
        this.config = config;
    }
    /**
     * Calculate frequency score (50% weight)
     */
    calculateFrequencyScore(frequency) {
        return Math.min(1, frequency / this.config.minErrorFrequency);
    }
    /**
     * Calculate similarity score (30% weight)
     */
    calculateSimilarityScore(pattern, existingPatterns) {
        if (existingPatterns.length === 0) {
            return 1; // No existing patterns, so new pattern is novel
        }
        // Find the maximum similarity to any existing pattern
        let maxSimilarity = 0;
        for (const existing of existingPatterns) {
            // Compare patterns
            const patternStr = pattern.patterns.map(p => String(p)).join(' ');
            const existingStr = existing.patterns.map(p => String(p)).join(' ');
            const similarity = calculateJaccardSimilarity(patternStr, existingStr);
            if (similarity > maxSimilarity) {
                maxSimilarity = similarity;
            }
        }
        // Return 1 - maxSimilarity (lower similarity to existing patterns = higher score)
        return 1 - maxSimilarity;
    }
    /**
     * Calculate recency score (20% weight)
     */
    calculateRecencyScore(firstSeen) {
        const timeSinceFirst = Date.now() - firstSeen;
        return 1 - Math.min(1, timeSinceFirst / this.config.learningWindowMs);
    }
    /**
     * Calculate overall confidence score
     */
    calculateConfidence(pattern, frequency, firstSeen, existingPatterns = []) {
        const frequencyScore = this.calculateFrequencyScore(frequency);
        const similarityScore = this.calculateSimilarityScore(pattern, existingPatterns);
        const recencyScore = this.calculateRecencyScore(firstSeen);
        // Weighted combination
        const confidence = frequencyScore * 0.5 +
            similarityScore * 0.3 +
            recencyScore * 0.2;
        return Math.round(confidence * 100) / 100; // Round to 2 decimal places
    }
    /**
     * Check if a pattern should be auto-approved
     */
    shouldAutoApprove(confidence) {
        return confidence >= this.config.autoApproveThreshold;
    }
    /**
     * Get confidence level category
     */
    getConfidenceLevel(confidence) {
        if (confidence >= 0.8)
            return 'high';
        if (confidence >= 0.5)
            return 'medium';
        return 'low';
    }
    /**
     * Calculate pattern statistics
     */
    calculatePatternStats(patterns) {
        if (patterns.length === 0) {
            return {
                totalPatterns: 0,
                avgConfidence: 0,
                confidenceDistribution: { high: 0, medium: 0, low: 0 },
            };
        }
        let totalConfidence = 0;
        const distribution = { high: 0, medium: 0, low: 0 };
        for (const pattern of patterns) {
            totalConfidence += pattern.confidence;
            const level = this.getConfidenceLevel(pattern.confidence);
            distribution[level]++;
        }
        return {
            totalPatterns: patterns.length,
            avgConfidence: Math.round((totalConfidence / patterns.length) * 100) / 100,
            confidenceDistribution: distribution,
        };
    }
}
