'use client';

import React from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { Plus, Trash2, Columns, Rows } from 'lucide-react';

export function TableComponent({ node, updateAttributes, deleteNode }: NodeViewProps) {
  const rows: string[][] = (node.attrs.rows as string[][]) || [
    ['Column 1', 'Column 2', 'Column 3'],
    ['', '', ''],
  ];

  const updateCell = (rIdx: number, cIdx: number, val: string) => {
    const next = rows.map((row, ri) =>
      ri === rIdx ? row.map((cell, ci) => (ci === cIdx ? val : cell)) : row
    );
    updateAttributes({ rows: next });
  };

  const addRow = () => {
    const colCount = rows[0]?.length || 3;
    updateAttributes({ rows: [...rows, Array.from({ length: colCount }, () => '')] });
  };

  const addColumn = () => {
    const next = rows.map((row, rIdx) => [...row, rIdx === 0 ? `Column ${row.length + 1}` : '']);
    updateAttributes({ rows: next });
  };

  const removeLastRow = () => {
    if (rows.length <= 2) return;
    updateAttributes({ rows: rows.slice(0, -1) });
  };

  const removeLastColumn = () => {
    if ((rows[0]?.length ?? 0) <= 1) return;
    updateAttributes({ rows: rows.map(row => row.slice(0, -1)) });
  };

  return (
    <NodeViewWrapper className="my-4 group relative" data-drag-handle>
      <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm m-0">
            <thead>
              <tr>
                {rows[0]?.map((cell, cIdx) => (
                  <th
                    key={cIdx}
                    className="border-b border-r last:border-r-0 border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-0"
                  >
                    <input
                      type="text"
                      value={cell}
                      onChange={e => updateCell(0, cIdx, e.target.value)}
                      className="w-full px-3 py-2 bg-transparent font-semibold text-[var(--color-text-primary)] outline-none focus:bg-[var(--color-accent-light)]/40"
                      placeholder={`Column ${cIdx + 1}`}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(1).map((row, rOffset) => {
                const rIdx = rOffset + 1;
                return (
                  <tr key={rIdx} className="border-t border-[var(--color-border)]">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className="border-r last:border-r-0 border-[var(--color-border)] p-0"
                      >
                        <input
                          type="text"
                          value={cell}
                          onChange={e => updateCell(rIdx, cIdx, e.target.value)}
                          className="w-full px-3 py-2 bg-transparent text-[var(--color-text-secondary)] outline-none focus:bg-[var(--color-accent-light)]/30"
                          placeholder="..."
                        />
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Table action bar */}
        <div className="flex items-center justify-between px-2.5 py-1.5 border-t border-[var(--color-border)] bg-[var(--color-bg-secondary)] text-[11px] text-[var(--color-text-muted)]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={addRow}
              className="flex items-center gap-1 px-2 py-0.5 rounded hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] cursor-pointer"
            >
              <Rows size={11} />
              <Plus size={10} />
              <span>Row</span>
            </button>
            <button
              type="button"
              onClick={addColumn}
              className="flex items-center gap-1 px-2 py-0.5 rounded hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] cursor-pointer"
            >
              <Columns size={11} />
              <Plus size={10} />
              <span>Col</span>
            </button>
            {rows.length > 2 && (
              <button
                type="button"
                onClick={removeLastRow}
                className="px-1.5 py-0.5 rounded hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] cursor-pointer"
              >
                -Row
              </button>
            )}
            {(rows[0]?.length ?? 0) > 1 && (
              <button
                type="button"
                onClick={removeLastColumn}
                className="px-1.5 py-0.5 rounded hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] cursor-pointer"
              >
                -Col
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={deleteNode}
            className="p-1 rounded hover:bg-[var(--color-error-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-error)] cursor-pointer"
            title="Delete table"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>
    </NodeViewWrapper>
  );
}
