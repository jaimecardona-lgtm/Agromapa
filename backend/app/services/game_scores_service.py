"""Business logic for public mini-game scores."""

import logging
from typing import Optional
from uuid import UUID

from app.core.scope import ENABLED_GAMES, is_game_enabled
from app.repositories.game_scores_repository import GameScoresRepository
from app.schemas.game_scores import (
    BestScoreEntry,
    GameScoreCreate,
    GameScoreRecord,
    LeaderboardEntry,
    LeaderboardResponse,
    PlayerBestResponse,
    PlayerHistoryResponse,
    RegisteredLeaderboardEntry,
    RegisteredLeaderboardResponse,
)
from app.services.rankings_service import best_by_user, public_display_name

logger = logging.getLogger(__name__)

repository = GameScoresRepository()

MAX_LEADERBOARD_LIMIT = 50
DEFAULT_LEADERBOARD_LIMIT = 10
MAX_HISTORY_LIMIT = 20
MAX_REGISTERED_CANDIDATES = 500
DEFAULT_DISPLAY_NAME = "Usuario"


class GameNotAvailableError(Exception):
    """El juego existe en el producto completo pero no está habilitado en esta publicación."""


def ensure_game_enabled(game_slug: str) -> None:
    if not is_game_enabled(game_slug):
        raise GameNotAvailableError(game_slug)


async def save_score(payload: GameScoreCreate, user_id: Optional[UUID] = None) -> GameScoreRecord:
    """Guarda una partida validada. user_id llega del token validado, nunca del payload.

    OPS02: solo se guardan puntajes de los juegos habilitados (Cosechas).
    """
    ensure_game_enabled(payload.game_slug)
    data = {
        "player_id": str(payload.player_id),
        "user_id": str(user_id) if user_id else None,
        "player_alias": payload.player_alias,
        "game_slug": payload.game_slug,
        "difficulty": payload.difficulty,
        "score": payload.score,
        "correct_answers": payload.correct_answers,
        "wrong_answers": payload.wrong_answers,
        "best_streak": payload.best_streak,
        "lives_remaining": payload.lives_remaining,
        "duration_seconds": payload.duration_seconds,
        "metadata": payload.metadata,
    }
    row = await repository.insert_score(data)
    return GameScoreRecord(**row)


async def get_leaderboard(
    game_slug: str,
    difficulty: Optional[str] = None,
    limit: int = DEFAULT_LEADERBOARD_LIMIT,
) -> LeaderboardResponse:
    """Top de partidas: score DESC, desempate created_at ASC."""
    ensure_game_enabled(game_slug)
    limit = max(1, min(limit, MAX_LEADERBOARD_LIMIT))
    rows = await repository.get_leaderboard(game_slug, difficulty, limit)
    entries = [
        LeaderboardEntry(
            rank=index,
            id=row["id"],
            player_alias=row.get("player_alias"),
            score=row["score"],
            difficulty=row.get("difficulty"),
            created_at=row["created_at"],
        )
        for index, row in enumerate(rows, start=1)
    ]
    return LeaderboardResponse(
        game_slug=game_slug,
        difficulty=difficulty,
        limit=limit,
        count=len(entries),
        data=entries,
    )


async def get_player_best(player_id: UUID) -> PlayerBestResponse:
    """Mejor puntaje del jugador por juego (las filas vienen ordenadas por score DESC)."""
    rows = await repository.get_player_best_candidates(player_id)
    best: dict[str, BestScoreEntry] = {}
    for row in rows:
        slug = row["game_slug"]
        if slug in ENABLED_GAMES and slug not in best:
            best[slug] = BestScoreEntry(
                score=row["score"],
                difficulty=row.get("difficulty"),
                created_at=row["created_at"],
            )
    return PlayerBestResponse(player_id=player_id, best=best)


async def get_player_history(player_id: UUID, limit: int = MAX_HISTORY_LIMIT) -> PlayerHistoryResponse:
    """Partidas recientes del jugador (máximo 20)."""
    limit = max(1, min(limit, MAX_HISTORY_LIMIT))
    rows = await repository.get_player_scores(player_id, limit)
    records = [GameScoreRecord(**row) for row in rows if row.get("game_slug") in ENABLED_GAMES]
    return PlayerHistoryResponse(player_id=player_id, count=len(records), data=records)


async def get_registered_leaderboard(
    game_slug: str,
    difficulty: Optional[str] = None,
    country_code: Optional[str] = None,
    department_code: Optional[str] = None,
    municipality_code: Optional[str] = None,
    limit: int = DEFAULT_LEADERBOARD_LIMIT,
) -> RegisteredLeaderboardResponse:
    """Mejor partida por cuenta registrada, con filtros territoriales opcionales.

    El territorio se resuelve en la base (perfiles) antes de leer partidas: no hay tope de filas previo.
    Solo expone display_name y códigos territoriales.
    """
    ensure_game_enabled(game_slug)
    limit = max(1, min(limit, MAX_LEADERBOARD_LIMIT))
    population = None
    if department_code or municipality_code:
        profiles_in_territory = await repository.list_territory_profiles(
            department_code=department_code, municipality_code=municipality_code
        )
        population = [str(row["id"]) for row in profiles_in_territory]

    rows = await repository.list_registered_scores(game_slug, population)
    if difficulty:
        rows = [row for row in rows if row.get("difficulty") == difficulty]
    bests = best_by_user(rows)
    ordered = sorted(bests, key=lambda key: (-bests[key]["score"], str(bests[key]["created_at"]), key))
    profiles = await repository.get_profiles_by_ids(ordered)

    entries: list[RegisteredLeaderboardEntry] = []
    for key in ordered:
        profile = profiles.get(key)
        if profile is None:
            continue
        if country_code and profile.get("country_code") != country_code:
            continue
        best = bests[key]
        entries.append(
            RegisteredLeaderboardEntry(
                rank=len(entries) + 1,
                display_name=public_display_name(profile.get("display_name")),
                country_code=profile.get("country_code") or "CO",
                department_code=profile.get("department_code"),
                municipality_code=profile.get("municipality_code"),
                score=best["score"],
                difficulty=best.get("difficulty"),
                created_at=best["created_at"],
            )
        )
        if len(entries) >= limit:
            break

    return RegisteredLeaderboardResponse(
        game_slug=game_slug,
        difficulty=difficulty,
        country_code=country_code,
        department_code=department_code,
        municipality_code=municipality_code,
        limit=limit,
        count=len(entries),
        data=entries,
    )
