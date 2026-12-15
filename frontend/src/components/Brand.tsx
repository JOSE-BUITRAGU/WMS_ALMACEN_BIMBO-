import { useState } from "react";
import { usePlanta, corpIniciales } from "../lib/planta";
import { protectedFileUrl, useProtectedFileToken } from "../lib/files";

/**
 * Marca de la instancia. Muestra el logo subido (settings → `corporativo_logo`,
 * editable en Identidad) y, si no hay logo o falla la carga, cae al cuadro rojo
 * con las iniciales del corporativo. Se usa en sidebar, login y proyección.
 */
export function BrandMark({ size = 40, className = "" }: { size?: number; className?: string }) {
  const planta = usePlanta();
  const token = useProtectedFileToken(Boolean(planta.logoRecordId && planta.logoFilename));
  const logoUrl = protectedFileUrl("settings", planta.logoRecordId, planta.logoFilename, token);
  const [failedUrl, setFailedUrl] = useState("");
  const box = { width: size, height: size } as const;

  if (logoUrl && failedUrl !== logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={planta.corporativoNombre}
        onError={() => setFailedUrl(logoUrl)}
        className={`rounded object-contain bg-white shrink-0 ${className}`}
        style={box}
      />
    );
  }
  return (
    <div
      className={`rounded bg-red text-white flex items-center justify-center font-cond font-bold leading-none shrink-0 ${className}`}
      style={{ ...box, fontSize: Math.round(size * 0.42) }}
    >
      {corpIniciales(planta)}
    </div>
  );
}
