import type { ReactNode } from "react";

interface Props {
  title: string;
  subtitle?: string;
  count?: number | string;
  countLabel?: string;
  actions?: ReactNode;
}

/**
 * Encabezado de pagina estandar (5S - Seiketsu): tipografia Barlow Condensed
 * en navy, contador opcional a la derecha del titulo, fila inferior con accion.
 */
export function PageHeader({ title, subtitle, count, countLabel, actions }: Props) {
  return (
    <header className="flex items-end justify-between flex-wrap gap-3 mb-5">
      <div className="min-w-0">
        <div className="flex items-baseline gap-3">
          <h1 className="font-cond text-[26px] font-semibold text-navy tracking-tightish leading-none">{title}</h1>
          {count !== undefined && (
            <span className="text-[11px] text-ink-500">
              <span className="font-medium text-ink-600">{count}</span>
              {countLabel && <span className="ml-1">{countLabel}</span>}
            </span>
          )}
        </div>
        {subtitle && <p className="text-[11px] text-ink-500 mt-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </header>
  );
}
