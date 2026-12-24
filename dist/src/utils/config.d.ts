/**
 * Configuration loading and validation
 */
import type { PluginConfig } from '../types/index.js';
import type { Logger } from '../../logger.js';
/**
 * Default plugin configuration
 */
export declare const DEFAULT_CONFIG: PluginConfig;
/**
 * Result of config loading, includes which file was loaded
 */
export interface ConfigLoadResult {
    config: PluginConfig;
    source: string | null;
    rawUserConfig?: Partial<PluginConfig>;
}
/**
 * Validate configuration values
 */
export declare function validateConfig(config: Partial<PluginConfig>): PluginConfig;
/**
 * Load and validate config from file paths
 *
 * Only the personal locations are read by default, so a repository the user
 * opens cannot replace their routes. Project locations are searched first only
 * when the winning personal file sets `allowProjectConfig: true`.
 */
export declare function loadConfig(directory: string, worktree?: string, logger?: Logger): ConfigLoadResult;
