import { useEffect, useMemo, type ReactNode } from "react";

export type ProjectionDeckSceneKind = "warehouse" | "layout3d" | "room" | "risk" | "summary";

export interface ProjectionDeckScene {
  id: string;
  title: string;
  kind: ProjectionDeckSceneKind;
}

interface ProjectionDeckProps {
  scenes: ProjectionDeckScene[];
  index: number;
  paused: boolean;
  durationSeconds: number;
  dark?: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSelect: (index: number) => void;
  onTogglePause: () => void;
  children: ReactNode;
}

const META: Record<ProjectionDeckSceneKind, { label: string; glyph: string }> = {
  warehouse: { label: "VISTA PRINCIPAL", glyph: "▦" },
  layout3d: { label: "RECORRIDO 3D", glyph: "◇" },
  room: { label: "ÁREA INDEPENDIENTE", glyph: "▣" },
  risk: { label: "CONTROL DE RIESGO", glyph: "!" },
  summary: { label: "RESUMEN OPERATIVO", glyph: "◆" },
};

function visibleWindow(total: number, current: number, max = 7): number[] {
  if (total <= max) return Array.from({ length: total }, (_, i) => i);
  const start = Math.min(Math.max(current - 2, 0), total - max);
  return Array.from({ length: max }, (_, i) => start + i);
}

export function ProjectionDeck({
  scenes,
  index,
  paused,
  durationSeconds,
  dark,
  onPrev,
  onNext,
  onSelect,
  onTogglePause,
  children,
}: ProjectionDeckProps) {
  const safeIndex = scenes.length
    ? ((index % scenes.length) + scenes.length) % scenes.length
    : 0;
  const active = scenes[safeIndex];
  const visible = useMemo(
    () => visibleWindow(scenes.length, safeIndex),
    [scenes.length, safeIndex],
  );
  const next = scenes.length ? scenes[(safeIndex + 1) % scenes.length] : null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        onPrev();
      } else if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        onNext();
      } else if (event.key === " ") {
        event.preventDefault();
        onTogglePause();
      } else if (event.key === "Home") {
        event.preventDefault();
        onSelect(0);
      } else if (event.key === "End") {
        event.preventDefault();
        onSelect(Math.max(0, scenes.length - 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPrev, onNext, onSelect, onTogglePause, scenes.length]);

  if (!active) return <>{children}</>;
  const meta = META[active.kind];
  const warehouseEdgeToEdge = active.kind === "warehouse";

  return (
    <div className={`relative flex-1 min-h-0 flex flex-col overflow-hidden ${dark ? "bg-[#07101e]" : "bg-[#dfe4ec]"}`}>
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className={`absolute -left-24 -top-28 w-80 h-80 rounded-full blur-3xl ${dark ? "bg-[#e47b12]/10" : "bg-white/70"}`} />
        <div className={`absolute -right-28 -bottom-36 w-96 h-96 rounded-full blur-3xl ${dark ? "bg-[#1d5a86]/15" : "bg-[#0d2249]/10"}`} />
      </div>

      <main className={`relative flex-1 min-h-0 ${warehouseEdgeToEdge ? "p-0" : "px-[clamp(8px,1vw,14px)] pt-[clamp(8px,1vw,12px)] pb-2"}`}>
        <section key={active.id}
          className={`wms-projection-slide-enter relative h-full min-h-0 overflow-hidden border shadow-[0_18px_55px_rgba(0,0,0,0.28)] flex flex-col ${warehouseEdgeToEdge ? "rounded-none border-x-0" : "rounded-[14px]"} ${dark ? "bg-[#0b1527] border-white/15" : "bg-white border-[#c7ceda]"}`}>
          {!warehouseEdgeToEdge && <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-[#e47b12] z-40" />}
          <header className={`h-10 shrink-0 pl-4 pr-3 flex items-center gap-2 border-b ${dark ? "bg-[#101d33] border-white/10 text-white" : "bg-[#f8f9fb] border-[#d6dbe5] text-navy"}`}>
            <span className="w-7 h-7 rounded-md bg-[#e47b12] text-white flex items-center justify-center font-bold text-[15px] shrink-0">
              {meta.glyph}
            </span>
            <div className="min-w-0 flex-1">
              <div className={`text-[7px] uppercase tracking-[0.18em] font-bold leading-none ${dark ? "text-white/45" : "text-ink-500"}`}>
                {meta.label} · DIAPOSITIVA {String(safeIndex + 1).padStart(2, "0")}
              </div>
              <div className="font-cond text-[clamp(16px,1.55vw,23px)] font-semibold leading-none mt-1 truncate" title={active.title}>
                {active.title}
              </div>
            </div>
            <div className={`font-cond text-[22px] font-bold leading-none tabular-nums shrink-0 ${dark ? "text-white" : "text-navy"}`}>
              {String(safeIndex + 1).padStart(2, "0")}
              <span className={`text-[10px] font-normal ml-1 ${dark ? "text-white/40" : "text-ink-500"}`}>/{String(scenes.length).padStart(2, "0")}</span>
            </div>
          </header>
          <div className="relative flex-1 min-h-0 overflow-hidden">{children}</div>
        </section>

        {!warehouseEdgeToEdge && (
          <>
            <button type="button" onClick={onPrev} aria-label="Diapositiva anterior"
              className={`absolute left-[clamp(11px,1.25vw,20px)] top-1/2 -translate-y-1/2 z-50 w-9 h-16 rounded-r-xl border flex items-center justify-center text-[30px] leading-none shadow-lg transition ${dark ? "bg-[#07101e]/90 border-white/15 text-white hover:bg-[#13233d]" : "bg-white/95 border-[#c7ceda] text-navy hover:bg-white"}`}>
              ‹
            </button>
            <button type="button" onClick={onNext} aria-label="Siguiente diapositiva"
              className={`absolute right-[clamp(11px,1.25vw,20px)] top-1/2 -translate-y-1/2 z-50 w-9 h-16 rounded-l-xl border flex items-center justify-center text-[30px] leading-none shadow-lg transition ${dark ? "bg-[#07101e]/90 border-white/15 text-white hover:bg-[#13233d]" : "bg-white/95 border-[#c7ceda] text-navy hover:bg-white"}`}>
              ›
            </button>
          </>
        )}
      </main>

      <footer className={`relative h-11 shrink-0 px-2.5 flex items-center gap-2 border-t ${dark ? "bg-[#0a1425] border-white/10 text-white" : "bg-[#edf0f5] border-[#cbd2dd] text-navy"}`}>
        <button type="button" onClick={onTogglePause}
          className={`h-8 px-2.5 rounded-md border flex items-center gap-2 shrink-0 text-[10px] font-bold uppercase tracking-wider ${dark ? "border-white/15 bg-white/5 hover:bg-white/10" : "border-[#c4ccd8] bg-white hover:bg-off"}`}
          title={paused ? "Reanudar presentación" : "Pausar presentación"}>
          <span className="text-[12px] leading-none">{paused ? "▶" : "❚❚"}</span>
          <span className="hidden xl:inline">{paused ? "Pausada" : "Automática"}</span>
        </button>

        <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-hidden">
          {visible.map(i => {
            const scene = scenes[i];
            const selected = i === safeIndex;
            const sceneMeta = META[scene.kind];
            return (
              <button key={scene.id} type="button" onClick={() => onSelect(i)}
                className={`relative h-8 min-w-0 flex-1 max-w-[190px] rounded-md border overflow-hidden flex items-center gap-1.5 px-1.5 text-left transition ${selected
                  ? dark ? "bg-white text-navy border-[#e47b12] shadow-md" : "bg-navy text-white border-[#e47b12] shadow-md"
                  : dark ? "bg-white/5 text-white/70 border-white/10 hover:bg-white/10" : "bg-white/75 text-ink-600 border-[#cbd2dd] hover:bg-white"}`}
                title={`${i + 1}. ${scene.title}`}>
                <span className={`w-5 h-5 rounded flex items-center justify-center text-[9px] font-bold shrink-0 ${selected ? "bg-[#e47b12] text-white" : dark ? "bg-white/10" : "bg-off-200"}`}>
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[6px] uppercase tracking-wider font-bold leading-none ${selected ? "opacity-55" : "opacity-45"}`}>{sceneMeta.label}</span>
                  <span className="block text-[9px] font-semibold leading-none mt-1 truncate">{scene.title}</span>
                </span>
                {selected && (
                  <span key={`progress-${scene.id}`}
                    className="wms-projection-progress absolute left-0 bottom-0 h-[3px] w-full bg-[#e47b12]"
                    style={{ animationDuration: `${Math.max(1, durationSeconds)}s`, animationPlayState: paused ? "paused" : "running" }} />
                )}
              </button>
            );
          })}
        </div>

        <div className="hidden 2xl:block w-[190px] min-w-0 shrink-0 text-right">
          <div className={`text-[6px] uppercase tracking-[0.16em] font-bold ${dark ? "text-white/35" : "text-ink-500"}`}>PRÓXIMA DIAPOSITIVA</div>
          <div className="text-[10px] font-semibold truncate mt-0.5" title={next?.title}>{next?.title ?? "—"}</div>
        </div>
      </footer>
    </div>
  );
}
