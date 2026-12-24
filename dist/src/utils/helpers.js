/**
 * General utility functions
 */
import { DEDUP_WINDOW_MS as DEDUP_WINDOW_MS_TYPE, STATE_TIMEOUT_MS as STATE_TIMEOUT_MS_TYPE, } from '../types/index.js';
// Re-export as constants
export const DEDUP_WINDOW_MS = DEDUP_WINDOW_MS_TYPE;
export const STATE_TIMEOUT_MS = STATE_TIMEOUT_MS_TYPE;
/**
 * Generate a model identifier key
 */
export function getModelKey(providerID, modelID) {
    return `${providerID}/${modelID}`;
}
/**
 * Generate a state identifier
 */
export function getStateKey(sessionID, messageID) {
    return `${sessionID}:${messageID}`;
}
/**
 * Extract and validate message parts from a user message
 */
export function extractMessageParts(message) {
    const msg = message;
    return msg.parts
        .filter((p) => {
        const part = p;
        return part.type === "text" || part.type === "file";
    })
        .map((p) => {
        const part = p;
        if (part.type === "text")
            return { type: "text", text: String(part.text) };
        if (part.type === "file")
            return { type: "file", path: String(part.path), mediaType: String(part.mediaType) };
        return null;
    })
        .filter((p) => p !== null);
}
/**
 * Convert internal MessagePart to SDK-compatible format
 */
export function convertPartsToSDKFormat(parts) {
    return parts.map((part) => {
        if (part.type === "text") {
            return { type: "text", text: part.text };
        }
        // For file parts, we need to match the FilePartInput format
        // Using path as url since we're dealing with local files
        return {
            type: "file",
            url: part.path,
            mime: part.mediaType || "application/octet-stream",
        };
    });
}
/**
 * Extract toast message properties with fallback values
 */
export function getToastMessage(toast) {
    const title = toast?.body?.title || toast?.title || "Toast";
    const message = toast?.body?.message || toast?.message || "";
    const variant = toast?.body?.variant || toast?.variant || "info";
    return { title, message, variant };
}
/**
 * Safely show toast, falling back to the plugin logger if TUI is missing or fails
 */
export const safeShowToast = async (client, toast, logger) => {
    const { title, message, variant } = getToastMessage(toast);
    const logFallback = (error) => {
        if (!logger)
            return;
        const fallbackMessage = `Toast unavailable: ${title}${message ? `: ${message}` : ''}`;
        const meta = {
            toastVariant: variant,
            ...(error ? { error: error instanceof Error ? error.message : String(error) } : {}),
        };
        const level = variant === "error"
            ? "error"
            : variant === "warning"
                ? "warn"
                : "info";
        logger.emitRaw(level, fallbackMessage, meta);
    };
    try {
        if (client.tui) {
            await client.tui.showToast(toast);
        }
        else {
            logFallback();
        }
    }
    catch (error) {
        logFallback(error);
    }
};
