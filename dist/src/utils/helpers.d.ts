/**
 * General utility functions
 */
import type { MessagePart, SDKMessagePartInput, ToastMessage, OpenCodeClient } from '../types/index.js';
import type { Logger } from '../../logger.js';
export declare const DEDUP_WINDOW_MS = 5000;
export declare const STATE_TIMEOUT_MS = 30000;
/**
 * Generate a model identifier key
 */
export declare function getModelKey(providerID: string, modelID: string): string;
/**
 * Generate a state identifier
 */
export declare function getStateKey(sessionID: string, messageID: string): string;
/**
 * Extract and validate message parts from a user message
 */
export declare function extractMessageParts(message: unknown): MessagePart[];
/**
 * Convert internal MessagePart to SDK-compatible format
 */
export declare function convertPartsToSDKFormat(parts: MessagePart[]): SDKMessagePartInput[];
/**
 * Extract toast message properties with fallback values
 */
export declare function getToastMessage(toast: ToastMessage): {
    title: string;
    message: string;
    variant: string;
};
/**
 * Safely show toast, falling back to the plugin logger if TUI is missing or fails
 */
export declare const safeShowToast: (client: OpenCodeClient, toast: ToastMessage, logger?: Logger) => Promise<void>;
