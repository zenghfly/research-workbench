"""Production WSGI entry for Research Workbench, behind its HTTPS gateway."""

from dataclasses import dataclass
from hashlib import sha256
import hmac
from http import HTTPStatus
import json
import logging
import os
from pathlib import Path
import re
import signal
from threading import BoundedSemaphore
from urllib.parse import quote, urlsplit
from wsgiref.util import FileWrapper

from platform_contract import ARTIFACT_PATH, OPENAPI_PATH, PLATFORM_PATH, SHAREABLE_KINDS, discovery, openapi, release_from_html
from web_assets import ASSET_PATH, MEDIA_TYPES, web_shell
from serve import (
    API, ARTIFACT_DOWNLOAD, ID, JOB, JOB_FIELDS, MAX_JSON, SERVICE, TOKEN_PATTERN,
    RequestError, artifact_name, artifact_view, page_params, reject_constant, unique_properties,
)
from workbench_store import MAX_ARTIFACT_BYTES, Store, StoreError


ACTOR = re.compile(r"[A-Za-z0-9][A-Za-z0-9._@+-]{0,127}")
HOSTNAME = re.compile(r"(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?", re.ASCII)
PAGING = (API + "/artifacts", API + "/jobs", ARTIFACT_PATH)
EXCHANGE_ARTIFACT = re.compile(rf"{ARTIFACT_PATH}/({ID})(/download)?")
HEADERS = (
    ("Cache-Control", "no-store"),
    ("Referrer-Policy", "no-referrer"),
    ("X-Content-Type-Options", "nosniff"),
    ("X-Frame-Options", "DENY"),
)


def public_authorities(origin):
    try:
        value = urlsplit(origin)
        port = value.port or 443
    except ValueError as error:
        raise ValueError("Set WORKBENCH_PUBLIC_ORIGIN to a valid HTTPS origin.") from error
    host = value.hostname
    if (not host or not HOSTNAME.fullmatch(host) or ".." in host or value.scheme != "https"
            or value.path or value.query or value.fragment or not origin.isascii()):
        raise ValueError("Set WORKBENCH_PUBLIC_ORIGIN to https://hostname without a path.")
    authority = f"{host}:{port}"
    allowed = {authority}
    if port == 443:
        allowed.add(host)
    if origin.lower() not in {f"https://{candidate}" for candidate in allowed}:
        raise ValueError("WORKBENCH_PUBLIC_ORIGIN must contain only the HTTPS host and optional port.")
    return frozenset(allowed)


@dataclass(frozen=True)
class Config:
    authorities: frozenset
    token: str
    html: Path
    data_dir: Path
    bind: str
    port: int

    @classmethod
    def from_environment(cls):
        authorities = public_authorities(os.environ.get("WORKBENCH_PUBLIC_ORIGIN", ""))
        token = os.environ.get("WORKBENCH_GATEWAY_TOKEN", "")
        if not TOKEN_PATTERN.fullmatch(token):
            raise ValueError("Set WORKBENCH_GATEWAY_TOKEN to a 32–128 character gateway secret.")
        html = Path(os.environ.get("WORKBENCH_HTML", "/srv/workbench/index.html"))
        if not html.is_absolute() or html.suffix.lower() not in (".html", ".htm") or not html.is_file():
            raise ValueError("Set WORKBENCH_HTML to the absolute path of the Workbench HTML file.")
        data_dir = Path(os.environ.get("WORKBENCH_DATA_DIR", "/var/lib/workbench"))
        if not data_dir.is_absolute():
            raise ValueError("WORKBENCH_DATA_DIR must be an absolute directory.")
        bind = os.environ.get("WORKBENCH_BIND", "0.0.0.0")
        raw_port = os.environ.get("WORKBENCH_PORT", "8080")
        if not re.fullmatch(r"[0-9]{1,5}", raw_port) or not 1 <= int(raw_port) <= 65535:
            raise ValueError("WORKBENCH_PORT must be a number from 1 to 65535.")
        return cls(authorities, token, html, data_dir, bind, int(raw_port))


def require_method(method, *allowed):
    if method not in allowed:
        raise RequestError(405, "Method not allowed.", {"Allow": ", ".join(allowed)})


def read_body(env, limit, expected_type):
    raw_length = env.get("CONTENT_LENGTH")
    if not raw_length:
        raise RequestError(411, "A Content-Length header is required.")
    if not re.fullmatch(r"[0-9]{1,12}", raw_length):
        raise RequestError(400, "Content-Length must be a nonnegative integer.")
    length = int(raw_length)
    if length > limit:
        raise RequestError(413, "The request exceeds the upload size limit.")
    if length == 0:
        raise RequestError(400, "The request body is empty.")
    content_type = env.get("CONTENT_TYPE", "")
    if content_type.split(";", 1)[0].strip().lower() != expected_type:
        raise RequestError(415, f"Send Content-Type {expected_type}.")
    if env.get("HTTP_CONTENT_ENCODING", "identity").lower() != "identity":
        raise RequestError(415, "Send the request body without HTTP content encoding.")
    body = env["wsgi.input"].read(length)
    if len(body) != length:
        raise RequestError(400, "The request body ended early.")
    return body


def read_job(env):
    body = read_body(env, MAX_JSON, "application/json")
    try:
        payload = json.loads(body.decode("utf-8"), object_pairs_hook=unique_properties,
                             parse_constant=reject_constant)
    except (ValueError, RecursionError) as error:
        raise RequestError(400, "The request body must be well-formed UTF-8 JSON.") from error
    if (not isinstance(payload, dict) or set(payload) != set(JOB_FIELDS)
            or any(not isinstance(payload[field], str) for field in JOB_FIELDS)):
        raise RequestError(400, "Provide the model_id, input_id, unit and input_kind strings.")
    if any(not re.fullmatch(ID, payload[field]) for field in ("model_id", "input_id")):
        raise RequestError(400, "Provide valid model and input artifact identifiers.")
    return payload


def response(start, status, content_type, length, extra=()):
    headers = [("Content-Type", content_type)]
    if length is not None:
        headers.append(("Content-Length", str(length)))
    overrides = dict(extra)
    headers.extend((key, value) for key, value in HEADERS if key not in overrides)
    headers.extend(extra)
    start(f"{status} {HTTPStatus(status).phrase}", headers)


def send_json(env, start, status, value, extra=()):
    content = json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")
    response(start, status, "application/json; charset=utf-8", len(content), extra)
    return [] if env["REQUEST_METHOD"] == "HEAD" else [content]


def byte_range(value, size):
    """Resolve a single byte range. Unsupported or malformed ranges fall back to a full GET."""
    match = re.fullmatch(r"bytes=([0-9]{0,20})-([0-9]{0,20})", value.strip(), re.I)
    if not match or not any(match.groups()):
        return None
    first, last = match.groups()
    if first:
        begin = int(first)
        if last and int(last) < begin:
            return None
        end = min(int(last), size - 1) if last else size - 1
    else:
        begin, end = max(0, size - int(last)), size - 1
    if begin >= size:
        raise RequestError(416, "Range outside the requested file.", {"Content-Range": f"bytes */{size}"})
    return begin, end


class FileSlice:
    """A bounded WSGI iterable, closed even if the reader cancels before the first chunk."""
    def __init__(self, stream, length):
        self.stream = stream
        self.remaining = length

    def __iter__(self):
        while self.remaining:
            block = self.stream.read(min(self.remaining, 128 * 1024))
            if not block:
                raise OSError("Media file changed while streaming.")
            self.remaining -= len(block)
            yield block

    def close(self):
        self.stream.close()


def send_file(env, start, path, content_type, extra=(), *, etag=None):
    try:
        source = path.open("rb")
    except FileNotFoundError as error:
        raise RequestError(404, "The requested file is unavailable.") from error
    except OSError as error:
        raise RequestError(500, "The server could not open the requested file.") from error
    try:
        size = os.fstat(source.fileno()).st_size
        if etag is not None:
            extra = [*extra, ("ETag", etag), ("Accept-Ranges", "bytes")]
            validators = env.get("HTTP_IF_NONE_MATCH", "").split(",")
            if any(tag.strip() in ("*", etag, "W/" + etag) for tag in validators):
                response(start, 304, content_type, None, extra)
                source.close()
                return []
            if env["REQUEST_METHOD"] == "GET" and env.get("HTTP_IF_RANGE", etag) == etag:
                requested = byte_range(env.get("HTTP_RANGE", ""), size)
                if requested:
                    begin, end = requested
                    source.seek(begin)
                    length = end - begin + 1
                    extra.append(("Content-Range", f"bytes {begin}-{end}/{size}"))
                    response(start, 206, content_type, length, extra)
                    return FileSlice(source, length)
        response(start, 200, content_type, size, extra)
        if env["REQUEST_METHOD"] == "HEAD":
            source.close()
            return []
        wrap = env.get("wsgi.file_wrapper", FileWrapper)
        return wrap(source, 128 * 1024)
    except BaseException:
        source.close()
        raise


class WorkbenchApp:
    def __init__(self, config, store):
        self.config = config
        self.store = store
        self.uploads = BoundedSemaphore(4)
        self.origins = {f"https://{authority}" for authority in config.authorities}
        self.exchange_spec = openapi(MAX_ARTIFACT_BYTES)

    def actor(self, env):
        host = env.get("HTTP_HOST", "").lower()
        origin = env.get("HTTP_ORIGIN")
        if host not in self.config.authorities or env.get("HTTP_X_FORWARDED_PROTO") != "https":
            raise RequestError(403, "Use the configured HTTPS gateway.")
        if origin is not None and origin.lower() not in self.origins:
            raise RequestError(403, "Requests must come from the Workbench HTTPS origin.")
        token = env.get("HTTP_X_WORKBENCH_GATEWAY_TOKEN", "")
        if not TOKEN_PATTERN.fullmatch(token) or not hmac.compare_digest(token, self.config.token):
            raise RequestError(403, "A verified Workbench gateway is required.")
        actor = env.get("HTTP_X_WORKBENCH_ACTOR", "")
        if not ACTOR.fullmatch(actor):
            raise RequestError(403, "The gateway did not supply a valid account identifier.")
        return actor

    def serve_api(self, env, start, path, query, method, actor):
        store = self.store
        if query and not (method == "GET" and path in PAGING):
            raise RequestError(400, "Unexpected query parameters.")
        if method == "POST" and env.get("HTTP_SEC_FETCH_SITE") == "cross-site":
            raise RequestError(403, "Submit changes from the Workbench HTTPS origin.")
        if path == PLATFORM_PATH:
            require_method(method, "GET")
            release = release_from_html(self.config.html)
            return send_json(env, start, 200, discovery(release, MAX_ARTIFACT_BYTES))
        if path == OPENAPI_PATH:
            require_method(method, "GET")
            return send_json(env, start, 200, self.exchange_spec)
        if path == ARTIFACT_PATH:
            require_method(method, "GET", "POST")
            if method == "GET":
                rows = store.list_artifacts(**page_params(query), kinds=SHAREABLE_KINDS, exchange=True)
                return send_json(env, start, 200, {"artifacts": [artifact_view(row) for row in rows]})
            return self.upload_artifact(env, start, exchange=True)
        exchange_artifact = EXCHANGE_ARTIFACT.fullmatch(path)
        if exchange_artifact:
            require_method(method, "GET")
            row = store.get_artifact(exchange_artifact[1], exchange=True)
            if row["kind"] not in SHAREABLE_KINDS:
                raise RequestError(404, "Shareable artifact not found.")
            if exchange_artifact[2]:
                return self.download_artifact(env, start, row)
            return send_json(env, start, 200, {"artifact": artifact_view(row)})
        if path == API + "/status":
            require_method(method, "GET")
            value = {**store.status(), **SERVICE, "max_artifact_bytes": MAX_ARTIFACT_BYTES,
                     "deployment": "server", "actor": actor}
            return send_json(env, start, 200, value)
        if path == API + "/artifacts":
            require_method(method, "GET", "POST")
            if method == "GET":
                rows = store.list_artifacts(**page_params(query))
                return send_json(env, start, 200, {"artifacts": [artifact_view(row) for row in rows]})
            return self.upload_artifact(env, start)
        artifact = ARTIFACT_DOWNLOAD.fullmatch(path)
        if artifact:
            require_method(method, "GET")
            row = store.get_artifact(artifact[1])
            return self.download_artifact(env, start, row)
        if path == API + "/jobs":
            require_method(method, "GET", "POST")
            if method == "GET":
                rows = store.list_jobs(**page_params(query))
                return send_json(env, start, 200, {"jobs": rows})
            row = store.create_job(**read_job(env))
            return self.accept_job(env, start, row)
        job = JOB.fullmatch(path)
        if job:
            action = job[2]
            require_method(method, "POST" if action else "GET")
            if action == "retry":
                return self.accept_job(env, start, store.retry_job(job[1]))
            row = store.cancel_job(job[1]) if action == "cancel" else store.get_job(job[1])
            return send_json(env, start, 200, {"job": row})
        raise RequestError(404, "Endpoint not found.")

    def upload_artifact(self, env, start, exchange=False):
        name = artifact_name(env.get("HTTP_X_ARTIFACT_NAME"))
        kind = env.get("HTTP_X_ARTIFACT_KIND")
        if kind is not None and (len(kind) > 40 or not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]*", kind)):
            raise RequestError(400, "Invalid X-Artifact-Kind.")
        digest = env.get("HTTP_X_ARTIFACT_SHA256", "")
        if exchange:
            if kind not in SHAREABLE_KINDS:
                raise RequestError(422, "Provide an exchange-supported X-Artifact-Kind.")
            if not re.fullmatch(ID, digest):
                raise RequestError(400, "Provide a lowercase SHA-256 in X-Artifact-SHA256.")
        if not self.uploads.acquire(blocking=False):
            raise RequestError(503, "The upload queue is busy.", {"Retry-After": "2"})
        try:
            attachment = read_body(env, MAX_ARTIFACT_BYTES, "application/octet-stream")
            if exchange and not hmac.compare_digest(sha256(attachment).hexdigest(), digest):
                raise RequestError(422, "The request body does not match X-Artifact-SHA256.")
            row = self.store.put_artifact(name, attachment, kind, exchange=exchange)
        finally:
            self.uploads.release()
        if exchange and row["kind"] != kind:
            raise RequestError(409, "Stored artifact kind differs from the exchange request.")
        return send_json(env, start, 201, {"artifact": artifact_view(row)})

    @staticmethod
    def download_artifact(env, start, row):
        download_name = quote(row["name"], safe="")
        disposition = f"attachment; filename=\"artifact\"; filename*=UTF-8''{download_name}"
        return send_file(env, start, Path(row["path"]), "application/octet-stream",
                         [("Content-Disposition", disposition)])

    def accept_job(self, env, start, job):
        return send_json(env, start, 202, {"job": job},
                         [("Location", f"{API}/jobs/{job['id']}")])

    def __call__(self, env, start):
        method = env["REQUEST_METHOD"]
        path, query = env.get("PATH_INFO", ""), env.get("QUERY_STRING", "")
        try:
            if len(path) + len(query) > 4096 or not path.startswith("/") or path.startswith("//"):
                raise RequestError(400, "Send a valid Workbench request path.")
            if path == "/healthz" and not query:
                require_method(method, "GET", "HEAD")
                return send_json(env, start, 200, SERVICE)
            actor = self.actor(env)
            if path == API or path.startswith(API + "/"):
                return self.serve_api(env, start, path, query, method, actor)
            if path == "/" and not query:
                require_method(method, "GET", "HEAD")
                html = self.config.html
                release = release_from_html(html)
                if release:
                    shell = web_shell(html, release)
                    if shell.is_file():
                        html = shell
                return send_file(env, start, html, "text/html; charset=utf-8")
            asset = ASSET_PATH.fullmatch(path)
            if asset and not query:
                require_method(method, "GET", "HEAD")
                base = self.config.html.parent / "assets" / "cas"
                item = base / (asset[1] + "." + asset[2])
                if item.resolve() != item or not item.is_file():
                    raise RequestError(404, "The requested resource is unavailable.")
                return send_file(env, start, item, MEDIA_TYPES[asset[2]], [
                    ("Cache-Control", "private, max-age=31536000, immutable"),
                    ("Content-Security-Policy", "sandbox"),
                ], etag=f'"{asset[1]}"')
            raise RequestError(404, "Endpoint not found.")
        except RequestError as error:
            return send_json(env, start, error.status, {"error": str(error)}, list(error.headers.items()))
        except StoreError as error:
            return send_json(env, start, error.status, {"error": str(error), **({"code": error.code} if hasattr(error, "code") else {})})
        except Exception:
            logging.error("A Workbench server request failed unexpectedly.")
            return send_json(env, start, 500, {"error": "The server could not complete the request."})


def stop_on_term(_signum, _frame):
    raise KeyboardInterrupt


def main():
    store = None
    try:
        from waitress import serve

        config = Config.from_environment()
        store = Store(config.data_dir)
        signal.signal(signal.SIGTERM, stop_on_term)
        # Waitress must preserve the literal proto header so the application can
        # validate it after gateway authentication. No trusted_proxy is set,
        # and the application ignores other forwarded headers.
        serve(WorkbenchApp(config, store), host=config.bind, port=config.port,
              threads=8, connection_limit=32, channel_timeout=30, cleanup_interval=5,
              max_request_header_size=16 * 1024, max_request_body_size=MAX_ARTIFACT_BYTES,
              clear_untrusted_proxy_headers=False, expose_tracebacks=False, ident="ResearchWorkbench")
    except KeyboardInterrupt:
        return 0
    except (OSError, ValueError, ImportError):
        logging.error("Workbench did not start. Check its environment, mounted HTML and data directory, "
                      "the Waitress installation, and whether another instance uses the same data.")
        return 1
    finally:
        if store is not None:
            store.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
