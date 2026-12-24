/**
 * Subagent hierarchy and fallback propagation management
 */
import type { SessionHierarchy, PluginConfig } from '../types/index.js';
/**
 * SubagentTracker class for managing session hierarchies
 */
export declare class SubagentTracker {
    private sessionHierarchies;
    private sessionToRootMap;
    private sessionDepths;
    private maxSubagentDepth;
    constructor(config: PluginConfig);
    /**
     * Register a new subagent in the hierarchy
     */
    registerSubagent(sessionID: string, parentSessionID: string): boolean;
    /**
     * Get root session ID for a session
     */
    getRootSession(sessionID: string): string | null;
    /**
     * Check whether a session is a tracked child rather than a hierarchy root.
     */
    isSubagent(sessionID: string): boolean;
    /**
     * Get hierarchy for a session
     */
    getHierarchy(sessionID: string): SessionHierarchy | null;
    /**
     * Get or create hierarchy for a root session
     */
    private getOrCreateHierarchy;
    /**
     * Clean up stale hierarchies
     */
    cleanupStaleEntries(): void;
    /**
     * Clean up all hierarchies
     */
    clearAll(): void;
    /**
     * Apply hierarchy limits to subsequently created sessions.
     */
    updateConfig(config: PluginConfig): void;
}
