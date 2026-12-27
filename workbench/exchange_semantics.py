"""Admission checks for explicit cross-workspace exchange; local archive stays lossless."""
import csv
import hashlib
from datetime import datetime
import io
import math

from workbench_store import StoreError, read_object, sha_id


class AdmissionError(StoreError):
    def __init__(self, code, message):
        super().__init__(422, message)
        self.code = code


def require(ok, message, code="ERR_INVALID_FIELDS"):
    if not ok:
        raise AdmissionError(code, message)


def declared(value):
    return isinstance(value, str) and value.strip().lower() not in {
        "", "unknown", "undeclared", "-", "—", "n/a", "na", "none", "null", "未声明", "未知", "不详", "待核",
    }


def number(value):
    try:
        return not isinstance(value, bool) and math.isfinite(float(value))
    except (ValueError, TypeError, OverflowError):
        return False


def integer(value, minimum=0):
    return type(value) is int and value >= minimum


def review_csv(kind, data):
    stream = io.StringIO(data.decode("utf-8-sig"), newline="")
    reader = csv.reader(stream, strict=True)
    header = [s.strip() for s in next(row for row in reader if row)]
    require("unit" in header, "交换的 CSV 需要 unit 列。", "ERR_UNIT_MISSING")
    seen = set()
    units = {}
    for idx, values in enumerate(reader, 2):
        if not values or (len(values) == 1 and not values[0].strip()):
            continue
        row = {key: value.strip() for key, value in zip(header, values)}
        require(declared(row["unit"]), f"第 {idx} 行缺少有效单位。", "ERR_UNIT_MISSING")
        key = tuple(row[field] for field in ("case", "source_group", "feature", "version"))
        require(all(declared(k) for k in key) and key not in seen, f"第 {idx} 行的样本、批次、读出或版本重复或缺失。")
        seen.add(key)
        scope = (row["feature"], row["version"])
        require(units.setdefault(scope, row["unit"]) == row["unit"], f"第 {idx} 行的同版本读出单位不一致。", "ERR_UNIT_MISMATCH")
        fields = ("baseline", "predicted", "observed") if kind == "paired-csv" else ("baseline", "predicted")
        require(all(number(row.get(k)) for k in fields), f"第 {idx} 行的测量或预测值无效。")
        if kind == "paired-csv":
            require(declared(row.get("source_kind")), f"第 {idx} 行未声明配对表来源。", "ERR_SOURCE_MISSING")
            require(row["source_kind"].lower() not in ("demo","sim","simulated","synthetic","synthetic_mock","mock","simulated_data"),
                    "带模拟来源标记的配对表仅可保存在本地归档。", "ERR_SIMULATED_TAINT_REJECTED")


def review_validation(v):
    require(v.get("mode") == "user_import" and v.get("taint_flags") == [] and v.get("publishable_as_evidence") is True,
            "正式验证报告需要实测来源、空 taint_flags 和通过的证据准入。", "ERR_EVIDENCE_NOT_ADMITTED")
    q = v.get("quad_state_validation")
    require(v.get("kind") == "four" and isinstance(q, dict) and q.get("schema") == "workbench.quad-state-validation/v1"
            and q.get("taint_flags") == [] and q.get("publishable_as_evidence") is True, "缺少通过的同批四态报告。")
    require(sha_id(q.get("source_sha256")) and q["source_sha256"] == v["source"].get("sha256"), "原始数据的两处指纹缺失或不一致。")
    limits = q.get("thresholds")
    require(isinstance(limits, dict) and set(limits) == {"effect","ceiling"} and sha_id(q.get("threshold_sha256"))
            and all(number(limits[k]) and limits[k] == v["settings"].get(k) for k in limits),
            "阈值、阈值指纹或报告参数不匹配。")
    representation = q.get("threshold_json")
    require(isinstance(representation, str) and len(representation) <= 256
            and hashlib.sha256(representation.encode("utf-8")).hexdigest() == q["threshold_sha256"],
            "阈值原始记录指纹不一致。")
    try:
        decoded = read_object(representation.encode("utf-8"))
    except ValueError:
        raise AdmissionError("ERR_INVALID_FIELDS", "阈值原始记录无效。") from None
    require(decoded == limits and all(type(v) in (int, float) for v in decoded.values()), "阈值原始记录与报告不符。")
    c = q.get("context")
    require(isinstance(c, dict) and all(declared(c.get(k)) for k in ("variant_id","input_a_node","input_b_node",
            "cell_background_id","perturbation_protocol_id","readout_assay_type","endpoint_class","unit")),
            "缺少研究对象、外源条件、读出或单位。")
    require(c["input_a_node"] != c["input_b_node"] and number(c.get("timepoint_hours")) and float(c["timepoint_hours"]) >= 0,
            "节点或测量时点无效。")
    b = q.get("batch_completeness")
    require(isinstance(b, dict) and integer(b.get("total_batches"), 1) and integer(b.get("same_batch_all_4_states_count"), 1) and b["same_batch_all_4_states_count"] == b["total_batches"]
            and integer(b.get("independent_replicated_batches")) and b["independent_replicated_batches"] < b["total_batches"], "批次覆盖或复验计数矛盾。")
    tier = "L1" if b["independent_replicated_batches"] else "L2"
    require(v.get("evidence_tier") == q.get("evidence_tier") == tier, "分级与独立复验批次数不一致。")
    cells = q.get("cells")
    require(isinstance(cells, dict) and set(cells) == {"00","01","10","11"}, "四态格子不完整。")
    for cell in cells.values():
        require(isinstance(cell, dict) and integer(cell.get("n_samples"), b["total_batches"])
                and integer(cell.get("n_batches"), 1) and cell["n_batches"] == b["total_batches"] and cell.get("unit") == c["unit"], "四态的单位或批次覆盖不一致。")
    require(integer(v["source"].get("rows"), 4) and sum(cell["n_samples"] for cell in cells.values()) <= v["source"]["rows"],
            "报告样本数超过数据行数。")


def review_exchange(kind, data):
    if kind in ("paired-csv", "predictions-csv"):
        return review_csv(kind, data)
    v = read_object(data)
    if kind == "validation-report":
        return review_validation(v)
    if kind == "numeric-run":
        require(declared(v.get("model_version")) and declared(v.get("target_unit")), "缺少模型版本或单位。")
        require(all(sha_id(v["input_hashes"].get(k)) for k in ("model_sha256","data_sha256")), "缺少原始输入指纹。")
        outputs = v["output_hashes"]
        expected = {"predictions.csv", "paired.csv"} if v["mode"] == "paired" else {"predictions.csv"}
        require(set(outputs) == expected and all(sha_id(h) for h in outputs.values()), "清单的输出名称或指纹无效。")
        require(integer(v["row_counts"].get("input"), 1) and v["row_counts"].get("predicted") == v["row_counts"]["input"], "预测行数与输入不符。")
    elif kind == "compute-probe":
        req, result = v["input"], v["outcome"]
        require(req.get("device") in ("cpu","cuda:0") and req.get("dtype") in ("fp32","fp16","bf16")
                and result.get("status") in ("pass","failed") and declared(result.get("detail")), "设备、精度或探测结果不完整。")
        if result["status"] == "pass":
            m = v.get("metrics")
            require(isinstance(m, dict) and m.get("actual_device") == req["device"] and m.get("output_finite") is True
                    and number(m.get("mean_ms_per_step")) and float(m["mean_ms_per_step"]) > 0, "成功状态与设备实测不一致。")
    elif kind in ("dependency-review", "research-iteration"):
        records, seen = v["records"], set()
        require(0 < len(records) <= 200, "台账须有 1 至 200 条记录。")
        for row in records:
            require(isinstance(row, dict) and declared(row.get("id")) and row["id"] not in seen, "记录标识缺失或重复。")
            seen.add(row["id"])
            try:
                datetime.fromisoformat(row.get("recorded_at", ""))
            except (ValueError, TypeError):
                raise AdmissionError("ERR_INVALID_FIELDS", "记录时间不是有效 ISO 时间。") from None
            if kind == "research-iteration":
                require(integer(row.get("round"), 1) and declared(row.get("task")) and row.get("decision") in ("planned","revise","pass","hold")
                        and row.get("mode") in ("project","demo"), "迭代记录缺少轮次、任务或结论。")
            else:
                require(declared(row.get("project")) and row.get("outcome") in ("pending","hold","pass","reverted"), "依赖记录缺少项目或评审决定。")
    else:
        raise AdmissionError("ERR_UNSUPPORTED_KIND", "尚未定义该交换类型。")

