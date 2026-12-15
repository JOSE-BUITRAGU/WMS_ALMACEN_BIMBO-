import { useTranslation } from "react-i18next";

interface Props {
  estado: string;
  size?: "sm" | "md";
}

// Clase visual por estado; la etiqueta sale de i18n (common.estados.*).
const cls: Record<string, string> = {
  cuarentena: "tag-amber", liberado: "tag-green", rechazado: "tag-red",
  agotado: "tag-gray", bloqueado: "tag-navy",
  borrador: "tag-amber", cerrada: "tag-green", anulada: "tag-gray",
  abierto: "tag-amber", en_revision: "tag-navy", cerrado: "tag-green",
  activa: "tag-red", silenciada: "tag-gray", resuelta: "tag-green",
  pendiente: "tag-amber",
};

export function EstadoBadge({ estado }: Props) {
  const { t } = useTranslation();
  const c = cls[estado] ?? "tag-gray";
  // Fallback al propio valor si no hay traducción (estado desconocido).
  const label = t(`common.estados.${estado}`, estado);
  return <span className={c}>{label}</span>;
}
