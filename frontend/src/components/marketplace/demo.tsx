// Datos demostrativos: marcador "[DEMO]" en nombres y descripciones (ver backend/scripts/demo_data.py).
// Se muestran siempre con una insignia visible para que nadie los confunda con productores u ofertas reales.
export const DEMO_MARKER = '[DEMO]';

export function isDemoText(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.includes(DEMO_MARKER);
}

/** Texto sin el marcador técnico ("[DEMO] Finca X" -> "Finca X"). */
export function cleanDemo(value: string | null | undefined): string {
  return (value ?? '').replace(DEMO_MARKER, '').replace(/\s{2,}/g, ' ').trim();
}

export function DemoBadge({ title = 'Datos demostrativos: ficticios, no corresponden a una oferta real' }: { title?: string }) {
  return (
    <span className="rc-badge rc-badge-demo" title={title}>
      Datos demostrativos
    </span>
  );
}
