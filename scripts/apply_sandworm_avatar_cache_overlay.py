#!/usr/bin/env python3
"""Apply the reviewed native sandworm artwork revision.

Run after restoring the corrected native sandworm artwork.
The tracked MapPanel is required; the alternative MapPanel is optional and
patched only with exact hashes. No network,
private settings or credential access. --check validates all bundles without
writing; patching is idempotent and refuses unexpected versions.
"""
from pathlib import Path
import argparse, hashlib, json, os, tempfile
ROOT=Path(__file__).resolve().parents[1]
OPTIONAL={'Avatar-D9kdb1xq.js'}
PATCHES=json.loads("[{\"name\":\"Avatar-xWZBpWeV.js\",\"before\":\"2627a41276ef1bbff5297d9a1a18bc23ed8c4836c9b8c72ec306b7937518a9ee\",\"after\":\"03ea6534584a37d8086ec2cf4a3691afec86fd54a61b878055b8903497906c65\",\"oldChars\":226990,\"newChars\":227036,\"edits\":[{\"offset\":187667,\"old\":\"\",\"new\":\"+(Number(e)===3050?`?rev=a447cb725a746f47`:``)\"}],\"intermediate\":{\"name\":\"Avatar-xWZBpWeV.js\",\"before\":\"ee88568e175091ac28924a16e1c1545f1fae3b44020ddbe31b4cce7886e2e3aa\",\"after\":\"03ea6534584a37d8086ec2cf4a3691afec86fd54a61b878055b8903497906c65\",\"oldChars\":227036,\"newChars\":227036,\"edits\":[{\"offset\":187692,\"old\":\"c3058d1c8a8b7be8\",\"new\":\"a447cb725a746f47\"}]}},{\"name\":\"Avatar-D9kdb1xq.js\",\"before\":\"1f4c3d12ec8961b7900a491321f2342261d1d38524379d6e28af3ee23cf2a8b5\",\"after\":\"8452a376be1d2668c257c9de47872fb78c5c774dbaaa594e989c76535c9c0106\",\"oldChars\":216712,\"newChars\":216758,\"edits\":[{\"offset\":177731,\"old\":\"\",\"new\":\"+(Number(e)===3050?`?rev=a447cb725a746f47`:``)\"}],\"intermediate\":{\"name\":\"Avatar-D9kdb1xq.js\",\"before\":\"d6a7f2ec976a831c127334132cb8fa81ec52b624ae7f0533575338b85e75d16f\",\"after\":\"8452a376be1d2668c257c9de47872fb78c5c774dbaaa594e989c76535c9c0106\",\"oldChars\":216758,\"newChars\":216758,\"edits\":[{\"offset\":177756,\"old\":\"c3058d1c8a8b7be8\",\"new\":\"a447cb725a746f47\"}]}}]")
def digest(b):return hashlib.sha256(b).hexdigest()
def safe_read(p):
    if not p.is_file() or not p.resolve().is_relative_to(ROOT.resolve()) or any(q.is_symlink() for q in [p,*p.parents] if q!=ROOT.parent):
        raise SystemExit("Missing or unsafe reviewed client bundle")
    return p.read_bytes()
def atomic(p,b):
    temp=None
    try:
        with tempfile.NamedTemporaryFile(dir=p.parent,delete=False) as f:temp=Path(f.name);f.write(b)
        os.chmod(temp,p.stat().st_mode&0o777);os.replace(temp,p)
    finally:
        if temp is not None:temp.unlink(missing_ok=True)
def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--check",action="store_true");args=ap.parse_args()
    results=[];writes=[]
    for record in PATCHES:
        p=ROOT/"web/assets"/record["name"]
        if record["name"] in OPTIONAL and not p.exists() and not p.is_symlink():
            results.append({"name":record["name"],"missingOptional":True});continue
        original=safe_read(p)
        before=digest(original)
        if before==record["after"]:
            results.append({"name":record["name"],"sha256":before,"alreadyApplied":True});continue
        if before==record["intermediate"]["before"]:record=record["intermediate"]
        if before!=record["before"]:raise SystemExit(f"Unexpected bundle version for {p.name}; restore the verified prior source and apply earlier overlays")
        s=original.decode("utf-8")
        if len(s)!=record["oldChars"]:raise SystemExit("Client baseline character count mismatch")
        for e in reversed(record["edits"]):
            o=e["offset"];old=e["old"];new=e["new"]
            if s[o:o+len(old)]!=old:raise SystemExit("Client edit context mismatch")
            s=s[:o]+new+s[o+len(old):]
        b=s.encode("utf-8")
        if len(s)!=record["newChars"] or digest(b)!=record["after"]:raise SystemExit("Patched client checksum mismatch; no writes")
        results.append({"name":record["name"],"sha256":record["after"],"alreadyApplied":False})
        writes.append((p,b))
    if not args.check:
        for p,b in writes:atomic(p,b)
    print(json.dumps({"bundles":results,"checkOnly":args.check}))
if __name__=="__main__":main()
