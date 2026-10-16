import { PageHeader } from '@/components/PageHeader';
import { IdentityRulesPanel } from '@/components/IdentityRulesPanel';
import { SecretsPanel } from '@/components/SecretsPanel';

export default function SettingsPage() {
  return (
    <>
      <PageHeader
        title="Settings"
        description="Stored secrets (API tokens, Theme Access passwords) and commit identity rules."
      />
      <SecretsPanel />
      <IdentityRulesPanel />
    </>
  );
}
