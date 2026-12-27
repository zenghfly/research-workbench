"""Exercise two isolated Workbench instances and the shipped exchange CLI."""

import argparse
import base64
from contextlib import ExitStack, contextmanager
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
from socketserver import ThreadingMixIn
import subprocess
import sys
import tempfile
from threading import Thread
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import ProxyHandler, Request, build_opener
from wsgiref.simple_server import WSGIRequestHandler, WSGIServer, make_server


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "workbench"))
from platform_contract import ARTIFACT_PATH, OPENAPI_PATH, PLATFORM_PATH, SHAREABLE_KINDS, release_from_html
from server_app import Config, WorkbenchApp, send_json
from workbench_store import Store


class ThreadedWSGI(ThreadingMixIn, WSGIServer):
    daemon_threads = True


class QuietRequests(WSGIRequestHandler):
    def log_message(self, *_args):
        pass


def site(path, version):
    release = {
        "schema": "workbench.release/v1", "schema_version": 1, "version": version,
        "released_at": "2026-01-01T00:00:00Z", "notes": "本机交换测试",
        "source_sha256": "8" * 64,
    }
    staging_path = path.with_suffix(".tmp")
    staging_path.write_text(
        '<!doctype html><html><head><meta charset="utf-8">'
        '<script type="application/json" id="platform-release-manifest">'
        + json.dumps(release, ensure_ascii=False) + '</script></head><body>QA</body></html>',
        encoding="utf-8",
    )
    staging_path.replace(path)


@contextmanager
def peer(root, hostname, password, engine):
    root.mkdir()
    html = root / "index.html"
    site(html, "qa-1")
    token = secrets.token_hex(32)
    user = "qa"
    basic = "Basic " + base64.b64encode(f"{user}:{password}".encode("ascii")).decode("ascii")
    config = Config(frozenset({hostname}), token, html, root / "data", "127.0.0.1", 0)
    store = Store(config.data_dir, start_worker=False)
    app = WorkbenchApp(config, store)

    def local_gateway(env, start):
        if env.get("PATH_INFO") == "/healthz":
            return app(env, start)
        if not hmac.compare_digest(env.get("HTTP_AUTHORIZATION", ""), basic):
            return send_json(env, start, 401, {"error": "Local QA authentication required."},
                             [("WWW-Authenticate", 'Basic realm="Workbench QA"')])
        env["HTTP_HOST"] = hostname
        env["HTTP_X_FORWARDED_PROTO"] = "https"
        env["HTTP_X_WORKBENCH_ACTOR"] = user
        env["HTTP_X_WORKBENCH_GATEWAY_TOKEN"] = token
        return app(env, start)

    try:
        if engine == "waitress":
            from waitress import create_server
            web = create_server(local_gateway, host="127.0.0.1", port=0, threads=2)
            port = web.effective_port
            thread = Thread(target=web.run, daemon=True)
        else:
            web = make_server("127.0.0.1", 0, local_gateway, ThreadedWSGI, QuietRequests)
            port = web.server_port
            thread = Thread(target=web.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{port}", basic, store, html
        finally:
            if engine == "waitress":
                web.close()
                web.task_dispatcher.shutdown()
            else:
                web.shutdown()
                web.server_close()
            thread.join(timeout=5)
    finally:
        store.close()


def direct(origin, path, auth=None, *, body=None, headers=None, status=200):
    sent = dict(headers or {})
    if auth:
        sent["Authorization"] = auth
    client = build_opener(ProxyHandler({}))
    try:
        with client.open(Request(origin + path, headers=sent, data=body), timeout=5) as response:
            assert response.status == status, (response.status, status, path)
            return response.read()
    except HTTPError as error:
        with error:
            assert error.code == status, (error.code, status, path)
        return None


def cmd(env, *arguments, ok=True):
    invocation = [sys.executable, "-B", str(ROOT / "tools/exchange.py"), "--allow-loopback-http", *map(str, arguments)]
    result = subprocess.run(invocation, env=env, capture_output=True, text=True, timeout=20)
    assert (result.returncode == 0) == ok, result.stderr
    return json.loads(result.stdout) if ok else result.stderr


def exchange_samples(label):
    sha = hashlib.sha256(label.encode()).hexdigest()
    context = dict(variant_id="QA", input_a_node="qa/a", input_b_node="qa/b", cell_background_id="qa",
                   perturbation_protocol_id="qa", readout_assay_type="qa", endpoint_class="qa",
                   timepoint_hours="1", unit="a.u.")
    quad = dict(schema="workbench.quad-state-validation/v1", context=context, source_sha256=sha,
                taint_flags=[], publishable_as_evidence=True, evidence_tier="L2",
                thresholds={"effect":0.4,"ceiling":1.4},threshold_json='{"effect":0.4,"ceiling":1.4}',
                threshold_sha256=hashlib.sha256(b'{"effect":0.4,"ceiling":1.4}').hexdigest(),
                cells={state:dict(n_samples=1,n_batches=1,unit="a.u.") for state in ("00","01","10","11")},
                batch_completeness=dict(total_batches=1,same_batch_all_4_states_count=1,independent_replicated_batches=0))
    when = "2026-12-11T00:00:00Z"
    fixtures = {
        "numeric-run":dict(schema="workbench.numeric-model-run/v1",mode="prediction",model_version="qa-"+label,target_unit="a.u.",
                           row_counts=dict(input=1,predicted=1),input_hashes=dict(model_sha256=sha,data_sha256=sha),
                           output_hashes={"predictions.csv":sha},evaluation={"status":"not_evaluated"}),
        "compute-probe":dict(schema="workbench.compute-probe/v1",environment=dict(os="qa"),input=dict(device="cpu",dtype="fp32"),
                             outcome=dict(status="failed",detail="test-"+label)),
        "dependency-review":dict(schema="workbench.dependency-review/v1",records=[dict(id=label,project="qa",outcome="pending",recorded_at=when)]),
        "research-iteration":dict(schema="workbench.research-iteration/v1",records=[dict(id=label,task="QA",round=1,decision="hold",mode="demo",recorded_at=when)]),
        "validation-report":dict(schema=1,kind="four",mode="user_import",source=dict(sha256=sha,rows=4),settings=quad["thresholds"],output={},
                                 evidence_tier="L2",publishable_as_evidence=True,taint_flags=[],quad_state_validation=quad),
    }
    items = {k:json.dumps(v,sort_keys=True).encode() for k,v in fixtures.items()}
    for k, cols, vals in (("paired-csv", ",observed,source_kind", ",1,local"), ("predictions-csv", "", "")):
        items[k] = f"case,source_group,feature,version,baseline,predicted,unit{cols}\n{label},batch,signal,QA,1,1,a.u.{vals}\n".encode()
    assert set(items) == set(SHAREABLE_KINDS)
    return items


def validate(engine, state_dir, active_html=None):
    if active_html:
        assert release_from_html(active_html), "Active HTML did not expose a valid release."
    password = secrets.token_urlsafe(18)
    env = dict(os.environ)
    for side in ("SOURCE", "TARGET"):
        env.update({f"WORKBENCH_{side}_USER": "qa", f"WORKBENCH_{side}_PASSWORD": password})
        env.pop(f"WORKBENCH_{side}_TOKEN", None)
    with ExitStack() as stack:
        state = Path(stack.enter_context(tempfile.TemporaryDirectory(prefix="exchange-qa-", dir=state_dir)))
        source, auth, source_store, source_html = stack.enter_context(peer(state / "source", "source.test", password, engine))
        target, _, target_store, _ = stack.enter_context(peer(state / "target", "target.test", password, engine))
        direct(source, PLATFORM_PATH, status=401)
        direct(source, ARTIFACT_PATH, auth, headers={"Origin": "https://unrelated.test"}, status=403)
        discovery = cmd(env, "manifest", "--source", source)
        assert discovery["platform"]["shareable_artifact_kinds"] == list(SHAREABLE_KINDS)
        assert discovery["release"]["version"] == "qa-1"
        site(source_html, "qa-2")
        assert cmd(env, "manifest", "--source", source)["release"]["version"] == "qa-2"
        spec = cmd(env, "manifest", "--source", source, "--openapi")
        assert spec["openapi"] == "3.1.0" and {PLATFORM_PATH, OPENAPI_PATH, ARTIFACT_PATH} <= set(spec["paths"])

        source_csv = state / "predictions.csv"
        content = b"case,source_group,feature,version,baseline,predicted,unit\nsample1,sim,1,demo,1,2,a.u.\n"
        source_csv.write_bytes(content)
        digest = hashlib.sha256(content).hexdigest()
        push = cmd(env, "push", "--target", source, "--kind", "predictions-csv", "--file", source_csv)
        assert push["artifact"]["id"] == digest
        target_csv = state / "paired.csv"
        second = b"case,source_group,feature,version,observed,baseline,predicted,unit,source_kind\nsample1,qa-batch,readout,qa,1,1,2,a.u.,local\n"
        target_csv.write_bytes(second)
        second_id = hashlib.sha256(second).hexdigest()
        cmd(env, "push", "--target", target, "--kind", "paired-csv", "--file", target_csv)
        internal = source_store.put_artifact("private.csv", b"id,batch,feature_x\nx,b,1\n")
        direct(source, f"{ARTIFACT_PATH}/{internal['id']}", auth, status=404)
        listing = cmd(env, "list", "--source", source, "--limit", 1)
        assert [item["id"] for item in listing["artifacts"]] == [digest]
        assert not cmd(env, "list", "--source", source, "--offset", 1)["artifacts"]

        good = {"Content-Type": "application/octet-stream", "X-Artifact-Name": quote("校验.csv"),
                "X-Artifact-Kind": "predictions-csv", "X-Artifact-SHA256": "0" * 64}
        direct(target, ARTIFACT_PATH, auth, body=content, headers=good, status=422)
        bad_kind = {**good, "X-Artifact-Kind": "ridge-input", "X-Artifact-SHA256": digest}
        direct(target, ARTIFACT_PATH, auth, body=content, headers=bad_kind, status=422)
        assert len(target_store.list_artifacts()) == 1

        for left, right, item, body, store in (
            (source, target, digest, content, target_store),
            (target, source, second_id, second, source_store),
        ):
            result = cmd(env, "transfer", "--source", left, "--target", right, "--id", item)
            assert result["verified"] is True and result["artifact"]["id"] == item
            assert store.get_artifact(item)["path"].read_bytes() == body
        output = state / "verified-download.csv"
        cmd(env, "pull", "--source", target, "--id", digest, "--output", output)
        assert output.read_bytes() == content
        assert "already exists" in cmd(env, "pull", "--source", target, "--id", digest, "--output", output, ok=False)
        assert len(target_store.list_artifacts()) == 2
        # Freeze a structural QA fixture per kind; all copies are temporary.
        # Validate both directions using distinct SHA ids to avoid idempotent no-op checks.
        for left, right, label in ((source,target,"A"), (target,source,"B")):
            for kind, payload in exchange_samples(label).items():
                item_id = hashlib.sha256(payload).hexdigest()
                headers = {**good, "X-Artifact-Name": "qa." + ("csv" if kind.endswith("-csv") else "json"),
                           "X-Artifact-Kind": kind, "X-Artifact-SHA256": item_id}
                stored = json.loads(direct(left, ARTIFACT_PATH, auth, body=payload, headers=headers, status=201))
                assert stored["artifact"]["id"] == item_id
                result = cmd(env, "transfer", "--source", left, "--target", right, "--id", item_id)
                body = direct(right, ARTIFACT_PATH + "/" + item_id + "/download", auth)
                assert result["verified"] and body == payload
        invalid = b"case,source_group,feature,version,observed,baseline,predicted,unit\nx,b,y,v,1,1,2,UNDECLARED\n"
        bad = {**good, "X-Artifact-Kind":"paired-csv", "X-Artifact-SHA256":hashlib.sha256(invalid).hexdigest()}
        direct(source, ARTIFACT_PATH, auth, body=invalid, headers=bad, status=422)
        local = source_store.put_artifact("pending-review.csv", invalid)
        direct(source, ARTIFACT_PATH+"/"+local["id"]+"/download", auth, status=404)
        assert local["id"] not in {r["id"] for r in json.loads(direct(source, ARTIFACT_PATH, auth))["artifacts"]}

    print(f"PASS {engine}: two isolated stores, 7 kinds × 2 directions, semantic rejection, private archives, release hot reload, auth and SHA-256")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", choices=("wsgiref", "waitress"), default="wsgiref")
    parser.add_argument("--state-dir", type=Path)
    parser.add_argument("--active-html", type=Path)
    options = parser.parse_args()
    validate(options.engine, options.state_dir, options.active_html)
