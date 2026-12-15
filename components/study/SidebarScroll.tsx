"use client";
import { useRef } from "react";
import type { ReactNode } from "react";

// Touch, keyboard, wheel and the scrollbar keep the browser's native behavior.
// Mouse dragging is an extra option on systems that hide overlay scrollbars.
export function SidebarScroll({ children }: { children: ReactNode }) {
  const start = useRef<{ id: number; y: number; top: number } | null>(null);
  const moved = useRef(false);
  return (
    <div
      className="lm-scroll"
      role="region"
      tabIndex={0}
      aria-label="侧栏导航与研究记录"
      onPointerDown={(e) => {
        moved.current = false;
        const el = e.currentTarget;
        if (
          e.pointerType !== "mouse" ||
          e.button !== 0 ||
          el.scrollHeight <= el.clientHeight ||
          e.clientX - el.getBoundingClientRect().left >= el.clientWidth
        )
          return;
        start.current = { id: e.pointerId, y: e.clientY, top: el.scrollTop };
      }}
      onPointerMove={(e) => {
        const p = start.current;
        if (!p || p.id !== e.pointerId) return;
        if (!(e.buttons & 1)) {
          start.current = null;
          return;
        }
        const dy = p.y - e.clientY;
        if (!moved.current) {
          if (Math.abs(dy) < 6) return;
          moved.current = true;
          e.currentTarget.setPointerCapture(p.id);
          e.currentTarget.dataset.dragging = "true";
        }
        e.currentTarget.scrollTop = p.top + dy;
      }}
      onPointerLeave={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) start.current = null;
      }}
      onPointerUp={(e) => {
        start.current = null;
        delete e.currentTarget.dataset.dragging;
      }}
      onLostPointerCapture={(e) => {
        start.current = null;
        delete e.currentTarget.dataset.dragging;
      }}
      onClickCapture={(e) => {
        if (moved.current && e.detail > 0) {
          e.stopPropagation();
          e.preventDefault();
        }
        moved.current = false;
      }}
    >
      {children}
    </div>
  );
}
