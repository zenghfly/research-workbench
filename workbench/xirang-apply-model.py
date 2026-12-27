"""Apply a frozen Workbench numeric ridge export using only Python's standard library."""

import argparse
from collections import defaultdict
import csv
from datetime import datetime, timezone
import hashlib
import io
import json
import math
from pathlib import Path
import re
import sys
import unicodedata


SCHEMA = "workbench.numeric-model-run/v1"
ENGINE = "calibration-ridge-1"
MAX_FILE_BYTES = 8_000_000
MAX_ROWS = 4000
MAX_FEATURES = 16
MAX_VALUE = 1e9
FEATURE = re.compile(r"feature_[A-Za-z0-9][A-Za-z0-9_]{0,47}")
NUMBER = re.compile(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
SOURCE_KINDS = ("local", "demo")
INDEX_COLUMNS = ["case", "source_group", "feature", "version"]
PROVENANCE_COLUMNS = ["source_kind", "measurement_kind", "outside_training_range"]


def digest(content):
    return hashlib.sha256(content).hexdigest()


def read_file(path, field):
    with path.open("rb") as source:
        content = source.read(MAX_FILE_BYTES + 1)
    if len(content) > MAX_FILE_BYTES:
        raise ValueError(f"{field}文件超过 8 MB。")
    return content, content.decode("utf-8-sig")


def identity(text):
    def letter_or_number(char):
        return unicodedata.category(char)[0] in "LN"

    return (isinstance(text, str) and 1 <= len(text) <= 64 and letter_or_number(text[0])
            and all(char in "._-" or letter_or_number(char) for char in text[1:]))


def finite(value, field):
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValueError(f"{field}须为有限数。")
    return float(value)


def required_text(value, field, limit):
    if (not isinstance(value, str) or not value.strip() or len(value) > limit
            or any(ord(char) < 32 for char in value) or value.lstrip().startswith(('=', '+', '-', '@'))):
        raise ValueError(f"{field}缺失或格式无效。")
    return value


def unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("模型 JSON 有重复字段。")
        result[key] = value
    return result


def load_model(content, unit):
    report = json.loads(content, object_pairs_hook=unique_keys)
    if (not isinstance(report, dict) or type(report.get("schema_version")) is not int
            or report["schema_version"] != 1 or report.get("report_type") != "local_regression_iteration"):
        raise ValueError("请提供工作台导出的版本 1 本地回归模型 JSON。")
    model = report.get("model")
    if not isinstance(model, dict) or model.get("engine_version") != ENGINE:
        raise ValueError(f"模型引擎须为 {ENGINE}。")
    features = model.get("feature_names")
    if (not isinstance(features, list) or not 1 <= len(features) <= MAX_FEATURES
            or not all(isinstance(name, str) and FEATURE.fullmatch(name) for name in features)
            or len(set(features)) != len(features)):
        raise ValueError("模型缺少有效且唯一的有序特征列。")
    for field in ("centers", "scales", "minimum", "maximum", "coefficients"):
        values = model.get(field)
        if not isinstance(values, list) or len(values) != len(features):
            raise ValueError(f"模型字段 {field} 的长度和特征列数量不一致。")
        model[field] = [finite(value, field) for value in values]
    for field in ("intercept", "baseline_median", "lambda"):
        model[field] = finite(model.get(field), field)
    if min(model["scales"]) <= 0 or model["lambda"] <= 0:
        raise ValueError("模型标准差和正则化参数须为正数。")
    if any(low > high for low, high in zip(model["minimum"], model["maximum"])):
        raise ValueError("模型训练范围上下限顺序无效。")

    training = report.get("training_manifest")
    if not isinstance(training, dict):
        raise ValueError("模型缺少训练记录清单。")
    for field, minimum in (("ids", 6), ("batches", 3)):
        items = training.get(field)
        if (not isinstance(items, list) or not minimum <= len(items) <= MAX_ROWS
                or not all(identity(item) for item in items) or len(set(items)) != len(items)):
            raise ValueError(f"训练清单的 {field} 无效。")
        training[field] = set(items)
    if (type(training.get("rows")) is not int or training["rows"] != len(training["ids"])
            or len(training["batches"]) > training["rows"]):
        raise ValueError("训练清单中的行数、编号数或批次数不一致。")

    meta = report.get("provenance")
    if not isinstance(meta, dict):
        raise ValueError("模型缺少来源和量纲信息。")
    version = required_text(report.get("model_version"), "模型版本", 140)
    target = required_text(meta.get("target_definition"), "测量定义", 140)
    model_unit = required_text(meta.get("target_unit"), "模型目标单位", 100)
    if unit != model_unit:
        raise ValueError("--unit 须与模型 JSON 中 provenance.target_unit 逐字一致。")
    source_kind = meta.get("source_kind")
    training_kind = meta.get("training_kind")
    if any(kind not in SOURCE_KINDS for kind in (source_kind, training_kind) if kind is not None):
        raise ValueError("模型来源类型须为 local 或 demo。")
    from_demo = "demo" in (source_kind, training_kind)
    return report, model, training, version, target, from_demo


def numeric(text, line, name):
    if NUMBER.fullmatch(text):
        value = float(text)
        if math.isfinite(value) and abs(value) <= MAX_VALUE:
            return value
    raise ValueError(f"第 {line} 行 {name} 须为绝对值不超过 1e9 的有限数字。")


def load_samples(content, features):
    reader = csv.reader(io.StringIO(content, newline=""), strict=True)
    records = ((row, reader.line_num) for row in reader if any(cell.strip() for cell in row) or len(row) > 1)
    header, _ = next(records, ([], 0))
    header = [value.strip() for value in header]
    with_target = header[2:3] == ["target"]
    prefix = ["id", "batch", "target"] if with_target else ["id", "batch"]
    if header != prefix + features:
        raise ValueError("表头须以 id,batch 开头，可接 target，随后按模型顺序填写全部特征列。")
    ids = set()
    rows = []
    for row, line in records:
        if len(row) != len(header) or any("\n" in cell or "\r" in cell for cell in row):
            raise ValueError(f"第 {line} 行字段数量或换行格式无效。")
        row = [cell.strip() for cell in row]
        sample_id, batch = row[:2]
        if not identity(sample_id) or not identity(batch) or sample_id in ids:
            raise ValueError(f"第 {line} 行的 id 或 batch 无效，或 id 重复。")
        ids.add(sample_id)
        measured = numeric(row[2], line, "target") if with_target and row[2] else None
        values = [numeric(value, line, name) for value, name in zip(row[len(prefix):], features)]
        rows.append({"id": sample_id, "batch": batch, "target": measured, "features": values})
        if len(rows) > MAX_ROWS:
            raise ValueError(f"输入最多支持 {MAX_ROWS} 行数据。")
    if not rows:
        raise ValueError("输入缺少数据行。")
    return rows


def prior_holdout(report, data_hash, batches):
    previous_hash = report["provenance"].get("holdout_sha256")
    reused_file = isinstance(previous_hash, str) and previous_hash.lower() == data_hash
    metrics = report.get("metrics")
    holdout = metrics.get("holdout") if isinstance(metrics, dict) else None
    previous = holdout.get("by_batch") if isinstance(holdout, dict) else None
    previous_batches = {
        entry["batch"] for entry in previous
        if isinstance(entry, dict) and identity(entry.get("batch"))
    } if isinstance(previous, list) else set()
    return reused_file, len(batches & previous_batches)


def predict_rows(rows, model, training):
    terms = list(zip(model["centers"], model["scales"], model["coefficients"]))
    ranges = list(zip(model["feature_names"], model["minimum"], model["maximum"]))
    range_counts = dict.fromkeys(model["feature_names"], 0)
    for row in rows:
        row["training_id"] = row["id"] in training["ids"]
        row["training_batch"] = row["batch"] in training["batches"]
        estimate = model["intercept"]
        for value, (center, scale, coefficient) in zip(row["features"], terms):
            estimate += (value - center) / scale * coefficient
        row["prediction"] = finite(estimate, "预测结果")
        row["outside"] = [name for value, (name, low, high) in zip(row["features"], ranges) if not low <= value <= high]
        for name in row["outside"]:
            range_counts[name] += 1
    return range_counts


def evaluate(rows, baseline, reused_file, reused_batches, outside):
    grouped = defaultdict(list)
    for row in rows:
        grouped[row["batch"]].append(row)
    by_batch = []
    for batch, records in sorted(grouped.items()):
        count = len(records)
        by_batch.append({
            "batch": batch, "rows": count,
            "candidate_mae": math.fsum(abs(row["target"] - row["prediction"]) / count for row in records),
            "baseline_mae": math.fsum(abs(row["target"] - baseline) / count for row in records),
        })
    status = "descriptive"
    if reused_file or reused_batches:
        status = "reused_holdout"
    elif len(by_batch) < 3:
        status = "insufficient_batches"
    elif outside:
        status = "outside_training_range"
    return {
        "status": status,
        "batch_weighting": "equal",
        "candidate_mae": math.fsum(group["candidate_mae"] / len(by_batch) for group in by_batch),
        "baseline_mae": math.fsum(group["baseline_mae"] / len(by_batch) for group in by_batch),
        "by_batch": by_batch,
        "reused_holdout_file": reused_file,
        "reused_holdout_batches": reused_batches,
    }


def csv_bytes(headers, rows):
    stream = io.StringIO(newline="")
    writer = csv.writer(stream, lineterminator="\r\n")
    writer.writerow(headers)
    writer.writerows(rows)
    return stream.getvalue().encode("utf-8")


def write_results(directory, files):
    # Claim the directory exclusively before writing. The manifest is last so
    # its presence and hashes identify a completed run on mounted storage.
    directory.mkdir(exist_ok=False)
    created = []
    try:
        for name, content in files.items():
            path = directory / name
            with path.open("xb") as target:
                created.append(path)
                target.write(content)
    except OSError:
        for path in reversed(created):
            try:
                path.unlink()
            except OSError:
                pass
        try:
            directory.rmdir()
        except OSError:
            pass
        raise


def run(args):
    if args.output_dir.exists():
        raise ValueError("输出目录已存在，请选择新目录。")
    model_bytes, model_text = read_file(args.model, "模型")
    data_bytes, data_text = read_file(args.input, "CSV")
    report, model, training, version, target, from_demo = load_model(model_text, args.unit)
    rows = load_samples(data_text, model["feature_names"])
    groups = {row["batch"] for row in rows}
    with_target = sum(row["target"] is not None for row in rows)
    paired = with_target == len(rows)
    overlap = sum(row["id"] in training["ids"] or row["batch"] in training["batches"] for row in rows)
    if paired and overlap:
        raise ValueError(f"输入有 {overlap} 行命中训练编号或批次。配对检验须使用独立留出集。")
    source_kind = "demo" if from_demo else args.input_kind
    range_counts = predict_rows(rows, model, training)
    outside = sum(bool(row["outside"]) for row in rows)
    model_hash, data_hash = digest(model_bytes), digest(data_bytes)
    reused_file, reused_batches = prior_holdout(report, data_hash, groups)
    baseline = model["baseline_median"]
    warnings = ["仅凭登记 ID 和批次不能确认来源独立、预处理一致或量纲正确。"]
    if with_target < len(rows):
        warnings.append("实测列缺失或含空值，此次仅计算预测值，未计算配对误差。")
    if overlap:
        warnings.append("输入含训练记录或批次，相关预测不得用于独立验证。")
    if outside:
        warnings.append("有记录超出训练时各特征的观测范围，预测可能属于外推。")
    if paired and len(groups) < 3:
        warnings.append("独立留出批次不足 3 个，误差描述仅供探索。")
    if reused_file or reused_batches:
        warnings.append("输入与导出记录的既往留出文件或批次重叠，误差仅供复查。")
    if paired:
        warnings.append("MAE 仅描述本次登记批次，没有预设验收阈值或跨体系泛化结论。")
    if source_kind == "demo":
        warnings.append("本次包含模拟来源，仅用于演练。")

    prediction_columns = INDEX_COLUMNS + ["baseline", "predicted", "unit"] + PROVENANCE_COLUMNS + [
        "outside_training_features", "matched_training_id", "matched_training_batch",
    ]
    prediction_rows = (
        (row["id"], row["batch"], target, version, baseline, row["prediction"], args.unit,
         source_kind, "absolute", int(bool(row["outside"])), "|".join(row["outside"]),
         int(row["training_id"]), int(row["training_batch"])) for row in rows
    )
    files = {"predictions.csv": csv_bytes(prediction_columns, prediction_rows)}
    evaluation = {"status": "not_evaluated", "batch_weighting": None}
    if paired:
        evaluation = evaluate(rows, baseline, reused_file, reused_batches, outside)
        paired_columns = INDEX_COLUMNS + ["observed", "baseline", "predicted", "unit"] + PROVENANCE_COLUMNS + ["assessment_status"]
        paired_rows = (
            (row["id"], row["batch"], target, version, row["target"], baseline, row["prediction"],
             args.unit, source_kind, "absolute", int(bool(row["outside"])), evaluation["status"]) for row in rows
        )
        files["paired.csv"] = csv_bytes(paired_columns, paired_rows)
    manifest = {
        "schema": SCHEMA,
        "mode": "paired" if paired else "prediction",
        "model_version": version,
        "engine_version": ENGINE,
        "source_kind": source_kind,
        "input_kind": args.input_kind,
        "target_unit": args.unit,
        "target_definition": target,
        "created_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "row_counts": {
            "input": len(rows), "predicted": len(rows), "with_target": with_target,
            "paired": with_target if paired else 0, "batches": len(groups),
            "outside_training_range": outside, "training_overlap": overlap,
        },
        "input_hashes": {"model_sha256": model_hash, "data_sha256": data_hash},
        "output_hashes": {name: digest(content) for name, content in files.items()},
        "coverage": {"feature_names": model["feature_names"], "out_of_range_rows_by_feature": range_counts},
        "evaluation": evaluation,
        "warnings": warnings,
    }
    files["run-manifest.json"] = (json.dumps(manifest, ensure_ascii=False, allow_nan=False, indent=2) + "\n").encode("utf-8")
    write_results(args.output_dir, files)
    print(f"已写入 {args.output_dir}，输出 {len(rows)} 行预测。")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True, help="工作台导出的数值模型 JSON")
    parser.add_argument("--input", type=Path, required=True, help="按模型顺序组织的 UTF-8 CSV")
    parser.add_argument("--unit", required=True, help="与模型登记完全相同的目标单位")
    parser.add_argument("--output-dir", type=Path, required=True, help="用于保存结果的新目录，父目录须已存在")
    parser.add_argument("--input-kind", choices=SOURCE_KINDS, default="local", help="输入来源，模拟数据选 demo")
    args = parser.parse_args(argv)
    try:
        run(args)
    except (OSError, ValueError, OverflowError, RecursionError, csv.Error) as error:
        print(f"运行失败：{error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
