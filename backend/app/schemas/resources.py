"""Esquemas de la biblioteca educativa."""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field

Category = Literal["video", "document", "guide", "template", "scientific_article"]
Status = Literal["draft", "published", "archived"]
UploadKind = Literal["file", "thumbnail"]


class ResourceCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(default="", max_length=4000)
    category: Category
    tags: list[str] = Field(default_factory=list)
    authors: list[str] = Field(default_factory=list)
    publication_year: Optional[int] = Field(default=None, ge=1900, le=2100)
    venue: Optional[str] = Field(default=None, max_length=200)
    doi: Optional[str] = Field(default=None, max_length=200)
    external_url: Optional[str] = Field(default=None, max_length=500)
    slug: Optional[str] = Field(default=None, max_length=120)


class ResourceUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=3, max_length=200)
    description: Optional[str] = Field(default=None, max_length=4000)
    category: Optional[Category] = None
    tags: Optional[list[str]] = None
    authors: Optional[list[str]] = None
    publication_year: Optional[int] = Field(default=None, ge=1900, le=2100)
    venue: Optional[str] = Field(default=None, max_length=200)
    doi: Optional[str] = Field(default=None, max_length=200)
    external_url: Optional[str] = Field(default=None, max_length=500)


class ResourcePublic(BaseModel):
    """Lo único que ve el público. Sin rutas de Storage, sin estado interno, sin autores del registro."""

    slug: str
    title: str
    description: str
    category: Category
    tags: list[str]
    authors: list[str]
    publication_year: Optional[int] = None
    venue: Optional[str] = None
    doi: Optional[str] = None
    doi_url: Optional[str] = None
    external_url: Optional[str] = None
    thumbnail_url: Optional[str] = None
    has_file: bool = False
    file_kind: Optional[str] = None
    mime_type: Optional[str] = None
    file_size_bytes: Optional[int] = None
    published_at: Optional[datetime] = None


class ResourceListResponse(BaseModel):
    data: list[ResourcePublic]
    total: int
    page: int
    page_size: int
    counts: dict[str, int]
    tags: list[dict]


class ResourceFileLink(BaseModel):
    url: str
    expires_in: int
    filename: Optional[str] = None
    mime_type: Optional[str] = None


class ResourceAdmin(ResourcePublic):
    id: str
    status: Status
    has_thumbnail: bool = False
    original_filename: Optional[str] = None
    readiness: list[str] = Field(default_factory=list)
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class ResourceAdminList(BaseModel):
    data: list[ResourceAdmin]
    total: int
    page: int
    page_size: int
    counts: dict[str, int]


class UploadUrlRequest(BaseModel):
    kind: UploadKind
    filename: str = Field(min_length=1, max_length=255)
    content_type: str = Field(min_length=1, max_length=120)
    size: int = Field(gt=0)


class UploadUrlResponse(BaseModel):
    upload_url: str
    path: str
    token: str
    expires_in: int
    max_bytes: int
    content_type: str


class UploadCompleteRequest(BaseModel):
    kind: UploadKind
    path: str = Field(min_length=3, max_length=300)
    original_filename: Optional[str] = Field(default=None, max_length=255)


class AdminMe(BaseModel):
    is_content_admin: bool
