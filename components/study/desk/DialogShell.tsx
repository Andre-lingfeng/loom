import { useEffect, useRef } from "react";
import { ArrowLeft, X } from "lucide-react";
import type { ReactNode } from "react";
import { titles } from "./labels";
import type { Navigation } from "./useNavigation";

export function DialogShell({
  nav,
  error,
  catalog,
  children,
  sidebar,
}: {
  nav: Pick<Navigation, "mode" | "back" | "setMode">;
  error: string;
  catalog: boolean;
  children: ReactNode;
  sidebar: ReactNode;
}) {
  const { mode, back, setMode } = nav;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (mode) {
      if (!el.open) el.showModal();
      el.scrollTop = 0;
      const t = requestAnimationFrame(() => {
        el.querySelector<HTMLElement>("[data-focus]")?.focus();
        if (mode === "read") el.querySelector("mark")?.scrollIntoView({ block: "center" });
        if (mode === "history") el.querySelector<HTMLElement>(".lm-history-target")?.focus();
      });
      return () => cancelAnimationFrame(t);
    } else if (el.open) el.close();
  }, [mode]);
  return (
    <dialog
      className={
        "lm-dialog" +
        (catalog
          ? " lm-library-dialog"
          : mode === "menu"
            ? " lm-menu"
            : mode === "review"
              ? " lm-review-dialog"
              : mode === "revisit"
                ? " lm-return-dialog"
                : "")
      }
      ref={dialog}
      aria-label={mode ? titles[mode] : "对话框"}
      onCancel={() => setMode(null)}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            setMode(null);
        }
      }}
    >
      {mode === "menu" ? (
        <div className="lm-side">
          {sidebar}
          <button aria-label="关闭" className="lm-close lm-tool" onClick={() => setMode(null)}>
            <X />
          </button>
        </div>
      ) : (
        mode && (
          <>
            <div className="lm-dialog-title">
              {mode === "read" && back && (
                <button className="lm-tool" aria-label="返回" onClick={() => setMode(back)}>
                  <ArrowLeft />
                </button>
              )}
              <h2>{titles[mode]}</h2>
              <button className="lm-tool" aria-label="关闭" onClick={() => setMode(null)}>
                <X />
              </button>
            </div>
            {error && (
              <p className="lm-warning" role="alert">
                {error}
              </p>
            )}
            {children}{" "}
          </>
        )
      )}
    </dialog>
  );
}
