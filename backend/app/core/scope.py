"""Alcance funcional de esta publicación (OPS02: entregables 1 y 2).

Es una constante de código y NO una variable de entorno: así un `.env` o un
despliegue mal configurado no puede activar por accidente módulos reservados
para publicaciones posteriores. Para publicar el producto completo se usa la rama
completa, que no incluye este módulo restrictivo.

Reservado (no disponible en OPS02): agente IA, captura GPS automática, Eco-Puzzle,
Cazadores de Residuos, ranking general, mensajería comprador-productor e imágenes IA.
"""

APP_SCOPE = "ops02"

# Únicos juegos que aceptan, guardan y exponen puntajes.
ENABLED_GAMES: tuple[str, ...] = ("cosechas",)

FEATURE_AGENT = False
FEATURE_MESSAGING = False
FEATURE_IMAGE_GENERATION = False
FEATURE_GENERAL_RANKING = False

RESERVED_DETAIL = "Esta funcionalidad no está disponible en esta versión."


def is_game_enabled(slug: str) -> bool:
    return slug in ENABLED_GAMES
