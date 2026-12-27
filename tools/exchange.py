"""Explicit, authenticated exchange of immutable Workbench report artifacts."""

import argparse
import base64
from email.utils import parsedate_to_datetime
import hashlib
from http.client import HTTPException, IncompleteRead
import json
import os
from pathlib import Path
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "workbench"))
from platform_contract import (  # noqa: E402
    API_VERSION, ARTIFACT_PATH, CONTRACT, ID_PATTERN, MAX_METADATA_BYTES,
    OPENAPI_PATH, PLATFORM_PATH, SERVICE_NAME, SHAREABLE_KINDS, validate_release,
)


LOCAL_LIMIT = 32 * 1024 * 1024
HOSTNAME = re.compile(r"(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?", re.ASCII)
ARTIFACT_FIELDS = ("id", "name", "kind", "size", "created_at")
RETRY_DELAYS = (0.5, 1.5)
TRANSIENT_HTTP = {408, 429, 502, 503, 504}
MAX_RETRY_WAIT = 10


class ExchangeError(ValueError):
    pass


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def checked_origin(raw, allow_loopback_http=False):
    try:
        origin = urlsplit(raw)
        host, port = origin.hostname, origin.port
    except ValueError as error:
        raise ExchangeError("Use a valid HTTPS origin without a path.") from error
    if origin.scheme == "https":
        if not host or not HOSTNAME.fullmatch(host) or ".." in host:
            raise ExchangeError("Use an HTTPS hostname without credentials.")
        authority = host
    elif allow_loopback_http and origin.scheme == "http" and host in ("127.0.0.1", "::1"):
        authority = "127.0.0.1" if host == "127.0.0.1" else "[::1]"
    else:
        raise ExchangeError("Use an HTTPS origin. HTTP is supported only for explicit loopback tests.")
    if port is not None:
        if port < 1:
            raise ExchangeError("Use a valid TCP port.")
        authority += f":{port}"
    expected = f"{origin.scheme}://{authority}"
    if not raw.isascii() or raw.lower() not in (expected, expected + "/"):
        raise ExchangeError("Provide only the origin, without credentials, a path or query parameters.")
    return expected


def credentials(role):
    prefix = f"WORKBENCH_{role}_"
    user, password, token = (os.getenv(prefix + suffix) for suffix in ("USER", "PASSWORD", "TOKEN"))
    if token is not None:
        if user is not None or password is not None or not re.fullmatch(r"[A-Za-z0-9._~+/=-]{1,2048}", token):
            raise ExchangeError(f"Set only {prefix}TOKEN for a compatible Bearer peer.")
        return "Bearer " + token
    if not user or not password or ":" in user or any(ord(ch) < 32 for ch in user + password):
        raise ExchangeError(f"Set {prefix}USER and {prefix}PASSWORD in the environment.")
    encoded = base64.b64encode(f"{user}:{password}".encode("utf-8")).decode("ascii")
    if len(encoded) > 4096:
        raise ExchangeError("Credentials exceed the header limit.")
    return "Basic " + encoded


def checked_id(value):
    if not isinstance(value, str) or not re.fullmatch(ID_PATTERN, value):
        raise ExchangeError("Use the artifact’s 64-character lowercase SHA-256 identifier.")
    return value


def retry_delay(header, fallback):
    """Wait at least as long as requested, or defer long waits to the caller."""
    if not header:
        return fallback
    value = header.strip()
    if re.fullmatch("[0-9]+", value):
        return max(fallback, int(value)) if len(value) <= 8 else None
    try:
        when = parsedate_to_datetime(value)
        if when.tzinfo is not None:
            return max(fallback, when.timestamp() - time.time())
    except (ValueError, TypeError, OverflowError, OSError):
        pass
    return None


class Peer:
    def __init__(self, origin, role, allow_http=False):
        self.origin = checked_origin(origin, allow_http)
        self.authorization = credentials(role)
        self.http = build_opener(ProxyHandler({}), NoRedirects())
        self.capabilities = set()
        self.kinds = set()
        self.peer_max_bytes = LOCAL_LIMIT
        self.max_bytes = LOCAL_LIMIT

    def request(self, path, *, body=None, headers=None, maximum=MAX_METADATA_BYTES, binary=False):
        accepted = "application/octet-stream" if binary else "application/json"
        request = Request(
            self.origin + path, data=body,
            headers={"Authorization": self.authorization, "Accept": accepted, **(headers or {})},
        )
        # Only the content-addressed exchange POST can be replayed safely.
        replay = body is None or (path == ARTIFACT_PATH and bool(request.get_header("X-artifact-sha256")))
        delays = iter(RETRY_DELAYS if replay else ())
        while True:
            try:
                payload = self._read(request, accepted, maximum)
                break
            except HTTPError as error:
                error.close()
                wait = next(delays, None)
                if error.code not in TRANSIENT_HTTP or wait is None:
                    raise ExchangeError(f"The peer returned HTTP {error.code} for {path}.") from None
                wait = retry_delay(error.headers.get("Retry-After"), wait)
                if wait is None or wait > MAX_RETRY_WAIT:
                    raise ExchangeError(f"HTTP {error.code} for {path}. Retry later as requested by the peer.") from None
            except (URLError, OSError, HTTPException) as error:
                wait = next(delays, None)
                reason = error.reason if isinstance(error, URLError) else error
                if wait is None or not isinstance(reason, (TimeoutError, ConnectionError, IncompleteRead)):
                    raise ExchangeError("The peer connection failed. Check the origin, certificate and service availability.") from None
            time.sleep(wait)
        if binary:
            return payload
        try:
            value = json.loads(payload.decode("utf-8"), parse_constant=_invalid_number, object_pairs_hook=_unique)
        except (ValueError, RecursionError) as error:
            raise ExchangeError("The peer did not return valid JSON.") from error
        if not isinstance(value, dict):
            raise ExchangeError("The peer did not return a JSON object.")
        return value

    def _read(self, request, accepted, maximum):
        with self.http.open(request, timeout=15) as response:
            expected = 201 if request.data is not None else 200
            if response.status != expected or response.headers.get_content_type() != accepted:
                raise ExchangeError("The peer response status or content type does not match the contract.")
            length = response.headers.get("Content-Length")
            if length is not None and (
                len(length) > 12 or not length.isascii() or not length.isdecimal() or int(length) > maximum
            ):
                raise ExchangeError("The peer response exceeds the expected size.")
            payload = response.read(maximum + 1)
            if len(payload) > maximum or (length is not None and len(payload) > int(length)):
                raise ExchangeError("The peer response size does not match its headers.")
            if length is not None and len(payload) < int(length):
                raise IncompleteRead(payload, int(length) - len(payload))
            return payload

    def discover(self):
        doc = self.request(PLATFORM_PATH)
        info = doc.get("platform")
        if (
            doc.get("service") != SERVICE_NAME
            or type(doc.get("api_version")) is not int or doc["api_version"] != API_VERSION
            or not isinstance(info, dict) or info.get("contract") != CONTRACT
            or info.get("openapi") != OPENAPI_PATH or info.get("artifacts") != ARTIFACT_PATH
        ):
            raise ExchangeError("The peer does not advertise a compatible Workbench exchange contract.")
        limit, kinds, capabilities = (info.get(key) for key in (
            "max_artifact_bytes", "shareable_artifact_kinds", "capabilities",
        ))
        if (type(limit) is not int or limit < 1 or not _string_list(kinds) or not _string_list(capabilities)
                or "release" not in doc or (doc["release"] is not None and not validate_release(doc["release"]))):
            raise ExchangeError("The peer advertised malformed capabilities, limits or release metadata.")
        self.peer_max_bytes = limit
        self.max_bytes = min(self.peer_max_bytes, LOCAL_LIMIT)
        self.kinds = set(kinds)
        self.capabilities = set(capabilities)
        return doc

    def require(self, capability, kind=None):
        if capability not in self.capabilities or (
            kind is not None and (kind not in self.kinds or kind not in SHAREABLE_KINDS)
        ):
            raise ExchangeError("The peer does not advertise the requested operation and artifact kind.")

    def artifact(self, item):
        if not isinstance(item, dict) or not all(key in item for key in ARTIFACT_FIELDS):
            raise ExchangeError("The peer did not return complete artifact metadata.")
        checked_id(item["id"])
        if (
            not isinstance(item["name"], str) or not 1 <= len(item["name"]) <= 255
            or "/" in item["name"] or "\\" in item["name"]
            or not isinstance(item["kind"], str) or item["kind"] not in self.kinds
            or type(item["size"]) is not int or not 1 <= item["size"] <= self.peer_max_bytes
            or not isinstance(item["created_at"], str)
        ):
            raise ExchangeError("The peer returned invalid artifact metadata.")
        return {key: item[key] for key in ARTIFACT_FIELDS}

    def list(self, limit, offset):
        self.require("artifact.list")
        suffix = urlencode({"limit": limit, "offset": offset})
        items = self.request(ARTIFACT_PATH + "?" + suffix).get("artifacts")
        if not isinstance(items, list) or len(items) > limit:
            raise ExchangeError("The artifact list is invalid.")
        return [self.artifact(item) for item in items]

    def get_artifact(self, identifier):
        self.require("artifact.download")
        endpoint = f"{ARTIFACT_PATH}/{checked_id(identifier)}"
        item = self.artifact(self.request(endpoint).get("artifact"))
        if item["id"] != identifier:
            raise ExchangeError("The artifact identifier differs from the requested identifier.")
        return item

    def download(self, item):
        self.require("artifact.download", item["kind"])
        if item["size"] > self.max_bytes:
            raise ExchangeError("The artifact exceeds the local transfer size limit.")
        data = self.request(
            f"{ARTIFACT_PATH}/{item['id']}/download", maximum=item["size"], binary=True,
        )
        if len(data) != item["size"] or _sha256(data) != item["id"]:
            raise ExchangeError("The downloaded bytes do not match the recorded size or SHA-256.")
        return data

    def upload(self, name, data, kind):
        self.require("artifact.upload", kind)
        if not 1 <= len(data) <= self.max_bytes:
            raise ExchangeError("The input is empty or exceeds the available artifact size limit.")
        digest = _sha256(data)
        response = self.request(
            ARTIFACT_PATH, body=data,
            headers={
                "Content-Type": "application/octet-stream", "X-Artifact-Name": quote(name, safe=""),
                "X-Artifact-Kind": kind, "X-Artifact-SHA256": digest,
            },
        )
        item = self.artifact(response.get("artifact"))
        if (item["id"], item["size"], item["kind"]) != (digest, len(data), kind):
            raise ExchangeError("The peer’s receipt differs from the uploaded bytes.")
        return item


def _string_list(value):
    return isinstance(value, list) and len(value) <= 128 and all(
        isinstance(item, str) and 1 <= len(item) <= 128 for item in value
    )


def _invalid_number(_value):
    raise ValueError("Non-finite JSON number.")


def _unique(items):
    value = dict(items)
    if len(value) != len(items):
        raise ValueError("Duplicate JSON property.")
    return value


def _sha256(data):
    return hashlib.sha256(data).hexdigest()


def positive_page(parser, limit, offset):
    if not 1 <= limit <= 100 or not 0 <= offset <= 1_000_000:
        parser.error("use limit 1–100 and offset 0–1000000")


def make_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-loopback-http", action="store_true", help="only for localhost tests")
    sub = parser.add_subparsers(dest="command", required=True)
    manifest = sub.add_parser("manifest", help="read the source's current release and capabilities")
    manifest.add_argument("--source", required=True)
    manifest.add_argument("--openapi", action="store_true", help="print the source's OpenAPI description")
    listing = sub.add_parser("list", help="list shareable metadata on the source")
    listing.add_argument("--source", required=True)
    listing.add_argument("--limit", type=int, default=100)
    listing.add_argument("--offset", type=int, default=0)
    pull = sub.add_parser("pull", help="download one verified artifact to a new local file")
    pull.add_argument("--source", required=True)
    pull.add_argument("--id", required=True)
    pull.add_argument("--output", type=Path, required=True)
    push = sub.add_parser("push", help="upload one local report artifact to the target")
    push.add_argument("--target", required=True)
    push.add_argument("--kind", choices=tuple(SHAREABLE_KINDS), required=True)
    push.add_argument("--file", type=Path, required=True)
    transfer = sub.add_parser("transfer", help="copy one verified artifact between explicit peers")
    transfer.add_argument("--source", required=True)
    transfer.add_argument("--target", required=True)
    transfer.add_argument("--id", required=True)
    return parser


def run(args):
    if hasattr(args, "source"):
        source = Peer(args.source, "SOURCE", args.allow_loopback_http)
    if hasattr(args, "target"):
        target = Peer(args.target, "TARGET", args.allow_loopback_http)
    if args.command == "transfer" and source.origin == target.origin:
        raise ExchangeError("Choose different source and target origins.")
    if hasattr(args, "id"):
        checked_id(args.id)
    if hasattr(args, "source"):
        info = source.discover()
    if hasattr(args, "target"):
        target.discover()
    if args.command == "manifest":
        return source.request(OPENAPI_PATH) if args.openapi else info
    if args.command == "list":
        return {"artifacts": source.list(args.limit, args.offset)}
    if args.command == "push":
        with args.file.open("rb") as stream:
            data = stream.read(target.max_bytes + 1)
        return {"artifact": target.upload(args.file.name, data, args.kind)}
    item = source.get_artifact(args.id)
    if args.command == "pull":
        data = source.download(item)
        with args.output.open("xb") as stream:
            stream.write(data)
        return {"artifact": item, "verified": True}
    target.require("artifact.upload", item["kind"])
    if item["size"] > target.max_bytes:
        raise ExchangeError("The artifact exceeds the target’s size limit.")
    stored = target.upload(item["name"], source.download(item), item["kind"])
    return {"artifact": stored, "verified": True}


def main(argv=None):
    parser = make_parser()
    args = parser.parse_args(argv)
    if args.command == "list":
        positive_page(parser, args.limit, args.offset)
    try:
        result = run(args)
        print(json.dumps(result, indent=2, ensure_ascii=True, allow_nan=False))
        return 0
    except ExchangeError as error:
        print(f"Exchange failed. {error}", file=sys.stderr)
    except FileExistsError:
        print("Exchange failed. The output already exists.", file=sys.stderr)
    except (OSError, UnicodeError):
        print("Exchange failed. Check the local input and output paths and permissions.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
