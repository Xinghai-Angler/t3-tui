import { useLayoutEffect, useState, type RefObject } from "react";
import { measureElement, useCursor, type DOMElement } from "ink";

/**
 * Mount ONLY while the associated text input owns keyboard focus.
 * Positions Ink's real hardware cursor (\x1b[?25h) at the caret cell so OS IME
 * candidate windows track the cursor; unmounting hides it cleanly via Ink's
 * useCursor cleanup without clobbering sibling inputs.
 */
export function TerminalCursorAnchor({
  containerRef,
  relX,
  relY,
  maxCols,
  maxRows,
}: {
  readonly containerRef: RefObject<DOMElement | null>;
  readonly relX: number;
  readonly relY: number;
  readonly maxCols: number;
  readonly maxRows: number;
}): null {
  const { setCursorPosition } = useCursor();
  const [origin, setOrigin] = useState<{ readonly x: number; readonly y: number } | null>(null);

  useLayoutEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const m = measureElement(node);
    setOrigin((prev) => (prev && prev.x === m.x && prev.y === m.y ? prev : { x: m.x, y: m.y }));
  });

  if (origin) {
    setCursorPosition({
      x: Math.max(0, Math.min(Math.max(0, maxCols - 1), origin.x + relX)),
      y: Math.max(0, Math.min(Math.max(0, maxRows - 1), origin.y + relY)),
    });
  } else {
    setCursorPosition(undefined);
  }

  return null;
}
