/**
 * Phones are too narrow for tables with five or six columns, and sideways scrolling inside
 * a card is awkward. On a phone (see `table.stack-sm` in index.css) these tables turn into
 * stacked cards instead: the first column becomes the card's title and every other column
 * a small label with its value underneath.
 *
 * The labels come from the table's own header row, so every table with a header gets this
 * without being edited. This watches the page and adds the labels (`data-label`) to cells
 * as tables appear or change. Wide screens are unaffected: the labels are only drawn on phones.
 *
 * A table that must stay a grid (for example the attendance heat map) opts out with `data-no-stack`.
 */

function labelTable(table: HTMLTableElement) {
  if (table.hasAttribute('data-no-stack')) return;
  const header = table.tHead?.rows[0];
  if (!header) return;

  // One label per column; a header cell that spans columns repeats its label.
  const labels: string[] = [];
  for (const th of Array.from(header.cells)) {
    const text = (th.textContent ?? '').trim();
    for (let i = 0; i < (th.colSpan || 1); i++) labels.push(text);
  }
  if (!labels.some(Boolean)) return;

  table.classList.add('stack-sm');
  for (const body of Array.from(table.tBodies)) {
    for (const row of Array.from(body.rows)) {
      let column = 0;
      for (const cell of Array.from(row.cells)) {
        const span = cell.colSpan || 1;
        // Cells that span several columns (a "Loading…" row, a group heading) get no label.
        const label = span > 1 ? '' : (labels[column] ?? '');
        if (cell.getAttribute('data-label') !== label) cell.setAttribute('data-label', label);
        column += span;
      }
    }
  }
}

export function startStackingTables(root: HTMLElement) {
  const pending = new Set<HTMLTableElement>();
  let scheduled = false;

  const flush = () => {
    scheduled = false;
    const tables = Array.from(pending);
    pending.clear();
    tables.forEach(labelTable);
  };
  const queue = (table: HTMLTableElement) => {
    pending.add(table);
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  };
  const collect = (node: Node) => {
    if (!(node instanceof Element)) return;
    const inside = node.closest('table');
    if (inside) queue(inside);
    node.querySelectorAll('table').forEach(queue);
  };

  // Only child changes are watched (not attributes), so adding the labels does not trigger another pass.
  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.target instanceof Element) {
        const inside = mutation.target.closest('table');
        if (inside) queue(inside);
      }
      mutation.addedNodes.forEach(collect);
    }
  }).observe(root, { childList: true, subtree: true });
  collect(root);
}
