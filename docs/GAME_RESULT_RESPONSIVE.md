# Pantalla de resultados de minijuegos (reutilizable)

Componente común: `frontend/src/components/games/GameResult.tsx` + `components/styles/GameResult.css`. Lo usan todos los juegos, así que la mejora aplica al producto completo y a sus tres minijuegos sin cambios adicionales.

- Tarjetas verticales (icono opcional `StatItem.icon` → valor → etiqueta) en CSS Grid 2×2 (`repeat(2, minmax(0,1fr))`, `min-width:0`).
- Tipografía con `clamp()`, `font-variant-numeric: tabular-nums`, `overflow-wrap:anywhere`.
- `formatStatValue()` formatea números con `es-CO` (1.250); textos como `x4` quedan intactos. También el puntaje.
- Acciones: Jugar otra vez, Ver clasificación (solo con `scoreReport`), Volver a Aprende Jugando. Botones en columna a ≤768 px.
- Sin cambios en puntuación, insignias, persistencia, Supabase ni RLS.

Para un juego nuevo basta pasar `stats=[{ icon, label, value }]`.
Pruebas: `components/games/__tests__/GameResultStats.test.tsx`.
