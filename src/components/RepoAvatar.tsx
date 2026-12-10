// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useState } from 'react';
import { githubOriginLink } from '@/lib/packages';
import type { ProjectOrigin } from '@/lib/types';

export default function RepoAvatar({ origin }: { origin?: ProjectOrigin }) {
  const link = githubOriginLink(origin);
  const [failed, setFailed] = useState(false);
  if (!link) return null;

  return (
    <a
      href={link.href}
      target="_blank"
      rel="noreferrer"
      title={link.owner}
      aria-label={`Open ${link.owner}/${link.repo} on GitHub`}
      className="inline-flex h-[30px] w-[30px] shrink-0 overflow-hidden rounded-[7px] ring-1 ring-white/35 transition-transform hover:scale-110"
    >
      {failed ? (
        <span className="flex h-full w-full items-center justify-center bg-white/15 text-[13px] font-semibold uppercase text-white">
          {link.owner.slice(0, 1)}
        </span>
      ) : (
        <img
          src={`https://github.com/${encodeURIComponent(link.owner)}.png?size=64`}
          alt=""
          width={30}
          height={30}
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      )}
    </a>
  );
}
