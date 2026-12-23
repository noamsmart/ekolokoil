#!/usr/bin/env python3
"""Apply the reviewed native sandworm continuous stationary animation.

Run after applying the corrected native sandworm artwork revision overlay.
The tracked Avatar bundle is required; the alternative Avatar bundle is optional and
patched only with exact hashes. No network,
private settings or credential access. --check validates all bundles without
writing; patching is idempotent and refuses unexpected versions.
"""
from pathlib import Path
import argparse, hashlib, json, os, tempfile
ROOT=Path(__file__).resolve().parents[1]
OPTIONAL={'Avatar-D9kdb1xq.js'}
PATCHES=json.loads("[{\"name\":\"Avatar-xWZBpWeV.js\",\"before\":\"03ea6534584a37d8086ec2cf4a3691afec86fd54a61b878055b8903497906c65\",\"after\":\"40560a511e78fae5087898f9ad4220efa9360fab500d4cb131de47bcfa6bfefd\",\"oldChars\":227036,\"newChars\":227160,\"edits\":[{\"offset\":196156,\"old\":\"\",\"new\":\",continuousIdle=Number(n.id)===3050&&!n.anim&&!this.walking\"},{\"offset\":196582,\"old\":\"\",\"new\":\"||continuousIdle\"},{\"offset\":196662,\"old\":\"\",\"new\":\"!continuousIdle&&\"},{\"offset\":196948,\"old\":\"\",\"new\":\"||continuousIdle\"},{\"offset\":197482,\"old\":\"\",\"new\":\"||continuousIdle\"}]},{\"name\":\"Avatar-D9kdb1xq.js\",\"before\":\"8452a376be1d2668c257c9de47872fb78c5c774dbaaa594e989c76535c9c0106\",\"after\":\"896b12360d100843d57c3de46edcc1d937991a62e736805f729ba4c2e633005f\",\"oldChars\":216758,\"newChars\":216882,\"edits\":[{\"offset\":186220,\"old\":\"\",\"new\":\",continuousIdle=Number(n.id)===3050&&!n.anim&&!this.walking\"},{\"offset\":186646,\"old\":\"\",\"new\":\"||continuousIdle\"},{\"offset\":186726,\"old\":\"\",\"new\":\"!continuousIdle&&\"},{\"offset\":187012,\"old\":\"\",\"new\":\"||continuousIdle\"},{\"offset\":187546,\"old\":\"\",\"new\":\"||continuousIdle\"}]}]")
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
