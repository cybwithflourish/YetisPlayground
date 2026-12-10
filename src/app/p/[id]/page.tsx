// SPDX-License-Identifier: GPL-3.0-only

import Playground from '@/components/Playground';

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Playground projectId={id} />;
}
