import type { Span } from "@/lib/kb/passage";

// Both boundaries must belong to this reader. Measuring from the enclosing
// paragraph also works inside <mark>, with repeated text and backward drags.
function boundary(element: HTMLElement, node: Node, offset: number) {
  const root = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(
    "[data-text-offset]",
  );
  if (!root || !element.contains(root)) return;
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(node, offset);
  return Number(root.dataset.textOffset) + before.toString().length;
}
export function selectedSpan(
  element: HTMLElement,
  text: string,
  selection: Selection | null,
): Span | undefined {
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;
  const range = selection.getRangeAt(0);
  let start = boundary(element, range.startContainer, range.startOffset);
  let end = boundary(element, range.endContainer, range.endOffset);
  if (start === undefined || end === undefined || start >= end || start < 0 || end > text.length)
    return;
  const source = text.slice(start, end);
  if (!source.trim()) return;
  start += source.length - source.trimStart().length;
  end -= source.length - source.trimEnd().length;
  if (/[\uDC00-\uDFFF]/.test(text[start])) start--;
  if (/[\uD800-\uDBFF]/.test(text[end - 1])) end++;
  if (start < 0 || end > text.length) return;
  return { start, end };
}
