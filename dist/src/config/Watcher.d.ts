/**
 * Configuration file watcher for hot reload functionality
 */
import type { Logger } from '../../logger.js';
/**
 * Options for config watching
 */
export interface ConfigWatchOptions {
    enabled: boolean;
    watchFile: boolean;
    debounceMs: number;
}
/**
 * ConfigWatcher class - watches config file for changes
 */
export declare class ConfigWatcher {
    private watcher?;
    private debounceTimer?;
    private configPath;
    private logger;
    private onReload;
    private options;
    private isReloading;
    private pendingReload;
    constructor(configPath: string, logger: Logger, onReload: () => Promise<void>, options: ConfigWatchOptions);
    /**
     * Start watching the config file
     */
    start(): void;
    /**
     * Stop watching the config file
     */
    stop(): void;
    /**
     * Handle config file change event
     */
    private handleConfigChange;
    private scheduleReload;
    /**
     * Check if watcher is currently active
     */
    isActive(): boolean;
    /**
     * Check if a reload is currently in progress
     */
    isReloadingInProgress(): boolean;
}
