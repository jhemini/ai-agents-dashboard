import type { SkillInfo, SkillSource } from '../../../shared/runner';
import { Card } from '../ui/card';

const GROUPS: { source: SkillSource; title: string; hint: string }[] = [
  { source: 'command', title: 'Slash commands', hint: 'commands/*.md — e.g. /start-task' },
  { source: 'skill', title: 'Profile skills', hint: 'skills/*/SKILL.md' },
  { source: 'plugin', title: 'Plugins', hint: 'Installed Claude Code plugins' },
  { source: 'synced', title: 'claude.ai skills', hint: 'Synced from the account' },
];

export function SkillsPanel({ skills }: { skills: SkillInfo[] }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {GROUPS.map(({ source, title, hint }) => {
        const items = skills.filter((s) => s.source === source);
        if (!items.length) return null;
        return (
          <Card key={source} title={`${title} (${items.length})`} bodyClassName="p-0">
            <p className="px-5 pt-3 text-xs text-slate-400">{hint}</p>
            <ul className="divide-y divide-slate-100">
              {items.map((s) => (
                <li key={`${s.source}:${s.name}`} className="px-5 py-2.5">
                  <p className="text-sm font-medium text-slate-900">
                    {source === 'command' ? '/' : ''}
                    {s.name}
                  </p>
                  {s.description && <p className="text-xs text-slate-500 line-clamp-2">{s.description}</p>}
                  {s.path && <p className="text-[11px] text-slate-400 font-mono truncate">{s.path.replace(/^\/Users\/[^/]+/, '~')}</p>}
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}
