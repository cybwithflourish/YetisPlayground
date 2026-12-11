// SPDX-License-Identifier: GPL-3.0-only

import Playground from '@/components/Playground';

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tutorial?: string }>;
}) {
  const { id } = await params;
  const { tutorial } = await searchParams;
  return <Playground projectId={id} tutorialId={tutorial} />;
}
