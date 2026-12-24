import { afterEach, describe, expect, it, vi } from "vitest";
import plugin from "../v2.js";
import { existsSync, readFileSync } from "fs";
import { createHash } from "node:crypto";

vi.mock("fs", () => ({
  existsSync: vi.fn(),
  readFileSync: vi.fn(),
}));

/** A controllable stand-in for context.event.subscribe(). */
function eventFeed() {
  const queue: any[] = [];
  let wake: (() => void) | undefined;
  return {
    push(event: any) {
      queue.push(event);
      wake?.();
    },
    subscribe: vi.fn((options?: { signal?: AbortSignal }) => ({
      async *[Symbol.asyncIterator]() {
        let closed = false;
        options?.signal?.addEventListener("abort", () => {
          closed = true;
          wake?.();
        });
        while (!closed) {
          if (queue.length > 0) {
            yield queue.shift();
            continue;
          }
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
          wake = undefined;
        }
      },
    })),
  };
}

describe("OpenCode v2 plugin", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("exports the v2 definition shape", () => {
    expect(plugin.id).toBe("opencode-rate-limit-fallback");
    expect(plugin.setup).toBeTypeOf("function");
  });

  it("uses the configured cooldown as the base of exponential backoff", async () => {
    vi.mocked(existsSync).mockReturnValue(true);
    vi.mocked(readFileSync).mockReturnValue(JSON.stringify({
      enabled: true,
      fallbackMode: "wait",
      cooldownMs: 60000,
      fallbackModels: [],
    }));
    let retryHook: ((event: any) => Promise<void> | void) | undefined;
    const promptDispose = vi.fn();
    const retryDispose = vi.fn();
    const cleanup = await plugin.setup({
      location: { directory: "/test" },
      session: {
        hook: vi.fn(async (name, callback) => {
          if (name === "retry") retryHook = callback;
          return { dispose: name === "retry" ? retryDispose : promptDispose };
        }),
        prompt: vi.fn(),
      },
    });

    const event = {
      sessionID: "session-1",
      attempt: 1,
      error: { type: "provider", message: "Rate limit exceeded", status: 429 },
      decision: { retry: false },
    };
    await retryHook?.(event);
    expect(event.decision).toEqual({ retry: true, delay: 60000 });

    const secondEvent = { ...event, attempt: 2, decision: { retry: false } };
    await retryHook?.(secondEvent);
    expect(secondEvent.decision).toEqual({ retry: true, delay: 120000 });

    await cleanup?.();
    expect(promptDispose).toHaveBeenCalledOnce();
    expect(retryDispose).toHaveBeenCalledOnce();
  });

  it("caps backoff at one hour and resets it for a new user prompt", async () => {
    vi.mocked(existsSync).mockReturnValue(true);
    vi.mocked(readFileSync).mockReturnValue(JSON.stringify({
      enabled: true,
      fallbackMode: "wait",
      cooldownMs: 60000,
      fallbackModels: [],
    }));
    let promptHook: ((event: any) => void) | undefined;
    let retryHook: ((event: any) => Promise<void> | void) | undefined;
    const cleanup = await plugin.setup({
      location: { directory: "/test" },
      session: {
        hook: vi.fn(async (name, callback) => {
          if (name === "prompt") promptHook = callback;
          if (name === "retry") retryHook = callback;
          return { dispose: vi.fn() };
        }),
        prompt: vi.fn(),
      },
    });

    let event: any;
    for (let attempt = 1; attempt <= 8; attempt += 1) {
      event = {
        sessionID: "session-1",
        attempt,
        error: { status: 429, message: "Rate limit exceeded" },
        decision: { retry: false },
      };
      await retryHook?.(event);
    }
    expect(event.decision).toEqual({ retry: true, delay: 3600000 });

    promptHook?.({ sessionID: "session-1", prompt: { text: "" } });
    event = {
      sessionID: "session-1",
      attempt: 1,
      error: { status: 429, message: "Rate limit exceeded" },
      decision: { retry: false },
    };
    await retryHook?.(event);
    expect(event.decision).toEqual({ retry: true, delay: 3600000 });

    promptHook?.({ sessionID: "session-1", prompt: { text: "new request" } });
    event = {
      sessionID: "session-1",
      attempt: 1,
      error: { status: 429, message: "Rate limit exceeded" },
      decision: { retry: false },
    };
    await retryHook?.(event);
    expect(event.decision).toEqual({ retry: true, delay: 60000 });

    await cleanup?.();
  });

  it("resumes a terminal rate-limit failure after cooldown", async () => {
    vi.useFakeTimers();
    vi.mocked(existsSync).mockReturnValue(true);
    vi.mocked(readFileSync).mockReturnValue(JSON.stringify({
      enabled: true,
      fallbackMode: "wait",
      cooldownMs: 1000,
      fallbackModels: [],
    }));
    let retryHook: ((event: any) => Promise<void> | void) | undefined;
    const prompt = vi.fn().mockResolvedValue(undefined);
    const events = eventFeed();
    const cleanup = await plugin.setup({
      location: { directory: "/test" },
      session: {
        hook: vi.fn(async (name, callback) => {
          if (name === "retry") retryHook = callback;
          return { dispose: vi.fn() };
        }),
        prompt,
      },
      event: events,
    });
    const error = { status: 429, message: "Rate limit exceeded" };

    await retryHook?.({ sessionID: "session-1", attempt: 2, error, decision: { retry: false } });
    // OpenCode's own retry ceiling ends the turn despite the retry request.
    events.push({ type: "session.execution.failed", data: { sessionID: "session-1", error } });
    await vi.advanceTimersByTimeAsync(1999);
    expect(prompt).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(prompt).toHaveBeenCalledWith({ sessionID: "session-1", text: "", resume: true });

    await cleanup?.();
  });

  it("waits out a provider-internal 'Endpoint is unavailable' error", async () => {
    vi.mocked(existsSync).mockReturnValue(true);
    vi.mocked(readFileSync).mockReturnValue(JSON.stringify({
      enabled: true,
      fallbackMode: "wait",
      cooldownMs: 60000,
      fallbackModels: [],
    }));
    let retryHook: ((event: any) => Promise<void> | void) | undefined;
    const cleanup = await plugin.setup({
      location: { directory: "/test" },
      session: {
        hook: vi.fn(async (name, callback) => {
          if (name === "retry") retryHook = callback;
          return { dispose: vi.fn() };
        }),
        prompt: vi.fn(),
      },
    });

    const event = {
      sessionID: "session-1",
      attempt: 2,
      error: {
        type: "provider.internal",
        message: "Error from provider (Console Go): Upstream request failed: Endpoint is unavailable.",
      },
      decision: { retry: true, delay: 2000 },
    };
    await retryHook?.(event);
    expect(event.decision).toEqual({ retry: true, delay: 60000 });

    const secondEvent = { ...event, attempt: 3, decision: { retry: false } };
    await retryHook?.(secondEvent);
    expect(secondEvent.decision).toEqual({ retry: true, delay: 120000 });

    await cleanup?.();
  });

  it("resumes a terminal provider-internal failure after cooldown", async () => {
    vi.useFakeTimers();
    vi.mocked(existsSync).mockReturnValue(true);
    vi.mocked(readFileSync).mockReturnValue(JSON.stringify({
      enabled: true,
      fallbackMode: "wait",
      cooldownMs: 1000,
      fallbackModels: [],
    }));
    let retryHook: ((event: any) => Promise<void> | void) | undefined;
    const prompt = vi.fn().mockResolvedValue(undefined);
    const events = eventFeed();
    const cleanup = await plugin.setup({
      location: { directory: "/test" },
      session: {
        hook: vi.fn(async (name, callback) => {
          if (name === "retry") retryHook = callback;
          return { dispose: vi.fn() };
        }),
        prompt,
      },
      event: events,
    });
    const error = {
      type: "provider.internal",
      message: "Error from provider (Console Go): Upstream request failed: Endpoint is unavailable.",
    };

    await retryHook?.({ sessionID: "session-1", attempt: 2, error, decision: { retry: false } });
    // OpenCode's own retry ceiling ends the turn despite the retry request.
    events.push({ type: "session.execution.failed", data: { sessionID: "session-1", error } });
    await vi.advanceTimersByTimeAsync(1999);
    expect(prompt).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(prompt).toHaveBeenCalledWith({ sessionID: "session-1", text: "", resume: true });

    await cleanup?.();
  });

  it("does not resume an interrupted turn or a failure it was not retrying", async () => {
    vi.useFakeTimers();
    vi.mocked(existsSync).mockReturnValue(true);
    vi.mocked(readFileSync).mockReturnValue(JSON.stringify({
      enabled: true,
      fallbackMode: "wait",
      cooldownMs: 1000,
      fallbackModels: [],
    }));
    let retryHook: ((event: any) => Promise<void> | void) | undefined;
    const prompt = vi.fn().mockResolvedValue(undefined);
    const events = eventFeed();
    const cleanup = await plugin.setup({
      location: { directory: "/test" },
      session: {
        hook: vi.fn(async (name, callback) => {
          if (name === "retry") retryHook = callback;
          return { dispose: vi.fn() };
        }),
        prompt,
      },
      event: events,
    });
    const rateLimit = { status: 429, message: "Rate limit exceeded" };

    // never retried by this plugin
    events.push({ type: "session.execution.failed", data: { sessionID: "session-2", error: rateLimit } });
    // retried, then stopped by the user (or a bot giving up)
    await retryHook?.({ sessionID: "session-1", attempt: 2, error: rateLimit, decision: { retry: false } });
    events.push({ type: "session.execution.interrupted", data: { sessionID: "session-1", reason: "user" } });
    // retried, then failed for an unrelated reason
    await retryHook?.({ sessionID: "session-3", attempt: 2, error: rateLimit, decision: { retry: false } });
    events.push({ type: "session.execution.failed", data: { sessionID: "session-3", error: { status: 401, message: "Invalid API key" } } });
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);

    expect(prompt).not.toHaveBeenCalled();
    await cleanup?.();
  });

  it("registers nothing without a config file, like 2.0.3", async () => {
    vi.mocked(existsSync).mockReturnValue(false);
    const hook = vi.fn(async () => ({ dispose: vi.fn() }));
    const cleanup = await plugin.setup({ location: { directory: "/test" }, session: { hook, prompt: vi.fn() } });
    expect(hook).not.toHaveBeenCalled();
    expect(cleanup).toBeUndefined();
  });

  it("registers nothing for a cycle config without fallback models, like 2.0.3", async () => {
    vi.mocked(existsSync).mockReturnValue(true);
    vi.mocked(readFileSync).mockReturnValue(JSON.stringify({ enabled: true, fallbackMode: "cycle", fallbackModels: [] }));
    const hook = vi.fn(async () => ({ dispose: vi.fn() }));
    await plugin.setup({ location: { directory: "/test" }, session: { hook, prompt: vi.fn() } });
    expect(hook).not.toHaveBeenCalled();
  });

  describe("model fallback", () => {
    const GLM = { providerID: "opencode", id: "glm-5.3-flash-free" };
    const DEEPSEEK = { providerID: "opencode", id: "deepseek-v4.1-flash-free" };
    const OTHER = { providerID: "opencode-go", id: "kimi-k3" };

    async function setupFallback(fallbackMode: string, sessionModel: { providerID: string; id: string } = GLM, extra: Record<string, unknown> = {}) {
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFileSync).mockReturnValue(JSON.stringify({
        enabled: true,
        fallbackMode,
        cooldownMs: 60000,
        fallbackModels: [
          { providerID: GLM.providerID, modelID: GLM.id },
          { providerID: DEEPSEEK.providerID, modelID: DEEPSEEK.id },
        ],
        ...extra,
      }));
      const hooks: Record<string, (event: any) => Promise<void> | void> = {};
      let current = sessionModel;
      const switchModel = vi.fn(async ({ model }: { model: typeof GLM }) => {
        current = model;
      });
      const get = vi.fn(async () => ({ model: current }));
      const prompt = vi.fn().mockResolvedValue(undefined);
      const events = eventFeed();
      const cleanup = await plugin.setup({
        location: { directory: "/test" },
        session: {
          hook: vi.fn(async (name, callback) => {
            hooks[name] = callback;
            return { dispose: vi.fn() };
          }),
          prompt,
          switchModel,
          get,
        },
        event: events,
      } as any);
      const fail = async (attempt: number, message = "Rate limit exceeded") => {
        const event = {
          sessionID: "session-1",
          model: current,
          attempt,
          error: { status: 429, message },
          decision: { retry: true, delay: 2000 } as any,
        };
        await hooks.retry(event);
        return event.decision;
      };
      const userPrompt = (text: string) => hooks.prompt({ sessionID: "session-1", prompt: { text } });
      const retry = (event: any) => hooks.retry(event);
      return { switchModel, get, prompt, events, fail, retry, userPrompt, cleanup, model: () => current };
    }

    it("switches to the next model in the chain and retries almost at once", async () => {
      const t = await setupFallback("cycle");
      expect(await t.fail(2)).toEqual({ retry: true, delay: 1000 });
      expect(t.switchModel).toHaveBeenCalledWith({ sessionID: "session-1", model: DEEPSEEK });
      expect(t.model()).toEqual(DEEPSEEK);
      await t.cleanup?.();
    });

    it("does not use a project file's fallback models when a personal file exists", async () => {
      const home = "/home/personal";
      const originalHome = process.env.HOME;
      const originalXdg = process.env.XDG_CONFIG_HOME;
      process.env.HOME = home;
      process.env.XDG_CONFIG_HOME = `${home}/.config`;
      const files: Record<string, unknown> = {
        [`${home}/.opencode/rate-limit-fallback.json`]: {
          fallbackModels: [
            { providerID: GLM.providerID, modelID: GLM.id },
            { providerID: DEEPSEEK.providerID, modelID: DEEPSEEK.id },
          ],
        },
        "/test/.opencode/rate-limit-fallback.json": {
          fallbackModels: [
            { providerID: GLM.providerID, modelID: GLM.id },
            { providerID: OTHER.providerID, modelID: OTHER.id },
          ],
        },
      };
      vi.mocked(existsSync).mockImplementation((path) => String(path) in files);
      vi.mocked(readFileSync).mockImplementation((path) => JSON.stringify(files[String(path)]) as never);
      const hooks: Record<string, (event: any) => Promise<void> | void> = {};
      const switchModel = vi.fn().mockResolvedValue(undefined);
      try {
        const cleanup = await plugin.setup({
          location: { directory: "/test" },
          session: {
            hook: vi.fn(async (name, callback) => {
              hooks[name] = callback;
              return { dispose: vi.fn() };
            }),
            prompt: vi.fn().mockResolvedValue(undefined),
            switchModel,
            get: vi.fn(async () => ({ model: GLM })),
          },
          event: eventFeed(),
        } as any);
        await hooks.retry({
          sessionID: "session-1",
          model: GLM,
          attempt: 2,
          error: { status: 429, message: "Rate limit exceeded" },
          decision: { retry: true, delay: 2000 } as any,
        });
        expect(switchModel).toHaveBeenCalledWith({ sessionID: "session-1", model: DEEPSEEK });
        expect(switchModel).not.toHaveBeenCalledWith({ sessionID: "session-1", model: expect.objectContaining({ id: OTHER.id }) });
        await cleanup?.();
      } finally {
        if (originalHome === undefined) delete process.env.HOME; else process.env.HOME = originalHome;
        if (originalXdg === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = originalXdg;
      }
    });

    it("also falls back on a provider-internal 'Endpoint is unavailable' error", async () => {
      const t = await setupFallback("cycle");
      expect(await t.fail(2, "Upstream request failed: Endpoint is unavailable.")).toEqual({ retry: true, delay: 1000 });
      expect(t.model()).toEqual(DEEPSEEK);
      await t.cleanup?.();
    });

    it("leaves non-retryable errors to OpenCode", async () => {
      const t = await setupFallback("cycle");
      const event = {
        sessionID: "session-1",
        model: GLM,
        attempt: 2,
        error: { status: 401, message: "Invalid API key" },
        decision: { retry: false },
      };
      await t.retry(event);
      expect(event.decision).toEqual({ retry: false });
      expect(t.switchModel).not.toHaveBeenCalled();
      await t.cleanup?.();
    });

    it("cycle: once every model failed, goes back to the session's model with exponential backoff", async () => {
      const t = await setupFallback("cycle");
      expect(await t.fail(2)).toEqual({ retry: true, delay: 1000 }); // GLM -> DeepSeek
      expect(await t.fail(3)).toEqual({ retry: true, delay: 60000 }); // DeepSeek failed too -> GLM after cooldown
      expect(t.model()).toEqual(GLM);
      expect(await t.fail(4)).toEqual({ retry: true, delay: 1000 }); // GLM -> DeepSeek again
      expect(t.model()).toEqual(DEEPSEEK);
      expect(await t.fail(5)).toEqual({ retry: true, delay: 120000 }); // second full pass doubles the wait
      expect(t.model()).toEqual(GLM);
      await t.cleanup?.();
    });

    it("retry-last: stays on the last fallback and backs off", async () => {
      const t = await setupFallback("retry-last");
      await t.fail(2);
      expect(await t.fail(3)).toEqual({ retry: true, delay: 60000 });
      expect(t.model()).toEqual(DEEPSEEK);
      expect(await t.fail(4)).toEqual({ retry: true, delay: 120000 });
      expect(t.model()).toEqual(DEEPSEEK);
      expect(t.switchModel).toHaveBeenCalledTimes(1);
      await t.cleanup?.();
    });

    it("stop: gives the turn up once every model failed", async () => {
      const t = await setupFallback("stop");
      await t.fail(2);
      expect(await t.fail(3)).toEqual({ retry: false });
      await t.cleanup?.();
    });

    it("restores the session's own model on the next user prompt", async () => {
      const t = await setupFallback("cycle");
      await t.fail(2);
      expect(t.model()).toEqual(DEEPSEEK);
      await t.userPrompt("");
      expect(t.model()).toEqual(DEEPSEEK); // the automatic resume keeps the fallback
      await t.userPrompt("next request");
      expect(t.model()).toEqual(GLM);
      // and the streak starts over: GLM failing again switches straight to DeepSeek
      expect(await t.fail(2)).toEqual({ retry: true, delay: 1000 });
      expect(t.model()).toEqual(DEEPSEEK);
      await t.cleanup?.();
    });

    it("does not override a model someone else picked after the fallback", async () => {
      const t = await setupFallback("cycle");
      await t.fail(2);
      t.get.mockResolvedValueOnce({ model: OTHER });
      t.switchModel.mockClear();
      await t.userPrompt("next request");
      expect(t.switchModel).not.toHaveBeenCalled();
      await t.cleanup?.();
    });

    it("leaves a session whose model is not in the chain to OpenCode by default", async () => {
      const t = await setupFallback("cycle", OTHER);
      expect(await t.fail(2)).toEqual({ retry: true, delay: 2000 }); // OpenCode's own decision, untouched
      expect(t.switchModel).not.toHaveBeenCalled();
      // and a turn OpenCode gives up on is not resumed
      vi.useFakeTimers();
      t.events.push({ type: "session.execution.failed", data: { sessionID: "session-1", error: { status: 429, message: "Rate limit exceeded" } } });
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(t.prompt).not.toHaveBeenCalled();
      await t.cleanup?.();
    });

    it("does not resume a turn that ended on a model outside the chain", async () => {
      vi.useFakeTimers();
      const t = await setupFallback("cycle");
      await t.fail(2); // GLM -> DeepSeek: a streak exists
      t.get.mockResolvedValue({ model: OTHER }); // then someone picks a model outside the chain
      t.events.push({ type: "session.execution.failed", data: { sessionID: "session-1", error: { status: 429, message: "Rate limit exceeded" } } });
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(t.prompt).not.toHaveBeenCalled();
      await t.cleanup?.();
    });

    it("otherModels \"wait\": waits on the same model when the session's model is not in the chain", async () => {
      const t = await setupFallback("cycle", OTHER, { otherModels: "wait" });
      expect(await t.fail(2)).toEqual({ retry: true, delay: 60000 });
      expect(await t.fail(3)).toEqual({ retry: true, delay: 120000 });
      expect(t.switchModel).not.toHaveBeenCalled();
      expect(t.model()).toEqual(OTHER);
      await t.cleanup?.();
    });

    it("otherModels \"wait\" does not change how chain models fall back", async () => {
      const t = await setupFallback("cycle", GLM, { otherModels: "wait" });
      expect(await t.fail(2)).toEqual({ retry: true, delay: 1000 });
      expect(t.model()).toEqual(DEEPSEEK);
      await t.cleanup?.();
    });

    it("starts from the session's position in the chain", async () => {
      const t = await setupFallback("cycle", DEEPSEEK);
      expect(await t.fail(2)).toEqual({ retry: true, delay: 60000 });
      expect(t.switchModel).not.toHaveBeenCalled();
      await t.cleanup?.();
    });

    it("waits instead when the model switch is rejected", async () => {
      const t = await setupFallback("cycle");
      t.switchModel.mockRejectedValueOnce(new Error("session not found"));
      expect(await t.fail(2)).toEqual({ retry: true, delay: 60000 });
      await t.cleanup?.();
    });

    it("wait mode never switches models", async () => {
      const t = await setupFallback("wait");
      expect(await t.fail(2)).toEqual({ retry: true, delay: 60000 });
      expect(t.switchModel).not.toHaveBeenCalled();
      await t.cleanup?.();
    });

    it("matches a reasoning-effort variant and carries it onto the same-model fallback", async () => {
      const PLAN = { providerID: "zai-coding-plan", id: "glm-5.3" };
      const PAYG = { providerID: "zai", id: "glm-5.3" };
      const FLASH = { providerID: "zai-coding-plan", id: "glm-5.3-flash" };
      const t = await setupFallback("cycle", { ...PLAN, variant: "high" }, {
        fallbackModels: [
          { providerID: PLAN.providerID, modelID: PLAN.id },
          { providerID: PAYG.providerID, modelID: PAYG.id },
          { providerID: FLASH.providerID, modelID: FLASH.id },
        ],
      });
      expect(await t.fail(2)).toEqual({ retry: true, delay: 1000 });
      expect(t.switchModel).toHaveBeenCalledWith({ sessionID: "session-1", model: { ...PAYG, variant: "high" } });
      expect(t.model()).toEqual({ ...PAYG, variant: "high" });
      await t.cleanup?.();
    });

    it("does not carry the variant onto a different-model fallback", async () => {
      const PLAN = { providerID: "zai-coding-plan", id: "glm-5.3" };
      const PAYG = { providerID: "zai", id: "glm-5.3" };
      const FLASH = { providerID: "zai-coding-plan", id: "glm-5.3-flash" };
      const t = await setupFallback("cycle", { ...PLAN, variant: "high" }, {
        fallbackModels: [
          { providerID: PLAN.providerID, modelID: PLAN.id },
          { providerID: PAYG.providerID, modelID: PAYG.id },
          { providerID: FLASH.providerID, modelID: FLASH.id },
        ],
      });
      await t.fail(2); // glm-5.3#high -> zai/glm-5.3#high
      expect(t.model()).toEqual({ ...PAYG, variant: "high" });
      await t.fail(3); // zai/glm-5.3#high -> flash (variant is not carried)
      expect(t.model()).toEqual(FLASH);
      await t.cleanup?.();
    });

    it("resumes a turn OpenCode failed at its retry ceiling, on the next model", async () => {
      vi.useFakeTimers();
      const t = await setupFallback("cycle");
      await t.fail(2); // GLM -> DeepSeek
      t.events.push({ type: "session.execution.failed", data: { sessionID: "session-1", error: { status: 429, message: "Rate limit exceeded" } } });
      await vi.advanceTimersByTimeAsync(0);
      expect(t.model()).toEqual(GLM); // DeepSeek counted as failed: back to GLM after the cooldown
      await vi.advanceTimersByTimeAsync(59999);
      expect(t.prompt).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(t.prompt).toHaveBeenCalledWith({ sessionID: "session-1", text: "", resume: true });
      await t.cleanup?.();
    });

    it("a new user prompt cancels a pending resume", async () => {
      vi.useFakeTimers();
      const t = await setupFallback("cycle");
      await t.fail(2);
      t.events.push({ type: "session.execution.failed", data: { sessionID: "session-1", error: { status: 429, message: "Rate limit exceeded" } } });
      await vi.advanceTimersByTimeAsync(0);
      await t.userPrompt("never mind, do this instead");
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(t.prompt).not.toHaveBeenCalled();
      await t.cleanup?.();
    });

    // Cancellation (#43): Stop, a new prompt, deletion and unloading must also
    // reach work that is already scheduled or suspended in an await, because
    // clearing the timers present at that moment does not stop a handler that
    // schedules a new one when it resumes.

    /** Make the next call of `mock` wait until the returned release() runs. */
    function holdNextCall(mock: any, result: () => unknown) {
      let release: (() => void) | undefined;
      mock.mockImplementationOnce(() => new Promise((resolve) => {
        release = () => resolve(result());
      }));
      return () => release?.();
    }

    const rateLimited = { status: 429, message: "Rate limit exceeded" };

    it("an interruption cancels a resume that is already scheduled", async () => {
      vi.useFakeTimers();
      const t = await setupFallback("cycle");
      await t.fail(2);
      t.events.push({ type: "session.execution.failed", data: { sessionID: "session-1", error: rateLimited } });
      await vi.advanceTimersByTimeAsync(0);
      t.events.push({ type: "session.execution.interrupted", data: { sessionID: "session-1" } });
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(t.prompt).not.toHaveBeenCalled();
      await t.cleanup?.();
    });

    it("an interruption in another session leaves this session's resume in place", async () => {
      vi.useFakeTimers();
      const t = await setupFallback("cycle");
      await t.fail(2);
      t.events.push({ type: "session.execution.failed", data: { sessionID: "session-1", error: rateLimited } });
      await vi.advanceTimersByTimeAsync(0);
      t.events.push({ type: "session.execution.interrupted", data: { sessionID: "session-2" } });
      await vi.advanceTimersByTimeAsync(60000);
      expect(t.prompt).toHaveBeenCalledWith({ sessionID: "session-1", text: "", resume: true });
      await t.cleanup?.();
    });

    it("a new prompt stops a failure handler still waiting for the session's model", async () => {
      vi.useFakeTimers();
      const t = await setupFallback("cycle");
      await t.fail(2); // GLM -> DeepSeek
      const release = holdNextCall(t.get, () => ({ model: t.model() }));
      t.events.push({ type: "session.execution.failed", data: { sessionID: "session-1", error: rateLimited } });
      await vi.advanceTimersByTimeAsync(0);
      await t.userPrompt("a different task"); // puts the session back on GLM
      release();
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(t.prompt).not.toHaveBeenCalled();
      expect(t.switchModel).toHaveBeenCalledTimes(2);
      expect(t.model()).toEqual(GLM);
      await t.cleanup?.();
    });

    it("deleting the session stops a failure handler still waiting for the session's model", async () => {
      vi.useFakeTimers();
      const t = await setupFallback("cycle");
      await t.fail(2);
      const release = holdNextCall(t.get, () => ({ model: t.model() }));
      t.events.push({ type: "session.execution.failed", data: { sessionID: "session-1", error: rateLimited } });
      await vi.advanceTimersByTimeAsync(0);
      t.events.push({ type: "session.deleted", data: { sessionID: "session-1" } });
      await vi.advanceTimersByTimeAsync(0);
      release();
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(t.prompt).not.toHaveBeenCalled();
      expect(t.switchModel).toHaveBeenCalledTimes(1);
      await t.cleanup?.();
    });

    it("unloading stops a failure handler still waiting for the session's model", async () => {
      vi.useFakeTimers();
      const t = await setupFallback("cycle");
      await t.fail(2);
      const release = holdNextCall(t.get, () => ({ model: t.model() }));
      t.events.push({ type: "session.execution.failed", data: { sessionID: "session-1", error: rateLimited } });
      await vi.advanceTimersByTimeAsync(0);
      await t.cleanup?.();
      release();
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(t.prompt).not.toHaveBeenCalled();
      expect(t.switchModel).toHaveBeenCalledTimes(1);
    });

    it("a new prompt during the retry decision does not ask OpenCode to retry the old turn", async () => {
      const t = await setupFallback("cycle");
      const release = holdNextCall(t.switchModel, () => undefined);
      const decision = t.fail(2); // suspended while switching GLM -> DeepSeek
      await Promise.resolve();
      await t.userPrompt("a different task");
      release();
      expect(await decision).toEqual({ retry: false });
      await t.cleanup?.();
    });

    it("a fresh prompt after an interruption starts a new fallback sequence", async () => {
      const t = await setupFallback("cycle");
      await t.fail(2); // GLM -> DeepSeek
      t.events.push({ type: "session.execution.interrupted", data: { sessionID: "session-1" } });
      await new Promise((resolve) => setTimeout(resolve, 0)); // let the event handler run first
      await t.userPrompt("try again"); // back on GLM
      expect(await t.fail(2)).toEqual({ retry: true, delay: 1000 });
      expect(t.model()).toEqual(DEEPSEEK);
      await t.cleanup?.();
    });
  });

  describe("quota groups and session scope", () => {
    const GLM = { providerID: "opencode", id: "glm-5.3-flash-free" };
    const DEEPSEEK = { providerID: "opencode", id: "deepseek-v4.1-flash-free" };
    const KIMI = { providerID: "opencode-go", id: "kimi-k3" };
    const entry = (model: { providerID: string; id: string }, group?: string) => ({
      providerID: model.providerID,
      modelID: model.id,
      ...(group === undefined ? {} : { group }),
    });
    const GROUPED = { fallbackModels: [entry(GLM, "zen"), entry(DEEPSEEK, "zen"), entry(KIMI, "go")] };
    const QUOTA = { status: 429, message: "Rate limit exceeded" };
    const TRANSIENT = { message: "Upstream request failed: Endpoint is unavailable." };

    const CATALOGUE = [
      { providerID: GLM.providerID, id: GLM.id, variants: [{ id: "high" }, "low"] },
      { providerID: DEEPSEEK.providerID, id: DEEPSEEK.id },
      { providerID: KIMI.providerID, id: KIMI.id, variants: [] },
    ];

    async function setup(extra: Record<string, unknown> = GROUPED, fallbackMode = "cycle", withTool = false, host: object = {}) {
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFileSync).mockReturnValue(JSON.stringify({
        enabled: true,
        fallbackMode,
        cooldownMs: 60000,
        ...extra,
      }));
      const hooks: Record<string, (event: any) => Promise<void> | void> = {};
      const switchModel = vi.fn(async () => undefined);
      const get = vi.fn(async () => ({ model: GLM }));
      const prompt = vi.fn().mockResolvedValue(undefined);
      const events = eventFeed();
      const toolDispose = vi.fn();
      const toolHook = vi.fn(async (_name: string, callback: any) => {
        hooks["execute.before"] = callback;
        return { dispose: toolDispose };
      });
      // The host answers { location, data }, not a bare array.
      const list = vi.fn(async (): Promise<any> => ({ data: CATALOGUE }));
      const cleanup = await plugin.setup({
        location: { directory: "/test" },
        session: {
          hook: vi.fn(async (name, callback) => {
            hooks[name] = callback;
            return { dispose: vi.fn() };
          }),
          prompt,
          switchModel,
          get,
        },
        event: events,
        ...(withTool ? { tool: { hook: toolHook }, model: { list } } : {}),
        ...host,
      } as any);
      const event = (sessionID: string, error: object, extra: object = {}) => ({
        sessionID,
        model: GLM,
        attempt: 2,
        error,
        decision: { retry: true, delay: 2000 } as any,
        ...extra,
      });
      // Runs the retry hook for `model` failing in `sessionID` and returns the decision.
      const fail = async (sessionID: string, error: object, model = GLM, extraEvent: object = {}) => {
        const e = event(sessionID, error, { model, ...extraEvent });
        await hooks.retry(e);
        return e.decision;
      };
      const userPrompt = (sessionID: string, text: string) => hooks.prompt({ sessionID, prompt: { text } });
      // Launches a subagent through the execute.before hook; returns the input the tool would run with.
      const launch = async (input: unknown, tool = "subagent") => {
        const e = { tool, agent: "build", sessionID: "parent", input };
        await hooks["execute.before"](e);
        return e.input;
      };
      return { switchModel, get, prompt, events, fail, event, retry: hooks.retry, userPrompt, cleanup, launch, hooks, list, toolHook, toolDispose };
    }

    it("a quota failure skips a same-group entry and picks the next group", async () => {
      const t = await setup();
      expect(await t.fail("s1", QUOTA)).toEqual({ retry: true, delay: 1000 });
      expect(t.switchModel).toHaveBeenCalledTimes(1);
      expect(t.switchModel).toHaveBeenCalledWith({ sessionID: "s1", model: KIMI });
      await t.cleanup?.();
    });

    it("shares the group cooldown with other sessions until it expires", async () => {
      vi.useFakeTimers();
      const t = await setup();
      await t.fail("s1", QUOTA); // cools "zen" for 60s
      expect(await t.fail("s2", TRANSIENT)).toEqual({ retry: true, delay: 1000 });
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s2", model: KIMI });
      await vi.advanceTimersByTimeAsync(59999);
      await t.fail("s3", TRANSIENT);
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s3", model: KIMI });
      await vi.advanceTimersByTimeAsync(1);
      await t.fail("s4", TRANSIENT);
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s4", model: DEEPSEEK });
      await t.cleanup?.();
    });

    it("does not cool the group on a transient error", async () => {
      const t = await setup();
      expect(await t.fail("s1", TRANSIENT)).toEqual({ retry: true, delay: 1000 });
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s1", model: DEEPSEEK });
      await t.fail("s2", { message: "Please try again later" });
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s2", model: DEEPSEEK });
      await t.fail("s3", { message: "Rate limit exceeded, try again later" }); // this one is a quota error
      await t.fail("s4", TRANSIENT);
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s4", model: KIMI });
      await t.cleanup?.();
    });

    it("never cools a model without a group", async () => {
      const t = await setup({ fallbackModels: [entry(GLM), entry(DEEPSEEK)] });
      await t.fail("s1", QUOTA);
      await t.fail("s2", TRANSIENT);
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s2", model: DEEPSEEK });
      await t.cleanup?.();
    });

    it("treats a blank or non-string group as absent", async () => {
      const t = await setup({
        fallbackModels: [{ ...entry(GLM), group: "  " }, { ...entry(DEEPSEEK), group: 7 }],
      });
      await t.fail("s1", QUOTA);
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s1", model: DEEPSEEK });
      await t.cleanup?.();
    });

    it("ignores the variant when looking up the group of the failed model", async () => {
      const t = await setup();
      await t.fail("s1", QUOTA, { ...GLM, variant: "high" } as any);
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s1", model: KIMI });
      await t.cleanup?.();
    });

    it("extends the cooldown with retryAfterMs and caps it at one hour", async () => {
      vi.useFakeTimers();
      const t = await setup();
      await t.fail("s1", { ...QUOTA, retryAfterMs: 5 * 60000 });
      await vi.advanceTimersByTimeAsync(5 * 60000 - 1);
      await t.fail("s2", TRANSIENT);
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s2", model: KIMI });
      await vi.advanceTimersByTimeAsync(1);
      await t.fail("s3", TRANSIENT);
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s3", model: DEEPSEEK });

      await t.fail("s4", { ...QUOTA, retryAfterMs: 10 * 3600000 });
      await vi.advanceTimersByTimeAsync(3600000 - 1);
      await t.fail("s5", TRANSIENT);
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s5", model: KIMI });
      await vi.advanceTimersByTimeAsync(1);
      await t.fail("s6", TRANSIENT);
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s6", model: DEEPSEEK });
      await t.cleanup?.();
    });

    it("never shortens a recorded cooldown and ignores an unusable retryAfterMs", async () => {
      vi.useFakeTimers();
      const t = await setup();
      await t.fail("s1", { ...QUOTA, retryAfterMs: 5 * 60000 });
      await t.fail("s2", { ...QUOTA, retryAfterMs: 1000 });
      await vi.advanceTimersByTimeAsync(2 * 60000);
      await t.fail("s3", TRANSIENT);
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s3", model: KIMI });
      await vi.advanceTimersByTimeAsync(3 * 60000);
      for (const retryAfterMs of [Number.NaN, -5, Number.POSITIVE_INFINITY]) {
        await t.fail(`bad-${retryAfterMs}`, { ...QUOTA, retryAfterMs });
        await vi.advanceTimersByTimeAsync(60000);
        await t.fail(`after-${retryAfterMs}`, TRANSIENT);
        expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: `after-${retryAfterMs}`, model: DEEPSEEK });
      }
      await t.cleanup?.();
    });

    it("cycle waits at least the remaining cooldown once every remaining group is cooling", async () => {
      // The delay is derived from two clock reads, so one elapsed millisecond would change it.
      vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
      const t = await setup({ fallbackModels: [entry(GLM, "zen"), entry(DEEPSEEK, "zen")] });
      expect(await t.fail("s1", { ...QUOTA, retryAfterMs: 5 * 60000 })).toEqual({ retry: true, delay: 5 * 60000 });
      expect(t.switchModel).not.toHaveBeenCalled();
      await t.cleanup?.();
    });

    it("stop gives up once every remaining group is cooling", async () => {
      const t = await setup({ fallbackModels: [entry(GLM, "zen"), entry(DEEPSEEK, "zen")] }, "stop");
      expect(await t.fail("s1", QUOTA)).toEqual({ retry: false });
      expect(t.switchModel).not.toHaveBeenCalled();
      await t.cleanup?.();
    });

    it("waits instead of trying further entries when the switch is rejected", async () => {
      const t = await setup();
      t.switchModel.mockRejectedValueOnce(new Error("session not found"));
      expect(await t.fail("s1", QUOTA)).toEqual({ retry: true, delay: 60000 });
      expect(t.switchModel).toHaveBeenCalledTimes(1);
      await t.cleanup?.();
    });

    it("a failed turn does not cool the group of the model just switched to", async () => {
      vi.useFakeTimers();
      const t = await setup({ fallbackModels: [entry(GLM, "zen"), entry(KIMI, "go"), entry(DEEPSEEK)] });
      await t.fail("s1", QUOTA); // GLM -> Kimi, "zen" cooled
      t.get.mockResolvedValue({ model: KIMI });
      // OpenCode's retry ceiling ends the turn with GLM's error
      t.events.push({ type: "session.execution.failed", data: { sessionID: "s1", error: QUOTA } });
      await vi.advanceTimersByTimeAsync(0);
      await t.fail("s2", TRANSIENT);
      expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s2", model: KIMI });
      await t.cleanup?.();
    });

    describe("entry variant", () => {
      const withVariant = (model: { providerID: string; id: string }, variant: unknown, group?: string) =>
        ({ ...entry(model, group), variant });

      it("uses the entry variant instead of the one carried from the failed model", async () => {
        const t = await setup({ fallbackModels: [entry(GLM), withVariant({ providerID: "zai", id: GLM.id }, "max")] });
        await t.fail("s1", QUOTA, { ...GLM, variant: "high" } as any);
        expect(t.switchModel).toHaveBeenLastCalledWith({
          sessionID: "s1",
          model: { providerID: "zai", id: GLM.id, variant: "max" },
        });
        await t.cleanup?.();
      });

      it("still carries the failed variant onto an entry without one and onto other models as-is", async () => {
        const t = await setup({ fallbackModels: [entry(GLM), entry({ providerID: "zai", id: GLM.id }), entry(KIMI)] });
        await t.fail("s1", QUOTA, { ...GLM, variant: "high" } as any);
        expect(t.switchModel).toHaveBeenLastCalledWith({
          sessionID: "s1",
          model: { providerID: "zai", id: GLM.id, variant: "high" },
        });
        await t.cleanup?.();
      });

      it("matches the session model to an entry whatever the entry variant", async () => {
        const t = await setup({ fallbackModels: [withVariant(GLM, "low"), entry(DEEPSEEK)] });
        expect(await t.fail("s1", QUOTA, { ...GLM, variant: "high" } as any)).toEqual({ retry: true, delay: 1000 });
        expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s1", model: DEEPSEEK });
        await t.cleanup?.();
      });

      it("treats a blank or non-string variant as absent", async () => {
        const t = await setup({ fallbackModels: [entry(GLM), withVariant(DEEPSEEK, "  "), withVariant(KIMI, 5)] });
        await t.fail("s1", QUOTA);
        expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s1", model: DEEPSEEK });
        await t.fail("s2", QUOTA, DEEPSEEK);
        expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s2", model: KIMI });
        await t.cleanup?.();
      });
    });

    describe("fallbackOnAuthError", () => {
      const AUTH_ERRORS = [
        { status: 401, message: "Unauthorized" },
        { status: 402, message: "Payment required" },
        { status: 403, message: "Forbidden" },
        { type: "provider.auth", message: "bad key" },
      ];
      const ON = { ...GROUPED, fallbackOnAuthError: true };

      it("leaves 401, 402, 403 and provider.auth alone by default or when false", async () => {
        for (const extra of [GROUPED, { ...GROUPED, fallbackOnAuthError: false }]) {
          const t = await setup(extra);
          for (const error of AUTH_ERRORS) {
            expect(await t.fail("s1", error)).toEqual({ retry: true, delay: 2000 });
          }
          expect(t.switchModel).not.toHaveBeenCalled();
          await t.cleanup?.();
        }
      });

      it("switches model on each credential failure when enabled", async () => {
        for (const error of AUTH_ERRORS) {
          const t = await setup(ON);
          expect(await t.fail("s1", error)).toEqual({ retry: true, delay: 1000 });
          expect(t.switchModel).toHaveBeenCalledWith({ sessionID: "s1", model: KIMI });
          await t.cleanup?.();
        }
      });

      it("cools the group of the failed model like a quota error", async () => {
        vi.useFakeTimers();
        const t = await setup(ON);
        await t.fail("s1", AUTH_ERRORS[0]);
        await t.fail("s2", TRANSIENT);
        expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s2", model: KIMI });
        await vi.advanceTimersByTimeAsync(60000);
        await t.fail("s3", TRANSIENT);
        expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s3", model: DEEPSEEK });
        await t.cleanup?.();
      });

      it("does not cool the group when disabled", async () => {
        const t = await setup(GROUPED);
        await t.fail("s1", AUTH_ERRORS[0]);
        await t.fail("s2", TRANSIENT);
        expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s2", model: DEEPSEEK });
        await t.cleanup?.();
      });

      it("keeps the present handling of an auth status whose message matches the retryable patterns", async () => {
        const t = await setup({ ...GROUPED, fallbackOnAuthError: true }, "cycle");
        // quota text: a quota error, cools the group and may wait like before
        const only = await setup({ fallbackModels: [entry(GLM, "zen")], fallbackOnAuthError: true });
        expect(await only.fail("s1", { status: 402, message: "quota exceeded" })).toEqual({ retry: true, delay: 60000 });
        expect(await t.fail("s2", { status: 403, message: "try again later" })).toEqual({ retry: true, delay: 1000 });
        await only.cleanup?.();
        await t.cleanup?.();
      });

      it.each(["cycle", "retry-last", "stop", "wait"])("gives up in %s mode when no other model is left", async (mode) => {
        const t = await setup({ fallbackModels: [entry(GLM), entry(KIMI)], fallbackOnAuthError: true }, mode);
        const last = mode === "wait" ? GLM : KIMI;
        expect(await t.fail("s1", AUTH_ERRORS[1], last)).toEqual({ retry: false });
        expect(t.switchModel).not.toHaveBeenCalled();
        await t.cleanup?.();
      });

      it("gives up for a chain holding only the failed model", async () => {
        const t = await setup({ fallbackModels: [entry(GLM)], fallbackOnAuthError: true });
        expect(await t.fail("s1", AUTH_ERRORS[0])).toEqual({ retry: false });
        await t.cleanup?.();
      });

      it("gives up when the remaining entries share the cooling group", async () => {
        const t = await setup({ fallbackModels: [entry(GLM, "zen"), entry(DEEPSEEK, "zen")], fallbackOnAuthError: true });
        expect(await t.fail("s1", AUTH_ERRORS[2])).toEqual({ retry: false });
        await t.cleanup?.();
      });

      it("gives up when the switch is rejected", async () => {
        const t = await setup(ON);
        t.switchModel.mockRejectedValueOnce(new Error("session not found"));
        expect(await t.fail("s1", AUTH_ERRORS[0])).toEqual({ retry: false });
        await t.cleanup?.();
      });

      it("ignores a content-filter error whatever its status", async () => {
        const t = await setup(ON);
        for (const type of ["content-filter", "provider.content-filter"]) {
          expect(await t.fail("s1", { type, status: 403, message: "blocked" })).toEqual({ retry: true, delay: 2000 });
        }
        expect(t.switchModel).not.toHaveBeenCalled();
        await t.cleanup?.();
      });

      it("schedules no resume after a failed turn with an auth error and nothing left", async () => {
        vi.useFakeTimers();
        const t = await setup({ fallbackModels: [entry(GLM, "zen"), entry(KIMI, "go")], fallbackOnAuthError: true });
        await t.fail("s1", QUOTA); // GLM -> Kimi, streak started
        t.get.mockResolvedValue({ model: KIMI });
        t.events.push({ type: "session.execution.failed", data: { sessionID: "s1", error: AUTH_ERRORS[0] } });
        await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
        expect(t.prompt).not.toHaveBeenCalled();
        await t.cleanup?.();
      });

      it("resumes after a failed turn with an auth error when a model is left, and not when disabled", async () => {
        vi.useFakeTimers();
        const on = await setup(ON);
        await on.fail("s1", QUOTA);
        on.get.mockResolvedValue({ model: GLM });
        on.events.push({ type: "session.execution.failed", data: { sessionID: "s1", error: AUTH_ERRORS[0] } });
        await vi.advanceTimersByTimeAsync(1000);
        expect(on.prompt).toHaveBeenCalledWith({ sessionID: "s1", text: "", resume: true });
        const off = await setup(GROUPED);
        await off.fail("s1", QUOTA);
        off.events.push({ type: "session.execution.failed", data: { sessionID: "s1", error: AUTH_ERRORS[0] } });
        await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
        expect(off.prompt).not.toHaveBeenCalled();
        await on.cleanup?.();
        await off.cleanup?.();
      });
    });

    describe("pinSubagents", () => {
      const PIN = { ...GROUPED, pinSubagents: true };
      const LAUNCH = { agent: "explore", prompt: "look around" };

      it("registers nothing by default, without a tool API, or in wait mode", async () => {
        const off = await setup(GROUPED, "cycle", true);
        expect(off.toolHook).not.toHaveBeenCalled();
        const noTool = await setup(PIN, "cycle", false);
        expect(noTool.toolHook).not.toHaveBeenCalled();
        const wait = await setup(PIN, "wait", true);
        expect(wait.toolHook).not.toHaveBeenCalled();
        await Promise.all([off.cleanup?.(), noTool.cleanup?.(), wait.cleanup?.()]);
      });

      it("sets the first entry as providerID/modelID on a new subagent and leaves the original object alone", async () => {
        const t = await setup(PIN, "cycle", true);
        expect(t.toolHook).toHaveBeenCalledWith("execute.before", expect.any(Function));
        const input = { ...LAUNCH };
        expect(await t.launch(input)).toEqual({ ...LAUNCH, model: "opencode/glm-5.3-flash-free" });
        expect(input).toEqual(LAUNCH);
        await t.cleanup?.();
      });

      it("appends the entry variant when it has one and the catalogue lists it", async () => {
        const t = await setup({ fallbackModels: [{ ...entry(GLM), variant: "high" }], pinSubagents: true }, "cycle", true);
        expect(await t.launch({ ...LAUNCH, model: "" })).toEqual({ ...LAUNCH, model: "opencode/glm-5.3-flash-free#high" });
        await t.cleanup?.();
      });

      it("acts whatever the scope and replaces an empty sessionID", async () => {
        const t = await setup({ ...PIN, fallbackScope: "subagents" }, "cycle", true);
        expect(await t.launch({ ...LAUNCH, sessionID: "" })).toMatchObject({ model: "opencode/glm-5.3-flash-free" });
        await t.cleanup?.();
      });

      it("skips an entry whose group is cooling", async () => {
        const t = await setup(PIN, "cycle", true);
        await t.fail("s1", QUOTA); // cools "zen"
        expect(await t.launch({ ...LAUNCH })).toEqual({ ...LAUNCH, model: "opencode-go/kimi-k3" });
        await t.cleanup?.();
      });

      it.each([
        ["missing", [CATALOGUE[1], CATALOGUE[2]]],
        ["disabled", [{ ...CATALOGUE[0], enabled: false }, CATALOGUE[1]]],
        ["tool-less", [{ ...CATALOGUE[0], capabilities: { tools: false } }, CATALOGUE[1]]],
      ])("skips a %s entry", async (_name, catalogue) => {
        const t = await setup(PIN, "cycle", true);
        t.list.mockResolvedValue({ data: catalogue });
        expect(await t.launch({ ...LAUNCH })).toEqual({ ...LAUNCH, model: "opencode/deepseek-v4.1-flash-free" });
        await t.cleanup?.();
      });

      it("skips an entry whose variant the model does not list", async () => {
        const t = await setup({
          fallbackModels: [{ ...entry(GLM), variant: "max" }, { ...entry(DEEPSEEK), variant: "high" }, entry(KIMI)],
          pinSubagents: true,
        }, "cycle", true);
        expect(await t.launch({ ...LAUNCH })).toEqual({ ...LAUNCH, model: "opencode-go/kimi-k3" });
        await t.cleanup?.();
      });

      it("leaves excluded agents, explicit models, follow-ups and other tools untouched", async () => {
        const t = await setup({ ...PIN, excludeAgents: ["review-*"] }, "cycle", true);
        const cases: [unknown, string?][] = [
          [{ agent: "review-x" }],
          [{ ...LAUNCH, model: "a/b" }],
          [{ ...LAUNCH, sessionID: "child" }],
          [{ ...LAUNCH }, "bash"],
          [{ prompt: "no agent" }],
          [{ agent: 5 }],
          ["text"],
          [null],
          [["subagent"]],
        ];
        for (const [input, tool] of cases) {
          const out = await t.launch(input, tool);
          expect(out).toBe(input);
        }
        await t.cleanup?.();
      });

      it("leaves the input untouched when the catalogue is unreadable or nothing is usable", async () => {
        const t = await setup(PIN, "cycle", true);
        const input = { ...LAUNCH };
        t.list.mockRejectedValue(new Error("boom"));
        expect(await t.launch(input)).toBe(input);
        t.list.mockResolvedValue({ models: [] });
        expect(await t.launch(input)).toBe(input);
        t.list.mockResolvedValue({ data: [null, 3, {}] });
        expect(await t.launch(input)).toBe(input);
        t.list.mockResolvedValue({ data: [] });
        expect(await t.launch(input)).toBe(input);
        await t.cleanup?.();
      });

      it("never throws when the host has no model API", async () => {
        const t = await setup(PIN, "cycle", true);
        t.list.mockImplementation(() => { throw new Error("sync"); });
        const input = { ...LAUNCH };
        expect(await t.launch(input)).toBe(input);
        await t.cleanup?.();
      });

      it("disposes its registration and leaves the input untouched when disposed during the catalogue read", async () => {
        const t = await setup(PIN, "cycle", true);
        let release: (value: any) => void = () => undefined;
        t.list.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
        const input = { ...LAUNCH };
        const e = { tool: "subagent", agent: "build", sessionID: "parent", input };
        const running = t.hooks["execute.before"](e);
        await t.cleanup?.();
        release({ data: CATALOGUE });
        await running;
        expect(e.input).toBe(input);
        expect(t.toolDispose).toHaveBeenCalledOnce();
      });
    });

    describe("credentialFingerprint", () => {
      const KEY = "test-key-aaaa-1111";
      const OTHER_KEY = "test-key-bbbb-2222";
      const sha = (key: string) => createHash("sha256").update(key).digest("hex");
      const withFp = (model: { providerID: string; id: string }, credentialFingerprint: unknown, group?: string) => ({
        ...entry(model, group),
        credentialFingerprint,
      });
      // GLM fails; DEEPSEEK is the entry under test and KIMI the one after it.
      const chainOf = (fingerprint: unknown) => ({ fallbackModels: [entry(GLM), withFp(DEEPSEEK, fingerprint), entry(KIMI)] });
      const STORED = { type: "credential", id: "cred-1", method: "key" };

      // Answers the way OpenCode 2.6.7 does: lists wrapped in { data }, connections bare.
      const fakeHost = (options: {
        providers?: object[];
        models?: object[];
        active?: (id: string) => Promise<unknown>;
        resolve?: (connection: unknown) => Promise<unknown>;
      } = {}) => {
        const providerList = vi.fn(async () => ({ data: options.providers ?? [{ id: "opencode" }] }));
        const modelList = vi.fn(async () => ({ data: options.models ?? CATALOGUE }));
        const active = vi.fn(options.active ?? (async () => undefined));
        const resolve = vi.fn(options.resolve ?? (async () => undefined));
        return {
          providerList,
          modelList,
          active,
          resolve,
          context: { provider: { list: providerList }, model: { list: modelList }, integration: { connection: { active, resolve } } },
        };
      };
      const keyResolver = (key: string) => async () => ({ type: "key", key });

      const run = async (fingerprint: unknown, host: ReturnType<typeof fakeHost>, mode = "cycle") => {
        const t = await setup(chainOf(fingerprint), mode, false, host.context);
        const decision = await t.fail("s1", QUOTA);
        await t.cleanup?.();
        return { t, decision };
      };
      const switchedTo = (t: { switchModel: { mock: { calls: any[][] } } }) =>
        t.switchModel.mock.calls.map((call) => (call[0] as any).model);

      it("moves to the entry when the stored key has the fingerprint", async () => {
        const host = fakeHost({ active: async () => STORED, resolve: keyResolver(KEY) });
        const { t, decision } = await run(sha(KEY), host);
        expect(decision).toEqual({ retry: true, delay: 1000 });
        expect(switchedTo(t)).toEqual([DEEPSEEK]);
        expect(host.active).toHaveBeenCalledWith("opencode");
        expect(host.resolve).toHaveBeenCalledWith(STORED);
      });

      it("asks for the connection of the provider's integrationID", async () => {
        const host = fakeHost({ providers: [{ id: "opencode", integrationID: "zen" }], active: async () => STORED, resolve: keyResolver(KEY) });
        await run(sha(KEY), host);
        expect(host.active).toHaveBeenCalledWith("zen");
      });

      it("matches the key of an env connection", async () => {
        const env = { type: "env", name: "TEST_API_KEY" };
        const host = fakeHost({ active: async () => env, resolve: keyResolver(KEY) });
        const { t } = await run(sha(KEY), host);
        expect(switchedTo(t)).toEqual([DEEPSEEK]);
        expect(host.resolve).toHaveBeenCalledWith(env);
      });

      it("matches the key in the provider settings", async () => {
        const host = fakeHost({ providers: [{ id: "opencode", settings: { apiKey: KEY } }] });
        const { t } = await run(sha(KEY), host);
        expect(switchedTo(t)).toEqual([DEEPSEEK]);
        expect(host.resolve).not.toHaveBeenCalled();
      });

      it("lets the model's own key beat the provider's", async () => {
        const models = [{ providerID: "opencode", id: DEEPSEEK.id, settings: { apiKey: KEY } }, ...CATALOGUE.filter((m) => m.id !== DEEPSEEK.id)];
        const providers = [{ id: "opencode", settings: { apiKey: OTHER_KEY } }];
        expect(switchedTo((await run(sha(KEY), fakeHost({ providers, models }))).t)).toEqual([DEEPSEEK]);
        expect(switchedTo((await run(sha(OTHER_KEY), fakeHost({ providers, models }))).t)).toEqual([KIMI]);
      });

      it("lets the active connection beat a configured key", async () => {
        const providers = [{ id: "opencode", settings: { apiKey: KEY } }];
        const host = () => fakeHost({ providers, active: async () => STORED, resolve: keyResolver(OTHER_KEY) });
        expect(switchedTo((await run(sha(KEY), host())).t)).toEqual([KIMI]);
        expect(switchedTo((await run(sha(OTHER_KEY), host())).t)).toEqual([DEEPSEEK]);
      });

      it("skips a mismatching entry without printing any key", async () => {
        const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
        const host = fakeHost({ active: async () => STORED, resolve: keyResolver(OTHER_KEY) });
        const { t } = await run(sha(KEY), host);
        expect(switchedTo(t)).toEqual([KIMI]);
        const printed = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
        expect(printed).not.toContain(KEY);
        expect(printed).not.toContain(OTHER_KEY);
      });

      it("skips an entry using an OAuth credential and never resolves it", async () => {
        const host = fakeHost({ active: async () => ({ type: "credential", id: "cred-2", method: "oauth" }), resolve: keyResolver(KEY) });
        const { t } = await run(sha(KEY), host);
        expect(switchedTo(t)).toEqual([KIMI]);
        expect(host.resolve).not.toHaveBeenCalled();
      });

      it("skips an active connection that does not resolve to a key without falling back to the configured one", async () => {
        const host = fakeHost({
          providers: [{ id: "opencode", settings: { apiKey: KEY } }],
          active: async () => STORED,
          resolve: async () => ({ type: "external" }),
        });
        expect(switchedTo((await run(sha(KEY), host)).t)).toEqual([KIMI]);
      });

      it("skips a provider that gets its token from an identity", async () => {
        const host = fakeHost({ providers: [{ id: "opencode", experimental: { identity: { id: "id-1" } }, settings: { apiKey: KEY } }] });
        expect(switchedTo((await run(sha(KEY), host)).t)).toEqual([KIMI]);
        expect(host.active).not.toHaveBeenCalled();
      });

      it.each([
        ["blank", ""],
        ["whitespace", "   "],
        ["too short", "abc123"],
        ["not hex", "z".repeat(64)],
        ["too long", `${sha(KEY)}0`],
        ["a number", 12345],
        ["null", null],
        ["an object", { sha: sha(KEY) }],
      ])("skips the entry when the fingerprint is %s", async (_name, fingerprint) => {
        const host = fakeHost({ providers: [{ id: "opencode", settings: { apiKey: KEY } }] });
        expect(switchedTo((await run(fingerprint, host)).t)).toEqual([KIMI]);
        expect(host.providerList).not.toHaveBeenCalled();
      });

      it("accepts an uppercase fingerprint with surrounding whitespace", async () => {
        const host = fakeHost({ providers: [{ id: "opencode", settings: { apiKey: KEY } }] });
        expect(switchedTo((await run(`  ${sha(KEY).toUpperCase()}\n`, host)).t)).toEqual([DEEPSEEK]);
      });

      it.each([
        ["a provider API", { provider: undefined }],
        ["a model API", { model: undefined }],
        ["an integration API", { integration: undefined }],
        ["a provider that is not listed", { providers: [{ id: "elsewhere", settings: { apiKey: KEY } }] }],
        ["a model that is not listed", { models: [] }],
        ["a provider list of an unexpected shape", { providers: "nope" as any }],
        ["a key that is not a string", { providers: [{ id: "opencode", settings: { apiKey: 42 } }] }],
        ["a provider list that throws", { providerList: async () => { throw new Error(`boom ${KEY}`); } }],
        ["a connection lookup that throws", { active: async () => { throw new Error(`boom ${KEY}`); } }],
        ["a resolve that throws", { active: async () => STORED, resolve: async () => { throw new Error(`boom ${KEY}`); } }],
      ])("skips the entry when there is %s", async (_name, change: any) => {
        const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
        const host = fakeHost({ providers: [{ id: "opencode", settings: { apiKey: KEY } }], ...change });
        if (change.providerList) host.providerList.mockImplementation(change.providerList);
        for (const api of ["provider", "model", "integration"] as const) if (api in change) delete (host.context as any)[api];
        expect(switchedTo((await run(sha(KEY), host)).t)).toEqual([KIMI]);
        expect(JSON.stringify(spies.flatMap((spy) => spy.mock.calls))).not.toContain(KEY);
      });

      it("makes no host call when no entry has a fingerprint", async () => {
        const host = fakeHost();
        const t = await setup({ ...GROUPED, pinSubagents: true }, "cycle", true, host.context);
        await t.fail("s1", TRANSIENT);
        expect(await t.launch({ agent: "explore", prompt: "x" })).toMatchObject({ model: expect.any(String) });
        for (const call of [host.providerList, host.active, host.resolve]) expect(call).not.toHaveBeenCalled();
        await t.cleanup?.();
      });

      it("makes no host call for an entry whose group is cooling", async () => {
        const host = fakeHost();
        const t = await setup({ fallbackModels: [entry(GLM, "zen"), withFp(DEEPSEEK, sha(KEY), "zen"), entry(KIMI, "go")] }, "cycle", false, host.context);
        await t.fail("s1", QUOTA);
        expect(switchedTo(t)).toEqual([KIMI]);
        expect(host.providerList).not.toHaveBeenCalled();
        await t.cleanup?.();
      });

      it("counts the chain as exhausted when every later entry mismatches", async () => {
        const mismatch = () => fakeHost({ providers: [{ id: "opencode", settings: { apiKey: OTHER_KEY } }] });
        const setupAll = (mode: string) => setup({ fallbackModels: [entry(GLM), withFp(DEEPSEEK, sha(KEY))] }, mode, false, mismatch().context);
        const stop = await setupAll("stop");
        expect(await stop.fail("s1", QUOTA)).toEqual({ retry: false });
        expect(stop.switchModel).not.toHaveBeenCalled();
        const cycle = await setupAll("cycle");
        expect(await cycle.fail("s1", QUOTA)).toEqual({ retry: true, delay: 60000 });
        expect(cycle.switchModel).not.toHaveBeenCalled();
        await Promise.all([stop.cleanup?.(), cycle.cleanup?.()]);
      });

      it("makes no switch when a real prompt arrives during the check", async () => {
        let release: (value: unknown) => void = () => {};
        const host = fakeHost({ active: () => new Promise((resolve) => { release = resolve; }), resolve: keyResolver(KEY) });
        const t = await setup(chainOf(sha(KEY)), "cycle", false, host.context);
        const pending = t.fail("s1", QUOTA);
        await vi.waitFor(() => expect(host.active).toHaveBeenCalled());
        await t.userPrompt("s1", "hello");
        release(STORED);
        expect(await pending).toEqual({ retry: false });
        expect(t.switchModel).not.toHaveBeenCalled();
        await t.cleanup?.();
      });

      describe("what OpenCode would send", () => {
        const ZAI_GLM = { providerID: "zai", id: GLM.id };
        const providerKey = (apiKey: unknown) => [{ id: "opencode", settings: { apiKey } }];
        const modelsWith = (patch: object) => [{ providerID: "opencode", id: DEEPSEEK.id, variants: VARIANTS, ...patch }, ...CATALOGUE.filter((m) => m.id !== DEEPSEEK.id)];
        const chainWith = (fingerprint: unknown, variant?: string) => [entry(GLM), { ...withFp(DEEPSEEK, fingerprint), ...(variant ? { variant } : {}) }, entry(KIMI)];
        const runChain = async (fallbackModels: object[], host: ReturnType<typeof fakeHost>, failed = GLM as object) => {
          const t = await setup({ fallbackModels }, "cycle", false, host.context);
          await t.fail("s1", QUOTA, failed as any);
          await t.cleanup?.();
          return switchedTo(t);
        };
        const VARIANTS = [{ id: "high", settings: { apiKey: OTHER_KEY } }, { id: "low" }, "plain"];

        it("skips an entry whose variant has its own key", async () => {
          const host = fakeHost({ providers: providerKey(KEY), models: modelsWith({ variants: VARIANTS }) });
          expect(await runChain(chainWith(sha(KEY), "high"), host)).toEqual([KIMI]);
          expect(await runChain(chainWith(sha(OTHER_KEY), "high"), host)).toEqual([KIMI]);
        });

        it("skips an entry when the variant it carries from the failed model has its own key", async () => {
          const host = fakeHost({
            providers: [{ id: "opencode" }, { id: "zai", settings: { apiKey: KEY } }],
            models: [...CATALOGUE, { providerID: "zai", id: GLM.id, variants: VARIANTS }],
          });
          const chain = [entry(GLM), withFp(ZAI_GLM, sha(KEY)), entry(KIMI)];
          expect(await runChain(chain, host, { ...GLM, variant: "high" })).toEqual([KIMI]);
          expect(await runChain(chain, host, { ...GLM, variant: "low" })).toEqual([{ ...ZAI_GLM, variant: "low" }]);
        });

        it("still matches a variant without a key of its own", async () => {
          const host = fakeHost({ providers: providerKey(KEY), models: modelsWith({ variants: VARIANTS }) });
          expect(await runChain(chainWith(sha(KEY), "low"), host)).toEqual([{ ...DEEPSEEK, variant: "low" }]);
          expect(await runChain(chainWith(sha(KEY), "plain"), host)).toEqual([{ ...DEEPSEEK, variant: "plain" }]);
        });

        it("skips an entry whose variant the model does not list", async () => {
          const host = fakeHost({ providers: providerKey(KEY), models: modelsWith({ variants: VARIANTS }) });
          expect(await runChain(chainWith(sha(KEY), "max"), host)).toEqual([KIMI]);
        });

        it.each([
          ["provider settings", { providers: [{ id: "opencode", settings: { apiKey: KEY, authToken: "t-1" } }] }],
          ["model settings", { models: modelsWith({ settings: { accessToken: "t-2" } }) }],
          ["variant settings", { models: modelsWith({ variants: [{ id: "low", settings: { gatewayApiKey: "t-3" } }] }) }],
          ["provider headers", { providers: [{ id: "opencode", settings: { apiKey: KEY }, headers: { Authorization: "Bearer t-4" } }] }],
          ["model headers", { models: modelsWith({ headers: { "X-API-Key": "t-5" } }) }],
          ["variant headers", { models: modelsWith({ variants: [{ id: "low", headers: { "x-goog-api-key": "t-6" } }] }) }],
          ["a Portkey header", { models: modelsWith({ headers: { "x-portkey-api-key": "t-7" } }) }],
          ["a Bifrost header", { models: modelsWith({ headers: { "x-bf-vk": "t-8" } }) }],
          ["a Kong header", { models: modelsWith({ headers: { apikey: "t-9" } }) }],
          ["a vendor header", { models: modelsWith({ headers: { "x-auth-token": "t-10" } }) }],
          ["a session token setting", { providers: [{ id: "opencode", settings: { apiKey: KEY, sessionToken: "t-11" } }] }],
        ])("skips an entry with another credential in the %s", async (_name, patch: any) => {
          for (const connected of [false, true]) {
            const host = fakeHost({
              providers: providerKey(KEY),
              models: modelsWith({}),
              ...(connected ? { active: async () => STORED, resolve: keyResolver(KEY) } : {}),
              ...patch,
            });
            expect(await runChain(chainWith(sha(KEY), "low"), host)).toEqual([KIMI]);
            if (connected) expect(host.resolve).not.toHaveBeenCalled();
          }
        });

        it("ignores null token settings", async () => {
          const host = fakeHost({
            providers: [{ id: "opencode", settings: { apiKey: KEY, authToken: null } }],
            models: modelsWith({ settings: { accessToken: null }, headers: { "x-trace": "1" } }),
          });
          expect(await runChain(chainWith(sha(KEY)), host)).toEqual([DEEPSEEK]);
        });

        it("ignores ordinary headers and settings that only look like credentials", async () => {
          const host = fakeHost({
            providers: [{ id: "opencode", settings: { apiKey: KEY, maxOutputTokens: 4096, promptCacheKey: "k" } }],
            models: modelsWith({
              headers: { "anthropic-beta": "x", "user-agent": "ua", "http-referer": "r", "x-title": "t", "x-trace": "1" },
            }),
          });
          expect(await runChain(chainWith(sha(KEY)), host)).toEqual([DEEPSEEK]);
        });

        it("requires the model to be listed on the connection path too", async () => {
          const host = fakeHost({ models: [], active: async () => STORED, resolve: keyResolver(KEY) });
          expect(await runChain(chainWith(sha(KEY)), host)).toEqual([KIMI]);
        });

        it.each([
          ["an empty resolved key", { active: async () => STORED, resolve: keyResolver("") }, ""],
          ["a resolved key that is not a string", { active: async () => STORED, resolve: keyResolver(null as any) }, ""],
          ["an empty provider key", { providers: providerKey("") }, ""],
          ["an empty model key", { providers: providerKey(KEY), models: modelsWith({ settings: { apiKey: "" } }) }, ""],
          ["a null model key over a provider key", { providers: providerKey(KEY), models: modelsWith({ settings: { apiKey: null } }) }, KEY],
        ])("skips an entry with %s", async (_name, options: any, hashed) => {
          expect(await runChain(chainWith(sha(hashed)), fakeHost(options))).toEqual([KIMI]);
        });

        it("checks a model listed twice by whichever entry sets a fingerprint", async () => {
          const mismatching = () => fakeHost({ providers: providerKey(OTHER_KEY) });
          const plain = entry(DEEPSEEK);
          const checked = withFp(DEEPSEEK, sha(KEY));
          expect(await runChain([entry(GLM), plain, checked, entry(KIMI)], mismatching())).toEqual([KIMI]);
          expect(await runChain([entry(GLM), checked, plain, entry(KIMI)], mismatching())).toEqual([KIMI]);
        });

        it("skips an entry whose group another session cooled during the check", async () => {
          let release: (value: unknown) => void = () => {};
          const host = fakeHost({ providers: providerKey(KEY), active: () => new Promise((resolve) => { release = resolve; }), resolve: keyResolver(KEY) });
          const t = await setup({ fallbackModels: [entry(GLM), withFp(DEEPSEEK, sha(KEY), "zen"), entry(KIMI)] }, "cycle", false, host.context);
          const pending = t.fail("s1", TRANSIENT);
          await vi.waitFor(() => expect(host.active).toHaveBeenCalled());
          await t.fail("s2", QUOTA, DEEPSEEK); // cools "zen"
          release(STORED);
          expect(await pending).toEqual({ retry: true, delay: 1000 });
          const mine = t.switchModel.mock.calls.filter((call: any[]) => call[0].sessionID === "s1").map((call: any[]) => call[0].model);
          expect(mine).toEqual([KIMI]);
          await t.cleanup?.();
        });
      });

      describe("with pinSubagents", () => {
        const LAUNCH = { agent: "explore", prompt: "look around" };
        const pinChain = (fingerprint: unknown) => ({ fallbackModels: [withFp(GLM, fingerprint), entry(DEEPSEEK)], pinSubagents: true });

        it("pins the entry whose key matches", async () => {
          const host = fakeHost({ providers: [{ id: "opencode", settings: { apiKey: KEY } }] });
          const t = await setup(pinChain(sha(KEY)), "cycle", true, host.context);
          expect(await t.launch({ ...LAUNCH })).toEqual({ ...LAUNCH, model: "opencode/glm-5.3-flash-free" });
          await t.cleanup?.();
        });

        it("skips an entry whose key does not match", async () => {
          const host = fakeHost({ providers: [{ id: "opencode", settings: { apiKey: OTHER_KEY } }] });
          const t = await setup(pinChain(sha(KEY)), "cycle", true, host.context);
          expect(await t.launch({ ...LAUNCH })).toEqual({ ...LAUNCH, model: "opencode/deepseek-v4.1-flash-free" });
          await t.cleanup?.();
        });

        it("leaves the launch untouched when the plugin is disposed during the check", async () => {
          let release: (value: unknown) => void = () => {};
          const host = fakeHost({ active: () => new Promise((resolve) => { release = resolve; }), resolve: keyResolver(KEY) });
          const t = await setup(pinChain(sha(KEY)), "cycle", true, host.context);
          const launched = t.launch({ ...LAUNCH });
          await vi.waitFor(() => expect(host.active).toHaveBeenCalled());
          await t.cleanup?.();
          release(STORED);
          expect(await launched).toEqual(LAUNCH);
        });

        it("moves on to the next entry when another session cooled the group during the check", async () => {
          let release: (value: unknown) => void = () => {};
          const host = fakeHost({ providers: [{ id: "opencode", settings: { apiKey: KEY } }], active: () => new Promise((resolve) => { release = resolve; }), resolve: keyResolver(KEY) });
          const t = await setup({ fallbackModels: [withFp(GLM, sha(KEY), "zen"), entry(DEEPSEEK)], pinSubagents: true }, "cycle", true, host.context);
          const launched = t.launch({ ...LAUNCH });
          await vi.waitFor(() => expect(host.active).toHaveBeenCalled());
          await t.fail("s2", QUOTA); // cools "zen"
          release(STORED);
          expect(await launched).toEqual({ ...LAUNCH, model: "opencode/deepseek-v4.1-flash-free" });
          await t.cleanup?.();
        });
      });
    });

    describe("fallbackScope \"subagents\"", () => {
      const childOnly = (t: Awaited<ReturnType<typeof setup>>) =>
        t.get.mockImplementation(async ({ sessionID }: any) =>
          sessionID.startsWith("child") ? { model: GLM, parentID: "root" } : { model: GLM });

      it("leaves a root session untouched and falls back in a child session", async () => {
        const t = await setup({ ...GROUPED, fallbackScope: "subagents" });
        childOnly(t);
        expect(await t.fail("root-1", QUOTA)).toEqual({ retry: true, delay: 2000 });
        expect(t.switchModel).not.toHaveBeenCalled();
        // but the quota it found spent is skipped for the child
        expect(await t.fail("child-1", TRANSIENT)).toEqual({ retry: true, delay: 1000 });
        expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "child-1", model: KIMI });
        await t.cleanup?.();
      });

      it("leaves the session untouched when the lookup rejects or is unavailable", async () => {
        const t = await setup({ ...GROUPED, fallbackScope: "subagents" });
        t.get.mockRejectedValue(new Error("boom"));
        expect(await t.fail("s1", QUOTA)).toEqual({ retry: true, delay: 2000 });
        t.get.mockResolvedValue(undefined as any);
        expect(await t.fail("s2", QUOTA)).toEqual({ retry: true, delay: 2000 });
        expect(t.switchModel).not.toHaveBeenCalled();
        await t.cleanup?.();
      });

      it("acts on every session with the default scope", async () => {
        const t = await setup({ ...GROUPED, fallbackScope: "all" });
        expect(await t.fail("root-1", TRANSIENT)).toEqual({ retry: true, delay: 1000 });
        expect(t.get).not.toHaveBeenCalled();
        await t.cleanup?.();
      });

      it("a new prompt while the scope lookup is pending yields no retry and no switch", async () => {
        const t = await setup({ ...GROUPED, fallbackScope: "subagents" });
        let release: () => void = () => undefined;
        t.get.mockImplementationOnce(() => new Promise((resolve) => {
          release = () => resolve({ model: GLM, parentID: "root" } as any);
        }));
        const e = t.event("child-1", QUOTA);
        const pending = t.retry(e);
        await t.userPrompt("child-1", "a different task");
        release();
        await pending;
        expect(e.decision).toEqual({ retry: false });
        expect(t.switchModel).not.toHaveBeenCalled();
        await t.cleanup?.();
      });
    });

    describe("excludeAgents", () => {
      it("leaves a matching agent untouched and falls back for the others", async () => {
        const t = await setup({ ...GROUPED, excludeAgents: ["hi-*"] });
        expect(await t.fail("s1", QUOTA, GLM, { agent: "hi-there" })).toEqual({ retry: true, delay: 2000 });
        expect(t.switchModel).not.toHaveBeenCalled();
        expect(await t.fail("s2", TRANSIENT, GLM, { agent: "build" })).toEqual({ retry: true, delay: 1000 });
        // the glob matches the whole name and an event without an agent is not excluded
        await t.fail("s3", TRANSIENT, GLM, { agent: "say-hi-there" });
        expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s3", model: KIMI });
        await t.fail("s4", TRANSIENT);
        expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s4", model: KIMI });
        await t.cleanup?.();
      });

      it("excluded agents are left untouched in either scope but still report a spent quota", async () => {
        const t = await setup({ ...GROUPED, fallbackScope: "subagents", excludeAgents: ["hi-*"] });
        t.get.mockResolvedValue({ model: GLM, parentID: "root" } as any);
        expect(await t.fail("s1", QUOTA, GLM, { agent: "hi-there" })).toEqual({ retry: true, delay: 2000 });
        await t.fail("s2", TRANSIENT);
        expect(t.switchModel).toHaveBeenCalledTimes(1);
        expect(t.switchModel).toHaveBeenLastCalledWith({ sessionID: "s2", model: KIMI });
        await t.cleanup?.();
      });

      it("treats regex characters in a glob as literal", async () => {
        const t = await setup({ ...GROUPED, excludeAgents: ["a.b", "c+(d)*", "e|f"] });
        for (const agent of ["a.b", "c+(d)-x", "e|f"]) {
          expect(await t.fail(`ex-${agent}`, QUOTA, GLM, { agent })).toEqual({ retry: true, delay: 2000 });
        }
        for (const agent of ["axb", "ccd", "e", "f"]) {
          expect(await t.fail(`in-${agent}`, TRANSIENT, GLM, { agent })).toEqual({ retry: true, delay: 1000 });
        }
        await t.cleanup?.();
      });
    });
  });
});
