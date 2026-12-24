/**
 * Logger module for Rate Limit Fallback plugin
 * Provides structured logging with configurable levels and formats
 */
export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";
export interface LogConfig {
    level: LogLevel;
    format: "simple" | "json";
    enableTimestamp: boolean;
}
export interface LogMeta {
    [key: string]: unknown;
}
export type LogOutputLevel = Exclude<LogLevel, "silent">;
export interface LogEntry {
    level: LogOutputLevel;
    component: string;
    message: string;
    meta?: LogMeta;
}
export type LogSink = (entry: LogEntry) => void | Promise<unknown>;
/**
 * Logger class with configurable levels and formats
 */
export declare class Logger {
    private config;
    private component;
    private simpleFormatter;
    private jsonFormatter;
    private sink;
    constructor(config?: Partial<LogConfig>, component?: string, sink?: LogSink);
    /**
     * Check if a log level should be output based on configuration
     */
    private shouldLog;
    /**
     * Format log message based on configured format
     */
    private format;
    /**
     * Write a prepared record to the configured sink.
     */
    private write;
    private log;
    /**
     * Log debug level message
     */
    debug(message: string, meta?: LogMeta): void;
    /**
     * Log info level message
     */
    info(message: string, meta?: LogMeta): void;
    /**
     * Log warning level message
     */
    warn(message: string, meta?: LogMeta): void;
    /**
     * Log error level message
     */
    error(message: string, meta?: LogMeta): void;
    /**
     * Emit explicitly requested output without level filtering or message formatting.
     */
    emitRaw(level: LogOutputLevel, message: string, meta?: LogMeta): void;
}
/**
 * Create a new logger instance
 */
export declare function createLogger(config?: Partial<LogConfig>, component?: string, sink?: LogSink): Logger;
