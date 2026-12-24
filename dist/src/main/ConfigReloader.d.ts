/**
 * Configuration reloader for hot reload functionality
 */
import type { Logger } from '../../logger.js';
import type { PluginConfig, OpenCodeClient, ReloadResult, ReloadMetrics } from '../types/index.js';
import { ConfigValidator } from '../config/Validator.js';
import type { ErrorPatternRegistry } from '../errors/PatternRegistry.js';
/**
 * Component references for updating on reload
 */
export interface ComponentRefs {
    fallbackHandler: {
        updateConfig: (newConfig: PluginConfig) => void;
    };
    metricsManager?: {
        updateConfig: (newConfig: PluginConfig) => void;
    };
    errorPatternRegistry?: Pick<ErrorPatternRegistry, 'registerIgnorePatterns' | 'replaceCustomPatterns' | 'updateLearnedPatterns' | 'configurePatternLearning'>;
}
/**
 * ConfigReloader class - handles configuration reload logic
 */
export declare class ConfigReloader {
    private config;
    private configPath;
    private logger;
    private validator;
    private client;
    private components;
    private directory;
    private worktree?;
    private notifyOnReload;
    private reloadMetrics;
    private minReloadIntervalMs;
    private recentReloadAttempts;
    private maxReloadAttemptsPerMinute;
    constructor(config: PluginConfig, configPath: string | null, logger: Logger, validator: ConfigValidator, client: OpenCodeClient, components: ComponentRefs, directory: string, worktree?: string, notifyOnReload?: boolean, minReloadIntervalMs?: number, maxReloadAttemptsPerMinute?: number);
    /**
     * Reload configuration from file
     */
    reloadConfig(): Promise<ReloadResult>;
    /**
     * Apply configuration changes to components
     */
    private applyConfigChanges;
    /**
     * Get list of changed configuration settings
     */
    private getChangedSettings;
    /**
     * Get current configuration
     */
    getCurrentConfig(): PluginConfig;
    /**
     * Get reload metrics
     */
    getReloadMetrics(): ReloadMetrics;
    /**
     * Check if reload is allowed based on rate limiting
     */
    private checkRateLimit;
    /**
     * Show success toast notification
     */
    private showSuccessToast;
    /**
     * Show error toast notification
     */
    private showErrorToast;
}
