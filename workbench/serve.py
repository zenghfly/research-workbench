"""Serve one Research Workbench HTML file and its local authenticated API."""

import argparse
import hmac
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import stat
import threading
from unicodedata import category
from urllib.parse import parse_qs, quote, unquote_to_bytes, urlsplit

from workbench_store import MAX_ARTIFACT_BYTES, Store, StoreError


SERVICE = {"service": "research-workbench", "api_version": 1}
API = "/api/v1"
LOOPBACK = "127.0.0.1"
DEFAULT_PORT = 8765
HERE = Path(__file__).resolve().parent
TOKEN_NAME = "access.token"
MAX_JSON = 16 * 1024
REQUEST_TIMEOUT = 30
CONNECTION_LIMIT = 16
UPLOAD_LIMIT = 4
ID = r"[0-9a-f]{64}"
TOKEN_PATTERN = re.compile(r"[A-Za-z0-9._~-]{32,128}", re.ASCII)
ARTIFACT_DOWNLOAD = re.compile(rf"{API}/artifacts/({ID})/download")
JOB = re.compile(rf"{API}/jobs/({ID})(?:/(cancel|retry))?")
JOB_FIELDS = ("model_id", "input_id", "unit", "input_kind")


class RequestError(Exception):
    def __init__(self, status, message, headers=None):
        super().__init__(message)
        self.status = status
        self.headers = headers or {}


def secure_token(path, create):
    if create:
        try:
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:
            pass
        else:
            value = secrets.token_urlsafe(32)
            with os.fdopen(fd, "w", encoding="ascii") as handle:
                handle.write(value + "\n")
            return value
    if path.is_symlink() or not path.is_file():
        raise ValueError("The token file must be a regular file.")
    with path.open("rb") as handle:
        if os.name != "nt" and stat.S_IMODE(os.fstat(handle.fileno()).st_mode) & 0o077:
            raise ValueError("Restrict the token file to the owner (chmod 600).")
        value = handle.read(131).decode("ascii").strip()
    if not TOKEN_PATTERN.fullmatch(value):
        raise ValueError("The token file must contain one 32–128 character token.")
    return value


def artifact_view(row):
    return {field: row[field] for field in ("id", "name", "kind", "size", "created_at")}


def artifact_name(value):
    if value is None or len(value) > 3072 or not value.isascii() or re.search(r"%(?![0-9A-Fa-f]{2})", value):
        raise RequestError(400, "Provide X-Artifact-Name encoded as UTF-8 percent escapes.")
    try:
        name = unquote_to_bytes(value).decode("utf-8")
    except UnicodeDecodeError as exc:
        raise RequestError(400, "The artifact name is not valid UTF-8.") from exc
    if (not name.strip() or name in (".", "..") or len(name) > 255
            or "/" in name or "\\" in name or any(category(ch).startswith("C") for ch in name)):
        raise RequestError(400, "Provide a filename without a directory or control characters.")
    return name


def page_params(query):
    try:
        params = parse_qs(query, keep_blank_values=True, strict_parsing=True, max_num_fields=2)
    except ValueError as exc:
        raise RequestError(400, "Invalid pagination parameters.") from exc
    result = {"limit": 100, "offset": 0}
    for key, values in params.items():
        if key not in result or len(values) != 1 or not re.fullmatch(r"[0-9]{1,7}", values[0]):
            raise RequestError(400, "Provide one integer limit or offset.")
        result[key] = int(values[0])
    if not 1 <= result["limit"] <= 100 or result["offset"] > 1_000_000:
        raise RequestError(400, "Use limit 1–100 and offset 0–1000000.")
    return result


def unique_properties(pairs):
    result = {}
    for name, value in pairs:
        if name in result:
            raise ValueError("Duplicate JSON property.")
        result[name] = value
    return result


def reject_constant(value):
    raise ValueError(f"Invalid JSON number {value}.")


class WorkbenchServer(ThreadingHTTPServer):
    daemon_threads = False
    request_queue_size = CONNECTION_LIMIT
    allow_reuse_address = os.name != "nt"

    def __init__(self, port, html, store, token):
        self.html = html
        self.store = store
        self.token = token
        self.slots = threading.BoundedSemaphore(CONNECTION_LIMIT)
        self.uploads = threading.BoundedSemaphore(UPLOAD_LIMIT)
        super().__init__((LOOPBACK, port), WorkbenchHandler)
        self.authority = f"{LOOPBACK}:{self.server_port}"
        self.origin = f"http://{self.authority}"

    def server_bind(self):
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def get_request(self):
        connection, address = super().get_request()
        connection.settimeout(10)
        return connection, address

    def process_request(self, request, client_address):
        if self.slots.acquire(blocking=False):
            try:
                super().process_request(request, client_address)
            except BaseException:
                self.slots.release()
                raise
        else:
            # Limit concurrent connections before allocating a handler thread.
            self.shutdown_request(request)

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


class WorkbenchHandler(BaseHTTPRequestHandler):
    server_version = "ResearchWorkbench"
    sys_version = ""

    def handle(self):
        timer = threading.Timer(REQUEST_TIMEOUT, self.disconnect)
        timer.daemon = True
        timer.start()
        try:
            super().handle()
        except OSError:
            self.close_connection = True
        finally:
            timer.cancel()

    def disconnect(self):
        try:
            self.connection.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass

    def log_request(self, code="-", size="-"):
        # Requests can contain names and arguments. Avoid writing them to logs.
        pass

    def log_error(self, _format, *_args):
        pass

    def send_error(self, code, message=None, explain=None):
        # Built-in parser errors can contain raw request bytes.
        self.send_json(code, {"error": HTTPStatus(code).phrase})

    def response_headers(self, status, content_type, length, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Connection", "close")
        for name, value in (extra or {}).items():
            self.send_header(name, value)
        self.end_headers()

    def send_json(self, status, data, extra=None):
        content = json.dumps(data, ensure_ascii=False, allow_nan=False).encode("utf-8")
        self.response_headers(status, "application/json; charset=utf-8", len(content), extra)
        if self.command != "HEAD":
            self.wfile.write(content)

    def send_file(self, path, content_type, extra=None):
        try:
            handle = path.open("rb")
        except FileNotFoundError as exc:
            raise RequestError(404, "The requested file is unavailable.") from exc
        except OSError as exc:
            raise RequestError(500, "The local backend cannot open the requested file.") from exc
        with handle:
            self.response_headers(200, content_type, os.fstat(handle.fileno()).st_size, extra)
            if self.command != "HEAD":
                shutil.copyfileobj(handle, self.wfile, 128 * 1024)

    def header(self, name):
        values = self.headers.get_all(name, [])
        if len(values) > 1:
            raise RequestError(400, f"Send at most one {name} header.")
        return values[0] if values else None

    def check_request(self):
        if self.headers.defects:
            raise RequestError(400, "The request headers are malformed.")
        if self.header("Host") != self.server.authority:
            raise RequestError(403, "Use the server's 127.0.0.1 address and port.")
        origin = self.header("Origin")
        if origin is not None and origin != self.server.origin:
            raise RequestError(403, "Requests must come from the local Workbench origin.")
        if self.header("Transfer-Encoding") is not None:
            raise RequestError(400, "Send one Content-Length header instead of Transfer-Encoding.")
        if self.header("Expect") is not None:
            raise RequestError(417, "Expect is not supported.")
        if not self.path.startswith("/") or self.path.startswith("//"):
            raise RequestError(400, "Send a local request path.")
        target = urlsplit(self.path)
        if target.scheme or target.netloc or target.fragment:
            raise RequestError(400, "Send a local request path without fragments.")
        return target

    def authorize(self):
        header = self.header("Authorization")
        if header is not None:
            scheme, space, value = header.partition(" ")
            if (space and scheme.lower() == "bearer" and TOKEN_PATTERN.fullmatch(value)
                    and hmac.compare_digest(value, self.server.token)):
                return
        raise RequestError(401, "A valid Workbench bearer token is required.", {
            "WWW-Authenticate": 'Bearer realm="research-workbench"'
        })

    def read_body(self, limit, expected_type):
        raw_length = self.header("Content-Length")
        if raw_length is None:
            raise RequestError(411, "A Content-Length header is required.")
        if not re.fullmatch(r"[0-9]{1,12}", raw_length):
            raise RequestError(400, "Content-Length must be a nonnegative integer.")
        length = int(raw_length)
        if length > limit:
            raise RequestError(413, "The request exceeds the upload size limit.")
        if length == 0:
            raise RequestError(400, "The request body is empty.")
        content_type = self.header("Content-Type")
        if not content_type or content_type.split(";", 1)[0].strip().lower() != expected_type:
            raise RequestError(415, f"Send Content-Type {expected_type}.")
        try:
            body = self.rfile.read(length)
        except TimeoutError as exc:
            raise RequestError(408, "The request did not finish in time.") from exc
        if len(body) != length:
            raise RequestError(400, "The request body ended early.")
        return body

    def read_job(self):
        body = self.read_body(MAX_JSON, "application/json")
        try:
            payload = json.loads(body.decode("utf-8"), object_pairs_hook=unique_properties,
                                 parse_constant=reject_constant)
        except (ValueError, RecursionError) as exc:
            raise RequestError(400, "The request body must be well-formed UTF-8 JSON.") from exc
        if (not isinstance(payload, dict) or set(payload) != set(JOB_FIELDS)
                or any(not isinstance(payload[field], str) for field in JOB_FIELDS)):
            raise RequestError(400, "Provide the model_id, input_id, unit and input_kind strings.")
        if any(not re.fullmatch(ID, payload[field]) for field in ("model_id", "input_id")):
            raise RequestError(400, "Provide valid model and input artifact identifiers.")
        return payload

    def require_method(self, *methods):
        if self.command not in methods:
            raise RequestError(405, "Method not allowed.", {"Allow": ", ".join(methods)})

    def serve_api(self, path, query):
        store = self.server.store
        self.authorize()
        if query and not (self.command == "GET" and path in (API + "/artifacts", API + "/jobs")):
            raise RequestError(400, "Unexpected query parameters.")
        if path == API + "/status":
            self.require_method("GET")
            self.send_json(200, {**store.status(), **SERVICE, "max_artifact_bytes": MAX_ARTIFACT_BYTES})
            return
        if path == API + "/artifacts":
            self.require_method("GET", "POST")
            if self.command == "GET":
                rows = store.list_artifacts(**page_params(query))
                self.send_json(200, {"artifacts": [artifact_view(row) for row in rows]})
            else:
                name = artifact_name(self.header("X-Artifact-Name"))
                kind = self.header("X-Artifact-Kind")
                if kind is not None and (len(kind) > 40 or not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]*", kind)):
                    raise RequestError(400, "Invalid X-Artifact-Kind.")
                if not self.server.uploads.acquire(blocking=False):
                    raise RequestError(503, "The local upload queue is busy.", {"Retry-After": "2"})
                try:
                    attachment = self.read_body(MAX_ARTIFACT_BYTES, "application/octet-stream")
                    row = store.put_artifact(name, attachment, kind)
                finally:
                    self.server.uploads.release()
                self.send_json(201, {"artifact": artifact_view(row)})
            return
        artifact = ARTIFACT_DOWNLOAD.fullmatch(path)
        if artifact:
            self.require_method("GET")
            row = store.get_artifact(artifact[1])
            download_name = quote(row["name"], safe="")
            disposition = f"attachment; filename=\"artifact\"; filename*=UTF-8''{download_name}"
            self.send_file(Path(row["path"]), "application/octet-stream", {
                "Content-Disposition": disposition
            })
            return
        if path == API + "/jobs":
            self.require_method("GET", "POST")
            if self.command == "GET":
                self.send_json(200, {"jobs": store.list_jobs(**page_params(query))})
            else:
                job = store.create_job(**self.read_job())
                self.send_json(202, {"job": job}, {"Location": f"{API}/jobs/{job['id']}"})
            return
        job = JOB.fullmatch(path)
        if job:
            action = job[2]
            self.require_method("POST" if action else "GET")
            if action == "retry":
                result = store.retry_job(job[1])
                self.send_json(202, {"job": result}, {"Location": f"{API}/jobs/{result['id']}"})
            else:
                result = store.cancel_job(job[1]) if action == "cancel" else store.get_job(job[1])
                self.send_json(200, {"job": result})
            return
        raise RequestError(404, "Endpoint not found.")

    def dispatch(self):
        try:
            target = self.check_request()
            if target.path == API or target.path.startswith(API + "/"):
                self.serve_api(target.path, target.query)
            elif target.path in ("/", "/healthz") and not target.query:
                self.require_method("GET", "HEAD")
                if target.path == "/healthz":
                    self.send_json(200, SERVICE)
                else:
                    self.send_file(self.server.html, "text/html; charset=utf-8")
            else:
                raise RequestError(404, "Endpoint not found.")
        except RequestError as error:
            self.send_json(error.status, {"error": str(error)}, error.headers)
        except StoreError as error:
            self.send_json(error.status, {"error": str(error)})
        except OSError:
            self.close_connection = True
        except Exception:
            logging.error("A local request failed unexpectedly.")
            self.send_json(500, {"error": "The local backend could not complete the request."})

    do_GET = dispatch
    do_POST = dispatch
    do_HEAD = dispatch
    do_OPTIONS = dispatch
    do_PUT = dispatch
    do_PATCH = dispatch
    do_DELETE = dispatch
    do_TRACE = dispatch
    do_CONNECT = dispatch


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--html", type=Path, help="Absolute path to the full Workbench HTML")
    parser.add_argument("--data-dir", type=Path, default=HERE / "data", help="Local backend data directory")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="Loopback HTTP port (default 8765)")
    parser.add_argument("--token-file", type=Path, help="Use an existing bearer token file")
    parser.add_argument("--backup", type=Path, metavar="DESTINATION", help="Back up a stopped service")
    args = parser.parse_args(argv)

    if args.backup is None and (
        not args.html or not args.html.is_absolute() or args.html.suffix.lower() not in (".html", ".htm")
        or not args.html.is_file()
    ):
        parser.error("Specify --html as the absolute path of an existing HTML file.")
    if not 0 <= args.port <= 65535:
        parser.error("--port must be 0–65535.")
    data_dir = args.data_dir.resolve()
    default_token_file = data_dir / TOKEN_NAME
    token_file = args.token_file or default_token_file
    if any(path.resolve().as_posix().startswith("//") for path in (data_dir, token_file)):
        parser.error("Use a local data directory and token file.")
    store = None
    try:
        if args.backup is not None:
            if not data_dir.is_dir():
                parser.error("The data directory does not exist yet.")
            store = Store(data_dir, start_worker=False)
            path = store.backup(args.backup.resolve())
            print(f"Backup written to {path}", flush=True)
            return 0
        data_dir.mkdir(parents=True, exist_ok=True)
        token = secure_token(token_file, create=args.token_file is None)
        store = Store(data_dir)
        with WorkbenchServer(args.port, args.html, store, token) as server:
            print(f"Research Workbench: {server.origin}/", flush=True)
            print(f"Read the API token from: {token_file.absolute()}", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        return 0
    except (OSError, ValueError) as error:
        parser.exit(1, f"Could not start or back up the Workbench: {error}\n")
    finally:
        if store is not None:
            store.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
