/** Exported as a standalone, read-only collector for the user's isolated lab. */
export const labRunner = String.raw`#!/usr/bin/env python3
"""Network Studio lab report collector. Run from an extracted, trusted export."""
import datetime
import hashlib
import importlib.metadata
import json
import pathlib
import subprocess
import uuid

ROOT = pathlib.Path(__file__).resolve().parent
manifest_path = ROOT / "LAB-MANIFEST.json"
raw = manifest_path.read_bytes()
manifest = json.loads(raw)
if manifest.get("version") != 1 or manifest.get("engine") not in ("batfish", "containerlab"):
    raise SystemExit("Unsupported manifest")
for item in manifest["files"]:
    path = (ROOT / item["name"]).resolve()
    if not path.is_relative_to(ROOT) or not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != item["sha256"]:
        raise SystemExit("Input changed or missing: " + item["name"])

def result(device, status, code):
    return {"deviceId": device["id"], "status": status, "code": code}

checks = []
engine_version = "unknown"
issues = None
if manifest["engine"] == "batfish":
    try:
        from pybatfish.client.session import Session
        engine_version = "pybatfish " + importlib.metadata.version("pybatfish")
        bf = Session(host="localhost")
        bf.set_network("network-studio-" + uuid.uuid4().hex)
        bf.init_snapshot(str(ROOT / "snapshot"), name="design")
        rows = bf.q.fileParseStatus().answer().frame().to_dict("records")
        issues = len(bf.q.initIssues().answer().frame())
        for device in manifest["devices"]:
            if not device.get("input"):
                checks.append(result(device, "omitted", "not-exported"))
                continue
            expected = device["input"].removeprefix("snapshot/")
            matches = [row for row in rows if row.get("File_Name") == expected]
            if len(matches) != 1:
                checks.append(result(device, "unknown", "missing-result"))
            else:
                status = str(matches[0].get("Status", ""))
                nodes = matches[0].get("Nodes") or []
                if status == "PASSED" and device["hostname"].lower() in [str(n).lower() for n in nodes]:
                    checks.append(result(device, "pass", "parsed"))
                elif status == "PASSED":
                    checks.append(result(device, "unknown", "identity-mismatch"))
                else:
                    checks.append(result(device, "fail", "parse-incomplete"))
    except Exception:
        checks = [result(device, "unknown" if device.get("input") else "omitted", "engine-unavailable" if device.get("input") else "not-exported") for device in manifest["devices"]]
        issues = None
else:
    try:
        try:
            version = subprocess.run(["containerlab", "version", "--short"], capture_output=True, check=True, timeout=10).stdout.decode("utf-8").strip()
            if 0 < len(version) <= 100 and all(32 <= ord(character) != 127 for character in version):
                engine_version = version
        except Exception:
            pass
        # Inspect only the lab identified by this topology file. Never deploy or execute device commands.
        completed = subprocess.run(["containerlab", "inspect", "--topo", str(ROOT / "network-studio.clab.yml"), "--format", "json"], capture_output=True, check=True, timeout=30)
        payload = json.loads(completed.stdout)
        if isinstance(payload, dict):
            payload = payload.get("containers", payload.get("network-studio-lab", []))
        if not isinstance(payload, list):
            raise ValueError("Unrecognized inspect output")
        for device in manifest["devices"]:
            matches = [row for row in payload if isinstance(row, dict) and row.get("name") == device.get("containerName") and row.get("lab_name") == "network-studio-lab" and isinstance(row.get("absLabPath"), str) and pathlib.Path(row["absLabPath"]).resolve() == (ROOT / "network-studio.clab.yml").resolve()]
            if len(matches) != 1:
                checks.append(result(device, "unknown", "missing-result"))
            elif matches[0].get("state") == "running" and not any(state in str(matches[0].get("status", "")).lower() for state in ("unhealthy", "starting", "exited")):
                checks.append(result(device, "pass", "container-running"))
            else:
                checks.append(result(device, "fail", "container-not-ready"))
    except Exception:
        checks = [result(device, "unknown", "engine-unavailable") for device in manifest["devices"]]

report = {"version": 1, "engine": manifest["engine"], "revision": manifest["revision"], "manifestDigest": hashlib.sha256(raw).hexdigest(), "collectedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(), "engineVersion": engine_version, "issues": issues, "checks": checks}
(ROOT / "LAB-REPORT.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
print("LAB-REPORT.json written. Results are limited to parse status or container state; inspect network traffic separately.")
`;
