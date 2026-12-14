#!/usr/bin/env python3
"""Verify the common Markdown metadata and optionally stage a separate copy."""
from collections import Counter, defaultdict
import argparse
import hashlib
import json
from pathlib import Path
import re
import sqlite3

ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
OFFICIAL = re.compile(r"request\.official\.[0-9a-f]{64}")
SHA = re.compile(r"[0-9a-f]{64}")
MAX_INTEGER = 2**53-1
CONTRACT = "ngs.story-metadata.v1"
DOMAIN_KEYS = {
    "concept": set(),
    "story": {"references", "propDocumentReferences", "backgroundReferences"},
    "character": {"kind", "base", "category", "sourceNpcId", "imageNpcIds"},
    "prop": {"imagePropIds"},
}
LINEAGE = {"revision", "officialRequestId", "intent", "markdownSha256"}
REQUIRED = {"id", "title", "updatedAt"} | LINEAGE
LEGACY_CATEGORY_KEYS = {
    "story": DOMAIN_KEYS["story"],
    "character": {"character"},
    "prop": {"propDocument"},
}
ROOTS = {"story": "stories", "character": "character-plans", "prop": "prop-documents"}


def need(condition, description):
    if not condition:
        raise ValueError(description)


def nonempty(value):
    return isinstance(value, str) and bool(value.strip())


def valid(kind, row):
    if kind not in DOMAIN_KEYS or type(row) is not dict:
        return False
    if set(row) not in (REQUIRED, REQUIRED | {"options"}):
        return False
    if (not isinstance(row["id"], str) or not ID.fullmatch(row["id"])
            or not nonempty(row["title"]) or type(row["updatedAt"]) is not int
            or not 0 <= row["updatedAt"] <= MAX_INTEGER):
        return False
    opt = row.get("options", {})
    if type(opt) is not dict or "options" in row and not opt:
        return False
    if not set(opt) <= DOMAIN_KEYS[kind]:
        return False
    for key, value in {**opt, **{key: row[key] for key in LINEAGE}}.items():
        if key == "revision" and (type(value) is not int or not 1 <= value <= MAX_INTEGER):
            return False
        if key == "officialRequestId" and (not isinstance(value, str) or not OFFICIAL.fullmatch(value)):
            return False
        if key == "markdownSha256" and (not isinstance(value, str) or not SHA.fullmatch(value)):
            return False
        if key in ("intent", "kind", "category", "sourceNpcId") and not nonempty(value):
            return False
        if key in ("imageNpcIds", "imagePropIds", "propDocumentReferences", "backgroundReferences") and (
            type(value) is not list or not all(isinstance(id, str) and ID.fullmatch(id) for id in value)
            or len(set(value)) != len(value)
        ):
            return False
        if key == "references" and (
            type(value) is not list or any(type(ref) is not dict or set(ref) != {"id", "kind"} or
                not nonempty(ref["kind"]) or not isinstance(ref["id"], str) or not ID.fullmatch(ref["id"]) for ref in value)
        ):
            return False
        # Character base, if present on a future overview, is a pinned reference.
        if key == "base" and type(value) is not dict:
            return False
    return True


def concept_provenance(root, planner):
    # Bind the published body, durable Filex receipt, and completed Planner task.
    # A task without a matching committed Filex receipt is not source provenance.
    index = json.loads((root / "meta/content.json").read_bytes())
    sections = index["_markdownSections"]
    with sqlite3.connect(planner.resolve(strict=True).as_uri()+"?mode=ro", uri=True) as db:
        db.row_factory = sqlite3.Row
        tasks = {row["task_id"]:row for row in db.execute("""
            SELECT r.official_request_id,r.payload,t.task_id,t.updated_at
            FROM workflow_runs r JOIN workflow_tasks t USING(official_request_id)
            WHERE r.project_id='binari' AND r.request_type='concept.category.workflow' AND
                  t.status='completed' AND t.task_key IN ('category_generate','category_publish')
        """)}
    all_saves = defaultdict(list)
    for path in (root / ".requests").glob("*.json"):
        receipt = json.loads(path.read_bytes())
        cid = receipt.get("categoryId")
        task = tasks.get(receipt.get("requestId"))
        if (cid not in sections or task is None or receipt.get("status") != "committed"
                or not isinstance(receipt.get("markdownSha256"), str) or not SHA.fullmatch(receipt["markdownSha256"])):
            continue
        payload = json.loads(task["payload"])
        if payload.get("categoryId") == cid:
            all_saves[cid].append((task, payload, receipt["markdownSha256"]))
    out = {}
    for cid, current in sections.items():
        matches = [entry for entry in all_saves[cid] if entry[2] == current["sha256"]]
        need(matches, "no exact completed request for Concept: " + cid)
        task, payload, _ = max(matches, key=lambda entry: (entry[0]["updated_at"], entry[0]["task_id"]))
        intent = (payload.get("requirements") or payload.get("outline") or "").strip()
        if not intent:
            need(payload.get("operation") == "migrate", "request intent is missing: " + cid)
            intent = "기존 ‘" + current["title"] + "’ 기준을 유지해 Markdown 문서로 이관"
        receipts = {entry[0]["official_request_id"] for entry in all_saves[cid] if entry[0]["updated_at"] <= task["updated_at"]}
        out[cid] = {"officialRequestId": task["official_request_id"],"revision":len(receipts),
                    "intent":intent,"updatedAt":task["updated_at"]}
    return out


def project(kind, path, provenance):
    legacy = json.loads(path.read_bytes())
    if kind == "concept":
        need(set(legacy)=={"id","title","updatedAt"} and legacy["id"]==path.parent.name
             and legacy["id"] in provenance, "invalid flat concept: " + str(path))
        body = (path.parent / "content.md").read_bytes()
        row = {**legacy, **provenance[legacy["id"]], "markdownSha256":hashlib.sha256(body).hexdigest()}
        need(valid(kind,row), "invalid common Concept metadata: " + str(path))
        return row
    need(legacy.get("schemaVersion") == CONTRACT and legacy.get("projectId") == "binari", "invalid legacy document envelope")
    need(set(legacy) <= {"schemaVersion", "projectId", "storyId", "title"} | LINEAGE | LEGACY_CATEGORY_KEYS[kind],
         "unreviewed fields must not disappear: " + str(path))
    identity = path.parent.parent.name
    need(legacy.get("storyId") == identity, "document ID differs from its folder: " + str(path))
    row = {"id": identity, "title": legacy["title"], "updatedAt": path.stat().st_mtime_ns // 1_000_000}
    row.update({key:legacy[key] for key in sorted(LINEAGE & legacy.keys())})
    options = {}
    category = legacy if kind == "story" else legacy["character" if kind == "character" else "propDocument"]
    if kind != "story":
        need(set(category) <= DOMAIN_KEYS[kind], "unreviewed category options: " + str(path))
    options.update({key: category[key] for key in sorted(DOMAIN_KEYS[kind] & category.keys()) if category[key] is not None})
    if options:
        row["options"] = options
    need(valid(kind, row), "invalid common document metadata: " + str(path))
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path, help="canonical project root; read only")
    parser.add_argument("--flat-concept", required=True, type=Path, help="previously prepared catalog-free copy")
    parser.add_argument("--planner", required=True, type=Path, help="read-only Planner database for provenance recovery")
    parser.add_argument("--output", type=Path, help="optional new staging tree, never under the originals")
    args = parser.parse_args()
    source, concepts = args.project.resolve(strict=True), args.flat_concept.resolve(strict=True)
    provenance = concept_provenance(source/"concept",args.planner)
    categories = {"concept": sorted(concepts.glob("*/metadata.json")),
                  **{kind: sorted((source / root).glob("*/overview/metadata.json")) for kind, root in ROOTS.items()}}
    counts, options, staged = {}, {}, []
    for kind, paths in categories.items():
        rows = [project(kind,path,provenance) for path in paths]
        counts[kind] = len(rows)
        options[kind] = dict(Counter(key for row in rows for key in row.get("options", {})))
        for path, row in zip(paths,rows):
            relative = Path("concept")/path.parent.name if kind=="concept" else path.parent.relative_to(source)
            body_name = "content.md" if kind=="concept" else "story.md" if kind=="story" else "overview.md"
            body=(path.parent/body_name).read_bytes()
            need(hashlib.sha256(body).hexdigest()==row["markdownSha256"], "published body hash mismatch: "+str(relative))
            staged.append((relative,row,body_name,body))
    if args.output:
        target=args.output.resolve()
        need(all(target!=root and root not in target.parents and target not in root.parents for root in (source,concepts)),
             "output overlaps a source tree")
        target.mkdir(mode=0o700)
        for relative,row,body_name,body in staged:
            owner=target/relative
            owner.mkdir(mode=0o700,parents=True,exist_ok=False)
            (owner/"metadata.json").write_text(json.dumps(row,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
            (owner/body_name).write_bytes(body)
    print(json.dumps({"verified": counts, "conceptExactOfficialRequests":len(provenance), "options": options, "staged":len(staged) if args.output else 0, "writtenToSource": 0}, ensure_ascii=False))


if __name__ == "__main__":
    main()
