import { OverviewPanel } from '@/components/OverviewPanel';
import { PageHeader } from '@/components/PageHeader';

export default function Home() {
  return (
    <>
      <PageHeader title="Overview" description="Runner health, local tooling, and live activity." />
      <OverviewPanel />
    </>
  );
}
