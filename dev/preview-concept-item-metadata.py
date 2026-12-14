#!/usr/bin/env python3
"""Dry-run the canonical Master Concept split. Never write to Filex."""
import argparse
import hashlib
import json
from pathlib import Path
import re

IDENTIFIER = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,179}")
HASH = re.compile(r"[a-f0-9]{64}")


def require(value, problem):
    if not value:
        raise ValueError(problem)


def record_id(value):
    return isinstance(value, str) and bool(IDENTIFIER.fullmatch(value))


def scan(root):
    index = json.loads((root / "meta/content.json").read_bytes())
    doc = index["document"]
    hierarchy = doc["hierarchy"]
    ids = index["sectionIds"]
    sections = index["_markdownSections"]
    require(len(ids) == len(set(ids)) and all(record_id(i) and i != "groups" for i in ids), "invalid or reserved category ID")
    require(set(ids) == set(sections), "source document list and metadata have different IDs")
    groups, records = [], {}
    placement = {}
    archived = hierarchy.get("archivedCategoryIds", [])
    require(len(archived) == len(set(archived)) and set(archived) <= set(ids), "invalid archived category IDs")
    require(len({g["id"] for g in hierarchy["groups"]}) == len(hierarchy["groups"]), "duplicate group ID")
    for group_number, group in enumerate(hierarchy["groups"]):
        identity = group["id"]
        require(record_id(identity) and isinstance(group["title"], str), "invalid group metadata")
        groups.append({ "id": identity, "title": group["title"], "order": group_number })
        for number, cid in enumerate(group["categoryIds"]):
            require(cid in sections and cid not in placement and cid not in archived, "invalid category membership")
            placement[cid] = {"groupId": identity, "groupOrder": number}
    require(set(placement) | set(archived) == set(ids), "a category has no group or archive assignment")
    archived_fields = {}
    for row in hierarchy.get("archivedItems", []):
        cid = row.get("categoryId")
        require(cid in sections, "an archived field points at an unknown category")
        archived_fields.setdefault(cid, []).append(row)
    for number, cid in enumerate(ids):
        item = sections[cid]
        body = root / cid / "content.md"
        require(body.is_file() and not body.is_symlink() and not body.parent.is_symlink(), "missing or redirected category body: " + cid)
        sha = item["sha256"]
        require(isinstance(sha, str) and HASH.fullmatch(sha) and hashlib.sha256(body.read_bytes()).hexdigest() == sha,
                "body differs from published metadata: " + cid)
        records[cid] = {
            "id": cid, "title": item["title"], "mode": item["mode"], "sha256": sha,
            "order": number, "priority": item["priority"],
            **placement.get(cid, {"groupId": None, "groupOrder": None}),
            "archived": cid in archived,
            "archiveOrder": archived.index(cid) if cid in archived else None,
            "archivedItems": archived_fields.get(cid, []),
            "sourceCatalogRevision": index["revision"],
        }
    require(sorted(records, key=lambda cid: records[cid]["order"]) == ids, "category order was not preserved")
    for group in hierarchy["groups"]:
        members = sorted((r for r in records.values() if r["groupId"] == group["id"]), key=lambda r: r["groupOrder"])
        require([r["id"] for r in members] == group["categoryIds"], "group order was not preserved")
    return groups, records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("concept", type=Path, help="path to a read-only canonical concept root")
    args = parser.parse_args()
    groups, items = scan(args.concept)
    attached = {row["groupId"] for row in items.values()}
    print(json.dumps({
        "verifiedCategoryBodies": len(items),
        "groupMetadataRecords": len(groups),
        "emptyGroupsPreserved": sum(g["id"] not in attached for g in groups),
        "archivedCategoryRecords": sum(row["archived"] for row in items.values()),
        "written": 0,
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
