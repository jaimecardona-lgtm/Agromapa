"""Datos demo (idempotencia, marcador, limpieza segura) y migración 017 (aditiva, RLS, Storage privado)."""

import subprocess
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(SCRIPTS))

import demo_data as dd  # noqa: E402
import demo_marketplace as dm  # noqa: E402


class FakeQuery:
    def __init__(self, db, table):
        self.db, self.table, self._ids, self._op, self._payload = db, table, None, "select", None

    def select(self, *_):
        return self

    def in_(self, _col, ids):
        self._ids = set(ids)
        return self

    def insert(self, rows):
        self._op, self._payload = "insert", rows
        return self

    def delete(self):
        self._op = "delete"
        return self

    def execute(self):
        store = self.db.tables.setdefault(self.table, {})
        if self._op == "insert":
            self.db.writes += 1
            for r in self._payload:
                store[r["id"]] = r
        elif self._op == "delete":
            self.db.writes += 1
            for i in list(store):
                if i in self._ids:
                    del store[i]
        else:
            return type("R", (), {"data": [r for i, r in store.items() if self._ids is None or i in self._ids]})()
        return type("R", (), {"data": []})()


class FakeDB:
    def __init__(self):
        self.tables, self.writes = {}, 0

    def table(self, name):
        return FakeQuery(self, name)


def territories():
    return {f.key: {"id": f"m-{f.key}", "name": f.municipality, "dane_code": "00000", "department_code": "00", "lat": 2.0, "lon": -76.0} for f in dd.FARMS}


def test_demo_set_has_requested_size_and_is_fictitious():
    assert (len(dd.PRODUCERS), len(dd.FARMS), len(dd.CROPS)) == (8, 12, 24)
    ids = dd.all_ids()
    assert len(ids["production_offers"]) == 24
    assert all(len(set(v)) == len(v) for v in ids.values())
    assert set(ids["producers"]).isdisjoint(ids["farms"])
    assert {c.crop for c in dd.CROPS} == set(dd.CROP_CATALOG)
    assert ids == dd.all_ids()  # deterministas


def test_every_demo_row_carries_marker():
    rows = dm.build_rows(territories(), None)
    for table, items in rows.items():
        field = dm.MARKER_FIELD[table]
        assert all(dd.MARKER in str(r[field]) for r in items), table


def test_insert_is_idempotent_and_never_duplicates():
    db = FakeDB()
    rows = dm.build_rows(territories(), None)
    dm.apply_insert(db, rows, dm.existing_state(db, rows))
    first = {t: len(v) for t, v in db.tables.items()}
    again = dm.apply_insert(db, rows, dm.existing_state(db, rows))
    assert all(not v for v in again.values())
    assert {t: len(v) for t, v in db.tables.items()} == first
    assert first == {"producers": 8, "farms": 12, "farm_crops": 24, "production_offers": 24}


def test_collision_without_marker_aborts_before_writing():
    db = FakeDB()
    rows = dm.build_rows(territories(), None)
    victim = rows["producers"][0]
    db.tables["producers"] = {victim["id"]: {**victim, "name": "Productor real"}}
    with pytest.raises(dm.PlanError):
        dm.check_collisions(dm.existing_state(db, rows))
    assert db.writes == 0


def test_cleanup_deletes_only_marked_demo_rows():
    db = FakeDB()
    rows = dm.build_rows(territories(), None)
    dm.apply_insert(db, rows, dm.existing_state(db, rows))
    real_id = rows["producers"][0]["id"]
    db.tables["producers"][real_id]["name"] = "Productor real"  # sin marcador: no se debe borrar
    db.tables["producers"]["otro-id-real"] = {"id": "otro-id-real", "name": "Real"}
    before = {t: dict(v) for t, v in db.tables.items()}
    dm.cleanup(db, apply=False)
    assert db.tables == before  # dry-run: no borra
    dm.cleanup(db, apply=True)
    assert real_id in db.tables["producers"] and "otro-id-real" in db.tables["producers"]
    assert len(db.tables["producers"]) == 2
    assert not db.tables["farms"] and not db.tables["production_offers"]


def test_script_blocks_apply_without_authorization(monkeypatch):
    monkeypatch.delenv("DEMO_SEED_AUTHORIZED", raising=False)
    result = subprocess.run([sys.executable, str(SCRIPTS / "demo_marketplace.py"), "--apply"], capture_output=True, text=True)
    assert result.returncode == 2
    assert "bloqueada" in result.stdout.lower()


def test_resource_seed_blocks_apply_without_authorization(monkeypatch):
    monkeypatch.delenv("RESOURCES_SEED_AUTHORIZED", raising=False)
    result = subprocess.run([sys.executable, str(SCRIPTS / "seed_resources.py"), "--apply"], capture_output=True, text=True)
    assert result.returncode != 0


MIG = (ROOT / "supabase" / "migrations" / "017_educational_resources.sql").read_text("utf-8").lower()


def test_migration_017_is_additive_and_secure():
    assert "drop table" not in MIG and "alter table public.farms" not in MIG and "disable row level security" not in MIG
    for table in ("educational_resources", "content_admins"):
        assert f"alter table public.{table} enable row level security" in MIG
    assert "revoke" in MIG and "from public, anon, authenticated, service_role" in MIG
    assert "restrictive" in MIG and "educational-resources" in MIG


def test_migrations_001_to_016_present_and_017_is_new():
    names = sorted(p.name for p in (ROOT / "supabase" / "migrations").glob("*.sql"))
    numbers = [n[:3] for n in names]
    assert numbers[-1] == "017" and numbers.count("017") == 1
    assert numbers[:-1] == sorted(numbers[:-1]) and "016" in numbers  # 001-016 existentes, sin tocar
