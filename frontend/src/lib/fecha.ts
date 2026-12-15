// Auditoría M6 — fecha-calendario en hora LOCAL del dispositivo.
//
// `new Date().toISOString().slice(0,10)` devuelve la fecha en UTC. En Colombia
// (UTC-5), entre las 19:00 y las 23:59 eso es el día SIGUIENTE, así que las
// recepciones/despachos/inspecciones del turno nocturno quedaban fechadas
// "mañana". `hoyLocalISO()` usa los componentes locales para fijar el día real.
export function hoyLocalISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Fecha local desplazada `dias` (negativo = pasado). Formato YYYY-MM-DD. */
export function fechaLocalISO(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
