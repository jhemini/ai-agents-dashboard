import { PageHeader } from '@/components/PageHeader';
import { SecretsPanel } from '@/components/SecretsPanel';

export default function SettingsPage() {
  return (
    <>
      <PageHeader
        title="Secrets"
        description="API tokens for ClickUp, Jira, Slack and Theme Access passwords. Phase 1 adds per-agency forms on top of this."
      />
      <SecretsPanel />
    </>
  );
}
