type RetryError = {
    readonly type?: string;
    readonly message?: string;
    readonly status?: number;
    /** How long the provider asked to wait, when it said. */
    readonly retryAfterMs?: number;
};
type ModelRef = {
    readonly providerID: string;
    readonly id: string;
    readonly variant?: string;
};
type RetryEvent = {
    readonly sessionID: string;
    /** Agent that ran the request that failed. */
    readonly agent?: string;
    /** Model of the request that failed. Present on OpenCode v2 GA. */
    readonly model?: ModelRef;
    readonly error: RetryError;
    readonly attempt: number;
    decision: {
        retry: false;
    } | {
        retry: true;
        delay: number;
    };
};
type PromptEvent = {
    readonly sessionID: string;
    readonly prompt: {
        readonly text: string;
    };
};
type ToolEvent = {
    readonly tool: string;
    /** The agent that called the tool: the parent, for a subagent launch. */
    readonly agent?: string;
    readonly sessionID: string;
    input: unknown;
};
type CatalogModel = {
    readonly providerID?: string;
    readonly id?: string;
    readonly enabled?: boolean;
    readonly capabilities?: {
        readonly tools?: boolean;
    };
    readonly variants?: readonly (VariantInfo | string)[];
    readonly settings?: Record<string, unknown>;
    readonly headers?: Record<string, unknown>;
};
type VariantInfo = {
    readonly id?: string;
    readonly settings?: Record<string, unknown>;
    readonly headers?: Record<string, unknown>;
};
type ProviderInfo = {
    readonly id?: string;
    readonly integrationID?: string;
    readonly settings?: Record<string, unknown>;
    readonly headers?: Record<string, unknown>;
    readonly experimental?: {
        readonly identity?: unknown;
    };
};
type ConnectionInfo = {
    readonly type: "env";
    readonly name?: string;
} | {
    readonly type: "credential";
    readonly id?: string;
    readonly method?: string;
};
type Registration = {
    readonly dispose: () => Promise<void> | void;
};
type V2Context = {
    readonly location: {
        readonly directory: string;
    };
    readonly session: {
        hook(name: "prompt", callback: (event: PromptEvent) => Promise<void> | void): Promise<Registration>;
        hook(name: "retry", callback: (event: RetryEvent) => Promise<void> | void): Promise<Registration>;
        prompt(input: {
            sessionID: string;
            text: string;
            resume: boolean;
        }): Promise<unknown>;
        switchModel?(input: {
            sessionID: string;
            model: ModelRef;
        }): Promise<unknown>;
        get?(input: {
            sessionID: string;
        }): Promise<{
            readonly model?: ModelRef;
            readonly parentID?: string;
        } | undefined>;
    };
    readonly event?: {
        subscribe(options?: {
            signal?: AbortSignal;
        }): AsyncIterable<SessionEvent>;
    };
    readonly tool?: {
        hook(name: "execute.before", callback: (event: ToolEvent) => Promise<void> | void): Promise<Registration>;
    };
    readonly model?: {
        list(): Promise<{
            readonly data: readonly CatalogModel[];
        }>;
    };
    readonly provider?: {
        list(): Promise<{
            readonly data: readonly ProviderInfo[];
        }>;
    };
    readonly integration?: {
        readonly connection: {
            active(integrationID: string): Promise<ConnectionInfo | undefined>;
            resolve(connection: ConnectionInfo): Promise<{
                readonly type: string;
                readonly key?: string;
            } | undefined>;
        };
    };
};
type SessionEvent = {
    readonly type: string;
    readonly data?: {
        readonly sessionID?: string;
        readonly error?: RetryError;
    };
};
declare const _default: {
    id: string;
    setup(context: V2Context): Promise<(() => Promise<void>) | undefined>;
};
export default _default;
