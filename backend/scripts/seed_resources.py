"""Carga el catálogo inicial de la biblioteca educativa. Por defecto es DRY-RUN.

    python scripts/seed_resources.py                 # dry-run: valida y muestra el plan
    python scripts/seed_resources.py --apply         # escribe (exige RESOURCES_SEED_AUTHORIZED=yes y migración 017 aplicada)

Idempotente: identifica por slug (y por DOI); si ya existe, NO lo modifica. Los materiales sin archivo real quedan
en 'draft' (nunca se presentan como disponibles). Lee scripts/resources_catalog/*.json (omite los que empiezan por "_").
Solo metadatos y DOI: no descarga ni republica PDFs.
"""

import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings  # noqa: E402
from app.services import resource_validation as rv  # noqa: E402

CATALOG_DIR = Path(__file__).resolve().parent / "resources_catalog"


def load_entries() -> list[dict]:
    entries: list[dict] = []
    for path in sorted(CATALOG_DIR.glob("*.json")):
        if path.name.startswith("_"):
            continue
        entries.extend(json.loads(path.read_text("utf-8"))["resources"])
    return entries


def normalize(entry: dict) -> dict:
    """Misma validación que la API de administración."""
    if entry["category"] not in rv.CATEGORIES:
        raise rv.ResourceValidationError(f"Categoría no válida: {entry['category']}")
    slug = entry["slug"]
    if not rv.SLUG_RE.match(slug):
        raise rv.ResourceValidationError(f"Slug no válido: {slug}")
    status = entry.get("status", "draft")
    row = {
        "slug": slug,
        "title": " ".join(entry["title"].split()),
        "description": entry.get("description", "").strip(),
        "category": entry["category"],
        "tags": rv.normalize_list(entry.get("tags"), max_items=20, max_len=40, lower=True),
        "authors": rv.normalize_list(entry.get("authors"), max_items=30, max_len=120),
        "publication_year": entry.get("publication_year"),
        "venue": entry.get("venue"),
        "doi": rv.normalize_doi(entry.get("doi")),
        "external_url": rv.validate_external_url(entry.get("external_url"), settings.resource_allowed_link_domains),
        "status": status,
    }
    if status == "published" and not (row["doi"] or row["external_url"]):
        raise rv.ResourceValidationError(f"{slug}: no puede publicarse sin DOI ni enlace (aún no tiene archivo).")
    return row


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    print(f"== Catálogo inicial de la biblioteca · {'APLICAR' if args.apply else 'DRY-RUN (sin escrituras)'}")

    try:
        rows = [normalize(e) for e in load_entries()]
    except (rv.ResourceValidationError, KeyError) as exc:
        print(f"ERROR de validación: {exc}")
        return 1
    slugs = [r["slug"] for r in rows]
    if len(slugs) != len(set(slugs)):
        print("ERROR: slugs duplicados en el catálogo.")
        return 1

    existing: dict[str, dict] = {}
    client = None
    if os.environ.get("SKIP_DB_CHECK") != "1":
        from app.services.supabase_service import supabase_service

        if not supabase_service.is_configured():
            print("Sin credenciales: solo validación local (usa SKIP_DB_CHECK=1 para silenciar).")
        else:
            client = supabase_service.get_client()
            try:
                found = client.table("educational_resources").select("slug,doi,status").in_("slug", slugs).execute().data
                existing = {r["slug"]: r for r in found}
            except Exception as exc:
                print(f"AVISO: no se pudo leer educational_resources ({str(exc)[:80]}). ¿Migración 017 aplicada?")
                client = None if args.apply else client

    for row in rows:
        mark = "ya existe (se omite)" if row["slug"] in existing else "se creará"
        print(f"  [{row['status']:9}] {row['category']:18} {row['slug'][:60]:60} {mark}")

    if not args.apply:
        print("DRY-RUN: no se escribió nada.")
        return 0
    if os.environ.get("RESOURCES_SEED_AUTHORIZED", "").lower() != "yes":
        print("Escritura bloqueada: exporta RESOURCES_SEED_AUTHORIZED=yes SOLO tras la autorización explícita.")
        return 2
    if client is None:
        print("No hay conexión a Supabase / tabla inexistente: no se escribe.")
        return 1
    created = 0
    for row in rows:
        if row["slug"] in existing:
            continue
        client.table("educational_resources").insert(row).execute()
        created += 1
    print(f"Creados: {created}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
