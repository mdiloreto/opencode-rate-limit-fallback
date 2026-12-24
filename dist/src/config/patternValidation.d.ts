import type { ErrorPattern, LearnedPattern } from '../types/index.js';
export interface PatternValidationIssue {
    path: string;
    message: string;
}
export declare function getErrorPatternValidationIssues(value: unknown): PatternValidationIssue[];
export declare function getLearnedPatternValidationIssues(value: unknown): PatternValidationIssue[];
export declare function isValidErrorPattern(value: unknown): value is ErrorPattern;
export declare function isValidLearnedPattern(value: unknown): value is LearnedPattern;
