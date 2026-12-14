#!/usr/bin/env python3
"""Verify and optionally build a new flat Master Concept copy; never modify the source."""
import argparse
import hashlib
import json
from pathlib import Path
import re

ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
HASH = re.compile(r"[a-f0-9]{64}")
MARKER = re.compile(rb"<!-- ngs/(?:category|field):\{.*\} -->")
FENCE_OPEN = re.compile(rb" {0,3}(`{3,})[^`]*")
FENCE_CLOSE = re.compile(rb" {0,3}(`{3,})[ \t]*")


def require(value, problem):
    if not value:
        raise ValueError(problem)


def plain_markdown(body):
    result, fence = [], 0
    for line in body.splitlines(keepends=True):
        text = line.rstrip(b"\r\n")
        if fence:
            close = FENCE_CLOSE.fullmatch(text)
            if close and len(close[1]) >= fence:
                fence = 0
        else:
            if MARKER.fullmatch(text):
                continue
            opening = FENCE_OPEN.fullmatch(text)
            if opening:
                fence = len(opening[1])
        result.append(line)
    return b"".join(result)


def scan(root):
    index_path = root / "meta/content.json"
    index_bytes = index_path.read_bytes()
    index = json.loads(index_bytes)
    ids = index["sectionIds"]
    sections = index["_markdownSections"]
    require(len(ids) == len(set(ids)) and all(isinstance(i, str) and ID.fullmatch(i) and i != "meta" for i in ids),
            "invalid or reserved category ID")
    require(set(ids) == set(sections), "source document list and metadata have different IDs")
    hierarchy = index["document"].get("hierarchy", {})
    # No current archived items. On other installations, don't accidentally
    # resurrect any archived item or silently strip its recovery information.
    require(not hierarchy.get("archivedCategoryIds") and not hierarchy.get("archivedItems"),
            "source has archived data; review archive preservation before cutover")
    records, normalized = {}, 0
    for cid in ids:
        item = sections[cid]
        path = root / cid / "content.md"
        require(path.is_file() and not path.is_symlink() and not path.parent.is_symlink(), "missing or redirected body: " + cid)
        before = path.stat()
        body = path.read_bytes()
        after = path.stat()
        require((before.st_ino, before.st_mtime_ns, before.st_size) == (after.st_ino, after.st_mtime_ns, after.st_size),
                "source changed during preview: " + cid)
        sha = item["sha256"]
        require(isinstance(sha, str) and HASH.fullmatch(sha) and hashlib.sha256(body).hexdigest() == sha,
                "body differs from published metadata: " + cid)
        require(isinstance(item["title"], str) and item["title"].strip() and item["mode"] in ("structured", "authored"),
                "invalid published category: " + cid)
        cleaned = plain_markdown(body) if item["mode"] == "structured" else body
        require(bool(cleaned.strip()), "normalization would leave an empty body: " + cid)
        normalized += (cleaned != body)
        records[cid] = ({"id": cid, "title": item["title"], "updatedAt": before.st_mtime_ns // 1_000_000}, cleaned)
    require(index_path.read_bytes() == index_bytes, "catalog changed during preview")
    return records, normalized


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("concept", type=Path)
    parser.add_argument("--output", type=Path, help="optional new sibling staging folder; must not exist")
    args = parser.parse_args()
    source = args.concept.resolve(strict=True)
    records, normalized = scan(source)
    if args.output:
        target = args.output.resolve()
        require(target != source and source not in target.parents and target not in source.parents, "output overlaps source")
        target.mkdir(mode=0o700)
        for cid, (meta, body) in records.items():
            directory = target / cid
            directory.mkdir(mode=0o700)
            (directory / "metadata.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            (directory / "content.md").write_bytes(body)
    print(json.dumps({"verified": len(records), "markersRemovedFrom": normalized,
                      "staged": len(records) if args.output else 0, "writtenToSource": 0}))


if __name__ == "__main__":
    main()
