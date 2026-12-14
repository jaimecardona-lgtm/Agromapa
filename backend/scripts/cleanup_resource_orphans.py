"""Lista (y opcionalmente elimina) objetos del bucket 'educational-resources' que ninguna fila referencia.

Cubre el fallo parcial "el archivo se subió pero nunca se registró" (cierre de pestaña, error de red).
Por defecto DRY-RUN. Solo borra objetos con más de --min-age-hours horas (evita tocar subidas en curso).

    python scripts/cleanup_resource_orphans.py                   # lista huérfanos
    python scripts/cleanup_resource_orphans.py --apply           # los elimina
"""

import argparse
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings  # noqa: E402
from app.services.supabase_service import supabase_service  # noqa: E402

FOLDERS = ["documents", "videos", "templates", "scientific-articles", "thumbnails"]


def list_objects(bucket, folder: str) -> list[dict]:
    """Objetos de <carpeta>/<id-del-recurso>/<archivo>."""
    out = []
    for resource_dir in bucket.list(folder, {"limit": 1000}) or []:
        if resource_dir.get("id") is None:  # subcarpeta
            prefix = f"{folder}/{resource_dir['name']}"
            for obj in bucket.list(prefix, {"limit": 1000}) or []:
                if obj.get("id") is not None:
                    out.append({**obj, "path": f"{prefix}/{obj['name']}"})
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--min-age-hours", type=int, default=24)
    args = parser.parse_args()
    if not supabase_service.is_configured():
        print("Faltan credenciales (backend/.env).")
        return 1
    client = supabase_service.get_client()
    bucket = client.storage.from_(settings.RESOURCES_BUCKET)
    rows = client.table("educational_resources").select("storage_path,thumbnail_path").execute().data
    referenced = {p for r in rows for p in (r.get("storage_path"), r.get("thumbnail_path")) if p}
    cutoff = datetime.now(timezone.utc) - timedelta(hours=args.min_age_hours)
    orphans = []
    for folder in FOLDERS:
        for obj in list_objects(bucket, folder):
            created = obj.get("created_at")
            when = datetime.fromisoformat(created.replace("Z", "+00:00")) if created else None
            if obj["path"] not in referenced and (when is None or when < cutoff):
                orphans.append(obj["path"])
    print(f"Huérfanos (> {args.min_age_hours} h sin referencia): {len(orphans)}")
    for path in orphans:
        print("  ", path)
    if args.apply and orphans:
        bucket.remove(orphans)
        print("Eliminados.")
    elif orphans:
        print("DRY-RUN: usa --apply para eliminarlos.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
