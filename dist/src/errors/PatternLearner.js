/**
 * Pattern Learner for orchestrating error pattern learning
 */
import { PatternExtractor } from './PatternExtractor.js';
import { ConfidenceScorer } from './ConfidenceScorer.js';
import { PatternStorage } from './PatternStorage.js';
/**
 * Pattern Learner class
 * Orchestrates the learning process
 */
export class PatternLearner {
    extractor;
    scorer;
    storage;
    config;
    logger;
    metricsSink;
    onPatternsUpdated;
    // Track patterns being learned
    patternTracking;
    pendingPatternKeys;
    saveQueue = Promise.resolve();
    // Statistics
    stats = {
        totalErrorsProcessed: 0,
        patternsLearned: 0,
        patternsRejected: 0,
        persistenceFailures: 0,
    };
    /**
     * Constructor
     */
    constructor(config, logger, onPatternsUpdated, metricsSink) {
        this.config = config;
        this.extractor = new PatternExtractor();
        this.scorer = new ConfidenceScorer(config);
        this.storage = new PatternStorage(config);
        this.patternTracking = new Map();
        this.pendingPatternKeys = new Set();
        this.onPatternsUpdated = onPatternsUpdated;
        this.metricsSink = metricsSink;
        this.logger = logger || {
            debug: () => { },
            info: () => { },
            warn: () => { },
            error: () => { },
        };
    }
    /**
     * Update configuration
     */
    updateConfig(config) {
        this.config = config;
        this.scorer.updateConfig(config);
        this.storage.updateConfig(config);
    }
    /**
     * Set the config file path for storage
     */
    setConfigFilePath(path) {
        this.storage.setConfigFilePath(path);
    }
    setMetricsSink(metricsSink) {
        this.metricsSink = metricsSink;
    }
    /**
     * Process an error and learn from it
     */
    async processError(error, providerHint, existingPatterns = []) {
        if (!this.config.enabled) {
            this.logger.debug('Pattern learning is disabled, skipping');
            return null;
        }
        this.stats.totalErrorsProcessed++;
        this.metricsSink?.recordPatternErrorProcessed();
        // Extract pattern from error
        const candidate = this.extractor.extractPattern(error, providerHint);
        if (!candidate) {
            return null;
        }
        // Server errors alone are not evidence of rate limiting. Require an
        // explicit rate-limit signal or HTTP 429 before tracking a candidate.
        if (candidate.statusCode !== '429' &&
            candidate.phrases.length === 0 && candidate.errorCodes.length === 0) {
            return null;
        }
        // Check if provider is present (required for meaningful patterns)
        if (!candidate.provider) {
            this.logger.debug('No provider found in error, skipping pattern learning');
            return null;
        }
        // Create a pattern key for tracking
        const patternKey = this.createPatternKey(candidate);
        if (this.pendingPatternKeys.has(patternKey)) {
            return null;
        }
        // Update pattern tracking
        const now = Date.now();
        this.pruneExpiredTracking(now);
        const tracking = this.getOrCreateTracking(candidate, patternKey, now);
        if (!tracking) {
            this.stats.patternsRejected++;
            this.metricsSink?.recordPatternRejected();
            this.logger.debug('Pattern tracking capacity reached, dropping candidate');
            return null;
        }
        tracking.frequency++;
        // Check if we should learn this pattern
        if (tracking.frequency < this.config.minErrorFrequency) {
            return null; // Not enough samples yet
        }
        // Calculate confidence
        const confidence = this.scorer.calculateConfidence(tracking.pattern, tracking.frequency, tracking.firstSeen, existingPatterns.filter(pattern => !pattern.provider || pattern.provider.trim().toLowerCase() === candidate.provider));
        // Check if we should learn and save this pattern
        if (!this.scorer.shouldAutoApprove(confidence)) {
            this.stats.patternsRejected++;
            this.metricsSink?.recordPatternRejected();
            this.patternTracking.delete(patternKey);
            this.logger.debug(`Pattern confidence ${confidence} below threshold ${this.config.autoApproveThreshold}`);
            return null;
        }
        // Create learned pattern
        const learnedPattern = this.storage.createLearnedPattern(tracking.pattern, confidence, tracking.frequency);
        this.pendingPatternKeys.add(patternKey);
        try {
            await this.saveLearnedPattern(learnedPattern);
        }
        catch (error) {
            this.stats.persistenceFailures++;
            this.metricsSink?.recordPatternPersistenceFailure();
            this.logger.warn('Failed to persist learned pattern', {
                error: error instanceof Error ? error.message : String(error),
            });
            throw error;
        }
        finally {
            this.pendingPatternKeys.delete(patternKey);
        }
        // Clear tracking for this pattern
        this.patternTracking.delete(patternKey);
        this.stats.patternsLearned++;
        this.metricsSink?.recordPatternLearned(confidence);
        this.logger.info(`Learned new pattern: ${learnedPattern.name} with confidence ${confidence}`);
        return learnedPattern;
    }
    /**
     * Load learned patterns from storage
     */
    async loadLearnedPatterns() {
        const patterns = await this.storage.loadLearnedPatterns();
        this.logger.debug(`Loaded ${patterns.length} learned patterns`);
        return patterns;
    }
    /**
     * Save learned patterns
     */
    async saveLearnedPatterns(patterns) {
        return this.enqueueSave(() => this.persistPatterns(patterns));
    }
    async persistPatterns(patterns) {
        const merged = this.storage.mergeSimilarPatterns(patterns);
        const cleaned = this.storage.cleanupPatterns(merged);
        const persisted = await this.storage.saveLearnedPatterns(cleaned);
        if (this.storage.hasConfigFilePath() && !persisted) {
            throw new Error('Failed to write learned patterns to the configuration file');
        }
        this.onPatternsUpdated?.(cleaned);
        this.logger.debug(`Saved ${cleaned.length} learned patterns`);
        return cleaned;
    }
    /**
     * Get statistics
     */
    getStats() {
        return { ...this.stats };
    }
    /**
     * Reset statistics
     */
    resetStats() {
        this.stats = {
            totalErrorsProcessed: 0,
            patternsLearned: 0,
            patternsRejected: 0,
            persistenceFailures: 0,
        };
    }
    /**
     * Clear all pattern tracking
     */
    clearTracking() {
        this.patternTracking.clear();
    }
    /**
     * Create a pattern key for tracking
     */
    createPatternKey(candidate) {
        const parts = [
            candidate.provider || 'unknown',
            candidate.statusCode || 'no-status',
            ...[...candidate.errorCodes].sort(),
            ...[...candidate.phrases].sort(),
        ].join('|');
        return parts;
    }
    /**
     * Get or create pattern tracking
     */
    getOrCreateTracking(candidate, patternKey, now) {
        const existingTracking = this.patternTracking.get(patternKey);
        if (existingTracking) {
            // Refresh insertion order so the map also acts as an LRU queue.
            this.patternTracking.delete(patternKey);
            this.patternTracking.set(patternKey, existingTracking);
            return existingTracking;
        }
        if (!this.ensureTrackingCapacity()) {
            return null;
        }
        // Create pattern from candidate
        const allPatterns = [...new Set([
                ...candidate.errorCodes,
                ...candidate.phrases,
                // A 429 is independently meaningful. Other server statuses are only
                // context and would make the learned OR-pattern dangerously broad.
                ...(candidate.statusCode === '429' ? [candidate.statusCode] : []),
            ])];
        const signature = candidate.errorCodes[0] ?? candidate.phrases[0] ?? candidate.statusCode ?? 'rate-limit';
        const providerSlug = (candidate.provider || 'unknown').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 40);
        const signatureSlug = signature.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 50);
        const pattern = {
            name: `learned-${providerSlug}-${signatureSlug}-${now}`,
            provider: candidate.provider || undefined,
            patterns: allPatterns,
            priority: 70, // Medium priority for learned patterns
        };
        const tracking = {
            pattern,
            frequency: 0,
            firstSeen: now,
        };
        this.patternTracking.set(patternKey, tracking);
        return tracking;
    }
    /**
     * Save a single learned pattern
     */
    async saveLearnedPattern(pattern) {
        await this.enqueueSave(async () => {
            const savedPatterns = await this.storage.appendLearnedPatterns([pattern]);
            if (!savedPatterns) {
                throw new Error('Failed to write learned patterns to the configuration file');
            }
            this.onPatternsUpdated?.(savedPatterns);
            this.logger.debug(`Saved ${savedPatterns.length} learned patterns`);
        });
    }
    enqueueSave(operation) {
        const result = this.saveQueue.then(operation);
        this.saveQueue = result.then(() => undefined, () => undefined);
        return result;
    }
    pruneExpiredTracking(now) {
        for (const [key, tracking] of this.patternTracking.entries()) {
            if (now - tracking.firstSeen > this.config.learningWindowMs &&
                !this.pendingPatternKeys.has(key)) {
                this.patternTracking.delete(key);
            }
        }
    }
    ensureTrackingCapacity() {
        const limit = Math.min(1000, Math.max(100, this.config.maxLearnedPatterns * 20));
        while (this.patternTracking.size >= limit) {
            const oldestEvictableKey = [...this.patternTracking.keys()]
                .find(key => !this.pendingPatternKeys.has(key));
            if (!oldestEvictableKey) {
                return false;
            }
            this.patternTracking.delete(oldestEvictableKey);
        }
        return true;
    }
}
