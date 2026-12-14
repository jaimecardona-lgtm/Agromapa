"""Población DEMOSTRATIVA del mercado en Supabase. Por defecto es DRY-RUN (solo lecturas).

    python scripts/demo_marketplace.py                      # dry-run: muestra el plan, no escribe
    python scripts/demo_marketplace.py --apply              # escribe (exige DEMO_SEED_AUTHORIZED=yes)
    python scripts/demo_marketplace.py --cleanup            # dry-run de la limpieza
    python scripts/demo_marketplace.py --cleanup --apply    # borra SOLO el conjunto demo

Garantías: ids deterministas (re-ejecutar no duplica), verificación de existencia, aborta si un id demo
colisiona con una fila SIN marcador, registra los ids creados en backend/scripts/out/demo_manifest.json,
la limpieza solo toca ids de este conjunto que conserven el marcador. No usa supabase/seed.sql.
No modifica filas existentes que no sean demo. Requiere SUPABASE_URL y SUPABASE_SECRET_KEY (backend/.env).
"""

import argparse
import json
import os
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import demo_data as dd  # noqa: E402

OUT_DIR = Path(__file__).resolve().parent / "out"
MANIFEST = OUT_DIR / "demo_manifest.json"
INSERT_ORDER = ["producers", "farms", "farm_crops", "production_offers"]
MARKER_FIELD = {"producers": "name", "farms": "name", "farm_crops": "description", "production_offers": "description"}


class PlanError(Exception):
    pass


def fold(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", text.lower()) if not unicodedata.combining(c))


def get_client():
    from app.services.supabase_service import supabase_service

    if not supabase_service.is_configured():
        raise PlanError("Faltan SUPABASE_URL / SUPABASE_SECRET_KEY (backend/.env).")
    return supabase_service.get_client()


def resolve_territories(client) -> dict[str, dict]:
    """Municipio real por (departamento, nombre), consultado en geo_units. Falla si no se encuentra."""
    departments = {fold(d["name"]): d for d in client.table("geo_units").select("id,dane_code,name")
                   .eq("level", "department").execute().data}
    resolved: dict[str, dict] = {}
    for farm in dd.FARMS:
        dept = departments.get(fold(farm.department))
        if not dept:
            raise PlanError(f"Departamento no encontrado en geo_units: {farm.department}")
        rows = client.table("geo_units_api").select("id,dane_code,name,centroid_geojson").eq("level", "municipality") \
            .eq("parent_id", dept["id"]).execute().data
        match = [r for r in rows if fold(r["name"]) == fold(farm.municipality)]
        if len(match) != 1 or not match[0].get("centroid_geojson"):
            raise PlanError(f"Municipio no resuelto de forma única con centroide: {farm.municipality} ({farm.department})")
        lon, lat = match[0]["centroid_geojson"]["coordinates"][:2]
        resolved[farm.key] = {
            "id": match[0]["id"], "dane_code": match[0]["dane_code"], "name": match[0]["name"],
            "department_code": dept["dane_code"], "lat": lat, "lon": lon,
        }
    return resolved


def resolve_catalog(client) -> None:
    """Cada producto debe existir en el catálogo agrícola (agricultural_stats.crop_name)."""
    missing = []
    for label in dd.CROP_CATALOG.values():
        # '_' cubre la letra acentuada/ñ sin depender de la codificación; coincidencia exacta del nombre.
        pattern = "".join("_" if ord(ch) > 127 else ch for ch in label)
        found = client.table("agricultural_stats").select("crop_name").ilike("crop_name", pattern).limit(3).execute().data
        if not any(fold(r["crop_name"]) == fold(label) for r in found):
            missing.append(label)
    if missing:
        raise PlanError(f"Productos fuera del catálogo agrícola: {missing}")


def build_rows(territories: dict[str, dict], source_id: str | None) -> dict[str, list[dict]]:
    return {
        "producers": [dd.producer_row(p) for p in dd.PRODUCERS],
        "farms": [dd.farm_row(f, territories[f.key], source_id) for f in dd.FARMS],
        "farm_crops": [dd.crop_row(c) for c in dd.CROPS],
        "production_offers": [dd.offer_row(c) for c in dd.CROPS],
    }


def existing_state(client, rows: dict[str, list[dict]]) -> dict[str, dict[str, dict]]:
    """Filas ya presentes por id, para no duplicar y detectar colisiones."""
    state: dict[str, dict[str, dict]] = {}
    for table, items in rows.items():
        ids = [r["id"] for r in items]
        found = client.table(table).select("*").in_("id", ids).execute().data
        state[table] = {r["id"]: r for r in found}
    return state


def check_collisions(state: dict[str, dict[str, dict]]) -> None:
    for table, found in state.items():
        for row_id, row in found.items():
            if dd.MARKER not in str(row.get(MARKER_FIELD[table]) or ""):
                raise PlanError(f"Colisión: {table}/{row_id} existe SIN marcador {dd.MARKER}. Se aborta sin escribir.")


def plan_text(rows, state) -> str:
    lines = []
    for table in INSERT_ORDER:
        new = [r for r in rows[table] if r["id"] not in state[table]]
        lines.append(f"  {table:18} total={len(rows[table]):2}  por crear={len(new):2}  ya existen={len(state[table]):2}")
    return "\n".join(lines)


def apply_insert(client, rows, state) -> dict:
    created: dict[str, list[str]] = {t: [] for t in INSERT_ORDER}
    for table in INSERT_ORDER:
        new = [r for r in rows[table] if r["id"] not in state[table]]
        if new:
            client.table(table).insert(new).execute()
            created[table] = [r["id"] for r in new]
    return created


def write_manifest(created: dict, action: str) -> None:
    OUT_DIR.mkdir(exist_ok=True)
    previous = json.loads(MANIFEST.read_text("utf-8")) if MANIFEST.exists() else {"runs": []}
    previous["runs"].append({"at": datetime.now(timezone.utc).isoformat(), "action": action, "ids": created})
    previous["all_demo_ids"] = dd.all_ids()
    MANIFEST.write_text(json.dumps(previous, indent=2, ensure_ascii=False), "utf-8")


def cleanup(client, apply: bool) -> int:
    ids = dd.all_ids()
    total = 0
    for table in reversed(INSERT_ORDER):
        found = client.table(table).select("*").in_("id", ids[table]).execute().data
        safe = [r["id"] for r in found if dd.MARKER in str(r.get(MARKER_FIELD[table]) or "")]
        skipped = len(found) - len(safe)
        print(f"  {table:18} demo encontrados={len(safe):2}" + (f"  OMITIDOS sin marcador={skipped}" if skipped else ""))
        if apply and safe:
            client.table(table).delete().in_("id", safe).execute()
        total += len(safe)
    return total


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="Escribe de verdad (por defecto: dry-run).")
    parser.add_argument("--cleanup", action="store_true", help="Elimina el conjunto demo (con --apply).")
    args = parser.parse_args()

    mode = "APLICAR" if args.apply else "DRY-RUN (sin escrituras)"
    print(f"== Demo del mercado · {'LIMPIEZA' if args.cleanup else 'POBLACIÓN'} · {mode}")
    if args.apply and os.environ.get("DEMO_SEED_AUTHORIZED", "").lower() != "yes":
        print("Escritura bloqueada: exporta DEMO_SEED_AUTHORIZED=yes SOLO tras la autorización explícita.")
        return 2
    try:
        client = get_client()
        if args.cleanup:
            total = cleanup(client, args.apply)
            if args.apply:
                write_manifest({"deleted": total}, "cleanup")
            print(f"Resultado: {total} filas demo {'eliminadas' if args.apply else 'serían eliminadas'}.")
            return 0
        resolve_catalog(client)
        territories = resolve_territories(client)
        source = client.table("data_sources").select("id").eq("source_key", "agromapa").limit(1).execute().data
        rows = build_rows(territories, source[0]["id"] if source else None)
        state = existing_state(client, rows)
        check_collisions(state)
        print("Territorios reales resueltos (geo_units):")
        for f in dd.FARMS:
            t = territories[f.key]
            print(f"  {f.key:3} {f.department:16} {t['name']:16} dane={t['dane_code']}  lat/lon ficticios="
                  f"{rows['farms'][dd.FARMS.index(f)]['latitude']},{rows['farms'][dd.FARMS.index(f)]['longitude']}")
        print("Plan:")
        print(plan_text(rows, state))
        if not args.apply:
            print("DRY-RUN: no se escribió nada. Revisa el plan y autoriza para ejecutar con --apply.")
            return 0
        created = apply_insert(client, rows, state)
        write_manifest(created, "insert")
        print("Creado:", {k: len(v) for k, v in created.items()}, f"· manifiesto: {MANIFEST}")
        return 0
    except PlanError as exc:
        print(f"ERROR: {exc}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
