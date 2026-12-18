// SPDX-License-Identifier: GPL-3.0-only

import Link from 'next/link';
import type { ReactNode } from 'react';
import { inlineText, type Block, type Inline } from '@/lib/markdown';

function Inlines({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((node, index) => {
        if (node.type === 'text') return <span key={index}>{node.text}</span>;
        if (node.type === 'code') return <code key={index}>{node.text}</code>;
        if (node.type === 'strong') return <strong key={index}><Inlines nodes={node.children} /></strong>;
        const external = /^https?:/i.test(node.href);
        if (external) {
          return (
            <a key={index} href={node.href} target="_blank" rel="noreferrer">
              <Inlines nodes={node.children} />
            </a>
          );
        }
        if (node.href.startsWith('/')) {
          return (
            <Link key={index} href={node.href}>
              <Inlines nodes={node.children} />
            </Link>
          );
        }
        return (
          <a key={index} href={node.href}>
            <Inlines nodes={node.children} />
          </a>
        );
      })}
    </>
  );
}

export default function MarkdownView({ blocks }: { blocks: Block[] }) {
  return (
    <div className="docs-prose">
      {blocks.map((block, index) => renderBlock(block, index))}
    </div>
  );
}

function renderBlock(block: Block, index: number): ReactNode {
  if (block.type === 'heading') {
    const content = <Inlines nodes={block.children} />;
    if (block.level === 1) return <h1 key={index} id={block.id}>{content}</h1>;
    if (block.level === 2) return <h2 key={index} id={block.id}>{content}</h2>;
    return <h3 key={index} id={block.id}>{content}</h3>;
  }
  if (block.type === 'paragraph') return <p key={index}><Inlines nodes={block.children} /></p>;
  if (block.type === 'quote') {
    return (
      <blockquote key={index} className="docs-note">
        <p><Inlines nodes={block.children} /></p>
      </blockquote>
    );
  }
  if (block.type === 'list') {
    const items = block.items.map((item, itemIndex) => <li key={itemIndex}><Inlines nodes={item} /></li>);
    return block.ordered ? <ol key={index}>{items}</ol> : <ul key={index}>{items}</ul>;
  }
  if (block.type === 'code') {
    return (
      <pre key={index}>
        <code>{block.text}</code>
      </pre>
    );
  }
  return (
    <div key={index} className="docs-table-wrap">
      <table>
        <thead>
          <tr>
            {block.headers.map((cell, cellIndex) => <th key={cellIndex}><Inlines nodes={cell} /></th>)}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, cellIndex) => <td key={cellIndex}><Inlines nodes={cell} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function paragraphText(blocks: Block[]): string {
  const paragraph = blocks.find((block) => block.type === 'paragraph');
  if (!paragraph || paragraph.type !== 'paragraph') return '';
  return inlineText(paragraph.children);
}
