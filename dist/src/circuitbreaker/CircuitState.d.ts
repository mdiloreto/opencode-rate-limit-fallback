/**
 * Circuit State - State machine for individual circuit breaker state
 */
import type { CircuitBreakerConfig, CircuitBreakerState, CircuitBreakerStateType } from '../types/index.js';
/**
 * Return type for canExecute method
 */
export interface CanExecuteResult {
    allowed: boolean;
    transition?: {
        from: CircuitBreakerStateType;
        to: CircuitBreakerStateType;
    };
}
/**
 * CircuitState class - Manages state transitions for a single circuit
 */
export declare class CircuitState {
    state: CircuitBreakerState;
    private halfOpenCalls;
    private config;
    constructor(config: CircuitBreakerConfig);
    /**
     * Handle a successful request
     */
    onSuccess(): void;
    /**
     * Handle a failed request
     */
    onFailure(): void;
    /**
     * Check if a request can be executed through this circuit
     * @returns Object with allowed flag and optional transition info
     */
    canExecute(): CanExecuteResult;
    /**
     * Get the current state
     */
    getState(): CircuitBreakerState;
    /**
     * Reset the circuit to CLOSED state
     */
    reset(): void;
}
