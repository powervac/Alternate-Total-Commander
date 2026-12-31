'use strict';
/**
 * Runs inside a window: what does not look right? -> [text]. A label that does not fit its button, a text that is cut off without "...",
 * something that sticks out of the window, controls that lie on each other.
 */
module.exports = function looks() {
  const out = [], box = document.querySelector('.dlg');
  if (!box) return out;
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const name = (e) => `${e.tagName.toLowerCase()}.${e.className || '-'} "${(e.textContent || e.placeholder || e.value || '').trim().replace(/\s+/g, ' ').slice(0, 60)}"`;
  const textRect = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  /** the nearest parent that scrolls: what lies outside of it is not an error */
  const scrolls = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY + getComputedStyle(p).overflowX)) return p; return null; };
  const all = [...box.querySelectorAll('*')].filter(shown);
  const edge = box.getBoundingClientRect();
  for (const e of all) {
    const r = e.getBoundingClientRect(), css = getComputedStyle(e);
    if (e.tagName === 'BUTTON' && e.textContent.trim()) {
      const t = textRect(e);
      if (t.left < r.left - 1 || t.right > r.right + 1 || t.top < r.top - 1 || t.bottom > r.bottom + 1) out.push('the text sticks out of ' + name(e));
    }
    if (/^(BUTTON|INPUT|SELECT|TEXTAREA|LABEL|A)$/.test(e.tagName) && !scrolls(e) && (r.right > edge.right + 1 || r.left < edge.left - 1 || r.bottom > edge.bottom + 1)) out.push('outside of the window: ' + name(e));
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
    if (own && !/^(OPTION|SELECT|TEXTAREA)$/.test(e.tagName) && /hidden|clip/.test(css.overflowX) && css.textOverflow !== 'ellipsis' && e.scrollWidth > e.clientWidth + 1) out.push('cut off: ' + name(e));
    if (e.tagName === 'SELECT' && e.selectedOptions[0] && !e.multiple && e.size < 2) {
      const c = document.createElement('canvas').getContext('2d'); c.font = css.font;
      if (c.measureText(e.selectedOptions[0].textContent).width > r.width - 14) out.push(`cut off: select.${e.className} "${e.selectedOptions[0].textContent}"`);
    }
  }
  const parts = all.filter((e) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && getComputedStyle(e).position === 'static' && !e.closest('[style*="absolute"]'));
  for (let i = 0; i < parts.length; i++) for (let k = i + 1; k < parts.length; k++) {
    const a = parts[i].getBoundingClientRect(), b = parts[k].getBoundingClientRect();
    if (parts[i].contains(parts[k]) || scrolls(parts[i]) !== scrolls(parts[k])) continue;
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`${name(parts[i])} lies on ${name(parts[k])}`);
  }
  return [...new Set(out)];
};
