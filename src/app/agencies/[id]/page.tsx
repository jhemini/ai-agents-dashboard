import { AgencyDetail } from '@/components/agencies/AgencyDetail';

export default async function AgencyPage({ params }: PageProps<'/agencies/[id]'>) {
  const { id } = await params;
  return <AgencyDetail id={id} />;
}
