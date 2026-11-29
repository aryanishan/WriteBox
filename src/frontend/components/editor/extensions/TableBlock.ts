import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { TableComponent } from './TableComponent';

export const TableBlock = Node.create({
  name: 'tableBlock',

  group: 'block',

  atom: true,

  addAttributes() {
    return {
      rows: {
        default: [
          ['Topic', 'Details', 'Status'],
          ['', '', ''],
          ['', '', ''],
        ],
        parseHTML: element => {
          const raw = element.getAttribute('data-rows');
          try {
            return raw ? JSON.parse(raw) : undefined;
          } catch {
            return undefined;
          }
        },
        renderHTML: attributes => ({
          'data-rows': JSON.stringify(attributes.rows),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="table-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'table-block' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(TableComponent);
  },
});
