// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import TopBar from '@/components/TopBar';

const WalletBar = dynamic(() => import('@/components/WalletBar'), { ssr: false });
import { decodeShare, type SharePayload } from '@/lib/share';
import { createProjectFromFiles, loadProjects, mergeProject, saveProjects } from '@/lib/storage';

export default function SharePage() {
  const router = useRouter();
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const token = window.location.hash.replace(/^#/, '');
    if (!token) {
      setError('This share link is empty.');
      return;
    }
    void decodeShare(token).then(setPayload).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'This share link could not be opened.');
    });
  }, []);

  const save = () => {
    if (!payload) return;
    const project = createProjectFromFiles(payload.name, payload.files, { kind: 'template' });
    if (payload.folders.length) project.folders = payload.folders;
    saveProjects(mergeProject(loadProjects(), project));
    router.push(`/p/${project.id}`);
  };

  return (
    <div className="min-h-screen" style={{ background: 'var(--color-canvas)', color: 'var(--color-ink)' }}>
      <TopBar>
        <WalletBar />
      </TopBar>
      <main className="mx-auto max-w-xl px-4 pb-16 pt-12">
        <h1 className="display text-[40px]">Shared package</h1>
        {error && <p className="mt-4" style={{ color: 'var(--color-danger)' }}>{error}</p>}
        {payload && (
          <>
            <p className="mt-4 text-[17px]">{payload.name}</p>
            <ul className="mt-4 text-[14px]" style={{ color: 'var(--color-ink-subtle)' }}>
              {Object.keys(payload.files).map((file) => <li key={file}>{file}</li>)}
            </ul>
            <button type="button" onClick={save} className="mt-6 h-11 rounded-full px-4 text-[14px] font-semibold" style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}>
              Save a copy in this browser
            </button>
          </>
        )}
      </main>
    </div>
  );
}
