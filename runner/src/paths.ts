import { homedir } from 'node:os';
import { join } from 'node:path';

export const HOME = homedir();
export const DEFAULT_PROFILE_DIR = join(HOME, '.claude');

/** ~/.claude keeps its account file outside the dir; every other profile keeps it inside. */
export function accountFile(configDir: string) {
  return configDir === DEFAULT_PROFILE_DIR ? join(HOME, '.claude.json') : join(configDir, '.claude.json');
}

/**
 * Env for spawning `claude` as a profile. The default profile must run with CLAUDE_CONFIG_DIR *unset*:
 * pointing it at ~/.claude would make Claude look for ~/.claude/.claude.json and appear logged out.
 */
export function profileEnv(configDir: string): NodeJS.ProcessEnv {
  const env = { ...process.env };
  if (configDir === DEFAULT_PROFILE_DIR) delete env.CLAUDE_CONFIG_DIR;
  else env.CLAUDE_CONFIG_DIR = configDir;
  return env;
}

export function expandHome(p: string) {
  return p === '~' ? HOME : p.startsWith('~/') ? join(HOME, p.slice(2)) : p;
}
