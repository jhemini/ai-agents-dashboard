import { PageHeader } from '@/components/PageHeader';
import { DefaultModePanel } from '@/components/DefaultModePanel';
import { IdentityRulesPanel } from '@/components/IdentityRulesPanel';
import { SecretsPanel } from '@/components/SecretsPanel';

export default function SettingsPage() {
  return (
    <>
      <PageHeader
        title="Settings"
        description="Default agent mode, stored secrets (API tokens, Theme Access passwords) and commit identity rules."
      />
      <DefaultModePanel />
      <SecretsPanel />
      <IdentityRulesPanel />
    </>
  );
}
