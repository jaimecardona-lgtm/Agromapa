// Alcance funcional de esta publicación (OPS02: entregables 1 y 2).
//
// Constante de código, NO variable de entorno: un .env o un build mal configurado no puede activar
// por accidente módulos reservados. Los componentes reservados (agente IA, mensajería, Eco-Puzzle,
// Cazadores de Residuos, captura GPS, generación de imágenes) no se importan desde el árbol de la
// aplicación, por lo que no entran al bundle de producción.
export const APP_SCOPE = 'ops02' as const;

/** Únicos juegos con puntajes, clasificación y rutas. */
export const ENABLED_GAME_SLUGS = ['cosechas'] as const;

export const RESERVED_FEATURE_MESSAGE =
  'Esta funcionalidad estará disponible en una próxima publicación de Raíces Conectadas.';

export function isGameEnabled(slug: string): boolean {
  return (ENABLED_GAME_SLUGS as readonly string[]).includes(slug);
}
