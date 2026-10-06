import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { ProfileInfo, SkillInfo } from '../../shared/runner';
import { cachedMcp } from './mcp';
import { accountFile, DEFAULT_PROFILE_DIR, HOME } from './paths';

export const RULES_FILE = 'AGENCY.md';

function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

function frontmatter(path: string): Record<string, unknown> {
  try {
    const match = /^---\n([\s\S]*?)\n---/.exec(readFileSync(path, 'utf8'));
    return match ? ((parseYaml(match[1]) as Record<string, unknown>) ?? {}) : {};
  } catch {
    return {};
  }
}

function realpath(p: string) {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

function listDir(dir: string) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function discoverSkills(configDir: string): SkillInfo[] {
  const skills: SkillInfo[] = [];

  // skills/<name>/SKILL.md (often symlinked from a shared skills repo)
  for (const entry of listDir(join(configDir, 'skills'))) {
    const file = join(configDir, 'skills', entry, 'SKILL.md');
    if (entry === 'synced' || !existsSync(file)) continue;
    const fm = frontmatter(file);
    skills.push({
      name: String(fm.name ?? entry),
      description: String(fm.description ?? ''),
      source: 'skill',
      path: realpath(join(configDir, 'skills', entry)),
    });
  }

  // commands/*.md — slash commands; title is the first heading
  for (const entry of listDir(join(configDir, 'commands'))) {
    if (!entry.endsWith('.md')) continue;
    const file = join(configDir, 'commands', entry);
    let description = '';
    try {
      description = /^#\s+(.+)$/m.exec(readFileSync(file, 'utf8'))?.[1] ?? '';
    } catch {
      // unreadable command file — still list it
    }
    skills.push({ name: basename(entry, '.md'), description, source: 'command', path: realpath(file) });
  }

  // claude.ai synced skills: skills/synced/<bucket>/manifest.json
  for (const bucket of listDir(join(configDir, 'skills', 'synced'))) {
    const manifest = readJson<{ skills?: { name: string; description?: string }[] }>(
      join(configDir, 'skills', 'synced', bucket, 'manifest.json')
    );
    for (const s of manifest?.skills ?? []) {
      skills.push({ name: s.name, description: s.description ?? '', source: 'synced' });
    }
  }

  // Installed plugins (each may bundle skills, commands and MCP servers)
  const plugins = readJson<{ plugins?: Record<string, unknown> }>(join(configDir, 'plugins', 'installed_plugins.json'));
  for (const id of Object.keys(plugins?.plugins ?? {})) {
    skills.push({ name: id.split('@')[0], description: id, source: 'plugin' });
  }

  return skills;
}

interface AccountJson {
  oauthAccount?: { emailAddress?: string; organizationName?: string };
  projects?: Record<string, unknown>;
  claudeAiMcpEverConnected?: string[];
}

export function readProfile(configDir: string): ProfileInfo {
  const exists = existsSync(configDir);
  const account = readJson<AccountJson>(accountFile(configDir));
  const { servers, checkedAt } = cachedMcp(configDir);

  const knownProjects = Object.keys(account?.projects ?? {}).filter((p) => {
    if (p === HOME) return false;
    try {
      return statSync(p).isDirectory();
    } catch {
      return false;
    }
  });

  return {
    configDir,
    exists,
    isDefault: configDir === DEFAULT_PROFILE_DIR,
    account: {
      email: account?.oauthAccount?.emailAddress ?? null,
      organization: account?.oauthAccount?.organizationName ?? null,
    },
    knownProjects,
    skills: exists ? discoverSkills(configDir) : [],
    everConnected: account?.claudeAiMcpEverConnected ?? [],
    mcp: servers,
    mcpCheckedAt: checkedAt,
    hasRulesFile: existsSync(join(configDir, RULES_FILE)),
  };
}

/** All Claude config dirs in $HOME: ~/.claude plus any ~/.claude-* directory with Claude state in it. */
export function discoverProfileDirs(): string[] {
  const dirs = listDir(HOME)
    .filter((name) => name === '.claude' || name.startsWith('.claude-'))
    .map((name) => join(HOME, name))
    .filter((dir) => {
      try {
        return statSync(dir).isDirectory() && (existsSync(join(dir, 'settings.json')) || existsSync(accountFile(dir)));
      } catch {
        return false;
      }
    });
  return dirs.sort();
}
