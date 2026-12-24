# @azumag/opencode-rate-limit-fallback

[![npm version](https://badge.fury.io/js/@azumag%2Fopencode-rate-limit-fallback.svg)](https://www.npmjs.com/package/@azumag/opencode-rate-limit-fallback)

OpenCode plugin that automatically switches to fallback models when rate limited.

## Features

- Detects rate limit errors (429, `rate_limit_error`, "usage limit", "quota exceeded", "high concurrency", etc.)
- Detects provider auth failures (401/403), server errors (500/502/503/504), and network failures (timeouts, connection resets, DNS failures) and applies the same fallback path (#45)
- Ignores known benign Anthropic billing notices so they do not trigger false-positive fallbacks
- Automatically aborts the current request and retries with a fallback model
- Preserves the active OpenCode agent (`build`, `plan`, or a custom agent) when retrying
- Configurable fallback model list with priority order
- Four fallback modes: `cycle`, `stop`, `retry-last`, and single-model `wait`
- **Headless mode support** (`opencode run`): disable fallback, abort, or use single-model quota wait
- Session model tracking for sequential fallback across multiple rate limits
- Cooldown period to prevent immediate retry on rate-limited models
- **Exponential backoff with configurable retry policies**
  - Supports immediate, exponential, and linear backoff strategies
  - Jitter to prevent thundering herd problem
  - Configurable retry limits and timeouts
  - Retry statistics tracking
 - Toast notifications for user feedback
  - Subagent session support with fallback on the failed child session
  - Configurable maximum subagent nesting depth
  - **Circuit breaker pattern** to prevent cascading failures from consistently failing models
  - **Metrics collection** to track rate limits, fallbacks, and model performance
   - **Configuration hot reload** - Reload configuration changes without restarting OpenCode
   - **Dynamic fallback model prioritization** - Automatically reorders models based on success rate, response time, and usage frequency

## Installation

OpenCode v2 / Web uses the `plugins` key:

```json
{
  "plugins": ["@azumag/opencode-rate-limit-fallback@2.1.0"]
}
```

OpenCode v1 must stay on the latest 1.x release:

```json
{
  "plugin": ["@azumag/opencode-rate-limit-fallback@1.70.11"]
}
```

Version 2 is published under the `opencode-v2` npm tag so unpinned OpenCode v1
installations do not receive the incompatible v2 entry point.

In v2, `fallbackModels` is an ordered chain. When a request fails with a rate
limit or a transient upstream error, a session whose model is in the chain is
switched to the next model after it and retried about one second later. Once
every model from the session's own model to the end of the chain has failed,
`fallbackMode` decides what happens next:

| Mode | v2 behavior once the chain is exhausted |
|------|------------------------------------------|
| `"cycle"` | Go back to the session's own model and retry after a cooldown |
| `"retry-last"` | Stay on the last model and retry it after a cooldown |
| `"stop"` | Let the turn fail |
| `"wait"` | Never switch models: retry the session's model after a cooldown |

A session whose model is not in `fallbackModels` is never switched. By default
(`"otherModels": "ignore"`) the plugin leaves it to OpenCode's own retries, as
2.0.x did; with `"otherModels": "wait"` it is retried on its own model after a
cooldown, as in `"wait"`. Without fallback models (and without
`"otherModels": "wait"`), the plugin does nothing unless `fallbackMode` is
`"wait"`.

The cooldown starts at `cooldownMs` and doubles with every consecutive
exhausted pass (`1x`, `2x`, `4x`, ...), capped at one hour. The next user prompt
puts the session back on its own model (unless someone picked another model in
the meantime) and resets the delay to `cooldownMs`; automatic resume attempts
preserve the existing backoff sequence.

OpenCode stops retrying a turn after its own retry limit even when the plugin
asks for another try. When such a turn fails with a rate limit or transient
upstream error, the plugin resumes it once the next try is due. A turn that was
interrupted (by the user, or by a bot that gave up) is not resumed: interrupting
it, sending a new prompt, deleting the session or unloading the plugin cancels a
resume that is already scheduled, as well as a model switch or resume the plugin
was still deciding on.

```json
{
  "enabled": true,
  "fallbackMode": "cycle",
  "cooldownMs": 60000,
  "otherModels": "wait",
  "fallbackModels": [
    { "providerID": "opencode", "modelID": "glm-5.3-flash-free" },
    { "providerID": "opencode", "modelID": "deepseek-v4.1-flash-free" }
  ]
}
```

Further optional keys apply to the OpenCode v2 entry only; without them
nothing changes:

- `fallbackModels[].group`: models that share one quota. A quota error (HTTP
  429, or a rate-limit/quota message) on a model with a `group` cools the whole
  group for every session, for `cooldownMs` or the provider's `retryAfterMs`
  when it is longer (at most one hour). While it cools, other models of the
  group are skipped in the chain, and when none is left the chain counts as
  exhausted and `fallbackMode` decides, waiting at least the remaining cooldown.
  Transient errors ("Endpoint is unavailable", "Upstream request failed", a bare
  "try again later") still fall back but do not cool the group.
- `fallbackScope`: `"all"` (default) or `"subagents"`, which acts only on
  sessions that have a parent session and leaves the rest to OpenCode.
- `excludeAgents`: agent-name globs (`*` matches any run of characters, the rest
  is literal) whose sessions are left to OpenCode, in either scope.

- `fallbackModels[].variant`: reasoning-effort variant used when the plugin
  switches to that entry. It wins over the variant carried from the failed model
  (without it, the failed model's variant is carried onto entries of the same
  model). Matching a session's model to an entry still ignores the variant.
- `fallbackModels[].credentialFingerprint`: the SHA-256 of the API key this
  entry must be using, as 64 hex characters (case and surrounding whitespace do
  not matter). It guards against a provider silently using another account's
  key. The plugin only moves to the entry, or pins a subagent to it, while the
  key OpenCode would send for it now has that hash; otherwise the entry is
  skipped as if its group were cooling. It follows OpenCode's own order: the
  provider's active connection (stored or environment key), else the key
  configured on the model, else the one configured on the provider. It only
  covers API keys: an OAuth or external credential, or a provider that uses an
  identity, never matches (OAuth is not resolved, so no token is refreshed). It
  fails closed: a fingerprint that is not 64 hex characters, or a key that
  cannot be read from the host, skips the entry. The session's own model is not
  checked. The key is read on each check and neither logged nor stored, and it
  is hashed exactly as stored, so stray whitespace never matches. The check is
  made just before switching: a key changed after it is not caught. An entry is
  also skipped when a token or an authorization header is configured next to the
  key, or when the variant has its own key. Such credentials are recognised by
  the name of the header or setting. The check covers only the key, not the
  address it is sent to (`baseURL`). The hash identifies the key, so do not
  publish it for a short or guessable one. Entries without the setting behave as
  before. To compute the hash without the key landing in shell history:

  ```bash
  read -rs KEY && printf %s "$KEY" | sha256sum | cut -d' ' -f1; unset KEY
  # macOS: use `shasum -a 256 | cut -d' ' -f1` in place of sha256sum
  ```

  ```json
  { "providerID": "example", "modelID": "example-model", "credentialFingerprint": "0000000000000000000000000000000000000000000000000000000000000000" }
  ```
- `fallbackOnAuthError` (default `false`): when `true`, a credential or billing
  failure (HTTP 401, 402 or 403, or an error type of exactly `provider.auth`)
  also falls back, and cools the failed model's group like a quota error. When no
  other model is left, the plugin gives up (`retry: false`) in every
  `fallbackMode`, because waiting does not repair a credential. A content-filter
  error is never treated as an auth error, and an error that already matches the
  retryable patterns (for example a 402 saying "quota") keeps its handling.
- `pinSubagents` (default `false`): when `true`, a newly launched subagent
  starts on the first `fallbackModels` entry that is usable now: its group is not
  cooling, and the host catalogue lists it as enabled, tool-capable and, when the
  entry has a `variant`, offering that variant. This overrides the model
  configured on the agent itself; use `excludeAgents` to keep an agent on its own
  model. Follow-ups to an existing subagent session and launches that name a
  model are left alone. It applies whatever `fallbackScope` is, does nothing in
  `fallbackMode: "wait"`, and leaves the launch untouched when the catalogue
  cannot be read or no entry is usable.

Sessions left to OpenCode are never switched, but a quota error in one still
cools its group for the others.

```json
{
  "fallbackScope": "subagents",
  "excludeAgents": ["review-*"],
  "fallbackModels": [
    { "providerID": "opencode", "modelID": "glm-5.3-flash-free", "group": "zen" },
    { "providerID": "opencode", "modelID": "deepseek-v4.1-flash-free", "group": "zen" },
    { "providerID": "opencode-go", "modelID": "kimi-k3", "group": "go" }
  ]
}
```

OpenCode will automatically install the plugin on startup.

This release is tested with OpenCode `1.18.16`. Older OpenCode releases may
fail to install the matching plugin SDK dependencies; upgrade OpenCode before
installing this plugin.

## Configuration

Create a configuration file at one of these locations:

**Config file search order (first one that parses wins):**
1. `~/.opencode/rate-limit-fallback.json` (recommended for most users)
2. `~/rate-limit-fallback.json`
3. `$XDG_CONFIG_HOME/opencode/rate-limit-fallback.json` (`~/.config/opencode/` by default)
4. `$XDG_CONFIG_HOME/rate-limit-fallback.json`

> **Note**: Only these personal files are read by default, so a repository you open cannot replace your routes. To use `<worktree>` and `<project>` files (`.opencode/rate-limit-fallback.json` and `rate-limit-fallback.json` in each, worktree first), set `"allowProjectConfig": true` in the personal file that wins above; the first project file that parses then replaces the personal config. Enabling it trusts every repository you open. This differs from upstream, where project files win. The OpenCode v2 entry ignores project files without a message; the v1 entry logs a warning.

### Example Configuration

```json
{
  "enabled": true,
  "cooldownMs": 60000,
  "fallbackMode": "cycle",
  "maxSubagentDepth": 10,
  "enableSubagentFallback": true,
  "fallbackModels": [
    { "providerID": "anthropic", "modelID": "claude-3-5-sonnet-20250514" },
    { "providerID": "google", "modelID": "gemini-2.5-pro" },
    { "providerID": "google", "modelID": "gemini-2.5-flash" }
  ],
  "retryPolicy": {
    "maxRetries": 3,
    "strategy": "exponential",
    "baseDelayMs": 1000,
    "maxDelayMs": 30000,
    "jitterEnabled": true,
    "jitterFactor": 0.1,
    "timeoutMs": 60000
  },
  "metrics": {
    "enabled": true,
    "output": {
      "console": true,
      "format": "pretty"
    },
    "resetInterval": "daily"
  },
  "circuitBreaker": {
    "enabled": true,
    "failureThreshold": 5,
    "recoveryTimeoutMs": 60000,
    "halfOpenMaxCalls": 1,
    "successThreshold": 2
  },
  "configReload": {
    "enabled": true,
    "watchFile": true,
    "debounceMs": 1000,
    "notifyOnReload": true
  }
}
```

### Configuration Options

  | Option | Type | Default | Description |
  |--------|------|---------|-------------|
  | `enabled` | boolean | `true` | Enable/disable the plugin |
  | `cooldownMs` | number | `60000` | Cooldown period (ms) before retrying a rate-limited model |
  | `fallbackMode` | string | `"cycle"` | Behavior when all models are exhausted (see below) |
  | `otherModels` | string | `"ignore"` | OpenCode v2 only: a session whose model is not in `fallbackModels` is left to OpenCode (`"ignore"`) or retried on its own model after a cooldown (`"wait"`) |
  | `fallbackScope` | string | `"all"` | OpenCode v2 only: act on every session (`"all"`) or only on sessions with a parent session (`"subagents"`) |
  | `excludeAgents` | string[] | none | OpenCode v2 only: agent-name globs (`*` = any run of characters) whose sessions are left untouched |
  | `fallbackOnAuthError` | boolean | `false` | OpenCode v2 only: also fall back on a credential or billing failure (401, 402, 403, `provider.auth`); gives up when no other model is left |
  | `pinSubagents` | boolean | `false` | OpenCode v2 only: a new subagent starts on the first usable `fallbackModels` entry, overriding the agent's own model (see `excludeAgents`) |
  | `allowProjectConfig` | boolean | `false` | Personal config file only: when `true`, a worktree or project config file replaces the personal one, because a repository you open should not change your routes by default |
  | `headlessOnRateLimit` | string | `undefined` | Headless mode behavior on rate limit (see below) |
  | `fallbackModels` | array | See below | List of fallback models in priority order; OpenCode v2 also reads an optional `group` (models sharing one quota), `variant` (reasoning-effort variant) and `credentialFingerprint` (SHA-256 of the API key the entry must use) per model |
  | `maxSubagentDepth` | number | `10` | Maximum nesting depth for subagent hierarchies |
   | `enableSubagentFallback` | boolean | `true` | Enable/disable fallback for subagent sessions |
  | `retryPolicy` | object | See below | Retry policy configuration (see below) |
  | `circuitBreaker` | object | See below | Circuit breaker configuration (see below) |
  | `errorPatterns` | object | See below | Advanced rate-limit matching overrides and false-positive ignores |
  | `configReload` | object | See below | Configuration hot reload settings (see below) |
  | `dynamicPrioritization` | object | See below | Dynamic prioritization settings (see below) |

### Error Pattern Overrides

The plugin now applies a small ignore list before general substring matching so benign provider notices do not trigger a fallback by mistake.

Built-in ignore patterns:

- `not your plan limits`
- `draw from your extra usage`

Strong signals still win over the ignore list:

- HTTP `429`
- explicit `rate_limit_error`

Use `errorPatterns.ignorePatterns` to add your own false-positive suppressions:

```json
{
  "errorPatterns": {
    "ignorePatterns": [
      "not your plan limits",
      "draw from your extra usage",
      "internal billing notice"
    ]
  }
}
```

The configured array replaces the built-in list. Include the built-in entries when extending it, as shown above. Set it to `[]` to disable ignore matching entirely. Entries must be non-empty strings (or `RegExp` values when configuring the plugin programmatically), and changes are applied by config hot reload.

### Automatic Pattern Learning

Pattern learning can recognize a new provider error format after it appears repeatedly. It observes HTTP `429` responses and errors containing explicit rate-limit signals such as quota, throttling, or structured rate-limit codes. Arbitrary server and application errors are not learned.

```json
{
  "errorPatterns": {
    "enableLearning": true,
    "autoApproveThreshold": 0.8,
    "maxLearnedPatterns": 20,
    "minErrorFrequency": 3,
    "learningWindowMs": 86400000
  }
}
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `errorPatterns.enableLearning` | boolean | `false` | Enable automatic pattern learning |
| `errorPatterns.autoApproveThreshold` | number | `0.8` | Minimum confidence from `0` to `1` required to save a candidate |
| `errorPatterns.maxLearnedPatterns` | integer | `20` | Maximum saved patterns; highest-confidence patterns are retained |
| `errorPatterns.minErrorFrequency` | integer | `3` | Required observations inside the learning window |
| `errorPatterns.learningWindowMs` | number | `86400000` | Observation window in milliseconds |

The provider from OpenCode's message event is used even when the error text does not name it. After a candidate reaches the frequency and confidence thresholds, the plugin atomically updates the config file and immediately refreshes the live registry; hot reload is not required. Only extracted phrases, status codes, and structured error codes are stored, not the complete raw error body.

Learned entries with confidence at or below `0.7` remain visible for review but are not used for rate-limit detection. Lowering `autoApproveThreshold` below that value can persist candidates for inspection; it does not lower the runtime detection safety floor.

Learned entries are validated during startup and hot reload. Strict configuration validation rejects malformed entries; non-strict mode excludes only the invalid entries.

### Dynamic Prioritization

The dynamic prioritization feature automatically reorders your fallback models based on their performance metrics, helping you use the most reliable and fastest models first.

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `enabled` | boolean | `false` | Enable/disable dynamic prioritization |
| `updateInterval` | number | `10` | Number of requests between score updates (performance optimization) |
| `successRateWeight` | number | `0.6` | Weight for success rate (0-1) |
| `responseTimeWeight` | number | `0.3` | Weight for response time (0-1) |
| `recentUsageWeight` | number | `0.1` | Weight for recent usage frequency (0-1) |
| `minSamples` | number | `3` | Minimum samples before using dynamic ordering |
| `maxHistorySize` | number | `100` | Maximum history size for usage tracking |

#### How It Works

Dynamic prioritization calculates a score for each model based on three factors:

1. **Success Rate** (default weight: 0.6)
   - Based on health score from HealthTracker
   - Higher success rate = higher score

2. **Response Time** (default weight: 0.3)
   - Faster response times get higher scores
   - Thresholds: <500ms (excellent), >5000ms (poor)

3. **Recent Usage** (default weight: 0.1)
   - Recently used models get a small boost
   - Decays over 24 hours

The final score is calculated as:
```
score = (healthScore / 100 * successRateWeight) +
        (normalizedResponseTime * responseTimeWeight) +
        (normalizedRecentUsage * recentUsageWeight)
```

#### Learning Phase

- Uses static ordering until `minSamples` models have sufficient data
- Default: 3 models need at least 3 requests each
- Ensures reliable data before reordering

#### Configuration Examples

**Enable with defaults:**
```json
{
  "dynamicPrioritization": {
    "enabled": true
  }
}
```

**Full configuration:**
```json
{
  "dynamicPrioritization": {
    "enabled": true,
    "updateInterval": 10,
    "successRateWeight": 0.6,
    "responseTimeWeight": 0.3,
    "recentUsageWeight": 0.1,
    "minSamples": 3,
    "maxHistorySize": 100
  }
}
```

**Prioritize speed over reliability:**
```json
{
  "dynamicPrioritization": {
    "enabled": true,
    "successRateWeight": 0.4,
    "responseTimeWeight": 0.5,
    "recentUsageWeight": 0.1
  }
}
```

#### Important Notes

- **Disabled by default**: Set `enabled: true` to activate
- **Requires health tracking**: Uses HealthTracker data for success rates
- **Weights must sum to ~1.0**: Ensure optimal scoring behavior
- **Hot reload supported**: Can be enabled/disabled without restarting OpenCode

### Git Worktree Support

When using git worktrees and `allowProjectConfig: true`, the plugin searches for config files in the worktree directory first, before the project directory. This allows you to have different fallback configurations for different worktrees.

**Example structure:**
```
my-repo/
  .git/
  .opencode/rate-limit-fallback.json  (project-level config)
  my-worktree/  (worktree)
    .opencode/rate-limit-fallback.json  (worktree-specific, higher priority)
```

**Config file search order with worktrees and `allowProjectConfig: true` (highest to lowest priority):**
1. `<worktree>/.opencode/rate-limit-fallback.json`
2. `<worktree>/rate-limit-fallback.json`
3. `<project>/.opencode/rate-limit-fallback.json`
4. `<project>/rate-limit-fallback.json`
5. The personal config files listed under [Configuration](#configuration)

> **Note**: Worktree and project files are ignored unless the personal config file sets `"allowProjectConfig": true`. The key has no effect in a project file. If you want different configurations per worktree, enable it and create config files in the worktree directories (locations 1-2).

### Headless Mode (`opencode run`)

When running in headless mode (no TUI), model fallback is disabled by default because headless sessions should use their configured model only.

`fallbackMode: "wait"` is the exception: it keeps the same model and runs the
quota-wait loop in headless mode unless `headlessOnRateLimit` is `"abort"`.

You can control what happens when a rate limit is detected in headless mode using the `headlessOnRateLimit` option:

| Value | Description |
|-------|-------------|
| *(not set)* | Default behavior — do nothing, let the server's retry loop handle it |
| `"ignore"` | Same as default — do nothing |
| `"abort"` | Abort the session immediately to terminate the prompt |

The `"abort"` option is useful when you want `opencode run` to fail fast on rate limits rather than waiting for the server's retry loop, which may retry indefinitely.

```json
{
  "headlessOnRateLimit": "abort"
}
```

### Fallback Modes

| Mode | Description |
|------|-------------|
| `"cycle"` | Reset and retry from the first model when all models are exhausted (default) |
| `"stop"` | Stop and show error when all models are exhausted |
| `"retry-last"` | Try the last model once more, then reset to first on next prompt |
| `"wait"` | Keep the current model, wait `cooldownMs`, and retry it indefinitely on rate limits |

### Retry Policy

The retry policy controls how the plugin handles retry attempts after rate limits, with support for exponential backoff to reduce API pressure.

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `maxRetries` | number | `3` | Maximum retry attempts before giving up |
| `strategy` | string | `"immediate"` | Backoff strategy: `"immediate"`, `"exponential"`, or `"linear"` |
| `baseDelayMs` | number | `1000` | Base delay in milliseconds for backoff calculation |
| `maxDelayMs` | number | `30000` | Maximum delay in milliseconds |
| `jitterEnabled` | boolean | `false` | Add random jitter to delays to prevent thundering herd |
| `jitterFactor` | number | `0.1` | Jitter factor (0.1 = 10% variance) |
| `timeoutMs` | number | `undefined` | Overall timeout for all retry attempts (optional) |

#### Retry Strategies

**Immediate** (default, no backoff)
```
delay = 0ms
```
Retries immediately without any delay. This is the original behavior and maintains backward compatibility.

**Exponential** (recommended for production)
```
delay = min(baseDelayMs * (2 ^ attempt), maxDelayMs)
delay = delay * (1 + random(-jitterFactor, jitterFactor))  // if jitter enabled
```
Exponential backoff that doubles the delay after each attempt. This is the standard pattern for rate limit handling.

Example with `baseDelayMs: 1000`, `maxDelayMs: 30000`, and `jitterFactor: 0.1`:
- Attempt 0: ~1000ms (with jitter: 900-1100ms)
- Attempt 1: ~2000ms (with jitter: 1800-2200ms)
- Attempt 2: ~4000ms (with jitter: 3600-4400ms)
- Attempt 3: ~8000ms (with jitter: 7200-8800ms)
- Attempt 4+: ~16000ms (capped at maxDelayMs: 30000ms)

**Linear**
```
delay = min(baseDelayMs * (attempt + 1), maxDelayMs)
delay = delay * (1 + random(-jitterFactor, jitterFactor))  // if jitter enabled
```
Linear backoff that increases delay by a constant amount after each attempt.

Example with `baseDelayMs: 1000` and `maxDelayMs: 5000`:
- Attempt 0: ~1000ms
- Attempt 1: ~2000ms
- Attempt 2: ~3000ms
- Attempt 3: ~4000ms
- Attempt 4+: ~5000ms (capped at maxDelayMs)

#### Jitter

Jitter adds random variation to delay times to prevent the "thundering herd" problem, where multiple clients retry simultaneously and overwhelm the API.

 - Recommended for production environments with multiple concurrent users
 - `jitterFactor: 0.1` adds ±10% variance to delay times
 - Example: With base delay of 1000ms and jitterFactor 0.1, actual delay will be 900-1100ms

### Circuit Breaker

The circuit breaker pattern prevents cascading failures by temporarily disabling models that are consistently failing (not due to rate limits).

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `circuitBreaker.enabled` | boolean | `false` | Enable/disable circuit breaker |
| `circuitBreaker.failureThreshold` | number | `5` | Consecutive failures before opening circuit |
| `circuitBreaker.recoveryTimeoutMs` | number | `60000` | Wait time before attempting recovery (ms) |
| `circuitBreaker.halfOpenMaxCalls` | number | `1` | Max calls allowed in HALF_OPEN state |
| `circuitBreaker.successThreshold` | number | `2` | Successes needed to close circuit |

#### How It Works

The circuit breaker maintains three states for each model:

1. **CLOSED State**: Normal operation, requests pass through
   - Failures are counted until the threshold is reached
   - On threshold breach, transitions to OPEN state

2. **OPEN State**: Model is failing, requests fail fast
   - The circuit is "open" to prevent unnecessary API calls
   - No requests are allowed through
   - After the recovery timeout, transitions to HALF_OPEN state

3. **HALF_OPEN State**: Testing if model recovered after timeout
   - A limited number of test requests are allowed
   - On success, transitions back to CLOSED state
   - On failure, returns to OPEN state

#### Important Notes

- **Rate limit errors are NOT counted as failures**: The circuit breaker only tracks actual failures, not rate limit errors
- **Disabled by default**: Set `circuitBreaker.enabled: true` to activate this feature
- **Per-model tracking**: Each model has its own circuit state
- **Toast notifications**: Users are notified when circuits open/close for awareness

#### Configuration Recommendations

| Environment | failureThreshold | recoveryTimeoutMs | halfOpenMaxCalls |
|-------------|------------------|-------------------|------------------|
| Development | 3 | 30000 | 1 |
| Production | 5 | 60000 | 1 |
| High Availability | 10 | 30000 | 2 |

### Configuration Hot Reload

The plugin supports automatic configuration reloading without requiring you to restart OpenCode. When you edit your configuration file, the plugin detects the changes and applies them seamlessly.

#### Configuration Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `configReload.enabled` | boolean | `false` | Enable/disable configuration hot reload |
| `configReload.watchFile` | boolean | `true` | Watch config file for changes |
| `configReload.debounceMs` | number | `1000` | Debounce delay (ms) to handle multiple file writes |
| `configReload.notifyOnReload` | boolean | `true` | Show toast notifications on reload |

#### How It Works

1. **File Watching**: When enabled, the plugin watches your configuration file for changes
2. **Debouncing**: Multiple file writes (e.g., from editors) are debounced to prevent unnecessary reloads
3. **Validation**: New configuration is validated before applying it
4. **Graceful Application**: If valid, the new configuration is applied without interrupting active sessions
5. **Toast Notifications**: You receive toast notifications for successful or failed reloads

#### Behavior

**What gets reloaded:**
- Fallback model list
- Cooldown periods
- Fallback mode
- Subagent fallback and maximum-depth settings
- Retry policies
- Circuit breaker settings
- Custom, ignored, and learned error patterns
- Metrics configuration
- Log configuration
- Health tracking settings

**What doesn't change:**
- Active session states
- Rate-limited model tracking
- Health tracking data
- Metrics history

#### Configuration Examples

**Enable hot reload:**
```json
{
  "configReload": {
    "enabled": true
  }
}
```

**Full configuration:**
```json
{
  "configReload": {
    "enabled": true,
    "watchFile": true,
    "debounceMs": 1000,
    "notifyOnReload": true
  }
}
```

#### Important Notes

- **Disabled by default**: Set `configReload.enabled: true` to activate this feature
- **Valid configs only**: Invalid configurations are rejected, and old config is preserved
- **No restart needed**: You can experiment with different configurations without restarting OpenCode
- **Session preservation**: Active sessions continue working during reload

### ⚠️ Important: Configuration Required

**As of v1.43.0, this plugin requires explicit configuration.**

The default fallback models array is empty, meaning no fallback behavior will occur until you create a configuration file.

**You must create a config file at one of these locations:**

**Config file search order (first one that parses wins):**
1. `~/.opencode/rate-limit-fallback.json` (recommended for most users)
2. `~/rate-limit-fallback.json`
3. `$XDG_CONFIG_HOME/opencode/rate-limit-fallback.json` (`~/.config/opencode/` by default)
4. `$XDG_CONFIG_HOME/rate-limit-fallback.json`

> **Note**: Project and worktree files are read only with `"allowProjectConfig": true` in the personal file (see [Configuration](#configuration)).

**If no config file is found, the plugin will:**
- Log a warning message
- Not perform any fallback operations
- Continue functioning normally with rate-limited models

**Minimum working configuration:**
```json
{
  "fallbackModels": [
    { "providerID": "anthropic", "modelID": "claude-3-5-sonnet-20250514" }
  ]
}
```

## Migrating from v1.42.x or earlier

### Breaking Change: Empty Default Models

**What changed?**
- v1.43.0 removed the default fallback models
- You must now explicitly configure your fallback models
- The plugin will not work without a configuration file

**Why was this changed?**
- To prevent unintended model usage (e.g., Gemini when not wanted)
- To make configuration errors obvious immediately
- To give users explicit control over which models to use

### How to Migrate

1. **Create a config file** at one of the locations listed above
2. **Add your desired fallback models** to the `fallbackModels` array
3. **Restart OpenCode** to load the new configuration

### Example Migration

**Before v1.43.0** (no config needed, used defaults):
```
Plugin automatically used Claude and Gemini models as fallbacks
```

**After v1.43.0** (must create config):
```json
{
  "fallbackModels": [
    { "providerID": "anthropic", "modelID": "claude-3-5-sonnet-20250514" },
    { "providerID": "google", "modelID": "gemini-2.5-pro" }
  ],
  "enabled": true
}
```

## Troubleshooting

### "No fallback models configured" warning

**Problem**: You see a warning about no fallback models configured.

**Solution**: Create a config file with your desired fallback models. See the Configuration section above for details.

### Plugin isn't falling back when rate limited

**Problem**: Rate limits occur but no fallback happens.

**Solutions**:
1. Check that a config file exists and is valid
2. Verify that `fallbackModels` is not empty in your config
3. Check that `enabled: true` is set in your config
4. Review logs for error messages

### "Config file not found" warning

**Problem**: You see warnings about config file not being found.

**Solution**: Create a config file at one of the recommended locations:

**Config file search order (first one that parses wins):**
1. `~/.opencode/rate-limit-fallback.json` (recommended for most users)
2. `~/rate-limit-fallback.json`
3. `$XDG_CONFIG_HOME/opencode/rate-limit-fallback.json` (`~/.config/opencode/` by default)
4. `$XDG_CONFIG_HOME/rate-limit-fallback.json`

> **Note**: Project and worktree files are read only with `"allowProjectConfig": true` in the personal file (see [Configuration](#configuration)).

### All models exhausted quickly

**Problem**: Fallback models are exhausted in a short time.

**Solutions**:
1. Add more fallback models to your config
2. Increase `cooldownMs` to allow models to recover
3. Consider using `fallbackMode: "cycle"` to reset automatically
4. Check your API rate limits

## How It Works

1. **Detection**: The plugin listens for rate limit errors via:
    - `session.error` events
    - `message.updated` events with errors
    - `session.status` events with `type: "retry"`

2. **Abort**: When a rate limit is detected, the current session is aborted to stop OpenCode's internal retry mechanism.

3. **Fallback**: The plugin selects the next available model from the fallback list and resends the last user message.

4. **Cooldown**: Rate-limited models are tracked and skipped for the configured cooldown period.

## Subagent Support

When OpenCode uses subagents (e.g., for complex tasks requiring specialized agents):

- **Automatic Detection**: The plugin detects child `session.created` events through `info.parentID`
- **Hierarchy Tracking**: Maintains parent-child relationships between sessions
- **Targeted Retry**: When a subagent hits a rate limit, only that child session is retried with the next model and the same agent
- **Independent State**: Parent and sibling sessions keep their own active models and retry state

### Subagent Configuration

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `maxSubagentDepth` | number | `10` | Maximum nesting depth for subagent hierarchies |
| `enableSubagentFallback` | boolean | `true` | Enable/disable fallback for subagent sessions |

Set `enableSubagentFallback` to `true` when you want child sessions created by
`Task` or custom subagents to use the fallback list. With `false`, rate-limit
events from tracked child sessions are left to OpenCode.

## Logging

Plugin diagnostics are sent through [OpenCode's structured application log API](https://opencode.ai/docs/plugins/#logging). The plugin does not write diagnostics with `console.*`, so enabling `info` logging does not inject messages into the TUI console overlay.

## Metrics

 The plugin includes a metrics collection feature that tracks:
  - Rate limit events per provider/model
  - Fallback statistics (total, successful, failed, average duration)
  - **Retry statistics** (total attempts, successes, failures, average delay)
  - Model performance (requests, successes, failures, response time)
  - **Circuit breaker statistics** (state transitions, open/closed counts)
  - **Dynamic prioritization statistics** (enabled status, reorder count, models with scores)
  - **Pattern learning statistics** (processed, learned, rejected, persistence failures, average confidence, learned-pattern matches)

### Metrics Configuration

Metrics can be configured via the `metrics` section in your config file:

```json
{
  "metrics": {
    "enabled": true,
    "output": {
      "console": true,
      "file": "/path/to/metrics.json",
      "format": "pretty"
    },
    "resetInterval": "daily"
  }
}
```

### Metrics Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `enabled` | boolean | `false` | Enable/disable metrics collection |
| `output.console` | boolean | `true` | Send metrics reports to the OpenCode application log |
| `output.file` | string | `undefined` | Path to save metrics file |
| `output.format` | string | `"pretty"` | Output format: `"pretty"`, `"json"`, or `"csv"` |
| `resetInterval` | string | `"daily"` | Reset interval: `"hourly"`, `"daily"`, or `"weekly"` |

### Output Formats

**Pretty** (human-readable):
```
============================================================
Rate Limit Fallback Metrics
============================================================
Started: 2025-02-10T02:00:00.000Z
Generated: 2025-02-10T02:30:00.000Z

Rate Limits:
----------------------------------------
  anthropic/claude-3-5-sonnet-20250514:
    Count: 5
    First: 2025-02-10T02:00:00.000Z
    Last: 2025-02-10T02:29:00.000Z
    Avg Interval: 3.50s

Fallbacks:
----------------------------------------
  Total: 3
  Successful: 2
  Failed: 1
  Avg Duration: 1.25s

Retries:
----------------------------------------
  Total: 12
  Successful: 8
  Failed: 4
  Avg Delay: 2.5s

  By Model:
    anthropic/claude-3-5-sonnet-20250514:
      Attempts: 5
      Successes: 3
      Success Rate: 60.0%
    google/gemini-2.5-pro:
      Attempts: 7
      Successes: 5
      Success Rate: 71.4%

Model Performance:
----------------------------------------
   google/gemini-2.5-pro:
     Requests: 10
     Successes: 9
     Failures: 1
     Avg Response: 0.85s
     Success Rate: 90.0%

  Circuit Breaker:
  ----------------------------------------
    anthropic/claude-3-5-sonnet-20250514:
      State: OPEN
      Failures: 5
      Successes: 0
      State Transitions: 2
    google/gemini-2.5-pro:
      State: CLOSED
      Failures: 2
      Successes: 8
      State Transitions: 3

  Dynamic Prioritization:
  ----------------------------------------
    Enabled: Yes
    Reorders: 5
    Models with dynamic scores: 3
  ```

 **JSON** (machine-readable):
```json
{
  "rateLimits": {
    "anthropic/claude-3-5-sonnet-20250514": {
      "count": 5,
      "firstOccurrence": 1739148000000,
      "lastOccurrence": 1739149740000,
      "averageInterval": 3500
    }
  },
  "fallbacks": {
    "total": 3,
    "successful": 2,
    "failed": 1,
    "averageDuration": 1250,
    "byTargetModel": {
      "google/gemini-2.5-pro": {
        "usedAsFallback": 2,
        "successful": 2,
        "failed": 0
      }
    }
  },
  "retries": {
    "total": 12,
    "successful": 8,
    "failed": 4,
    "averageDelay": 2500,
    "byModel": {
      "anthropic/claude-3-5-sonnet-20250514": {
        "attempts": 5,
        "successes": 3
      },
      "google/gemini-2.5-pro": {
        "attempts": 7,
        "successes": 5
      }
    }
  },
   "modelPerformance": {
     "google/gemini-2.5-pro": {
       "requests": 10,
       "successes": 9,
       "failures": 1,
       "averageResponseTime": 850
     }
   },
   "circuitBreaker": {
     "anthropic/claude-3-5-sonnet-20250514": {
       "currentState": "OPEN",
       "failures": 5,
       "successes": 0,
       "stateTransitions": 2
     },
     "google/gemini-2.5-pro": {
       "currentState": "CLOSED",
       "failures": 2,
       "successes": 8,
       "stateTransitions": 3
      }
    },
    "dynamicPrioritization": {
      "enabled": true,
      "reorders": 5,
      "modelsWithDynamicScores": 3
    },
    "startedAt": 1739148000000,
    "generatedAt": 1739149800000
  }
  ```

**CSV** (spreadsheet-friendly):
```
=== RATE_LIMITS ===
model,count,first_occurrence,last_occurrence,avg_interval_ms
anthropic/claude-3-5-sonnet-20250514,5,1739148000000,1739149740000,3500

=== FALLBACKS_SUMMARY ===
total,successful,failed,avg_duration_ms
3,2,1,1250

=== RETRIES_SUMMARY ===
total,successful,failed,avg_delay_ms
12,8,4,2500

=== RETRIES_BY_MODEL ===
model,attempts,successes,success_rate
anthropic/claude-3-5-sonnet-20250514,5,3,60.0
google/gemini-2.5-pro,7,5,71.4

 === MODEL_PERFORMANCE ===
 model,requests,successes,failures,avg_response_time_ms,success_rate
 google/gemini-2.5-pro,10,9,1,850,90.0

  === CIRCUIT_BREAKER ===
  model,current_state,failures,successes,state_transitions
  anthropic/claude-3-5-sonnet-20250514,OPEN,5,0,2
  google/gemini-2.5-pro,CLOSED,2,8,3

  === DYNAMIC_PRIORITIZATION ===
  enabled,reorders,models_with_dynamic_scores
  Yes,5,3
  ```

## License

MIT
