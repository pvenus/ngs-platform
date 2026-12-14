#!/usr/bin/env python3
"""Verify all prepared copies before emitting an inactive reference map; no writes."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sqlite3

OFFICIAL = re.compile(r"request\.official\.[a-f0-9]{64}")
PATH_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
SHA = re.compile(r"[a-f0-9]{64}")


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def need(value, error):
    if not value:
        raise ValueError(error)


def verify(root, manifest, planner):
    current = json.loads((root / "meta/content.json").read_bytes())
    need(manifest.get("state") == "prepared-not-submitted" and type(manifest.get("requests")) is list,
         "prepared copy manifest missing")
    payloads = {}
    for row in manifest["requests"]:
        payload=row["payload"]
        cid=payload["categoryId"]
        need(row["requestType"]=="concept.category.workflow" and payload["operation"]=="copy" and
             isinstance(cid,str) and PATH_ID.fullmatch(cid) and cid not in payloads, "invalid prepared copy")
        payloads[cid]=payload
    need(payloads and set(payloads)==set(current["sectionIds"]), "copy plan does not cover the legacy catalog exactly")
    mapping={}
    with sqlite3.connect(planner.resolve(strict=True).as_uri()+"?mode=ro",uri=True) as db:
        for cid,payload in payloads.items():
            source={"id":cid,"title":payload["title"],"revision":payload["sourceRevision"],"markdownSha256":payload["sourceMarkdownSha256"]}
            need(SHA.fullmatch(source["markdownSha256"]) and sha((root/cid/"content.md").read_bytes())==source["markdownSha256"],
                 "source changed after copy plan: "+cid)
            label=sha(encoded({"id":cid,"revision":source["revision"]}))
            proof_path=root/".markdown-copies"/(label+".json")
            need(proof_path.is_file() and not proof_path.is_symlink(),"copy not confirmed: "+cid)
            proof=json.loads(proof_path.read_bytes())
            need(proof.get("status")=="committed" and proof.get("source")==source,"copy proof mismatch: "+cid)
            meta=proof["metadata"]
            oid=meta.get("id")
            need(isinstance(oid,str) and OFFICIAL.fullmatch(oid) and oid not in mapping.values()
                 and meta["officialRequestId"]==oid and meta["revision"]==1 and meta["title"]==source["title"]
                 and meta["markdownSha256"]==source["markdownSha256"],"copy metadata mismatch: "+cid)
            folder=root/oid
            need(folder.is_dir() and not folder.is_symlink()
                 and json.loads((folder/"metadata.json").read_bytes())==meta
                 and sha((folder/"content.md").read_bytes())==source["markdownSha256"],"copy bytes mismatch: "+cid)
            record=db.execute("""SELECT r.payload,t.result_ref FROM workflow_runs r JOIN workflow_tasks t USING(official_request_id)
                WHERE r.official_request_id=? AND r.project_id='binari' AND r.request_type='concept.category.workflow'
                AND t.task_key='category_copy' AND t.status='completed'""",(oid,)).fetchone()
            need(record is not None and json.loads(record[0])==payload and record[1]==f"binari/concept/{oid}/metadata.json",
                 "Planner did not confirm the exact copy: "+cid)
            mapping[cid]=oid
    return mapping


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("concept",type=Path)
    parser.add_argument("--manifest",type=Path,required=True)
    parser.add_argument("--planner",type=Path,required=True)
    args=parser.parse_args()
    print(json.dumps(verify(args.concept,json.loads(args.manifest.read_bytes()),args.planner),ensure_ascii=False,sort_keys=True))


if __name__=="__main__":
    main()
