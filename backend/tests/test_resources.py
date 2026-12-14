"""Biblioteca educativa: permisos, contenido publicado, validación de archivos y fallos parciales (todo con mocks)."""

import copy
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.auth import AuthUser, get_optional_user
from app.main import app
from app.services import resource_validation as rv
from app.services import resources_service as svc

ADMIN_ID = uuid4()
USER_ID = uuid4()
PDF = b"%PDF-1.7\n" + b"x" * 100


def make_row(**over):
    row = {
        "id": str(uuid4()), "slug": "guia-cultivos", "title": "Guía de cultivos", "description": "Descripción suficiente",
        "category": "guide", "tags": ["cultivos"], "authors": ["Ana Demo"], "publication_year": 2024, "venue": None,
        "doi": None, "external_url": None, "storage_path": None, "thumbnail_path": None, "mime_type": None,
        "file_size_bytes": None, "original_filename": None, "status": "draft",
        "created_at": datetime.now(timezone.utc).isoformat(), "updated_at": datetime.now(timezone.utc).isoformat(),
        "published_at": None, "search_text": "guia de cultivos descripcion suficiente ana demo cultivos",
    }
    row.update(over)
    return row


class FakeRepo:
    def __init__(self, rows=None, admins=()):
        self.rows = {r["id"]: r for r in (rows or [])}
        self.admins = set(admins)
        self.fail_update = False

    async def is_content_admin(self, user_id):
        return user_id in self.admins

    async def list_rows(self, status=None, limit=1000):
        return [copy.deepcopy(r) for r in self.rows.values() if not status or r["status"] == status]

    async def get_by_slug(self, slug):
        return next((copy.deepcopy(r) for r in self.rows.values() if r["slug"] == slug), None)

    async def get_by_id(self, rid):
        return copy.deepcopy(self.rows.get(rid))

    async def slug_exists(self, slug):
        return any(r["slug"] == slug for r in self.rows.values())

    async def insert(self, data):
        row = make_row(id=str(uuid4()), search_text=data["title"].lower(), **data)
        self.rows[row["id"]] = row
        return copy.deepcopy(row)

    async def update(self, rid, data):
        if self.fail_update:
            raise RuntimeError("db down")
        self.rows[rid].update(data)
        return copy.deepcopy(self.rows[rid])


class FakeStorage:
    def __init__(self):
        self.objects: dict[str, tuple[int, bytes]] = {}
        self.removed: list[str] = []

    async def create_signed_upload(self, path):
        return {"url": f"https://proj.supabase.co/upload/{path}?token=t", "token": "t", "path": path}

    async def signed_url(self, path, expires_in, download_as=None):
        return f"https://proj.supabase.co/sign/{path}?token=s" + (f"&download={download_as}" if download_as else "")

    async def signed_urls(self, paths, expires_in):
        return {p: f"https://proj.supabase.co/sign/{p}?token=s" for p in paths}

    async def object_info(self, path):
        if path not in self.objects:
            return None
        return {"size": self.objects[path][0], "mimetype": None}

    async def read_head(self, path, length=8192):
        return self.objects[path][1][:length]

    async def remove(self, paths):
        for p in paths:
            self.objects.pop(p, None)
            self.removed.append(p)


@pytest.fixture
def env(monkeypatch):
    repo, store = FakeRepo(admins={ADMIN_ID}), FakeStorage()
    monkeypatch.setattr(svc, "resources_repo", repo)
    monkeypatch.setattr(svc, "storage", store)
    current = {"user": None}

    async def fake_user():
        return current["user"]

    app.dependency_overrides[get_optional_user] = fake_user
    client = TestClient(app)

    def as_user(uid):
        current["user"] = AuthUser(id=uid, email="x@example.org") if uid else None

    yield client, repo, store, as_user
    app.dependency_overrides.clear()


# ------------------------------------------------------------------ validación pura


@pytest.mark.parametrize(
    "category,kind,name,ctype,size",
    [
        ("guide", "file", "guia.pdf", "application/pdf", 1000),
        ("video", "file", "tutorial.mp4", "video/mp4", 5_000_000),
        ("video", "file", "tutorial.webm", "video/webm", 5_000_000),
        ("template", "file", "plan.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", 5000),
        ("template", "file", "datos.csv", "application/vnd.ms-excel", 500),
        ("template", "file", "formato.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", 5000),
        ("document", "thumbnail", "mini.png", "image/png", 10_000),
    ],
)
def test_valid_upload_requests(category, kind, name, ctype, size):
    spec = rv.validate_upload_request(category, kind, name, ctype, size)
    assert spec.extension == name.rsplit(".", 1)[1]


@pytest.mark.parametrize(
    "category,kind,name,ctype,size",
    [
        ("guide", "file", "malware.exe", "application/octet-stream", 100),
        ("guide", "file", "guia.pdf.exe", "application/pdf", 100),
        ("guide", "file", "informe.html", "text/html", 100),
        ("guide", "file", "logo.svg", "image/svg+xml", 100),
        ("guide", "file", "guia.pdf", "text/html", 100),  # tipo declarado no coincide
        ("guide", "file", "../../etc/passwd.pdf", "application/pdf", 100),
        ("guide", "file", ".pdf", "application/pdf", 100),
        ("guide", "file", "sinextension", "application/pdf", 100),
        ("guide", "file", "guia.pdf", "application/pdf", 51 * rv.MB),
        ("guide", "file", "guia.pdf", "application/pdf", 0),
        ("template", "file", "plan.pdf", "application/pdf", 100),  # pdf no es plantilla
        ("video", "file", "peli.avi", "video/x-msvideo", 100),
        ("document", "thumbnail", "mini.gif", "image/gif", 100),
        ("document", "thumbnail", "mini.png", "image/png", 3 * rv.MB),
        ("template", "file", "plan.xlsx.js", "application/javascript", 100),
    ],
)
def test_invalid_upload_requests_are_rejected(category, kind, name, ctype, size):
    with pytest.raises(rv.ResourceValidationError):
        rv.validate_upload_request(category, kind, name, ctype, size)


def test_storage_paths_are_server_generated_and_never_use_the_user_filename():
    spec = rv.validate_upload_request("guide", "file", "Mi Guía ñ.pdf", "application/pdf", 10)
    path = rv.build_storage_path("abc", spec)
    assert path.startswith("documents/abc/") and path.endswith(".pdf") and "Gu" not in path


@pytest.mark.parametrize(
    "path",
    ["documents/OTHER/x.pdf", "documents/rid/../x.pdf", "videos/rid/x.pdf", "documents/rid/x.exe", "/documents/rid/x.pdf",
     "documents/rid/sub/x.pdf", "documents//x.pdf"],
)
def test_foreign_or_traversal_paths_are_rejected(path):
    with pytest.raises(rv.ResourceValidationError):
        rv.parse_storage_path(path, "rid", "guide", "file")


@pytest.mark.parametrize(
    "ext,head,ok",
    [
        ("pdf", PDF, True), ("pdf", b"<html><script>alert(1)</script>", False), ("pdf", b"MZ\x90\x00", False),
        ("png", b"\x89PNG\r\n\x1a\n....", True), ("png", b"GIF89a", False),
        ("jpg", b"\xff\xd8\xff\xe0", True), ("webp", b"RIFF\x00\x00\x00\x00WEBPVP8 ", True),
        ("mp4", b"\x00\x00\x00\x18ftypmp42", True), ("mp4", b"%PDF-1.4", False),
        ("webm", b"\x1aE\xdf\xa3\x01", True),
        ("xlsx", b"PK\x03\x04....[Content_Types].xml", True), ("xlsx", b"PK\x03\x04 plain zip", False),
        ("csv", "a,b\n1,ñ\n".encode(), True), ("csv", b"<html><body>x", False), ("csv", b"a,b\x00\x01", False),
        ("csv", b"<script>alert(1)</script>", False), ("pdf", b"", False), ("csv", b"#!/bin/sh\necho", False),
    ],
)
def test_content_sniffing(ext, head, ok):
    assert rv.sniff_matches(ext, head) is ok


def test_doi_and_external_urls():
    assert rv.normalize_doi("https://doi.org/10.1109/CONCAPAN66820.2025.11512437") == "10.1109/CONCAPAN66820.2025.11512437"
    assert rv.normalize_doi("doi:10.1109/X.1") == "10.1109/X.1"
    with pytest.raises(rv.ResourceValidationError):
        rv.normalize_doi("no-es-un-doi")
    allowed = ["doi.org", "ieee.org", "gov.co"]
    assert rv.validate_external_url("https://ieeexplore.ieee.org/document/1", allowed)
    for bad in ["http://doi.org/x", "https://evil.example.com/x", "javascript:alert(1)", "https://user:pw@doi.org/x",
                "https://doi.org.evil.com/x", "ftp://doi.org/x"]:
        with pytest.raises(rv.ResourceValidationError):
            rv.validate_external_url(bad, allowed)


def test_slugify_and_search_folding():
    assert rv.slugify("Introducción a la Biodiversidad Territorial") == "introduccion-a-la-biodiversidad-territorial"
    assert rv.fold("Maíz CAFÉ") == "maiz cafe"


# ------------------------------------------------------------------ catálogo público


def seed_public(repo):
    rows = [
        make_row(id="1", slug="video-cosechas", title="Tutorial Cosechas", category="video", status="published",
                 external_url="https://youtu.be/x", tags=["juego", "tutorial"], search_text="tutorial cosechas juego tutorial",
                 published_at="2026-01-03T00:00:00+00:00", thumbnail_path="thumbnails/1/t.png"),
        make_row(id="2", slug="guia-cafe", title="Guía del café", category="guide", status="published",
                 storage_path="documents/2/a.pdf", mime_type="application/pdf", file_size_bytes=100, tags=["café", "cultivos"],
                 search_text="guia del cafe cultivos", published_at="2026-01-02T00:00:00+00:00"),
        make_row(id="3", slug="articulo-ia", title="Artículo IA", category="scientific_article", status="published",
                 doi="10.1109/X.1", authors=["Simena Dinas"], publication_year=2025, tags=["ia"],
                 search_text="articulo ia simena dinas", published_at="2026-01-01T00:00:00+00:00"),
        make_row(id="4", slug="borrador-secreto", title="Borrador secreto", category="guide", status="draft",
                 storage_path="documents/4/a.pdf", search_text="borrador secreto"),
        make_row(id="5", slug="viejo", title="Archivado", category="guide", status="archived", search_text="archivado"),
    ]
    repo.rows = {r["id"]: r for r in rows}


def test_public_catalog_lists_only_published_with_counts(env):
    client, repo, _, _ = env
    seed_public(repo)
    body = client.get("/api/resources").json()
    slugs = [r["slug"] for r in body["data"]]
    assert set(slugs) == {"video-cosechas", "guia-cafe", "articulo-ia"} and body["total"] == 3
    assert body["counts"]["video"] == 1 and body["counts"]["guide"] == 1 and body["counts"]["scientific_article"] == 1
    text = client.get("/api/resources").text
    assert "storage_path" not in text and "documents/2/a.pdf" not in text and "search_text" not in text
    assert "borrador-secreto" not in text


def test_search_and_filters_combine(env):
    client, repo, _, _ = env
    seed_public(repo)
    assert [r["slug"] for r in client.get("/api/resources?q=cafe").json()["data"]] == ["guia-cafe"]  # sin acentos
    assert [r["slug"] for r in client.get("/api/resources?q=Café").json()["data"]] == ["guia-cafe"]
    combined = client.get("/api/resources?q=simena&category=scientific_article").json()
    assert [r["slug"] for r in combined["data"]] == ["articulo-ia"]
    assert client.get("/api/resources?q=simena&category=video").json()["total"] == 0
    assert [r["slug"] for r in client.get("/api/resources?tag=cultivos").json()["data"]] == ["guia-cafe"]
    assert [r["slug"] for r in client.get("/api/resources?year=2025").json()["data"]] == ["articulo-ia"]
    # los contadores respetan el buscador pero no la categoría elegida
    counts = client.get("/api/resources?q=cafe&category=video").json()["counts"]
    assert counts["guide"] == 1 and counts["video"] == 0
    assert client.get("/api/resources?category=hack").status_code == 422


def test_pagination(env):
    client, repo, _, _ = env
    repo.rows = {str(i): make_row(id=str(i), slug=f"r-{i:02d}", title=f"Recurso {i}", status="published",
                                  external_url="https://doi.org/x", search_text=f"recurso {i}",
                                  published_at=f"2026-01-{i + 1:02d}T00:00:00+00:00") for i in range(1, 8)}
    page2 = client.get("/api/resources?page=2&page_size=3").json()
    assert page2["total"] == 7 and len(page2["data"]) == 3 and page2["page"] == 2
    assert len(client.get("/api/resources?page=3&page_size=3").json()["data"]) == 1


def test_draft_archived_and_missing_are_indistinguishable_404(env):
    client, repo, store, _ = env
    seed_public(repo)
    for slug in ("borrador-secreto", "viejo", "no-existe"):
        assert client.get(f"/api/resources/{slug}").status_code == 404
        assert client.get(f"/api/resources/{slug}/file").status_code == 404
    assert client.get("/api/resources/guia-cafe").status_code == 200


def test_file_link_is_signed_and_download_sets_filename(env):
    client, repo, _, _ = env
    seed_public(repo)
    inline = client.get("/api/resources/guia-cafe/file").json()
    assert inline["url"].startswith("https://proj.supabase.co/sign/documents/2/a.pdf") and "download" not in inline["url"]
    assert "download=guia-cafe.pdf" in client.get("/api/resources/guia-cafe/file?download=true").json()["url"]
    # sin archivo (solo DOI/enlace): no hay URL que firmar
    assert client.get("/api/resources/articulo-ia/file").status_code == 404


def test_public_resource_exposes_doi_url_and_no_internal_fields(env):
    client, repo, _, _ = env
    seed_public(repo)
    body = client.get("/api/resources/articulo-ia").json()
    assert body["doi_url"] == "https://doi.org/10.1109/X.1"
    assert not {"storage_path", "thumbnail_path", "status", "created_by", "id"} & set(body)


# ------------------------------------------------------------------ permisos administrativos


ADMIN_ROUTES = [
    ("get", "/api/admin/resources"),
    ("post", "/api/admin/resources"),
    ("get", f"/api/admin/resources/{uuid4()}"),
    ("patch", f"/api/admin/resources/{uuid4()}"),
    ("post", f"/api/admin/resources/{uuid4()}/publish"),
    ("post", f"/api/admin/resources/{uuid4()}/unpublish"),
    ("post", f"/api/admin/resources/{uuid4()}/archive"),
    ("post", f"/api/admin/resources/{uuid4()}/upload-url"),
    ("post", f"/api/admin/resources/{uuid4()}/upload-complete"),
]


@pytest.mark.parametrize("method,url", ADMIN_ROUTES)
def test_admin_routes_reject_anonymous_and_regular_users(env, method, url):
    client, repo, _, as_user = env
    as_user(None)
    assert client.request(method.upper(), url, json={}).status_code == 401
    as_user(USER_ID)  # cuenta autenticada, también productor/comprador: no es admin de contenido
    assert client.request(method.upper(), url, json={}).status_code == 403


def test_admin_me_reports_permission_without_granting_it(env):
    client, _, _, as_user = env
    as_user(USER_ID)
    assert client.get("/api/admin/me").json() == {"is_content_admin": False}
    as_user(ADMIN_ID)
    assert client.get("/api/admin/me").json() == {"is_content_admin": True}
    as_user(None)
    assert client.get("/api/admin/me").status_code == 401


def test_no_endpoint_can_grant_admin_permissions():
    paths = {(m, r.path) for r in app.routes if hasattr(r, "methods") for m in r.methods}
    forbidden = [p for _, p in paths if "content_admin" in p or "grant" in p]
    assert forbidden == []


def create_payload(**over):
    return {"title": "Guía de prueba", "description": "Descripción suficiente", "category": "guide", **over}


def test_create_always_draft_ignores_status_and_files(env):
    client, repo, _, as_user = env
    as_user(ADMIN_ID)
    r = client.post("/api/admin/resources", json=create_payload(status="published", storage_path="documents/x/y.pdf"))
    assert r.status_code == 201
    body = r.json()
    assert body["status"] == "draft" and not body["has_file"] and body["slug"] == "guia-de-prueba"
    assert client.post("/api/admin/resources", json=create_payload()).json()["slug"] == "guia-de-prueba-2"


def test_create_validates_doi_and_links(env):
    client, _, _, as_user = env
    as_user(ADMIN_ID)
    assert client.post("/api/admin/resources", json=create_payload(doi="malo")).status_code == 422
    assert client.post("/api/admin/resources", json=create_payload(external_url="https://evil.example.com/a")).status_code == 422
    assert client.post("/api/admin/resources", json=create_payload(external_url="http://doi.org/a")).status_code == 422
    ok = client.post("/api/admin/resources", json=create_payload(
        category="scientific_article", doi="https://doi.org/10.1109/X.9", external_url="https://ieeexplore.ieee.org/document/9"))
    assert ok.status_code == 201 and ok.json()["doi"] == "10.1109/X.9"


def test_publish_unpublish_archive_lifecycle(env):
    client, repo, _, as_user = env
    as_user(ADMIN_ID)
    rid = client.post("/api/admin/resources", json=create_payload()).json()["id"]
    blocked = client.post(f"/api/admin/resources/{rid}/publish")
    assert blocked.status_code == 409 and "archivo" in blocked.json()["detail"].lower()
    client.patch(f"/api/admin/resources/{rid}", json={"external_url": "https://www.fao.org/guia"})
    assert client.post(f"/api/admin/resources/{rid}/publish").json()["status"] == "published"
    as_user(None)
    assert client.get("/api/resources/guia-de-prueba").status_code == 200
    as_user(ADMIN_ID)
    assert client.post(f"/api/admin/resources/{rid}/unpublish").json()["status"] == "draft"
    as_user(None)
    assert client.get("/api/resources/guia-de-prueba").status_code == 404
    as_user(ADMIN_ID)
    assert client.post(f"/api/admin/resources/{rid}/archive").json()["status"] == "archived"
    assert client.post(f"/api/admin/resources/{rid}/publish").json()["status"] == "published"  # reactivar archivado


def test_template_requires_file_and_published_cannot_be_emptied(env):
    client, repo, _, as_user = env
    as_user(ADMIN_ID)
    rid = client.post("/api/admin/resources", json=create_payload(category="template", title="Plantilla demo")).json()["id"]
    assert client.post(f"/api/admin/resources/{rid}/publish").status_code == 409
    repo.rows[rid].update(storage_path="templates/%s/a.xlsx" % rid, mime_type="x")
    assert client.post(f"/api/admin/resources/{rid}/publish").status_code == 200
    assert client.patch(f"/api/admin/resources/{rid}", json={"description": "corta"}).status_code == 409


def test_category_cannot_change_once_files_exist(env):
    client, repo, _, as_user = env
    as_user(ADMIN_ID)
    rid = client.post("/api/admin/resources", json=create_payload()).json()["id"]
    repo.rows[rid]["storage_path"] = f"documents/{rid}/a.pdf"
    assert client.patch(f"/api/admin/resources/{rid}", json={"category": "video"}).status_code == 409


# ------------------------------------------------------------------ subida y fallos parciales


def new_resource(client, **over):
    return client.post("/api/admin/resources", json=create_payload(**over)).json()["id"]


def test_upload_url_validates_and_returns_server_path(env):
    client, _, _, as_user = env
    as_user(ADMIN_ID)
    rid = new_resource(client)
    ok = client.post(f"/api/admin/resources/{rid}/upload-url",
                     json={"kind": "file", "filename": "g.pdf", "content_type": "application/pdf", "size": 1000})
    assert ok.status_code == 200 and ok.json()["path"].startswith(f"documents/{rid}/")
    for bad in ({"filename": "x.exe", "content_type": "application/pdf"}, {"filename": "x.pdf", "content_type": "text/html"},
                {"filename": "x.pdf", "content_type": "application/pdf", "size": 60 * rv.MB}):
        payload = {"kind": "file", "filename": "g.pdf", "content_type": "application/pdf", "size": 10, **bad}
        assert client.post(f"/api/admin/resources/{rid}/upload-url", json=payload).status_code == 422


def test_complete_upload_happy_path_replaces_and_removes_old_file(env):
    client, repo, store, as_user = env
    as_user(ADMIN_ID)
    rid = new_resource(client)
    old = f"documents/{rid}/old.pdf"
    store.objects[old] = (100, PDF)
    repo.rows[rid]["storage_path"] = old
    new = f"documents/{rid}/new.pdf"
    store.objects[new] = (len(PDF), PDF)
    r = client.post(f"/api/admin/resources/{rid}/upload-complete",
                    json={"kind": "file", "path": new, "original_filename": "Mi guía.pdf"})
    assert r.status_code == 200 and r.json()["has_file"] and r.json()["file_kind"] == "pdf"
    assert repo.rows[rid]["storage_path"] == new and repo.rows[rid]["mime_type"] == "application/pdf"
    assert old in store.removed and new in store.objects


def test_complete_upload_discards_files_whose_content_does_not_match(env):
    client, repo, store, as_user = env
    as_user(ADMIN_ID)
    rid = new_resource(client)
    path = f"documents/{rid}/fake.pdf"
    store.objects[path] = (50, b"<html><script>alert(1)</script></html>")
    r = client.post(f"/api/admin/resources/{rid}/upload-complete", json={"kind": "file", "path": path})
    assert r.status_code == 422
    assert path in store.removed and repo.rows[rid]["storage_path"] is None


def test_complete_upload_db_failure_leaves_no_orphan_object(env):
    client, repo, store, as_user = env
    as_user(ADMIN_ID)
    rid = new_resource(client)
    path = f"documents/{rid}/ok.pdf"
    store.objects[path] = (len(PDF), PDF)
    repo.fail_update = True
    r = client.post(f"/api/admin/resources/{rid}/upload-complete", json={"kind": "file", "path": path})
    assert r.status_code == 503
    assert path in store.removed and repo.rows[rid]["storage_path"] is None


def test_complete_upload_rejects_missing_oversized_and_foreign_paths(env):
    client, repo, store, as_user = env
    as_user(ADMIN_ID)
    rid, other = new_resource(client), new_resource(client, title="Otro recurso")
    missing = client.post(f"/api/admin/resources/{rid}/upload-complete",
                          json={"kind": "file", "path": f"documents/{rid}/nada.pdf"})
    assert missing.status_code == 422
    foreign = f"documents/{other}/x.pdf"
    store.objects[foreign] = (len(PDF), PDF)
    assert client.post(f"/api/admin/resources/{rid}/upload-complete", json={"kind": "file", "path": foreign}).status_code == 422
    assert foreign in store.objects  # el objeto ajeno no se toca
    big = f"documents/{rid}/big.pdf"
    store.objects[big] = (60 * rv.MB, PDF)
    assert client.post(f"/api/admin/resources/{rid}/upload-complete", json={"kind": "file", "path": big}).status_code == 422
    assert big in store.removed


def test_thumbnail_upload_sets_thumbnail_only(env):
    client, repo, store, as_user = env
    as_user(ADMIN_ID)
    rid = new_resource(client)
    path = f"thumbnails/{rid}/m.png"
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 50
    store.objects[path] = (len(png), png)
    r = client.post(f"/api/admin/resources/{rid}/upload-complete", json={"kind": "thumbnail", "path": path})
    assert r.status_code == 200 and r.json()["has_thumbnail"] and not r.json()["has_file"]


def test_no_service_role_exposed_to_browser_responses(env):
    client, repo, store, as_user = env
    as_user(ADMIN_ID)
    rid = new_resource(client)
    text = client.post(f"/api/admin/resources/{rid}/upload-url",
                       json={"kind": "file", "filename": "g.pdf", "content_type": "application/pdf", "size": 10}).text
    assert "service_role" not in text and "SUPABASE_SECRET" not in text
