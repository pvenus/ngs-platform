#!/usr/bin/env python3
"""Prepare, but never submit, exact Master Concept copy requests."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import uuid


def prepare(root):
    path = root / "meta/content.json"
    before = path.read_bytes()
    metadata = json.loads(before)
    tasks = []
    for source_id in metadata["sectionIds"]:
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}",source_id):
            raise ValueError("bad source id")
        row = metadata["_markdownSections"][source_id]
        body = root/source_id/"content.md"
        digest = hashlib.sha256(body.read_bytes()).hexdigest()
        if digest!=row["sha256"]:
            raise ValueError("source digest mismatch: "+source_id)
        revision = row.get("revision",metadata["revision"])
        key = uuid.uuid5(uuid.NAMESPACE_URL,f"binari/ConceptCopy/{source_id}/{revision}/{digest}")
        tasks.append({"requestType":"concept.category.workflow","idempotencyKey":str(key),
            "payload":{"schemaVersion":"ngs.concept-category-workflow.v1","projectId":"binari","operation":"copy",
                       "categoryId":source_id,"title":row["title"],"groupId":None,"outline":"","requirements":"",
                       "sourceRevision":revision,"sourceMarkdownSha256":digest}})
    if path.read_bytes()!=before or len({t["idempotencyKey"] for t in tasks})!=len(tasks):
        raise ValueError("source changed or duplicate admin IDs")
    return tasks


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("concept",type=Path)
    p.add_argument("--manifest",type=Path,help="optional NEW file for unpublished request envelopes")
    args=p.parse_args()
    source=args.concept.resolve(strict=True)
    tasks=prepare(source)
    if args.manifest:
        target=args.manifest.resolve()
        if target==source or source in target.parents:
            raise ValueError("manifest must be outside the source")
        with target.open("x",encoding="utf-8") as stream:
            json.dump({"state":"prepared-not-submitted","requests":tasks},stream,ensure_ascii=False,indent=2)
    print(json.dumps({"requestsPrepared":len(tasks),"requestsSubmitted":0,"documentsChanged":0}))


if __name__=="__main__":
    main()
