/**
 * Pattern Extractor for extracting patterns from error messages
 */
/**
 * Pre-defined provider IDs for matching
 */
const KNOWN_PROVIDERS = [
    'anthropic',
    'google',
    'openai',
    'cohere',
    'mistral',
    'together',
    'deepseek',
    'gemini',
];
/**
 * Pre-defined HTTP status code regex patterns
 */
const STATUS_CODE_PATTERNS = [
    /\b(429|503|502|500)\b/g, // Common rate limit and server error codes
];
/**
 * Pre-defined rate limit phrase patterns
 */
const RATE_LIMIT_PHRASE_PATTERNS = [
    /\b(?:rate[ _-]?limit(?:ed)?|quota[ _-](?:exceeded|exhausted)|too[ _-]?many[ _-]?requests|throttl(?:e|ed|ing)|resource[ _-]?exhausted|(?:daily|request)[ _-]limit[ _-](?:exceeded|reached|exhausted))\b/gi,
];
/**
 * Pre-defined API error code patterns
 */
const ERROR_CODE_PATTERNS = [
    /\b(?:[a-z0-9]+[_-])*(?:rate[_-]?limit|quota|throttl(?:e|ed|ing)?|resource[_-]exhausted|too[_-]many[_-]requests)(?:[_-][a-z0-9]+)*\b/gi,
];
/**
 * Minimum length for pattern strings
 */
const MIN_PATTERN_LENGTH = 3;
const QUOTA_DEPLETION_TOKENS = new Set([
    'depleted',
    'exceeded',
    'exhausted',
    'insufficient',
    'over',
    'reached',
    'spent',
]);
function containsIdentifier(text, identifier) {
    const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9_-])${escaped}([^a-z0-9_-]|$)`, 'i').test(text);
}
function hasQuotaDepletionSemantics(code) {
    const tokens = code.split(/[_-]+/);
    return !tokens.includes('quota') ||
        tokens.some(token => QUOTA_DEPLETION_TOKENS.has(token));
}
/**
 * Pattern Extractor class
 * Extracts pattern candidates from error messages
 */
export class PatternExtractor {
    /**
     * Check if an object is a valid error object
     */
    isValidErrorObject(error) {
        if (!error || typeof error !== 'object') {
            return false;
        }
        return true;
    }
    /**
     * Extract error text from various error fields
     */
    extractErrorText(error) {
        if (!this.isValidErrorObject(error)) {
            return [];
        }
        const err = error;
        const textSources = [];
        // Extract from response body
        if (err.data && typeof err.data === 'object') {
            const data = err.data;
            if (typeof data.responseBody === 'string') {
                textSources.push(data.responseBody);
            }
            if (typeof data.message === 'string') {
                textSources.push(data.message);
            }
            if (typeof data.statusCode === 'number') {
                textSources.push(String(data.statusCode));
            }
        }
        // Extract from error properties
        if (typeof err.message === 'string') {
            textSources.push(err.message);
        }
        if (typeof err.name === 'string') {
            textSources.push(err.name);
        }
        return textSources;
    }
    /**
     * Extract provider ID from error text
     */
    extractProvider(textSources, providerHint) {
        const normalizedHint = providerHint?.trim().toLowerCase();
        if (normalizedHint) {
            return normalizedHint;
        }
        for (const text of textSources) {
            const lowerText = text.toLowerCase();
            for (const provider of KNOWN_PROVIDERS) {
                if (containsIdentifier(lowerText, provider)) {
                    return provider;
                }
            }
        }
        return null;
    }
    /**
     * Extract HTTP status codes from error text
     */
    extractStatusCodes(textSources) {
        const statusCodes = new Set();
        for (const text of textSources) {
            for (const pattern of STATUS_CODE_PATTERNS) {
                pattern.lastIndex = 0; // Reset regex state
                const matches = text.matchAll(pattern);
                for (const match of matches) {
                    if (match[1]) {
                        statusCodes.add(match[1]);
                    }
                }
            }
        }
        return Array.from(statusCodes);
    }
    /**
     * Extract rate limit phrases from error text
     */
    extractPhrases(textSources) {
        const phrases = new Set();
        const lowerTextSources = textSources.map(t => t.toLowerCase());
        // Common rate limit phrases to look for
        const commonPhrases = [
            'rate limit',
            'rate_limit',
            'ratelimit',
            'too many requests',
            'quota exceeded',
            'rate limit exceeded',
            'insufficient quota',
            'rate limited',
            'rate-limited',
            'throttled',
            'resource exhausted',
            'daily limit exceeded',
            'daily limit reached',
            'request limit exceeded',
            'request limit reached',
        ];
        for (const text of lowerTextSources) {
            // Extract common phrases
            for (const phrase of commonPhrases) {
                if (text.includes(phrase)) {
                    phrases.add(phrase);
                }
            }
            // Extract phrases using pre-defined patterns (for variations)
            for (const pattern of RATE_LIMIT_PHRASE_PATTERNS) {
                pattern.lastIndex = 0;
                const matches = text.matchAll(pattern);
                for (const match of matches) {
                    const phrase = match[0].toLowerCase().replace(/\s+/g, ' ').trim();
                    if (phrase.length >= MIN_PATTERN_LENGTH) {
                        phrases.add(phrase);
                    }
                }
            }
        }
        return Array.from(phrases);
    }
    /**
     * Extract API error codes from error text
     */
    extractErrorCodes(textSources) {
        const errorCodes = new Set();
        for (const text of textSources) {
            for (const pattern of ERROR_CODE_PATTERNS) {
                pattern.lastIndex = 0;
                const matches = text.matchAll(pattern);
                for (const match of matches) {
                    const code = match[0].toLowerCase();
                    // Structured error codes have separators. Plain words such as
                    // "quota" are too broad to become future detection patterns.
                    if ((code.includes('_') || code.includes('-')) &&
                        hasQuotaDepletionSemantics(code)) {
                        errorCodes.add(code);
                    }
                }
            }
        }
        return Array.from(errorCodes);
    }
    /**
     * Extract pattern candidates from an error
     */
    extractPattern(error, providerHint) {
        if (!this.isValidErrorObject(error)) {
            return null;
        }
        const textSources = this.extractErrorText(error);
        if (textSources.length === 0) {
            return null;
        }
        const provider = this.extractProvider(textSources, providerHint);
        const statusCodes = this.extractStatusCodes(textSources);
        const phrases = this.extractPhrases(textSources);
        const errorCodes = this.extractErrorCodes(textSources);
        const rawText = textSources.join(' ').toLowerCase();
        // If no patterns were extracted, return null
        if (phrases.length === 0 && errorCodes.length === 0 && statusCodes.length === 0) {
            return null;
        }
        return {
            provider,
            statusCode: statusCodes[0] || null,
            phrases,
            errorCodes,
            rawText,
        };
    }
}
