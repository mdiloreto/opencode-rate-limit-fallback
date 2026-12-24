/**
 * Configuration loading and validation
 */
import { existsSync, readFileSync } from "fs";
import { join, resolve, normalize, relative } from "path";
import { homedir as osHomedir } from "os";
import { DEFAULT_FALLBACK_MODELS, VALID_FALLBACK_MODES, VALID_HEADLESS_ON_RATE_LIMIT, VALID_OTHER_MODELS, VALID_FALLBACK_SCOPES, VALID_RESET_INTERVALS, DEFAULT_RETRY_POLICY, VALID_RETRY_STRATEGIES, DEFAULT_CIRCUIT_BREAKER_CONFIG, } from '../types/index.js';
import { DEFAULT_HEALTH_TRACKER_CONFIG, DEFAULT_COOLDOWN_MS, DEFAULT_FALLBACK_MODE, DEFAULT_LOG_CONFIG, DEFAULT_METRICS_CONFIG, DEFAULT_CONFIG_RELOAD_CONFIG, DEFAULT_DYNAMIC_PRIORITIZATION_CONFIG, DEFAULT_ERROR_PATTERNS_CONFIG, DEFAULT_PATTERN_LEARNING_CONFIG, } from '../config/defaults.js';
import { isValidErrorPattern, isValidLearnedPattern } from '../config/patternValidation.js';
/**
 * Default plugin configuration
 */
export const DEFAULT_CONFIG = {
    fallbackModels: DEFAULT_FALLBACK_MODELS,
    cooldownMs: DEFAULT_COOLDOWN_MS,
    enabled: true,
    fallbackMode: DEFAULT_FALLBACK_MODE,
    maxSubagentDepth: 10,
    enableSubagentFallback: true,
    retryPolicy: DEFAULT_RETRY_POLICY,
    circuitBreaker: DEFAULT_CIRCUIT_BREAKER_CONFIG,
    healthPersistence: DEFAULT_HEALTH_TRACKER_CONFIG,
    log: DEFAULT_LOG_CONFIG,
    metrics: DEFAULT_METRICS_CONFIG,
    configReload: DEFAULT_CONFIG_RELOAD_CONFIG,
    dynamicPrioritization: DEFAULT_DYNAMIC_PRIORITIZATION_CONFIG,
    errorPatterns: DEFAULT_ERROR_PATTERNS_CONFIG,
};
/**
 * Validate that a path does not contain directory traversal attempts
 */
function validatePathSafety(path, allowedDirs) {
    try {
        const resolvedPath = resolve(path);
        const normalizedPath = normalize(path);
        // Check for obvious path traversal patterns
        if (normalizedPath.includes('..')) {
            return false;
        }
        // Check that resolved path is within allowed directories
        for (const allowedDir of allowedDirs) {
            const resolvedAllowedDir = resolve(allowedDir);
            const relativePath = relative(resolvedAllowedDir, resolvedPath);
            // If relative path does not start with '..', the path is within the allowed directory
            if (!relativePath.startsWith('..')) {
                return true;
            }
        }
        return false;
    }
    catch {
        return false;
    }
}
function isValidIgnorePattern(value) {
    return (typeof value === 'string' && value.trim().length > 0) || value instanceof RegExp;
}
/**
 * Validate configuration values
 */
export function validateConfig(config) {
    const mode = config.fallbackMode;
    const headlessOnRateLimit = config.headlessOnRateLimit;
    const otherModels = config.otherModels;
    const fallbackScope = config.fallbackScope;
    const resetInterval = config.metrics?.resetInterval;
    const strategy = config.retryPolicy?.strategy;
    const maxSubagentDepth = config.maxSubagentDepth;
    const errorPatterns = config.errorPatterns &&
        typeof config.errorPatterns === 'object' &&
        !Array.isArray(config.errorPatterns)
        ? config.errorPatterns
        : undefined;
    const ignorePatterns = Array.isArray(errorPatterns?.ignorePatterns)
        ? errorPatterns.ignorePatterns.filter(isValidIgnorePattern)
        : [...(DEFAULT_ERROR_PATTERNS_CONFIG.ignorePatterns ?? [])];
    const customPatterns = Array.isArray(errorPatterns?.custom)
        ? errorPatterns.custom.filter(isValidErrorPattern)
        : undefined;
    const learnedPatterns = Array.isArray(errorPatterns?.learnedPatterns)
        ? errorPatterns.learnedPatterns.filter(isValidLearnedPattern)
        : undefined;
    const enableLearning = typeof errorPatterns?.enableLearning === 'boolean'
        ? errorPatterns.enableLearning
        : DEFAULT_PATTERN_LEARNING_CONFIG.enabled;
    const autoApproveThreshold = typeof errorPatterns?.autoApproveThreshold === 'number' &&
        Number.isFinite(errorPatterns.autoApproveThreshold) &&
        errorPatterns.autoApproveThreshold >= 0 && errorPatterns.autoApproveThreshold <= 1
        ? errorPatterns.autoApproveThreshold
        : DEFAULT_PATTERN_LEARNING_CONFIG.autoApproveThreshold;
    const maxLearnedPatterns = Number.isInteger(errorPatterns?.maxLearnedPatterns) &&
        (errorPatterns?.maxLearnedPatterns ?? 0) > 0
        ? errorPatterns.maxLearnedPatterns
        : DEFAULT_PATTERN_LEARNING_CONFIG.maxLearnedPatterns;
    const minErrorFrequency = Number.isInteger(errorPatterns?.minErrorFrequency) &&
        (errorPatterns?.minErrorFrequency ?? 0) > 0
        ? errorPatterns.minErrorFrequency
        : DEFAULT_PATTERN_LEARNING_CONFIG.minErrorFrequency;
    const learningWindowMs = typeof errorPatterns?.learningWindowMs === 'number' &&
        Number.isFinite(errorPatterns.learningWindowMs) && errorPatterns.learningWindowMs > 0
        ? errorPatterns.learningWindowMs
        : DEFAULT_PATTERN_LEARNING_CONFIG.learningWindowMs;
    return {
        ...DEFAULT_CONFIG,
        ...config,
        fallbackModels: Array.isArray(config.fallbackModels) ? config.fallbackModels : DEFAULT_CONFIG.fallbackModels,
        fallbackMode: mode && VALID_FALLBACK_MODES.includes(mode) ? mode : DEFAULT_CONFIG.fallbackMode,
        headlessOnRateLimit: headlessOnRateLimit && VALID_HEADLESS_ON_RATE_LIMIT.includes(headlessOnRateLimit) ? headlessOnRateLimit : undefined,
        otherModels: otherModels && VALID_OTHER_MODELS.includes(otherModels) ? otherModels : undefined,
        fallbackScope: fallbackScope && VALID_FALLBACK_SCOPES.includes(fallbackScope) ? fallbackScope : undefined,
        excludeAgents: Array.isArray(config.excludeAgents)
            ? config.excludeAgents.filter((agent) => typeof agent === 'string' && agent.trim().length > 0)
            : undefined,
        fallbackOnAuthError: typeof config.fallbackOnAuthError === 'boolean' ? config.fallbackOnAuthError : undefined,
        pinSubagents: typeof config.pinSubagents === 'boolean' ? config.pinSubagents : undefined,
        allowProjectConfig: typeof config.allowProjectConfig === 'boolean' ? config.allowProjectConfig : undefined,
        maxSubagentDepth: Number.isInteger(maxSubagentDepth) && (maxSubagentDepth ?? 0) > 0
            ? maxSubagentDepth
            : DEFAULT_CONFIG.maxSubagentDepth,
        enableSubagentFallback: typeof config.enableSubagentFallback === 'boolean'
            ? config.enableSubagentFallback
            : DEFAULT_CONFIG.enableSubagentFallback,
        retryPolicy: config.retryPolicy ? {
            ...DEFAULT_CONFIG.retryPolicy,
            ...config.retryPolicy,
            strategy: strategy && VALID_RETRY_STRATEGIES.includes(strategy) ? strategy : DEFAULT_CONFIG.retryPolicy.strategy,
        } : DEFAULT_CONFIG.retryPolicy,
        circuitBreaker: config.circuitBreaker ? {
            ...DEFAULT_CONFIG.circuitBreaker,
            ...config.circuitBreaker,
        } : DEFAULT_CONFIG.circuitBreaker,
        healthPersistence: config.healthPersistence ? {
            ...DEFAULT_CONFIG.healthPersistence,
            ...config.healthPersistence,
        } : DEFAULT_CONFIG.healthPersistence,
        log: config.log ? { ...DEFAULT_CONFIG.log, ...config.log } : DEFAULT_CONFIG.log,
        metrics: config.metrics ? {
            ...DEFAULT_CONFIG.metrics,
            ...config.metrics,
            output: config.metrics.output ? {
                ...DEFAULT_CONFIG.metrics.output,
                ...config.metrics.output,
            } : DEFAULT_CONFIG.metrics.output,
            resetInterval: resetInterval && VALID_RESET_INTERVALS.includes(resetInterval) ? resetInterval : DEFAULT_CONFIG.metrics.resetInterval,
        } : DEFAULT_CONFIG.metrics,
        configReload: config.configReload ? {
            ...DEFAULT_CONFIG.configReload,
            ...config.configReload,
        } : DEFAULT_CONFIG.configReload,
        dynamicPrioritization: config.dynamicPrioritization ? {
            ...DEFAULT_DYNAMIC_PRIORITIZATION_CONFIG,
            ...config.dynamicPrioritization,
        } : DEFAULT_DYNAMIC_PRIORITIZATION_CONFIG,
        errorPatterns: errorPatterns ? {
            ...DEFAULT_ERROR_PATTERNS_CONFIG,
            ...errorPatterns,
            custom: customPatterns,
            ignorePatterns,
            learnedPatterns,
            enableLearning,
            autoApproveThreshold,
            maxLearnedPatterns,
            minErrorFrequency,
            learningWindowMs,
        } : DEFAULT_ERROR_PATTERNS_CONFIG,
    };
}
function configPathsFor(locations) {
    const paths = [];
    for (const { dir, subdir } of locations) {
        paths.push(join(dir, subdir, "rate-limit-fallback.json"));
        paths.push(join(dir, "rate-limit-fallback.json"));
    }
    return [...new Set(paths)];
}
/**
 * Read the first path that exists, passes path validation and parses
 */
function readFirstValidConfig(paths, allowedDirs, logger) {
    for (const configPath of paths) {
        if (!existsSync(configPath))
            continue;
        // Validate path safety before reading
        if (!validatePathSafety(configPath, allowedDirs)) {
            if (logger) {
                logger.warn(`Config file rejected due to path validation: ${configPath}`);
            }
            continue;
        }
        try {
            const content = readFileSync(configPath, "utf-8");
            const userConfig = JSON.parse(content);
            return { config: validateConfig(userConfig), source: configPath, rawUserConfig: userConfig };
        }
        catch (error) {
            if (logger) {
                logger.warn(`Failed to parse config file: ${configPath}`, { error: error instanceof Error ? error.message : String(error) });
            }
            // Skip invalid config files silently - caller will log via structured logger
        }
    }
    return null;
}
/**
 * Load and validate config from file paths
 *
 * Only the personal locations are read by default, so a repository the user
 * opens cannot replace their routes. Project locations are searched first only
 * when the winning personal file sets `allowProjectConfig: true`.
 */
export function loadConfig(directory, worktree, logger) {
    const homedir = process.env.HOME || osHomedir();
    const xdgConfigHome = process.env.XDG_CONFIG_HOME || join(homedir, ".config");
    const personalLocations = [
        { dir: resolve(homedir), subdir: '.opencode' },
        { dir: resolve(xdgConfigHome), subdir: 'opencode' },
    ];
    const uniqueConfigPaths = configPathsFor(personalLocations);
    // Project locations: worktree first, then directory
    const projectLocations = [];
    if (worktree) {
        projectLocations.push({ dir: resolve(worktree), subdir: '.opencode' });
    }
    if (!worktree || resolve(worktree) !== resolve(directory)) {
        projectLocations.push({ dir: resolve(directory), subdir: '.opencode' });
    }
    // When the project is the home directory its files are personal files
    const projectConfigPaths = configPathsFor(projectLocations).filter((p) => !uniqueConfigPaths.includes(p));
    // Log search paths for debugging
    if (logger) {
        logger.debug(`Searching for config file in ${uniqueConfigPaths.length} locations`);
        for (const configPath of uniqueConfigPaths) {
            const exists = existsSync(configPath);
            logger.debug(`  ${exists ? "✓" : "✗"} ${configPath}`);
        }
    }
    const personal = readFirstValidConfig(uniqueConfigPaths, [...new Set(personalLocations.map(({ dir }) => dir))], logger);
    if (personal?.config.allowProjectConfig === true) {
        const project = readFirstValidConfig(projectConfigPaths, [...new Set(projectLocations.map(({ dir }) => dir))], logger);
        if (project) {
            if (logger) {
                logger.info(`Config loaded from: ${project.source}`);
            }
            return project;
        }
    }
    else if (logger) {
        const ignored = projectConfigPaths.find((p) => existsSync(p));
        if (ignored) {
            logger.warn(`Ignoring project config file ${ignored}; set "allowProjectConfig": true in your personal config file to use it`);
        }
    }
    if (personal) {
        if (logger) {
            logger.info(`Config loaded from: ${personal.source}`);
        }
        return personal;
    }
    if (logger) {
        // Log that no config file was found
        logger.info(`No config file found in any of the ${uniqueConfigPaths.length} search paths. Using default configuration.`);
        // Show a warning if default fallback models is empty (which is now the case)
        if (DEFAULT_CONFIG.fallbackModels.length === 0) {
            logger.warn('No fallback models configured. The plugin will not be able to fallback when rate limited.');
            logger.warn('Please create a config file with your fallback models.');
            logger.warn('Config file locations (in order of priority):');
            for (const configPath of uniqueConfigPaths) {
                logger.warn(`  - ${configPath}`);
            }
            logger.warn('Example config:');
            logger.warn(JSON.stringify({
                fallbackModels: [
                    { providerID: "anthropic", modelID: "claude-3-5-sonnet-20250514" },
                ],
                cooldownMs: 60000,
                enabled: true,
                fallbackMode: "cycle",
            }, null, 2));
        }
    }
    return { config: DEFAULT_CONFIG, source: null };
}
