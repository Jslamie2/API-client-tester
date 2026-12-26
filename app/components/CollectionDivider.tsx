import { ChevronDown, FolderOpen } from "lucide-react";
import { useEffect, useState, type ReactNode, type CSSProperties } from "react";

export function SplitWorkspace({
  sidebar,
  open,
  toggle,
  label,
  children,
}: {
  sidebar: ReactNode;
  open: boolean;
  toggle: () => void;
  label: string;
  children: ReactNode;
}) {
  const [width, setWidth] = useState(300);
  useEffect(() => {
    const saved = Number(localStorage.getItem("dw-collection-width"));
    if (saved >= 210) setWidth(saved);
  }, []);
  function resize(value: number, container: HTMLElement) {
    const next = Math.round(
      Math.max(210, Math.min(value, container.clientWidth * 0.45)),
    );
    setWidth(next);
  }
  return (
    <div
      className="client-layout min-w-0 overflow-hidden rounded-2xl border text-sm dark:border-zinc-700"
      style={{ "--collection-width": width + "px" } as CSSProperties}
    >
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-2 bg-black px-3 text-left font-semibold text-white md:hidden"
        aria-expanded={open}
        aria-controls="workspace-nav"
        onClick={toggle}
      >
        <FolderOpen size={16} />
        {label}
        <ChevronDown
          className={"ml-auto " + (open ? "rotate-180" : "")}
          size={18}
        />
      </button>
      <div
        id="workspace-nav"
        className={open ? "min-w-0 md:contents" : "hidden md:contents"}
      >
        {sidebar}
      </div>
      <div
        className="collection-divider"
        role="separator"
        tabIndex={0}
        aria-label="Resize collections"
        aria-orientation="vertical"
        aria-valuenow={width}
        aria-valuemin={210}
        aria-valuemax={Math.max(width, 1000)}
        title="Drag to resize collections. Double-click to reset."
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            const container = e.currentTarget.parentElement!;
            resize(
              e.clientX - container.getBoundingClientRect().left,
              container,
            );
          }
        }}
        onLostPointerCapture={() =>
          localStorage.setItem("dw-collection-width", String(width))
        }
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            resize(
              width + (e.key === "ArrowLeft" ? -20 : 20),
              e.currentTarget.parentElement!,
            );
          }
        }}
        onBlur={() =>
          localStorage.setItem("dw-collection-width", String(width))
        }
        onDoubleClick={() => {
          setWidth(300);
          localStorage.removeItem("dw-collection-width");
        }}
      />
      {children}
    </div>
  );
}
