import React, { useEffect, useRef, useState } from 'react';
import Quill from 'quill';
import 'quill/dist/quill.snow.css';

// Toolbar icons for the table controls (Quill looks icons up by format name).
const svg = (body) =>
  `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">${body}</svg>`;
const Delta = Quill.import('delta');
const icons = Quill.import('ui/icons');
icons['table-insert'] = svg('<rect x="2" y="3" width="14" height="12" rx="1"/><path d="M2 7h14M2 11h14M7 3v12M12 3v12"/>');
icons['table-row-below'] = svg('<rect x="2" y="2" width="14" height="7" rx="1"/><path d="M9 11v5M6.5 13.5h5"/>');
icons['table-col-right'] = svg('<rect x="2" y="2" width="7" height="14" rx="1"/><path d="M11 9h5M13.5 6.5v5"/>');
icons['table-row-delete'] = svg('<rect x="2" y="2" width="14" height="7" rx="1"/><path d="M6.5 13.5h5"/>');
icons['table-col-delete'] = svg('<rect x="2" y="2" width="7" height="14" rx="1"/><path d="M11.5 9h4"/>');
icons['table-delete'] = svg('<rect x="2" y="3" width="14" height="12" rx="1"/><path d="M6 6.5l6 5M12 6.5l-6 5"/>');

const TABLE_BUTTON_TITLES = {
  'table-insert': 'Insert table (3 × 3)',
  'table-row-below': 'Add row below',
  'table-col-right': 'Add column to the right',
  'table-row-delete': 'Delete current row',
  'table-col-delete': 'Delete current column',
  'table-delete': 'Delete table',
};

// Handlers run with `this` = Quill's toolbar module. Row/column actions only
// apply when the cursor is inside a table cell; Quill ignores them otherwise.
const TABLE_HANDLERS = {
  'table-insert': function insertTable() {
    this.quill.getModule('table').insertTable(3, 3);
  },
  'table-row-below': function addRow() {
    this.quill.getModule('table').insertRowBelow();
  },
  'table-col-right': function addColumn() {
    this.quill.getModule('table').insertColumnRight();
  },
  'table-row-delete': function deleteRow() {
    this.quill.getModule('table').deleteRow();
  },
  'table-col-delete': function deleteColumn() {
    this.quill.getModule('table').deleteColumn();
  },
  'table-delete': function deleteTable() {
    this.quill.getModule('table').deleteTable();
  },
};

const BASE_TOOLBAR = [
  [{ header: [2, 3, false] }],
  ['bold', 'italic', 'underline'],
  [{ list: 'ordered' }, { list: 'bullet' }],
  ['link', 'blockquote', 'code-block'],
  [{ align: [] }],
];

const BASE_FORMATS = [
  'header', 'bold', 'italic', 'underline',
  'list', 'bullet', 'link', 'blockquote',
  'code-block', 'align',
];

// Quill 2's table blots. All four must be allowed or pasted tables are flattened.
const TABLE_FORMATS = ['table', 'table-row', 'table-body', 'table-container'];

const RichTextEditor = ({
  id, label, value, onChange, placeholder = 'Write content...',
  required = false, minHeightClass = 'min-h-[260px]', maxLength, helpText,
  enableTables = false,
}) => {
  const containerRef = useRef(null);
  const quillRef = useRef(null);
  const syncingRef = useRef(false);
  const [charCount, setCharCount] = useState(0);

  useEffect(() => {
    const text = (value || '').replace(/<[^>]*>/g, '').trim();
    setCharCount(text.length);
  }, [value]);

  useEffect(() => {
    if (!containerRef.current || quillRef.current) return undefined;
    const host = containerRef.current;
    const hostParent = host.parentElement;
    host.innerHTML = '';
    host.className = '';

    if (hostParent) {
      hostParent.querySelectorAll(':scope > .ql-toolbar').forEach((node) => node.remove());
    }

    const toolbarContainer = enableTables
      ? [...BASE_TOOLBAR, Object.keys(TABLE_HANDLERS), ['clean']]
      : [...BASE_TOOLBAR, ['clean']];

    quillRef.current = new Quill(host, {
      theme: 'snow',
      // Keep the link popup inside the editor: Quill flips it above the text when
      // there is no room below (the default bounds is the whole page).
      bounds: host,
      placeholder,
      modules: {
        toolbar: enableTables
          ? { container: toolbarContainer, handlers: TABLE_HANDLERS }
          : toolbarContainer,
        ...(enableTables ? { table: true } : {}),
      },
      formats: enableTables ? [...BASE_FORMATS, ...TABLE_FORMATS] : BASE_FORMATS,
    });

    if (enableTables) {
      // Quill ends a pasted cell at </td> but not at </th>, so header rows from
      // Word / Google Docs collapse into one cell. End each <th> the same way.
      quillRef.current.clipboard.addMatcher('th', (node, delta) => {
        const ops = delta.ops || [];
        const last = ops[ops.length - 1];
        const endsWithNewline = typeof last?.insert === 'string' && last.insert.endsWith('\n');
        return endsWithNewline ? delta : delta.insert('\n');
      });

      // Quill numbers pasted rows 1, 2, 3… per table, so two pasted tables (or a
      // pasted table next to an existing one) share row ids and merge. Give every
      // pasted row a unique id instead.
      quillRef.current.clipboard.addMatcher('tr', (node, delta) => {
        const rowId = `row-${Math.random().toString(36).slice(2, 8)}`;
        return new Delta(delta.ops.map((op) => (
          op.attributes?.table ? { ...op, attributes: { ...op.attributes, table: rowId } } : op
        )));
      });

      // Start a pasted table on its own line, so the text before the cursor is
      // not pulled into the first cell.
      quillRef.current.clipboard.addMatcher('table', (node, delta) => (
        new Delta().insert('\n').concat(delta)
      ));
    }

    if (enableTables && hostParent) {
      Object.entries(TABLE_BUTTON_TITLES).forEach(([name, title]) => {
        const button = hostParent.querySelector(`.ql-toolbar .ql-${name}`);
        if (button) {
          button.setAttribute('title', title);
          button.setAttribute('aria-label', title);
        }
      });
    }

    if (value) {
      quillRef.current.clipboard.dangerouslyPasteHTML(value);
    }

    const handleTextChange = () => {
      if (!quillRef.current) return;
      if (syncingRef.current) return;

      if (typeof maxLength === 'number') {
        const plainLength = quillRef.current.getText().trim().length;
        if (plainLength > maxLength) {
          const currentLength = quillRef.current.getLength() - 1;
          quillRef.current.deleteText(maxLength, Math.max(0, currentLength - maxLength), 'silent');
        }
      }

      const html = quillRef.current.root.innerHTML;
      const normalized = html === '<p><br></p>' ? '' : html;
      onChange(normalized);
    };

    quillRef.current.on('text-change', handleTextChange);

    return () => {
      if (quillRef.current) {
        quillRef.current.off('text-change', handleTextChange);
        quillRef.current = null;
      }
      if (hostParent) {
        hostParent.querySelectorAll(':scope > .ql-toolbar').forEach((node) => node.remove());
      }
      host.className = '';
      host.innerHTML = '';
    };
  }, []);

  useEffect(() => {
    if (!quillRef.current) return;
    const editorHtml = quillRef.current.root.innerHTML;
    const normalizedEditorHtml = editorHtml === '<p><br></p>' ? '' : editorHtml;
    const normalizedValue = value || '';
    if (normalizedEditorHtml === normalizedValue) return;

    syncingRef.current = true;
    quillRef.current.clipboard.dangerouslyPasteHTML(normalizedValue);
    syncingRef.current = false;
  }, [value]);

  const minHeightPx = (() => {
    const m = String(minHeightClass || '').match(/min-h-\[(\d+)px\]/);
    return m ? `${m[1]}px` : '260px';
  })();

  return (
    <div>
      {label && (
        <div className="mb-2 flex items-center justify-between gap-3">
          <label htmlFor={id} className="block text-sm font-medium text-gray-700">
            {label} {required ? '*' : ''}
          </label>
          <div className="text-xs text-gray-500">
            {typeof maxLength === 'number' ? `${charCount}/${maxLength}` : `${charCount} chars`}
          </div>
        </div>
      )}
      <div className="border border-gray-300 rounded-sm bg-white">
        <div id={id} ref={containerRef} style={{ minHeight: minHeightPx }} />
      </div>
      <textarea
        tabIndex={-1}
        aria-hidden="true"
        value={(value || '').replace(/<[^>]*>/g, '').trim()}
        onChange={() => {}}
        required={required}
        className="sr-only"
      />
      {helpText && <p className="mt-2 text-xs text-gray-500">{helpText}</p>}
    </div>
  );
};

export default RichTextEditor;
