#!/usr/bin/env python3
"""Read-only rehearsal of the common Markdown document metadata contract."""
from collections import Counter
import argparse
import json
from pathlib import Path
import re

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
    if set(row) not in ({"id", "title", "updatedAt"}, {"id", "title", "updatedAt", "options"}):
        return False
    if (not isinstance(row["id"], str) or not ID.fullmatch(row["id"])
            or not nonempty(row["title"]) or type(row["updatedAt"]) is not int
            or not 0 <= row["updatedAt"] <= MAX_INTEGER):
        return False
    opt = row.get("options", {})
    if type(opt) is not dict or "options" in row and not opt:
        return False
    if not set(opt) <= DOMAIN_KEYS[kind] | (LINEAGE if kind != "concept" else set()):
        return False
    for key, value in opt.items():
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


def project(kind, path):
    legacy = json.loads(path.read_bytes())
    if kind == "concept":
        need(valid(kind, legacy) and legacy["id"] == path.parent.name, "invalid flat concept: " + str(path))
        return legacy
    need(legacy.get("schemaVersion") == CONTRACT and legacy.get("projectId") == "binari", "invalid legacy document envelope")
    need(set(legacy) <= {"schemaVersion", "projectId", "storyId", "title"} | LINEAGE | LEGACY_CATEGORY_KEYS[kind],
         "unreviewed fields must not disappear: " + str(path))
    identity = path.parent.parent.name
    need(legacy.get("storyId") == identity, "document ID differs from its folder: " + str(path))
    row = {"id": identity, "title": legacy["title"], "updatedAt": path.stat().st_mtime_ns // 1_000_000}
    options = {key: legacy[key] for key in sorted(LINEAGE & legacy.keys())}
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
    args = parser.parse_args()
    categories = {"concept": sorted(args.flat_concept.glob("*/metadata.json")),
                  **{kind: sorted((args.project / root).glob("*/overview/metadata.json")) for kind, root in ROOTS.items()}}
    counts, options = {}, {}
    for kind, paths in categories.items():
        rows = [project(kind, path) for path in paths]
        counts[kind] = len(rows)
        options[kind] = dict(Counter(key for row in rows for key in row.get("options", {})))
    print(json.dumps({"verified": counts, "options": options, "written": 0}, ensure_ascii=False))


if __name__ == "__main__":
    main()
