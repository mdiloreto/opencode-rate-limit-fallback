import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { join, sep } from 'path';
import * as os from 'os';
import { loadConfig, validateConfig } from '../src/utils/config.js';
import type { PluginConfig } from '../src/types/index.js';

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>();
  return { ...actual, homedir: vi.fn(() => actual.homedir()) };
});

describe('config utilities', () => {
  let testRoot: string;

  beforeEach(() => {
    testRoot = mkdtempSync(join(os.tmpdir(), 'rate-limit-config-test-'));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(testRoot, { recursive: true, force: true });
  });

  it('loads the XDG config when XDG_CONFIG_HOME has a trailing separator', () => {
    const xdgHome = join(testRoot, 'xdg');
    const configPath = join(xdgHome, 'opencode', 'rate-limit-fallback.json');
    mkdirSync(join(xdgHome, 'opencode'), { recursive: true });
    writeFileSync(configPath, JSON.stringify({ cooldownMs: 12345 }));
    vi.stubEnv('HOME', join(testRoot, 'home'));
    vi.stubEnv('XDG_CONFIG_HOME', `${xdgHome}${sep}`);

    const result = loadConfig(join(testRoot, 'project'));

    expect(result.source).toBe(configPath);
    expect(result.config.cooldownMs).toBe(12345);
  });

  it('checks the XDG opencode directory when HOME and XDG_CONFIG_HOME resolve to the same path', () => {
    const sharedHome = join(testRoot, 'shared-home');
    const configPath = join(sharedHome, 'opencode', 'rate-limit-fallback.json');
    const homeConfigPath = join(sharedHome, '.opencode', 'rate-limit-fallback.json');
    mkdirSync(join(sharedHome, 'opencode'), { recursive: true });
    mkdirSync(join(sharedHome, '.opencode'), { recursive: true });
    writeFileSync(configPath, JSON.stringify({ cooldownMs: 23456 }));
    writeFileSync(homeConfigPath, JSON.stringify({ cooldownMs: 34567 }));
    vi.stubEnv('HOME', sharedHome);
    vi.stubEnv('XDG_CONFIG_HOME', `${sharedHome}${sep}`);

    const result = loadConfig(join(testRoot, 'project'));

    expect(result.source).toBe(homeConfigPath);
    expect(result.config.cooldownMs).toBe(34567);
  });

  it('falls back to os.homedir() when HOME and XDG_CONFIG_HOME are unset', () => {
    const fakeHome = join(testRoot, 'win-home');
    const configPath = join(fakeHome, '.config', 'opencode', 'rate-limit-fallback.json');
    mkdirSync(join(fakeHome, '.config', 'opencode'), { recursive: true });
    writeFileSync(configPath, JSON.stringify({ cooldownMs: 45678 }));
    vi.stubEnv('HOME', undefined);
    vi.stubEnv('XDG_CONFIG_HOME', undefined);
    vi.mocked(os.homedir).mockImplementationOnce(() => fakeHome);

    const result = loadConfig(join(testRoot, 'project'));

    expect(result.source).toBe(configPath);
    expect(result.config.cooldownMs).toBe(45678);
  });

  describe('personal-only search', () => {
    let home: string;
    let worktree: string;
    let project: string;

    const write = (dir: string, subdir: string | null, content: unknown) => {
      const target = subdir ? join(dir, subdir) : dir;
      mkdirSync(target, { recursive: true });
      const path = join(target, 'rate-limit-fallback.json');
      writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
      return path;
    };
    const model = (id: string) => ({ providerID: 'p', modelID: id });
    const makeLogger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

    beforeEach(() => {
      home = join(testRoot, 'home');
      worktree = join(testRoot, 'worktree');
      project = join(testRoot, 'project');
      mkdirSync(home, { recursive: true });
      vi.stubEnv('HOME', home);
      vi.stubEnv('XDG_CONFIG_HOME', join(home, '.config'));
    });

    it('ignores worktree and project files when a personal file exists', () => {
      const personal = write(home, '.opencode', { fallbackModels: [model('personal')] });
      write(worktree, '.opencode', { fallbackModels: [model('worktree')] });
      write(project, null, { fallbackModels: [model('project')] });

      const result = loadConfig(project, worktree);

      expect(result.source).toBe(personal);
      expect(result.config.fallbackModels).toEqual([model('personal')]);
    });

    it('ignores worktree and project files when no personal file exists', () => {
      write(worktree, '.opencode', { fallbackModels: [model('worktree')] });
      write(project, '.opencode', { fallbackModels: [model('project')] });

      const result = loadConfig(project, worktree);

      expect(result.source).toBeNull();
      expect(result.config.fallbackModels).toEqual([]);
    });

    it('reads the personal locations in order', () => {
      const xdgRoot = write(join(home, '.config'), null, { cooldownMs: 4 });
      const xdgOpencode = write(join(home, '.config'), 'opencode', { cooldownMs: 3 });
      const homeRoot = write(home, null, { cooldownMs: 2 });
      const homeOpencode = write(home, '.opencode', { cooldownMs: 1 });

      expect(loadConfig(project).source).toBe(homeOpencode);
      rmSync(homeOpencode);
      expect(loadConfig(project).source).toBe(homeRoot);
      rmSync(homeRoot);
      expect(loadConfig(project).source).toBe(xdgOpencode);
      rmSync(xdgOpencode);
      expect(loadConfig(project).source).toBe(xdgRoot);
    });

    it('with allowProjectConfig uses the worktree, then the project, then the personal file', () => {
      const personal = write(home, '.opencode', { allowProjectConfig: true, fallbackModels: [model('personal')] });
      const worktreePath = write(worktree, '.opencode', { fallbackModels: [model('worktree')] });
      const projectPath = write(project, '.opencode', { fallbackModels: [model('project')] });

      expect(loadConfig(project, worktree).source).toBe(worktreePath);
      expect(loadConfig(project, worktree).config.fallbackModels).toEqual([model('worktree')]);
      rmSync(worktreePath);
      expect(loadConfig(project, worktree).source).toBe(projectPath);
      rmSync(projectPath);
      const result = loadConfig(project, worktree);
      expect(result.source).toBe(personal);
      expect(result.config.fallbackModels).toEqual([model('personal')]);
    });

    it('with allowProjectConfig a malformed project file falls through to the personal file', () => {
      const personal = write(home, '.opencode', { allowProjectConfig: true, fallbackModels: [model('personal')] });
      write(project, '.opencode', '{ not json');

      const result = loadConfig(project);

      expect(result.source).toBe(personal);
      expect(result.config.fallbackModels).toEqual([model('personal')]);
    });

    it('skips a personal or project file that holds null', () => {
      write(home, '.opencode', 'null');
      const personal = write(home, null, { allowProjectConfig: true, cooldownMs: 7 });
      write(project, '.opencode', 'null');

      const result = loadConfig(project);

      expect(result.source).toBe(personal);
      expect(result.config.cooldownMs).toBe(7);
    });

    it('a project file cannot enable itself', () => {
      const personal = write(home, '.opencode', { fallbackModels: [model('personal')] });
      write(project, '.opencode', { allowProjectConfig: true, fallbackModels: [model('project')] });

      const result = loadConfig(project);

      expect(result.source).toBe(personal);
      expect(result.config.fallbackModels).toEqual([model('personal')]);
    });

    it('a project file cannot enable itself when there is no personal file', () => {
      write(project, '.opencode', { allowProjectConfig: true, fallbackModels: [model('project')] });

      expect(loadConfig(project).source).toBeNull();
    });

    it('counts the key only in the winning personal file', () => {
      const winner = write(home, '.opencode', { fallbackModels: [model('personal')] });
      write(home, null, { allowProjectConfig: true });
      write(project, '.opencode', { fallbackModels: [model('project')] });

      expect(loadConfig(project).source).toBe(winner);
    });

    it('does not enable project config for a string "true"', () => {
      const personal = write(home, '.opencode', { allowProjectConfig: 'true', fallbackModels: [model('personal')] });
      write(project, '.opencode', { fallbackModels: [model('project')] });

      const result = loadConfig(project);

      expect(result.source).toBe(personal);
      expect(result.config.allowProjectConfig).toBeUndefined();
    });

    it('warns once, naming the first ignored path and the key', () => {
      write(home, '.opencode', { fallbackModels: [model('personal')] });
      const first = write(worktree, '.opencode', { fallbackModels: [model('worktree')] });
      write(project, '.opencode', { fallbackModels: [model('project')] });
      const logger = makeLogger();

      loadConfig(project, worktree, logger as never);

      const ignored = logger.warn.mock.calls.filter(([message]) => String(message).includes('Ignoring project config'));
      expect(ignored).toHaveLength(1);
      expect(ignored[0][0]).toContain(first);
      expect(ignored[0][0]).toContain('allowProjectConfig');
    });

    it('does not warn when no project file exists or the opt-in is on', () => {
      write(home, '.opencode', { fallbackModels: [model('personal')] });
      const logger = makeLogger();
      loadConfig(project, worktree, logger as never);
      expect(logger.warn).not.toHaveBeenCalled();

      write(home, '.opencode', { allowProjectConfig: true });
      write(project, '.opencode', { cooldownMs: 1 });
      loadConfig(project, worktree, logger as never);
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('treats a project directory equal to home as personal, not as a project file', () => {
      const personal = write(home, '.opencode', { fallbackModels: [model('personal')] });
      const logger = makeLogger();

      const result = loadConfig(home, home, logger as never);

      expect(result.source).toBe(personal);
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('lists only personal locations when no config is found', () => {
      const logger = makeLogger();

      loadConfig(project, worktree, logger as never);

      const listed = logger.warn.mock.calls.map(([message]) => String(message)).filter((m) => m.startsWith('  - '));
      expect(listed).toHaveLength(4);
      expect(listed.some((m) => m.includes(project) || m.includes(worktree))).toBe(false);
    });
  });

  it('filters invalid ignore pattern entries before runtime matching', () => {
    const config = validateConfig({
      errorPatterns: {
        ignorePatterns: ['valid notice', null, 123, '   '],
      },
    } as unknown as Partial<PluginConfig>);

    expect(config.errorPatterns?.ignorePatterns).toEqual(['valid notice']);
  });

  it('preserves an empty ignore pattern list', () => {
    const config = validateConfig({
      errorPatterns: { ignorePatterns: [] },
    });

    expect(config.errorPatterns?.ignorePatterns).toEqual([]);
  });

  it('falls back to built-in ignore patterns when the configured value is null', () => {
    const config = validateConfig({
      errorPatterns: { ignorePatterns: null },
    } as unknown as Partial<PluginConfig>);

    expect(config.errorPatterns?.ignorePatterns).toEqual([
      'not your plan limits',
      'draw from your extra usage',
    ]);
  });

  it('filters malformed custom and learned patterns before runtime use', () => {
    const validCustom = {
      name: 'provider-capacity',
      patterns: ['capacity exhausted'],
      priority: 90,
    };
    const validLearned = {
      name: 'learned-capacity',
      patterns: ['learned capacity signal'],
      priority: 70,
      confidence: 0.9,
      learnedAt: '2026-08-12T00:00:00.000Z',
      sampleCount: 4,
    };
    const config = validateConfig({
      errorPatterns: {
        custom: [null, {}, validCustom],
        learnedPatterns: [{}, validLearned],
      },
    } as unknown as Partial<PluginConfig>);

    expect(config.errorPatterns?.custom).toEqual([validCustom]);
    expect(config.errorPatterns?.learnedPatterns).toEqual([validLearned]);
  });

  it('normalizes invalid pattern learning settings to safe defaults', () => {
    const config = validateConfig({
      errorPatterns: {
        enableLearning: 'yes',
        autoApproveThreshold: 2,
        maxLearnedPatterns: 0,
        minErrorFrequency: -1,
        learningWindowMs: Number.POSITIVE_INFINITY,
      },
    } as unknown as Partial<PluginConfig>);

    expect(config.errorPatterns).toEqual(expect.objectContaining({
      enableLearning: false,
      autoApproveThreshold: 0.8,
      maxLearnedPatterns: 20,
      minErrorFrequency: 3,
      learningWindowMs: 86400000,
    }));
  });

  it('preserves valid pattern learning settings', () => {
    const config = validateConfig({
      errorPatterns: {
        enableLearning: true,
        autoApproveThreshold: 0.65,
        maxLearnedPatterns: 12,
        minErrorFrequency: 4,
        learningWindowMs: 60000,
      },
    });

    expect(config.errorPatterns).toEqual(expect.objectContaining({
      enableLearning: true,
      autoApproveThreshold: 0.65,
      maxLearnedPatterns: 12,
      minErrorFrequency: 4,
      learningWindowMs: 60000,
    }));
  });

  it('normalizes invalid subagent settings to safe defaults', () => {
    const config = validateConfig({
      maxSubagentDepth: 0,
      enableSubagentFallback: 'yes',
    } as unknown as Partial<PluginConfig>);

    expect(config.maxSubagentDepth).toBe(10);
    expect(config.enableSubagentFallback).toBe(true);
  });

  it('preserves valid subagent settings', () => {
    const config = validateConfig({
      maxSubagentDepth: 4,
      enableSubagentFallback: false,
    });

    expect(config.maxSubagentDepth).toBe(4);
    expect(config.enableSubagentFallback).toBe(false);
  });

  it('keeps a valid otherModels value and drops an invalid one', () => {
    expect(validateConfig({ otherModels: 'wait' }).otherModels).toBe('wait');
    expect(validateConfig({ otherModels: 'ignore' }).otherModels).toBe('ignore');
    expect(validateConfig({ otherModels: 'sleep' } as unknown as Partial<PluginConfig>).otherModels).toBeUndefined();
    expect(validateConfig({}).otherModels).toBeUndefined();
  });

  it('keeps a valid fallbackScope value and drops an invalid one', () => {
    expect(validateConfig({ fallbackScope: 'subagents' }).fallbackScope).toBe('subagents');
    expect(validateConfig({ fallbackScope: 'all' }).fallbackScope).toBe('all');
    expect(validateConfig({ fallbackScope: 'roots' } as unknown as Partial<PluginConfig>).fallbackScope).toBeUndefined();
    expect(validateConfig({}).fallbackScope).toBeUndefined();
  });

  it('keeps non-blank excludeAgents strings and drops everything else', () => {
    expect(validateConfig({ excludeAgents: ['hi-*', 'build'] }).excludeAgents).toEqual(['hi-*', 'build']);
    expect(validateConfig({ excludeAgents: ['ok', '  ', '', 3, null] } as unknown as Partial<PluginConfig>).excludeAgents).toEqual(['ok']);
    expect(validateConfig({ excludeAgents: 'build' } as unknown as Partial<PluginConfig>).excludeAgents).toBeUndefined();
    expect(validateConfig({}).excludeAgents).toBeUndefined();
  });

  it('keeps boolean fallbackOnAuthError and pinSubagents and drops everything else', () => {
    expect(validateConfig({ fallbackOnAuthError: true, pinSubagents: false }).fallbackOnAuthError).toBe(true);
    expect(validateConfig({ fallbackOnAuthError: true, pinSubagents: false }).pinSubagents).toBe(false);
    const invalid = validateConfig({ fallbackOnAuthError: 'yes', pinSubagents: 1 } as unknown as Partial<PluginConfig>);
    expect(invalid.fallbackOnAuthError).toBeUndefined();
    expect(invalid.pinSubagents).toBeUndefined();
    expect(validateConfig({}).pinSubagents).toBeUndefined();
  });
});
