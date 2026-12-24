/**
 * Error Pattern Registry for rate limit error detection
 */
import { DEFAULT_ERROR_PATTERNS_CONFIG, DEFAULT_PATTERN_LEARNING_CONFIG, } from '../config/defaults.js';
import { isValidErrorPattern, isValidLearnedPattern } from '../config/patternValidation.js';
import { PatternLearner } from './PatternLearner.js';
// #45: auth (401/403) and server (5xx) statuses mean this provider cannot serve
// the request at all, so the same fallback path applies as for rate limits.
// 429 itself is covered by the rate-limit patterns above.
const PROVIDER_ERROR_STATUS_CODES = new Set([401, 403, 500, 502, 503, 504]);
// Transport-level failures: the request never reached a healthy provider, so
// retrying the same model immediately would likely fail again.
const NETWORK_ERROR_CODES = /econnreset|econnrefused|econnaborted|etimedout|enotfound|eai_again|epipe|ehostunreach|enetunreach|esocket/i;
// Canonical reason phrases and transport failure wording. Bare status numbers
// are deliberately not matched: "500ms" or a byte count in an unrelated error
// must not trigger fallback.
const PROVIDER_ERROR_PHRASES = [
    'internal server error',
    'bad gateway',
    'service unavailable',
    'gateway timeout',
    'unauthorized',
    'forbidden',
    'fetch failed',
    'socket hang up',
    'network error',
    'connection reset',
    'connection refused',
    'timed out',
];
const MIN_LEARNED_PATTERN_CONFIDENCE = 0.7;
function normalizeProvider(provider) {
    const normalized = provider?.trim().toLowerCase();
    return normalized || undefined;
}
/**
 * Error Pattern Registry class
 * Manages and matches error patterns for rate limit detection
 */
export class ErrorPatternRegistry {
    patterns = [];
    ignorePatterns = [];
    learnedPatterns = [];
    customPatternNames = new Set();
    overriddenPatterns = new Map();
    patternLearner = null;
    learningConfig = null;
    patternLearningMetricsSink;
    // Logger is available for future use
    // @ts-ignore - Unused but kept for potential future use
    _logger;
    constructor(logger, ignorePatterns = [...(DEFAULT_ERROR_PATTERNS_CONFIG.ignorePatterns ?? [])]) {
        // Initialize logger
        this._logger = logger || {
            debug: () => { },
            info: () => { },
            warn: () => { },
            error: () => { },
        };
        this.registerDefaultPatterns();
        this.registerIgnorePatterns(ignorePatterns);
    }
    /**
     * Register default rate limit error patterns
     */
    registerDefaultPatterns() {
        // Common rate limit patterns (provider-agnostic)
        this.register({
            name: 'http-429',
            patterns: [/\b429\b/gi], // HTTP 429 status code with word boundaries
            priority: 100,
        });
        this.register({
            name: 'rate-limit-general',
            patterns: [
                'rate limit',
                'rate_limit',
                'ratelimit',
                'too many requests',
                'usage limit',
                'quota exceeded',
                'usage exceeded',
                'high concurrency',
                'reduce concurrency',
            ],
            priority: 90,
        });
        // Anthropic-specific patterns
        this.register({
            name: 'anthropic-rate-limit',
            provider: 'anthropic',
            patterns: [
                'rate limit exceeded',
                'too many requests',
                'quota exceeded',
                'rate_limit_error',
                'overloaded',
            ],
            priority: 80,
        });
        // Google/Gemini-specific patterns
        this.register({
            name: 'google-rate-limit',
            provider: 'google',
            patterns: [
                'quota exceeded',
                'resource exhausted',
                'rate limit exceeded',
                'user rate limit exceeded',
                'daily limit exceeded',
            ],
            priority: 80,
        });
        // OpenAI-specific patterns
        this.register({
            name: 'openai-rate-limit',
            provider: 'openai',
            patterns: [
                'rate limit exceeded',
                'you exceeded your current quota',
                'quota exceeded',
                'maximum requests per minute reached',
                'insufficient_quota',
            ],
            priority: 80,
        });
    }
    /**
     * Register a new error pattern
     */
    register(pattern) {
        if (!isValidErrorPattern(pattern)) {
            this._logger.warn('Ignoring invalid error pattern');
            return;
        }
        // Check for duplicate names
        const existingIndex = this.patterns.findIndex(p => p.name === pattern.name);
        if (existingIndex >= 0) {
            // Update existing pattern
            this.patterns[existingIndex] = pattern;
        }
        else {
            // Add new pattern, sorted by priority (higher priority first)
            this.patterns.push(pattern);
            this.patterns.sort((a, b) => b.priority - a.priority);
        }
    }
    /**
     * Register multiple error patterns
     */
    registerMany(patterns) {
        for (const pattern of patterns) {
            this.register(pattern);
        }
    }
    /**
     * Replace file-configured patterns so removals take effect during hot reload.
     */
    replaceCustomPatterns(patterns) {
        const validPatterns = Array.isArray(patterns)
            ? patterns.filter(isValidErrorPattern)
            : [];
        const nextPatterns = this.patterns.filter(pattern => !this.customPatternNames.has(pattern.name));
        for (const overridden of this.overriddenPatterns.values()) {
            nextPatterns.push(overridden);
        }
        const nextCustomPatternNames = new Set();
        const nextOverriddenPatterns = new Map();
        // Build the complete next state before replacing the live registry.
        for (const pattern of validPatterns) {
            const existingIndex = nextPatterns.findIndex(candidate => candidate.name === pattern.name);
            if (existingIndex >= 0 && !nextCustomPatternNames.has(pattern.name)) {
                nextOverriddenPatterns.set(pattern.name, nextPatterns[existingIndex]);
            }
            if (existingIndex >= 0) {
                nextPatterns[existingIndex] = pattern;
            }
            else {
                nextPatterns.push(pattern);
            }
            nextCustomPatternNames.add(pattern.name);
        }
        nextPatterns.sort((a, b) => b.priority - a.priority);
        this.patterns = nextPatterns;
        this.customPatternNames = nextCustomPatternNames;
        this.overriddenPatterns = nextOverriddenPatterns;
    }
    registerIgnorePatterns(patterns) {
        this.ignorePatterns = Array.isArray(patterns)
            ? patterns.filter((pattern) => (typeof pattern === 'string' && pattern.trim().length > 0) || pattern instanceof RegExp)
            : [];
    }
    getIgnorePatterns() {
        return [...this.ignorePatterns];
    }
    /**
     * Initialize pattern learning
     */
    initializePatternLearning(config, configFilePath) {
        this.configurePatternLearning(config, configFilePath);
    }
    /**
     * Apply pattern learning settings, creating a learner only when enabled.
     */
    configurePatternLearning(config, configFilePath) {
        this.learningConfig = { ...config };
        this.learnedPatterns = this.limitLearnedPatterns(this.learnedPatterns);
        if (!this.patternLearner && config.enabled) {
            this.patternLearner = new PatternLearner(config, this._logger, patterns => this.updateLearnedPatterns([...patterns]), this.patternLearningMetricsSink);
        }
        else if (this.patternLearner) {
            this.patternLearner.updateConfig(config);
        }
        if (this.patternLearner && configFilePath) {
            this.patternLearner.setConfigFilePath(configFilePath);
        }
    }
    /**
     * Check if pattern learning is enabled
     */
    isLearningEnabled() {
        return this.learningConfig?.enabled === true && this.patternLearner !== null;
    }
    /**
     * Get the pattern learner instance
     */
    getPatternLearner() {
        return this.patternLearner;
    }
    setPatternLearningMetricsSink(metricsSink) {
        this.patternLearningMetricsSink = metricsSink;
        this.patternLearner?.setMetricsSink(metricsSink);
    }
    async learnFromError(error, providerHint) {
        if (!this.isLearningEnabled() || !this.patternLearner) {
            return null;
        }
        const activePatterns = this.getAllPatterns().filter(pattern => {
            const confidence = pattern.confidence;
            return confidence === undefined || confidence > MIN_LEARNED_PATTERN_CONFIDENCE;
        });
        return this.patternLearner.processError(error, providerHint, activePatterns);
    }
    /**
     * Add a learned pattern
     */
    addLearnedPattern(pattern) {
        if (!isValidLearnedPattern(pattern)) {
            this._logger.warn('Ignoring invalid learned pattern');
            return;
        }
        // Check for duplicates by name
        const existingIndex = this.learnedPatterns.findIndex(p => p.name === pattern.name);
        if (existingIndex >= 0) {
            this.learnedPatterns[existingIndex] = pattern;
        }
        else {
            this.learnedPatterns.push(pattern);
        }
        this.learnedPatterns = this.limitLearnedPatterns(this.learnedPatterns);
    }
    /**
     * Get all learned patterns
     */
    getLearnedPatterns() {
        return [...this.learnedPatterns];
    }
    /**
     * Clear all learned patterns
     */
    clearLearnedPatterns() {
        this.learnedPatterns = [];
    }
    /**
     * Update learned patterns
     */
    updateLearnedPatterns(patterns) {
        this.learnedPatterns = this.limitLearnedPatterns(patterns);
    }
    limitLearnedPatterns(patterns) {
        const validPatterns = Array.isArray(patterns)
            ? patterns.filter(isValidLearnedPattern)
            : [];
        const configuredLimit = this.learningConfig?.maxLearnedPatterns ??
            DEFAULT_PATTERN_LEARNING_CONFIG.maxLearnedPatterns;
        const limit = Math.max(1, Math.floor(configuredLimit));
        return [...validPatterns]
            .sort((a, b) => {
            if (a.confidence !== b.confidence) {
                return b.confidence - a.confidence;
            }
            return b.sampleCount - a.sampleCount;
        })
            .slice(0, limit);
    }
    /**
     * Check if an error matches any registered rate limit pattern
     */
    isRateLimitError(error, providerHint) {
        return this.classifyError(error, providerHint) === 'rate-limit';
    }
    /**
     * Classify an error so ignored notices are not counted as model failures.
     */
    classifyError(error, providerHint) {
        return this.analyzeError(error, providerHint).classification;
    }
    /**
     * Get the matched pattern for an error, or null if no match
     * Checks default patterns first, then learned patterns
     */
    getMatchedPattern(error, providerHint) {
        return this.analyzeError(error, providerHint).pattern;
    }
    analyzeError(error, providerHint) {
        if (!error || typeof error !== 'object') {
            return { classification: 'other', pattern: null };
        }
        const err = error;
        // Extract error text to search
        const responseBody = String(err.data?.responseBody || '');
        const message = String(err.data?.message || err.message || '');
        const name = String(err.name || '');
        const statusCode = err.data?.statusCode?.toString() || '';
        // Combine all text sources for matching
        const allText = [responseBody, message, name, statusCode].join(' ').toLowerCase();
        const normalizedProvider = normalizeProvider(providerHint) || this.inferProvider(allText);
        const hasStrongRateLimitSignal = this.hasStrongRateLimitSignal(allText);
        if (!hasStrongRateLimitSignal && this.matchesIgnorePattern(allText)) {
            return { classification: 'ignored', pattern: null };
        }
        // Check each pattern in default patterns first
        for (const pattern of this.patterns) {
            if (pattern.provider) {
                const isCustomPattern = this.customPatternNames.has(pattern.name);
                if ((normalizedProvider && normalizeProvider(pattern.provider) !== normalizedProvider) ||
                    (!normalizedProvider && isCustomPattern)) {
                    continue;
                }
            }
            for (const patternStr of pattern.patterns) {
                if (this.matchesPattern(patternStr, allText)) {
                    return { classification: 'rate-limit', pattern };
                }
            }
        }
        // Check learned patterns
        for (const pattern of this.learnedPatterns) {
            if (pattern.confidence <= MIN_LEARNED_PATTERN_CONFIDENCE ||
                (pattern.provider && normalizeProvider(pattern.provider) !== normalizedProvider)) {
                continue;
            }
            for (const patternStr of pattern.patterns) {
                if (this.matchesPattern(patternStr, allText)) {
                    this.patternLearningMetricsSink?.recordLearnedPatternMatch();
                    return { classification: 'rate-limit', pattern };
                }
            }
        }
        // #45: auth failures, server errors, and transport failures are not rate
        // limits, but they mean this provider cannot serve the request now — the
        // same fallback path applies. Checked after the rate-limit patterns so a
        // 429 or explicit quota message keeps its more specific classification.
        if (this.isProviderErrorShape(err, allText)) {
            return { classification: 'provider-error', pattern: null };
        }
        return { classification: 'other', pattern: null };
    }
    isProviderErrorShape(err, allText) {
        const rawStatus = err.data?.statusCode ?? err.statusCode ?? err.status;
        const status = typeof rawStatus === 'number' ? rawStatus : Number(rawStatus);
        if (Number.isInteger(status) && PROVIDER_ERROR_STATUS_CODES.has(status)) {
            return true;
        }
        if (typeof err.code === 'string' && NETWORK_ERROR_CODES.test(err.code)) {
            return true;
        }
        if (NETWORK_ERROR_CODES.test(allText)) {
            return true;
        }
        return PROVIDER_ERROR_PHRASES.some((phrase) => allText.includes(phrase));
    }
    /**
     * Get all registered patterns (including learned patterns)
     */
    getAllPatterns() {
        return [...this.patterns, ...this.learnedPatterns];
    }
    /**
     * Get patterns for a specific provider
     */
    getPatternsForProvider(provider) {
        const normalizedProvider = normalizeProvider(provider);
        return this.patterns.filter(pattern => !pattern.provider || normalizeProvider(pattern.provider) === normalizedProvider);
    }
    /**
     * Get patterns by name
     */
    getPatternByName(name) {
        return this.patterns.find(p => p.name === name);
    }
    /**
     * Remove a pattern by name
     */
    removePattern(name) {
        const index = this.patterns.findIndex(p => p.name === name);
        if (index >= 0) {
            this.patterns.splice(index, 1);
            return true;
        }
        return false;
    }
    /**
     * Clear all patterns (including default ones)
     */
    clearAllPatterns() {
        this.patterns = [];
        this.customPatternNames.clear();
        this.overriddenPatterns.clear();
    }
    /**
     * Reset to default patterns only
     */
    resetToDefaults() {
        this.clearAllPatterns();
        this.registerDefaultPatterns();
    }
    /**
     * Get statistics about registered patterns
     */
    getStats() {
        const byProvider = {};
        const byPriority = {};
        for (const pattern of [...this.patterns, ...this.learnedPatterns]) {
            // Count by provider
            const provider = normalizeProvider(pattern.provider) || 'generic';
            byProvider[provider] = (byProvider[provider] || 0) + 1;
            // Count by priority range
            const priorityRange = this.getPriorityRange(pattern.priority);
            byPriority[priorityRange] = (byPriority[priorityRange] || 0) + 1;
        }
        return {
            total: this.patterns.length + this.learnedPatterns.length,
            default: this.patterns.length,
            learned: this.learnedPatterns.length,
            byProvider,
            byPriority,
        };
    }
    /**
     * Get a readable priority range string
     */
    getPriorityRange(priority) {
        if (priority >= 90)
            return 'high (90-100)';
        if (priority >= 70)
            return 'medium (70-89)';
        if (priority >= 50)
            return 'low (50-69)';
        return 'very low (<50)';
    }
    matchesIgnorePattern(text) {
        for (const pattern of this.ignorePatterns) {
            if (this.matchesPattern(pattern, text)) {
                return true;
            }
        }
        return false;
    }
    hasStrongRateLimitSignal(text) {
        return this.matchesPattern(/\b429\b/i, text) || this.matchesPattern('rate_limit_error', text);
    }
    inferProvider(text) {
        const providers = new Set([...this.patterns, ...this.learnedPatterns]
            .map(pattern => normalizeProvider(pattern.provider))
            .filter((provider) => Boolean(provider)));
        return [...providers].find(provider => {
            const escapedProvider = provider.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return new RegExp(`(^|[^a-z0-9_-])${escapedProvider}([^a-z0-9_-]|$)`, 'i').test(text);
        });
    }
    matchesPattern(pattern, text) {
        if (typeof pattern === 'string') {
            return text.includes(pattern.toLowerCase());
        }
        pattern.lastIndex = 0;
        return pattern.test(text);
    }
}
