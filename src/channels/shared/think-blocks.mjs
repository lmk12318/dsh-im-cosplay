const THINK_OPEN = /^<think(?:\s[^>]*)?>/i;
const THINK_CLOSE = /<\/think\s*>/i;
const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})/;
const FENCE_CLOSE = /^( {0,3})(`{3,}|~{3,})[ \t]*(?:\r?\n|$)/;

/**
 * Remove paired `<think ...>...</think>` blocks (case-insensitive, attributes
 * allowed) from model text. Fenced code blocks and inline code spans are copied
 * verbatim so literal examples are never touched. `<thinking>` and ordinary
 * mentions of `<think>` are not tags and stay intact.
 *
 * An unclosed `<think>` is conservative: at the very start of the text
 * (leading whitespace allowed) the unfinished block runs to the end and is
 * discarded; anywhere in the body the remaining text is preserved unchanged.
 * Returns an empty string when stripping leaves nothing.
 */
export function stripThinkBlocks(text) {
  if (typeof text !== 'string' || !text) return text;
  let out = '';
  let i = 0;
  let lineStart = true;
  let fence = null;
  let removed = false;
  while (i < text.length) {
    if (lineStart && fence === null) {
      const open = FENCE_OPEN.exec(text.slice(i));
      if (open) {
        fence = { char: open[2][0], length: open[2].length };
        const newline = text.indexOf('\n', i);
        const end = newline === -1 ? text.length : newline + 1;
        out += text.slice(i, end);
        i = end;
        lineStart = true;
        continue;
      }
    }
    if (fence !== null) {
      if (lineStart) {
        const close = FENCE_CLOSE.exec(text.slice(i));
        if (close && close[2][0] === fence.char && close[2].length >= fence.length) {
          fence = null;
          out += text.slice(i, i + close[0].length);
          i += close[0].length;
          lineStart = true;
          continue;
        }
      }
      const ch = text[i];
      out += ch;
      i += 1;
      lineStart = ch === '\n';
      continue;
    }
    if (text[i] === '`') {
      let run = 0;
      while (text[i + run] === '`') run += 1;
      const marker = '`'.repeat(run);
      const close = text.indexOf(marker, i + run);
      if (close !== -1) {
        const end = close + run;
        out += text.slice(i, end);
        lineStart = text[end - 1] === '\n';
        i = end;
        continue;
      }
    }
    const open = THINK_OPEN.exec(text.slice(i));
    if (open) {
      const close = THINK_CLOSE.exec(text.slice(i + open[0].length));
      if (close) {
        i += open[0].length + close.index + close[0].length;
        removed = true;
        lineStart = i > 0 && text[i - 1] === '\n';
        continue;
      }
      // `out` is the already processed prefix; using it avoids rescanning the
      // whole prefix for every `<think>` marker in a long reply.
      if (out.trim() === '') {
        removed = true;
        i = text.length;
        break;
      }
      out += text.slice(i);
      i = text.length;
      break;
    }
    const ch = text[i];
    out += ch;
    i += 1;
    lineStart = ch === '\n';
  }
  if (!removed) return text;
  return out.trim();
}
