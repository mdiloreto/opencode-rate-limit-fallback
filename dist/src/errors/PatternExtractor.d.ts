/**
 * Pattern Extractor for extracting patterns from error messages
 */
import type { PatternCandidate } from '../types/index.js';
/**
 * Pattern Extractor class
 * Extracts pattern candidates from error messages
 */
export declare class PatternExtractor {
    /**
     * Check if an object is a valid error object
     */
    isValidErrorObject(error: unknown): boolean;
    /**
     * Extract error text from various error fields
     */
    private extractErrorText;
    /**
     * Extract provider ID from error text
     */
    private extractProvider;
    /**
     * Extract HTTP status codes from error text
     */
    private extractStatusCodes;
    /**
     * Extract rate limit phrases from error text
     */
    private extractPhrases;
    /**
     * Extract API error codes from error text
     */
    private extractErrorCodes;
    /**
     * Extract pattern candidates from an error
     */
    extractPattern(error: unknown, providerHint?: string): PatternCandidate | null;
}
