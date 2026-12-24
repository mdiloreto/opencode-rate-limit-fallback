/**
 * Configuration validation and diagnostics
 */
import type { PluginConfig } from '../types/index.js';
/**
 * Validation error details
 */
export interface ValidationError {
    path: string;
    message: string;
    severity: 'error' | 'warning';
    value?: unknown;
}
/**
 * Validation result
 */
export interface ValidationResult {
    isValid: boolean;
    errors: ValidationError[];
    warnings: ValidationError[];
    config: PluginConfig;
}
/**
 * Validation configuration
 */
export interface ConfigValidationOptions {
    strict?: boolean;
    logWarnings?: boolean;
}
/**
 * Diagnostics configuration
 */
export interface DiagnosticsInfo {
    configSource: string;
    config: PluginConfig;
    validation: ValidationResult;
    defaultsApplied: string[];
}
/**
 * Configuration Validator class
 */
export declare class ConfigValidator {
    private logger?;
    constructor(logger?: {
        warn: (msg: string) => void;
        error: (msg: string) => void;
    });
    /**
     * Validate a configuration object
     */
    validate(config: Partial<PluginConfig>, options?: ConfigValidationOptions): ValidationResult;
    /**
     * Validate a configuration file
     */
    validateFile(filePath: string, options?: ConfigValidationOptions): ValidationResult;
    /**
     * Get diagnostics information for the current configuration
     */
    getDiagnostics(config: PluginConfig, configSource: string, defaultsApplied?: string[]): DiagnosticsInfo;
    /**
     * Format diagnostics as human-readable text
     */
    formatDiagnostics(diagnostics: DiagnosticsInfo): string;
}
