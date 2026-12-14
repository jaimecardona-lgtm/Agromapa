"""Reglas puras (sin red ni base de datos) de la biblioteca educativa.

Todo archivo se valida por extensión, tipo declarado, tamaño y firma real (magic bytes) del contenido.
El nombre de almacenamiento lo genera el servidor; el nombre original del usuario nunca forma parte de la ruta.
"""

import re
import unicodedata
import uuid
from dataclasses import dataclass
from urllib.parse import urlparse

CATEGORIES = ("video", "document", "guide", "template", "scientific_article")
STATUSES = ("draft", "published", "archived")

MB = 1024 * 1024


class ResourceValidationError(ValueError):
    """Dato o archivo rechazado. El mensaje es seguro para mostrar al administrador."""


@dataclass(frozen=True)
class FileRule:
    folder: str
    extensions: frozenset[str]
    max_bytes: int


# Archivo principal por categoría.
CATEGORY_FILE_RULES: dict[str, FileRule] = {
    "video": FileRule("videos", frozenset({"mp4", "webm"}), 500 * MB),
    "document": FileRule("documents", frozenset({"pdf"}), 50 * MB),
    "guide": FileRule("documents", frozenset({"pdf"}), 50 * MB),
    "template": FileRule("templates", frozenset({"xlsx", "docx", "csv"}), 10 * MB),
    "scientific_article": FileRule("scientific-articles", frozenset({"pdf"}), 50 * MB),
}
THUMBNAIL_RULE = FileRule("thumbnails", frozenset({"png", "jpg", "jpeg", "webp"}), 2 * MB)

EXTENSION_MIME = {
    "pdf": "application/pdf",
    "mp4": "video/mp4",
    "webm": "video/webm",
    "csv": "text/csv",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
}
# Tipos que algunos navegadores declaran para el mismo archivo (CSV en Windows).
MIME_ALIASES = {"text/csv": {"text/csv", "application/vnd.ms-excel", "text/plain"}}

FORBIDDEN_EXTENSIONS = frozenset(
    {"exe", "dll", "bat", "cmd", "com", "msi", "sh", "ps1", "vbs", "js", "mjs", "jar", "apk", "app", "scr",
     "html", "htm", "xhtml", "svg", "xml", "php", "py", "pl", "rb", "swf", "hta", "lnk", "iso", "dmg", "zip", "rar", "7z"}
)

UPLOAD_KINDS = ("file", "thumbnail")

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
DOI_RE = re.compile(r"^10\.\d{4,9}/\S+$")
PATH_SEGMENT_RE = re.compile(r"^[A-Za-z0-9._-]+$")


def slugify(title: str) -> str:
    text = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode("ascii").lower()
    slug = re.sub(r"[^a-z0-9]+", "-", text).strip("-")[:100].strip("-")
    if len(slug) < 3:
        slug = f"recurso-{uuid.uuid4().hex[:8]}"
    return slug


def normalize_doi(value: str | None) -> str | None:
    if value is None:
        return None
    doi = value.strip()
    if not doi:
        return None
    doi = re.sub(r"^(?:https?://)?(?:dx\.)?doi\.org/", "", doi, flags=re.IGNORECASE)
    doi = re.sub(r"^doi:\s*", "", doi, flags=re.IGNORECASE)
    if not DOI_RE.match(doi):
        raise ResourceValidationError("El DOI no tiene un formato válido (ej. 10.1109/XXXX).")
    return doi


def doi_url(doi: str | None) -> str | None:
    return f"https://doi.org/{doi}" if doi else None


def validate_external_url(url: str | None, allowed_domains: list[str]) -> str | None:
    """Solo https y solo dominios autorizados (o sus subdominios). El servidor nunca descarga esta URL."""
    if url is None:
        return None
    value = url.strip()
    if not value:
        return None
    parsed = urlparse(value)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not host or parsed.username or parsed.password:
        raise ResourceValidationError("El enlace externo debe usar https y no contener credenciales.")
    if len(value) > 500:
        raise ResourceValidationError("El enlace externo es demasiado largo (máximo 500 caracteres).")
    if not any(host == d or host.endswith("." + d) for d in allowed_domains):
        raise ResourceValidationError(f"El dominio {host} no está en la lista de fuentes autorizadas.")
    return value


def normalize_list(values: list[str] | None, *, max_items: int, max_len: int, lower: bool = False) -> list[str]:
    seen: list[str] = []
    for raw in values or []:
        item = " ".join(raw.split())
        if lower:
            item = item.lower()
        if not item:
            continue
        if len(item) > max_len:
            raise ResourceValidationError(f"Cada elemento admite hasta {max_len} caracteres.")
        if item not in seen:
            seen.append(item)
    if len(seen) > max_items:
        raise ResourceValidationError(f"Máximo {max_items} elementos.")
    return seen


@dataclass(frozen=True)
class UploadSpec:
    kind: str
    folder: str
    extension: str
    mime_type: str
    max_bytes: int


def file_rule_for(category: str, kind: str) -> FileRule:
    if category not in CATEGORIES:
        raise ResourceValidationError("Categoría no válida.")
    if kind == "thumbnail":
        return THUMBNAIL_RULE
    if kind == "file":
        return CATEGORY_FILE_RULES[category]
    raise ResourceValidationError("Tipo de carga no válido.")


def validate_upload_request(category: str, kind: str, filename: str, content_type: str, size: int) -> UploadSpec:
    rule = file_rule_for(category, kind)
    name = (filename or "").strip()
    if not name or len(name) > 255 or any(ch in name for ch in ("/", "\\", "\x00")) or name.startswith("."):
        raise ResourceValidationError("Nombre de archivo no válido.")
    if "." not in name:
        raise ResourceValidationError("El archivo debe tener extensión.")
    parts = [p.lower() for p in name.split(".")[1:]]
    # Todas las extensiones intermedias cuentan: "informe.exe.pdf" y "a.pdf.html" se rechazan.
    if any(p in FORBIDDEN_EXTENSIONS for p in parts):
        raise ResourceValidationError("Tipo de archivo no permitido.")
    extension = parts[-1]
    if extension not in rule.extensions:
        allowed = ", ".join(sorted(rule.extensions))
        raise ResourceValidationError(f"Extensión no permitida para esta categoría. Permitidas: {allowed}.")
    mime = EXTENSION_MIME[extension]
    declared = (content_type or "").split(";")[0].strip().lower()
    if declared not in MIME_ALIASES.get(mime, {mime}):
        raise ResourceValidationError("El tipo de archivo declarado no coincide con la extensión.")
    if size <= 0:
        raise ResourceValidationError("El archivo está vacío.")
    if size > rule.max_bytes:
        raise ResourceValidationError(f"El archivo supera el máximo de {rule.max_bytes // MB} MB para este tipo.")
    return UploadSpec(kind, rule.folder, extension, mime, rule.max_bytes)


def build_storage_path(resource_id: str, spec: UploadSpec) -> str:
    """Ruta generada por el servidor: <carpeta>/<id del recurso>/<uuid>.<ext>. Nunca usa el nombre del usuario."""
    return f"{spec.folder}/{resource_id}/{uuid.uuid4().hex}.{spec.extension}"


def parse_storage_path(path: str, resource_id: str, category: str, kind: str) -> str:
    """Valida que la ruta pertenece a ESTE recurso y a la carpeta de su categoría. Devuelve la extensión."""
    rule = file_rule_for(category, kind)
    segments = path.split("/") if path else []
    if (
        len(segments) != 3
        or segments[0] != rule.folder
        or segments[1] != resource_id
        or not all(PATH_SEGMENT_RE.match(s) and s not in (".", "..") for s in segments)
    ):
        raise ResourceValidationError("Ruta de archivo no válida para este recurso.")
    extension = segments[2].rsplit(".", 1)[-1].lower() if "." in segments[2] else ""
    if extension not in rule.extensions:
        raise ResourceValidationError("Extensión de archivo no permitida.")
    return extension


_HTML_MARKERS = re.compile(rb"<\s*(?:!doctype|html|script|iframe|svg|object|embed|body|head|meta)", re.IGNORECASE)


def sniff_matches(extension: str, head: bytes) -> bool:
    """¿El contenido real corresponde a la extensión? `head` son los primeros bytes (≥ 8 KB si existen)."""
    if not head:
        return False
    if head[:2] == b"MZ" or head[:4] == b"\x7fELF" or head[:2] == b"#!":
        return False  # ejecutables y scripts
    if extension == "pdf":
        return head[:5] == b"%PDF-"
    if extension == "png":
        return head[:8] == b"\x89PNG\r\n\x1a\n"
    if extension in ("jpg", "jpeg"):
        return head[:3] == b"\xff\xd8\xff"
    if extension == "webp":
        return head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    if extension == "mp4":
        return head[4:8] == b"ftyp"
    if extension == "webm":
        return head[:4] == b"\x1aE\xdf\xa3"
    if extension in ("xlsx", "docx"):
        return head[:4] == b"PK\x03\x04" and any(m in head for m in (b"[Content_Types].xml", b"xl/", b"word/"))
    if extension == "csv":
        if b"\x00" in head or _HTML_MARKERS.search(head):
            return False
        for trim in range(0, 4):  # el corte puede partir un carácter UTF-8
            try:
                (head[: len(head) - trim] if trim else head).decode("utf-8")
                return True
            except UnicodeDecodeError:
                continue
        return False
    return False


def sanitize_original_filename(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = re.sub(r"[\x00-\x1f\\/]", "", value).strip()
    return cleaned[:150] or None


def sanitize_query(value: str | None) -> str:
    return " ".join((value or "").split())[:100]


def fold(text: str) -> str:
    """Minúsculas y sin acentos, para búsquedas tolerantes."""
    return "".join(c for c in unicodedata.normalize("NFKD", text.lower()) if not unicodedata.combining(c))
