/**
 * Rate Limit Fallback Plugin - Main entry point
 *
 * This plugin automatically switches to fallback models when rate limited
 */
import type { Plugin } from "@opencode-ai/plugin";
export declare const RateLimitFallback: Plugin;
export default RateLimitFallback;
export type { PluginConfig, MetricsConfig, FallbackModel, FallbackMode, CircuitBreakerConfig, CircuitBreakerState, CircuitBreakerStateType } from "./src/types/index.js";
export type { LogConfig, Logger } from "./logger.js";
export type { Logger as LoggerClass } from "./logger.js";
