import { RunDetail } from '@/components/runs/RunDetail';

export default async function RunPage({ params }: PageProps<'/runs/[id]'>) {
  const { id } = await params;
  return <RunDetail id={id} />;
}
