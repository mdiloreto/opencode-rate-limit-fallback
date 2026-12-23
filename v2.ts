import { createHash } from "node:crypto";
import { loadConfig } from "./src/utils/config.js";
import type { FallbackModel } from "./src/types/index.js";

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
  decision: { retry: false } | { retry: true; delay: number };
};

type PromptEvent = {
  readonly sessionID: string;
  readonly prompt: { readonly text: string };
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
  readonly capabilities?: { readonly tools?: boolean };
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
  readonly experimental?: { readonly identity?: unknown };
};

type ConnectionInfo =
  | { readonly type: "env"; readonly name?: string }
  | { readonly type: "credential"; readonly id?: string; readonly method?: string };

type Registration = { readonly dispose: () => Promise<void> | void };

type V2Context = {
  readonly location: { readonly directory: string };
  readonly session: {
    hook(
      name: "prompt",
      callback: (event: PromptEvent) => Promise<void> | void,
    ): Promise<Registration>;
    hook(
      name: "retry",
      callback: (event: RetryEvent) => Promise<void> | void,
    ): Promise<Registration>;
    prompt(input: {
      sessionID: string;
      text: string;
      resume: boolean;
    }): Promise<unknown>;
    // Optional so a host without model switching still gets wait behaviour.
    switchModel?(input: { sessionID: string; model: ModelRef }): Promise<unknown>;
    get?(input: { sessionID: string }): Promise<{ readonly model?: ModelRef; readonly parentID?: string } | undefined>;
  };
  readonly event?: {
    subscribe(options?: { signal?: AbortSignal }): AsyncIterable<SessionEvent>;
  };
  readonly tool?: {
    hook(
      name: "execute.before",
      callback: (event: ToolEvent) => Promise<void> | void,
    ): Promise<Registration>;
  };
  readonly model?: {
    list(): Promise<{ readonly data: readonly CatalogModel[] }>;
  };
  readonly provider?: {
    list(): Promise<{ readonly data: readonly ProviderInfo[] }>;
  };
  readonly integration?: {
    readonly connection: {
      active(integrationID: string): Promise<ConnectionInfo | undefined>;
      resolve(connection: ConnectionInfo): Promise<{ readonly type: string; readonly key?: string } | undefined>;
    };
  };
};

type SessionEvent = {
  readonly type: string;
  readonly data?: { readonly sessionID?: string; readonly error?: RetryError };
};

// Other ways a request can carry a credential besides `settings.apiKey`.
const CREDENTIAL_SETTINGS = [
  "authToken", "accessToken", "gatewayApiKey", "bearerToken", "accessKeyId", "secretAccessKey",
  "sessionToken", "credentials", "profile",
];
// Gateways name their credential headers freely, so these are matched by name.
const CREDENTIAL_HEADER = /key|token|auth|secret|credential|bearer|password|cookie|-vk$/i;

function carriesOtherCredential(layer: { settings?: Record<string, unknown>; headers?: Record<string, unknown> } | undefined) {
  if (!layer) return false;
  if (CREDENTIAL_SETTINGS.some((name) => layer.settings?.[name] != null)) return true;
  const headers = layer.headers;
  return !!headers && typeof headers === "object" &&
    Object.keys(headers).some((name) => CREDENTIAL_HEADER.test(name));
}

const MAX_BACKOFF_MS = 60 * 60 * 1000;

/** Delay before retrying on a freshly selected fallback model. */
const SWITCH_DELAY_MS = 1000;

// A quota error means the provider's quota is spent, so every model sharing
// that quota (a fallback model's `group`) is spent too.
const QUOTA_ERROR_PATTERNS = [
  /\b429\b/i,
  /rate[\s_-]*limit/i,
  /too many requests/i,
  /quota/i,
  /usage limit/i,
  /resource[\s_-]*exhausted/i,
];

const RETRYABLE_ERROR_PATTERNS = [
  ...QUOTA_ERROR_PATTERNS,
  // Retried like a quota error, but says nothing about the quota on its own.
  /try again later/i,
  // Transient upstream failures that OpenCode classifies as ProviderInternal
  // (for example "Error from provider (Console Go): Upstream request failed:
  // Endpoint is unavailable."). These clear on their own, so wait them out
  // instead of letting the turn stop once OpenCode's own retry budget runs out.
  /endpoint is unavailable/i,
  /upstream request failed/i,
];

function matchesError(value: unknown, patterns: readonly RegExp[]): boolean {
  if (!value || typeof value !== "object") return false;
  const error = value as RetryError;
  if (error.status === 429) return true;
  const text = `${error.type ?? ""} ${error.message ?? ""}`;
  return patterns.some((pattern) => pattern.test(text));
}

const isRetryableError = (value: unknown) => matchesError(value, RETRYABLE_ERROR_PATTERNS);
const isQuotaError = (value: unknown) => matchesError(value, QUOTA_ERROR_PATTERNS);

// A credential or billing failure. A content filter can answer 403 too, but
// that is about the prompt, not about the credential.
function isAuthError(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const { type, status } = value as RetryError;
  if (typeof type === "string" && /content-filter/i.test(type)) return false;
  return status === 401 || status === 402 || status === 403 || type === "provider.auth";
}

/** `*` matches any run of characters; everything else is literal. */
function globToRegExp(glob: string): RegExp {
  const literal = glob.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${literal.join("[\\s\\S]*")}$`);
}

function effectiveCooldown(cooldownMs: number | undefined): number {
  return Math.max(1000, cooldownMs ?? 60000);
}

function exponentialDelay(baseDelayMs: number, failureCount: number): number {
  const exponent = Math.min(Math.max(0, failureCount - 1), 52);
  return Math.min(Math.max(MAX_BACKOFF_MS, baseDelayMs), baseDelayMs * 2 ** exponent);
}

function sameModel(a: ModelRef | undefined, b: ModelRef | undefined): boolean {
  // Variant (reasoning-effort selector) is deliberately ignored when matching:
  // the chain is keyed by provider + model, so a session on glm-5.3#high must
  // still match a variant-less glm-5.3 chain entry and fall back.
  return a !== undefined && b !== undefined && a.providerID === b.providerID && a.id === b.id;
}

function groupName(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function toModelRef(model: FallbackModel): ModelRef {
  const variant = groupName(model.variant);
  return variant === undefined
    ? { providerID: model.providerID, id: model.modelID }
    : { providerID: model.providerID, id: model.modelID, variant };
}

/**
 * The models a session walks through on consecutive failures: its own model,
 * then the configured fallbacks listed after it. A model that is not in
 * `fallbackModels` has no fallbacks: it is retried after a cooldown when
 * otherModels is "wait" (or in "wait" mode), and otherwise never gets here.
 */
function chainFor(model: ModelRef | undefined, fallbacks: readonly ModelRef[]): ModelRef[] {
  if (model === undefined) return [];
  const index = fallbacks.findIndex((candidate) => sameModel(candidate, model));
  if (index < 0) return [model];
  // Carry the failed model's reasoning-effort variant onto fallbacks of the
  // SAME model so "same model, same effort" holds across providers (e.g.
  // zai-coding-plan/glm-5.3#high -> zai/glm-5.3#high). Different-model tiers
  // (e.g. a flash model) keep their own default effort.
  const variant = model.variant;
  const carry = (candidate: ModelRef): ModelRef =>
    variant && !candidate.variant && candidate.id === model.id ? { ...candidate, variant } : candidate;
  return [model, ...fallbacks.slice(index + 1).filter((candidate) => !sameModel(candidate, model)).map(carry)];
}

/** One run of consecutive failures in a session, ended by a real user prompt. */
type Streak = {
  /** The session's model when the streak began; restored on the next real prompt. */
  original: ModelRef | undefined;
  chain: ModelRef[];
  /** Full passes through the chain that ended in failure; drives the backoff. */
  passes: number;
  /** The model this plugin last selected, if it switched at all. */
  selected?: ModelRef;
};

export default {
  id: "opencode-rate-limit-fallback",
  async setup(context: V2Context) {
    const { config } = loadConfig(context.location.directory, context.location.directory);
    if (!config.enabled) return;

    // "wait" never switches models; the other modes walk the fallback chain
    // first and only then decide between waiting ("cycle", "retry-last") and
    // giving up ("stop"). A session whose model is not in the chain is left
    // to OpenCode unless otherModels is "wait".
    const mode = config.fallbackMode;
    const otherModels = config.otherModels ?? "ignore";
    const chainModels = mode === "wait" ? [] : (config.fallbackModels ?? [])
      .filter((model) => typeof model?.providerID === "string" && typeof model?.modelID === "string");
    const fallbacks = chainModels.map(toModelRef);
    if (mode !== "wait" && fallbacks.length === 0 && otherModels !== "wait") return;
    const handles = (model: ModelRef | undefined) =>
      mode === "wait" || otherModels === "wait" || fallbacks.some((candidate) => sameModel(candidate, model));
    const cooldownMs = effectiveCooldown(config.cooldownMs);
    const subagentsOnly = config.fallbackScope === "subagents";
    const excludedAgents = (config.excludeAgents ?? [])
      .filter((glob) => typeof glob === "string" && glob.trim().length > 0)
      .map(globToRegExp);
    const fallbackOnAuthError = config.fallbackOnAuthError === true;
    const pinSubagents = config.pinSubagents === true;
    const resumeTimers = new Map<string, ReturnType<typeof setTimeout>>();
    const streaks = new Map<string, Streak>();
    // Group -> time until which its shared quota counts as spent. One map for
    // every session: the quota belongs to the provider, not to a session.
    const groupCooldowns = new Map<string, number>();

    // Cancellation. Handlers await the host (session.get, switchModel) and
    // resume later, so clearing the timers that exist when the user stops a
    // turn is not enough: a handler suspended at that moment would switch
    // models and schedule a new resume when it continues (#43). Each session
    // therefore has an epoch object, replaced when its pending work must stop
    // (a real prompt, an interruption, deletion), and every handler records
    // the epoch before its first await and drops its follow-up work once the
    // epoch or `disposed` changed. Host calls already made cannot be recalled.
    const epochs = new Map<string, object>();
    let disposed = false;
    const epochOf = (sessionID: string): object => {
      let epoch = epochs.get(sessionID);
      if (epoch === undefined) {
        epoch = {};
        epochs.set(sessionID, epoch);
      }
      return epoch;
    };
    const isCurrent = (sessionID: string, epoch: object) => !disposed && epochs.get(sessionID) === epoch;

    const entryOf = (model: ModelRef | undefined) =>
      chainModels.find((candidate) => sameModel(toModelRef(candidate), model));

    // A model listed twice is checked by the first entry that sets a fingerprint.
    const fingerprintOf = (model: ModelRef): unknown =>
      chainModels.find((candidate) => sameModel(toModelRef(candidate), model) && candidate.credentialFingerprint !== undefined)
        ?.credentialFingerprint;

    const groupOf = (model: ModelRef | undefined): string | undefined => groupName(entryOf(model)?.group);

    // The key OpenCode would send for `entry` now, read fresh each time since
    // keys rotate. Undefined when it cannot be told or is not a plain API key
    // (resolving an OAuth credential could trigger a token refresh).
    const sentKey = async (entry: ModelRef): Promise<string | undefined> => {
      const { provider, model, integration } = context;
      if (!provider || !model || !integration) return undefined;
      const [providers, models] = await Promise.all([provider.list(), model.list()]);
      const info = Array.isArray(providers?.data)
        ? providers.data.find((item) => item?.id === entry.providerID)
        : undefined;
      if (!info || info.experimental?.identity != null) return undefined;
      const listed = Array.isArray(models?.data)
        ? models.data.find((item) => item?.providerID === entry.providerID && item?.id === entry.id)
        : undefined;
      if (!listed) return undefined;
      // OpenCode lays the chosen variant's settings and headers over the model's.
      const chosen = entry.variant === undefined || entry.variant === "default" ? undefined : entry.variant;
      const variant: VariantInfo | string | undefined = chosen === undefined
        ? undefined
        : (listed.variants ?? []).find((item: VariantInfo | string) => (typeof item === "string" ? item : item?.id) === chosen);
      if (chosen !== undefined && variant === undefined) return undefined;
      const own = typeof variant === "object" ? variant : undefined;
      if (own?.settings?.apiKey !== undefined) return undefined;
      if ([info, listed, own].some(carriesOtherCredential)) return undefined;
      const usable = (key: unknown) => (typeof key === "string" && key.length > 0 ? key : undefined);
      const connection = await integration.connection.active(info.integrationID ?? entry.providerID);
      if (connection != null) {
        if (connection.type === "credential" && connection.method !== "key") return undefined;
        const resolved = await integration.connection.resolve(connection);
        return resolved?.type === "key" ? usable(resolved.key) : undefined;
      }
      // A model-level null means no key is sent; only undefined defers to the provider.
      return usable(listed.settings?.apiKey === undefined ? info.settings?.apiKey : listed.settings.apiKey);
    };

    // An entry with a `credentialFingerprint` is only usable while the key it
    // would be sent has that SHA-256. A fingerprint that is present but unusable
    // matches nothing.
    const keyMatches = async (entry: ModelRef): Promise<boolean> => {
      const fingerprint = fingerprintOf(entry);
      if (fingerprint === undefined) return true;
      const wanted = typeof fingerprint === "string" ? fingerprint.trim().toLowerCase() : "";
      if (!/^[0-9a-f]{64}$/.test(wanted)) return false;
      try {
        const key = await sentKey(entry);
        return key !== undefined && createHash("sha256").update(key).digest("hex") === wanted;
      } catch {
        return false;
      }
    };
    const hasFingerprint = (entry: ModelRef) => fingerprintOf(entry) !== undefined;

    // Milliseconds left of the group cooldown of `model`, 0 when it has none.
    const remainingCooldown = (model: ModelRef | undefined): number => {
      const group = groupOf(model);
      const until = group === undefined ? undefined : groupCooldowns.get(group);
      if (group === undefined || until === undefined) return 0;
      const remaining = until - Date.now();
      if (remaining <= 0) groupCooldowns.delete(group);
      return Math.max(0, remaining);
    };

    const coolGroup = (model: ModelRef | undefined, error: RetryError | undefined, auth: boolean) => {
      const group = groupOf(model);
      if (group === undefined || !(auth || isQuotaError(error))) return;
      const retryAfter = error?.retryAfterMs;
      const asked = typeof retryAfter === "number" && Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 0;
      const until = Date.now() + Math.max(cooldownMs, Math.min(MAX_BACKOFF_MS, asked));
      if (until > (groupCooldowns.get(group) ?? 0)) groupCooldowns.set(group, until);
    };

    // An auth failure only counts when enabled, and an error the retryable
    // patterns already match keeps its present handling.
    const isAuthFailure = (error: unknown) =>
      fallbackOnAuthError && !isRetryableError(error) && isAuthError(error);

    // Sessions that are not acted on are left exactly as OpenCode decided.
    const isExcluded = (agent: string | undefined) =>
      agent !== undefined && excludedAgents.some((pattern) => pattern.test(agent));

    const isSubagent = async (sessionID: string): Promise<boolean> => {
      try {
        const parentID = context.session.get ? (await context.session.get({ sessionID }))?.parentID : undefined;
        return typeof parentID === "string" && parentID.length > 0;
      } catch {
        return false;
      }
    };

    const cancelResume = (sessionID: string) => {
      const previous = resumeTimers.get(sessionID);
      if (previous) {
        clearTimeout(previous);
        resumeTimers.delete(sessionID);
      }
    };

    // Deleting the entry (rather than bumping a counter) keeps the map from
    // growing with deleted sessions; the next handler gets a fresh object.
    const invalidate = (sessionID: string) => {
      epochs.delete(sessionID);
      cancelResume(sessionID);
    };

    const scheduleResume = (sessionID: string, delay: number, epoch: object) => {
      cancelResume(sessionID);
      const timer = setTimeout(() => {
        resumeTimers.delete(sessionID);
        if (!isCurrent(sessionID, epoch)) return;
        void context.session.prompt({ sessionID, text: "", resume: true }).catch(() => {
          // A deleted or otherwise unavailable session must not keep retrying.
        });
      }, delay);
      resumeTimers.set(sessionID, timer);
    };

    const switchModel = async (sessionID: string, model: ModelRef): Promise<boolean> => {
      if (!context.session.switchModel) return false;
      try {
        await context.session.switchModel({ sessionID, model });
        return true;
      } catch {
        return false;
      }
    };

    const currentModel = async (sessionID: string): Promise<ModelRef | undefined> => {
      try {
        return context.session.get ? (await context.session.get({ sessionID }))?.model : undefined;
      } catch {
        return undefined;
      }
    };

    // Put the session back on its own model, unless someone picked another
    // model since this plugin switched it. Only unloading stops it: a second
    // prompt arriving meanwhile still wants the session's own model, and the
    // streak this restore was started from is already gone for that prompt.
    const restoreModel = async (sessionID: string, streak: Streak) => {
      if (streak.selected === undefined || streak.original === undefined) return;
      if (sameModel(streak.selected, streak.original)) return;
      const current = await currentModel(sessionID);
      if (disposed) return;
      if (current !== undefined && !sameModel(current, streak.selected)) return;
      await switchModel(sessionID, streak.original);
    };

    // `failed` just failed with a retryable error: select the model for the
    // next try and say when it is due. Undefined when the session's work was
    // cancelled while switching, so the caller must not act on it.
    const decide = async (
      sessionID: string,
      failed: ModelRef | undefined,
      epoch: object,
      auth: boolean,
    ): Promise<RetryEvent["decision"] | undefined> => {
      let streak = streaks.get(sessionID);
      let position = streak?.chain.findIndex((model) => sameModel(model, failed)) ?? -1;
      if (!streak || (failed !== undefined && position < 0)) {
        // First failure, or the model was changed by someone else mid-streak:
        // start over from the model that just failed.
        streak = { original: failed, chain: chainFor(failed, fallbacks), passes: streak?.passes ?? 0 };
        streaks.set(sessionID, streak);
        position = 0;
      }

      // Later entries sharing a spent quota, or whose key is not the one they
      // must use, are skipped; none left means the chain is exhausted. A
      // rejected switch still waits instead of trying on.
      let next: ModelRef | undefined;
      for (const model of streak.chain.slice(position + 1)) {
        if (remainingCooldown(model) > 0) continue;
        if (hasFingerprint(model)) {
          const matches = await keyMatches(model);
          if (!isCurrent(sessionID, epoch)) return undefined;
          // Another session may have cooled the group while the key was read.
          if (!matches || remainingCooldown(model) > 0) continue;
        }
        next = model;
        break;
      }
      let delay = SWITCH_DELAY_MS;
      if (next !== undefined && !(await switchModel(sessionID, next))) next = undefined;
      if (!isCurrent(sessionID, epoch)) return undefined;
      // Waiting does not repair a credential: with no other model left, stop.
      if (next === undefined && auth) return { retry: false };
      if (next === undefined) {
        // Every model in the chain failed on this pass (or switching is not possible).
        if (mode === "stop" && streak.chain.length > 1) return { retry: false };
        streak.passes += 1;
        delay = exponentialDelay(cooldownMs, streak.passes);
        const first = streak.chain[0];
        if (mode !== "retry-last" && first !== undefined && !sameModel(first, failed)) {
          if (await switchModel(sessionID, first)) next = first;
          if (!isCurrent(sessionID, epoch)) return undefined;
        }
      }
      // Never retry a model before its shared quota may be back.
      delay = Math.max(delay, remainingCooldown(next ?? failed));
      if (next !== undefined) streak.selected = next;
      return { retry: true, delay };
    };

    const promptRegistration = await context.session.hook("prompt", async (event) => {
      // A real user prompt starts a fresh backoff sequence on the session's own
      // model and cancels everything still pending for the old one. The empty
      // prompt used to resume a failed turn must preserve the streak and epoch.
      if (event.prompt.text.trim().length === 0) return;
      invalidate(event.sessionID);
      const streak = streaks.get(event.sessionID);
      streaks.delete(event.sessionID);
      if (streak) await restoreModel(event.sessionID, streak);
    });

    const retryRegistration = await context.session.hook("retry", async (event) => {
      const auth = isAuthFailure(event.error);
      if (!(isRetryableError(event.error) || auth) || !handles(event.model)) return;
      // The quota is spent whoever spent it, so sessions left alone below count too.
      coolGroup(event.model, event.error, auth);
      const epoch = epochOf(event.sessionID);
      if (isExcluded(event.agent)) return;
      if (subagentsOnly && !(await isSubagent(event.sessionID))) return;
      // A turn whose fallback was cancelled meanwhile is not retried on its behalf.
      if (!isCurrent(event.sessionID, epoch)) {
        event.decision = { retry: false };
        return;
      }
      cancelResume(event.sessionID);
      const decision = await decide(event.sessionID, event.model, epoch, auth);
      event.decision = decision ?? { retry: false };
    });

    // A subagent launched without a model starts on the first usable fallback
    // entry. OpenCode fails the launch when the model does not resolve, hence
    // the catalogue check; anything unexpected leaves the launch untouched.
    const isListed = (entry: ModelRef, catalogue: readonly unknown[]): boolean =>
      catalogue.some((item) => {
        if (!item || typeof item !== "object") return false;
        const listed = item as CatalogModel;
        if (listed.providerID !== entry.providerID || listed.id !== entry.id) return false;
        if (listed.enabled === false || listed.capabilities?.tools === false) return false;
        if (entry.variant === undefined) return true;
        return Array.isArray(listed.variants) &&
          listed.variants.some((variant) => (typeof variant === "string" ? variant : variant?.id) === entry.variant);
      });

    const pin = async (event: ToolEvent) => {
      if (event.tool !== "subagent") return;
      const input = event.input;
      if (!input || typeof input !== "object" || Array.isArray(input)) return;
      const { agent, model, sessionID } = input as Record<string, unknown>;
      if (typeof agent !== "string" || isExcluded(agent)) return;
      // A follow-up (sessionID) or an explicit model is the caller's choice.
      if ((model !== undefined && model !== "") || (sessionID !== undefined && sessionID !== "")) return;
      const catalogue = (await context.model?.list())?.data;
      if (disposed || !Array.isArray(catalogue)) return;
      let entry: ModelRef | undefined;
      for (const candidate of fallbacks) {
        if (remainingCooldown(candidate) > 0 || !isListed(candidate, catalogue)) continue;
        if (hasFingerprint(candidate)) {
          const matches = await keyMatches(candidate);
          if (disposed) return;
          if (!matches || remainingCooldown(candidate) > 0) continue;
        }
        entry = candidate;
        break;
      }
      if (entry === undefined) return;
      const ref = `${entry.providerID}/${entry.id}`;
      event.input = { ...input, model: entry.variant === undefined ? ref : `${ref}#${entry.variant}` };
    };
    const toolRegistration = pinSubagents && fallbacks.length > 0 && context.tool
      ? await context.tool.hook("execute.before", async (event) => {
          try {
            await pin(event);
          } catch {
            // The launch goes ahead on whatever model it would have had.
          }
        })
      : undefined;

    // OpenCode has its own ceiling on retries and fails the turn once it is
    // reached, even when this plugin asked for another try. Such a turn is
    // resumed when the next try is due. An interrupted turn stays stopped.
    const abort = new AbortController();
    const onEvent = async (event: SessionEvent) => {
      const sessionID = event.data?.sessionID;
      if (typeof sessionID !== "string") return;
      if (event.type === "session.deleted") {
        invalidate(sessionID);
        streaks.delete(sessionID);
        return;
      }
      if (event.type === "session.execution.interrupted") {
        // The streak stays so that the next real prompt restores the
        // session's own model; only the pending work is cancelled.
        invalidate(sessionID);
        return;
      }
      if (event.type !== "session.execution.failed") return;
      const streak = streaks.get(sessionID);
      const auth = isAuthFailure(event.data?.error);
      if (!streak || !(isRetryableError(event.data?.error) || auth)) return;
      const epoch = epochOf(sessionID);
      const failed = (await currentModel(sessionID)) ?? streak.selected ?? streak.original;
      if (!isCurrent(sessionID, epoch) || !handles(failed)) return;
      // No group cooldown here: the error may belong to the model the retry hook
      // just switched away from, and `failed` may be a healthy one.
      const decision = await decide(sessionID, failed, epoch, auth);
      if (decision?.retry && isCurrent(sessionID, epoch)) scheduleResume(sessionID, decision.delay, epoch);
    };
    const watch = async (events: NonNullable<V2Context["event"]>) => {
      while (!abort.signal.aborted) {
        try {
          for await (const event of events.subscribe({ signal: abort.signal })) {
            void onEvent(event).catch(() => {});
          }
        } catch {
          // The stream broke; subscribe again below.
        }
        if (!abort.signal.aborted) await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    };
    if (context.event) void watch(context.event);

    return async () => {
      // Everything is cancelled before the first await, so no handler that
      // resumes while the registrations are disposed can start new work.
      disposed = true;
      abort.abort();
      for (const timer of resumeTimers.values()) clearTimeout(timer);
      resumeTimers.clear();
      streaks.clear();
      groupCooldowns.clear();
      epochs.clear();
      await promptRegistration.dispose();
      await retryRegistration.dispose();
      await toolRegistration?.dispose();
    };
  },
};
