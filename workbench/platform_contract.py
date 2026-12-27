"""Portable contract for the authenticated artifact exchange."""

from codecs import getincrementaldecoder
from datetime import datetime, timedelta
from html.parser import HTMLParser
import json
import re


SERVICE_NAME = "research-workbench"
API_VERSION = 1
CONTRACT = "workbench.exchange/v1"
PLATFORM_PATH = "/api/v1/platform"
OPENAPI_PATH = "/api/v1/openapi.json"
ARTIFACT_PATH = "/api/v1/exchange/artifacts"
MAX_METADATA_BYTES = 512 * 1024
MAX_MANIFEST_BYTES = 16 * 1024
RELEASE_ID = "platform-release-manifest"
RELEASE_SCHEMA = "workbench.release/v1"
SHAREABLE_KINDS = {
    "predictions-csv": "数值模型预测表",
    "paired-csv": "实测与预测配对表",
    "numeric-run": "数值作业结果清单",
    "compute-probe": "算力环境探测报告",
    "dependency-review": "依赖与许可评审表",
    "validation-report": "数据验证报告",
    "research-iteration": "研究迭代记录",
}
CAPABILITIES = ("artifact.list", "artifact.download", "artifact.upload")
ID_PATTERN = r"[0-9a-f]{64}"


class HeadManifest(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_head = False
        self.reading = False
        self.finished = False
        self.matches = []
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if self.finished:
            return
        if tag == "head":
            self.in_head = True
        if tag == "body":
            self.finished = True
        if self.in_head and tag == "script":
            attributes = dict(attrs)
            self.reading = (
                attributes.get("id") == RELEASE_ID
                and attributes.get("type") == "application/json"
                and "src" not in attributes
            )
            self.parts = []

    def handle_data(self, data):
        if self.reading:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self.reading:
            self.matches.append("".join(self.parts))
            self.reading = False
        if tag == "head":
            self.finished = True


def release_from_html(path):
    """Read only the bounded prefix containing the active release record."""
    manifest = HeadManifest()
    decode = getincrementaldecoder("utf-8")(errors="replace")
    try:
        with path.open("rb") as source:
            while not manifest.finished and source.tell() < MAX_METADATA_BYTES:
                part = source.read(min(64 * 1024, MAX_METADATA_BYTES - source.tell()))
                if not part:
                    break
                manifest.feed(decode.decode(part))
            manifest.close()
        if len(manifest.matches) != 1:
            return None
        value = manifest.matches[0]
        if len(value.encode("utf-8")) > MAX_MANIFEST_BYTES:
            return None
        item = json.loads(value, object_pairs_hook=_unique_properties)
        return validate_release(item)
    except (OSError, ValueError, RecursionError):
        return None


def _unique_properties(pairs):
    item = dict(pairs)
    if len(item) != len(pairs):
        raise ValueError("Duplicate release manifest properties.")
    return item


def validate_release(item):
    if not isinstance(item, dict):
        return None
    version = item.get("version")
    published = item.get("released_at")
    notes = item.get("notes")
    digest = item.get("source_sha256")
    if (
        item.get("schema") != RELEASE_SCHEMA
        or type(item.get("schema_version")) is not int or item["schema_version"] != 1
        or not isinstance(version, str) or not version.strip() or len(version) > 120
        or not isinstance(notes, str) or len(notes) > 2400
        or not isinstance(digest, str) or not re.fullmatch(ID_PATTERN, digest)
    ):
        return None
    if published is not None:
        if not isinstance(published, str) or len(published) > 40 or "T" not in published:
            return None
        try:
            if datetime.fromisoformat(published.replace("Z", "+00:00")).utcoffset() != timedelta(0):
                return None
        except ValueError:
            return None
    try:
        version.encode("utf-8")
        notes.encode("utf-8")
    except UnicodeEncodeError:
        return None
    return {
        "schema": RELEASE_SCHEMA, "schema_version": 1, "version": version,
        "released_at": published, "notes": notes, "source_sha256": digest,
    }


def discovery(release, max_artifact_bytes):
    return {
        "service": SERVICE_NAME, "api_version": API_VERSION,
        "platform": {
            "contract": CONTRACT, "deployment": "server", "capabilities": CAPABILITIES,
            "admission": "explicit-semantic-v1",
            "shareable_artifact_kinds": list(SHAREABLE_KINDS),
            "max_artifact_bytes": max_artifact_bytes, "openapi": OPENAPI_PATH, "artifacts": ARTIFACT_PATH,
        },
        "release": release,
    }


def _reply(description, schema=None, mime="application/json"):
    result = {"description": description}
    if schema is not None:
        result["content"] = {mime: {"schema": schema}}
    return result


def _component(name):
    return {"$ref": "#/components/schemas/" + name}


def openapi(max_bytes):
    hex_string = {"type": "string", "pattern": f"^{ID_PATTERN}$"}
    kind = {"type": "string", "enum": list(SHAREABLE_KINDS)}
    object_reply = {"type": "object"}
    error = _reply("Request rejected.", _component("Error"))
    binary = {"type": "string", "format": "binary"}
    artifact_response = {
        "type": "object",
        "required": ["artifact"],
        "properties": {"artifact": _component("Artifact")},
    }
    errors = {"401": error, "403": error, "default": error}
    identifier = [{"name": "sha", "in": "path", "required": True, "schema": hex_string}]
    pagination = [
        {
            "name": name, "in": "query",
            "schema": {"type": "integer", "minimum": minimum, "maximum": maximum, "default": default},
        }
        for name, minimum, maximum, default in (("limit", 1, 100, 100), ("offset", 0, 1_000_000, 0))
    ]
    upload_headers = [
        {"name": name, "in": "header", "required": True, "description": description, "schema": schema}
        for name, description, schema in (
            ("X-Artifact-Name", "Filename encoded as UTF-8 percent escapes.", {"type": "string"}),
            ("X-Artifact-Kind", "Expected kind. Validated against the file.", kind),
            ("X-Artifact-SHA256", "SHA-256 of the uncompressed request body.", hex_string),
        )
    ]
    return {
        "openapi": "3.1.0",
        "info": {"title": "Research Workbench Artifact Exchange", "version": "1.0.0"},
        "servers": [{"url": "/"}],
        "security": [{"gateway": []}],
        "paths": {
            PLATFORM_PATH: {"get": {
                "summary": "Read active release and exchange capabilities",
                "responses": {"200": _reply("Platform and active release.", _component("Discovery")), **errors},
            }},
            OPENAPI_PATH: {"get": {
                "summary": "Read this exchange description",
                "responses": {"200": _reply("OpenAPI description.", object_reply), **errors},
            }},
            ARTIFACT_PATH: {
                "get": {
                    "summary": "Page through explicitly admitted artifact metadata",
                    "parameters": pagination,
                    "responses": {
                        "200": _reply("Shareable artifacts.", {
                            "type": "object",
                            "required": ["artifacts"],
                            "properties": {"artifacts": {"type": "array", "items": _component("Artifact")}},
                        }),
                        **errors,
                    },
                },
                "post": {
                    "summary": "Validate and explicitly admit an immutable artifact to this workspace exchange",
                    "description": f"Maximum request size is {max_bytes} bytes.",
                    "parameters": upload_headers,
                    "requestBody": {"required": True, "content": {"application/octet-stream": {"schema": binary}}},
                    "responses": {"201": _reply("Stored or already present.", artifact_response), **errors},
                },
            },
            ARTIFACT_PATH + "/{sha}": {
                "parameters": identifier,
                "get": {
                    "summary": "Read shareable artifact metadata",
                    "responses": {"200": _reply("Artifact metadata.", artifact_response), "404": error, **errors},
                },
            },
            ARTIFACT_PATH + "/{sha}/download": {
                "parameters": identifier,
                "get": {
                    "summary": "Download a shareable artifact",
                    "responses": {"200": _reply("Artifact bytes.", binary, "application/octet-stream"),
                                  "404": error, **errors},
                },
            },
        },
        "components": {
            "securitySchemes": {"gateway": {"type": "http", "scheme": "basic"}},
            "schemas": {
                "Error": {"type": "object", "required": ["error"], "properties": {"error": {"type": "string"}, "code": {"type": "string"}}},
                "Artifact": {
                    "type": "object",
                    "required": ["id", "name", "kind", "size", "created_at"],
                    "properties": {
                        "id": hex_string, "name": {"type": "string", "maxLength": 255}, "kind": kind,
                        "size": {"type": "integer", "minimum": 1, "maximum": max_bytes},
                        "created_at": {"type": "string", "format": "date-time"},
                    },
                },
                "Discovery": {
                    "type": "object",
                    "required": ["service", "api_version", "platform", "release"],
                    "properties": {
                        "service": {"const": SERVICE_NAME}, "api_version": {"const": API_VERSION},
                        "platform": {
                            "type": "object",
                            "required": ["contract", "deployment", "capabilities", "shareable_artifact_kinds",
                                         "max_artifact_bytes", "openapi", "artifacts"],
                            "properties": {
                                "contract": {"const": CONTRACT}, "deployment": {"const": "server"},
                                "capabilities": {"type": "array", "items": {"type": "string"}},
                                "shareable_artifact_kinds": {"type": "array", "items": kind},
                                "max_artifact_bytes": {"const": max_bytes},
                                "openapi": {"const": OPENAPI_PATH}, "artifacts": {"const": ARTIFACT_PATH},
                            },
                        },
                        "release": {"oneOf": [_component("Release"), {"type": "null"}]},
                    },
                },
                "Release": {
                    "type": "object",
                    "required": ["schema", "schema_version", "version", "released_at", "notes", "source_sha256"],
                    "properties": {
                        "schema": {"const": RELEASE_SCHEMA}, "schema_version": {"const": 1},
                        "version": {"type": "string", "minLength": 1, "maxLength": 120},
                        "released_at": {"type": ["string", "null"], "format": "date-time"},
                        "notes": {"type": "string", "maxLength": 2400}, "source_sha256": hex_string,
                    },
                },
            },
        },
    }
