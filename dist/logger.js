/**
 * Logger module for Rate Limit Fallback plugin
 * Provides structured logging with configurable levels and formats
 */
const DEFAULT_LOG_CONFIG = {
    level: "warn",
    format: "simple",
    enableTimestamp: true,
};
const LEVEL_PRIORITY = {
    debug: 0,
    info: 1,
    warn: 2,
    error: 3,
    silent: 4,
};
const NOOP_LOG_SINK = () => undefined;
/**
 * Simple formatter for text-based log output
 */
class SimpleFormatter {
    format(level, component, message, timestamp) {
        const timestampStr = timestamp ? `[${timestamp}] ` : "";
        const levelUpper = level.toUpperCase();
        return `${timestampStr}[${levelUpper}] [${component}] ${message}`;
    }
}
/**
 * JSON formatter for structured log output
 */
class JsonFormatter {
    format(level, component, message, timestamp, meta) {
        const result = {
            level,
            component,
            message,
        };
        if (timestamp) {
            result.timestamp = timestamp;
        }
        return JSON.stringify({
            ...result,
            ...meta,
        });
    }
}
/**
 * Logger class with configurable levels and formats
 */
export class Logger {
    config;
    component;
    simpleFormatter;
    jsonFormatter;
    sink;
    constructor(config = {}, component = "RateLimitFallback", sink = NOOP_LOG_SINK) {
        // Apply environment variable override if set
        const envLogLevel = process.env.RATE_LIMIT_FALLBACK_LOG_LEVEL;
        this.config = {
            ...DEFAULT_LOG_CONFIG,
            ...config,
        };
        // Override with environment variable if provided
        if (envLogLevel && LEVEL_PRIORITY[envLogLevel] !== undefined) {
            this.config.level = envLogLevel;
        }
        this.component = component;
        this.simpleFormatter = new SimpleFormatter();
        this.jsonFormatter = new JsonFormatter();
        this.sink = sink;
    }
    /**
     * Check if a log level should be output based on configuration
     */
    shouldLog(level) {
        const currentLevel = this.config.level;
        // Silent level means no logs except critical issues
        if (currentLevel === "silent") {
            return false;
        }
        // Debug level only logs if DEBUG environment variable is set
        if (level === "debug" && !process.env.DEBUG) {
            return false;
        }
        return LEVEL_PRIORITY[level] >= LEVEL_PRIORITY[currentLevel];
    }
    /**
     * Format log message based on configured format
     */
    format(level, message, meta) {
        const timestamp = this.config.enableTimestamp ? new Date().toISOString() : undefined;
        if (this.config.format === "json") {
            return this.jsonFormatter.format(level, this.component, message, timestamp, meta);
        }
        return this.simpleFormatter.format(level, this.component, message, timestamp);
    }
    /**
     * Write a prepared record to the configured sink.
     */
    write(level, message, meta) {
        try {
            const result = this.sink({
                level,
                component: this.component,
                message,
                meta,
            });
            if (result) {
                void result.catch(() => undefined);
            }
        }
        catch {
            // Silently ignore log output errors - don't let logging break the plugin
        }
    }
    log(level, message, meta) {
        if (!this.shouldLog(level)) {
            return;
        }
        try {
            this.write(level, this.format(level, message, meta), meta);
        }
        catch {
            // Silently ignore formatting errors - don't let logging break the plugin
        }
    }
    /**
     * Log debug level message
     */
    debug(message, meta) {
        this.log("debug", message, meta);
    }
    /**
     * Log info level message
     */
    info(message, meta) {
        this.log("info", message, meta);
    }
    /**
     * Log warning level message
     */
    warn(message, meta) {
        this.log("warn", message, meta);
    }
    /**
     * Log error level message
     */
    error(message, meta) {
        this.log("error", message, meta);
    }
    /**
     * Emit explicitly requested output without level filtering or message formatting.
     */
    emitRaw(level, message, meta) {
        this.write(level, message, meta);
    }
}
/**
 * Create a new logger instance
 */
export function createLogger(config, component, sink) {
    return new Logger(config, component, sink);
}
