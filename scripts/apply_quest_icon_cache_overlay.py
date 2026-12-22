#!/usr/bin/env python3
"""Apply the reviewed native quest icon cache-revision edits.

Run after restoring the approved quest icon artwork and prior client overlays.
The tracked MapPanel is required; the alternative MapPanel is optional and
patched only with exact hashes. No network,
private settings or credential access. --check validates all bundles without
writing; patching is idempotent and refuses unexpected versions.
"""
from pathlib import Path
import argparse, hashlib, json, os, tempfile
ROOT=Path(__file__).resolve().parents[1]
OPTIONAL={'MapPanel-CtOLZ7Ug.js'}
PATCHES=json.loads("[{\"name\":\"MapPanel-DcnhXi3a.js\",\"before\":\"a7c7ca2c910bd0cd6b181259bcf785e28a371871c402ec039162a0f5cf304314\",\"after\":\"7e4cec487719580b456e7b1ccee6993a6fb2f0a3002bffd9e72ccd1f74686855\",\"edits\":[{\"offset\":61119,\"old\":\"\",\"new\":\"?rev=77e7d9f8cc37cace\"}],\"oldChars\":164276,\"newChars\":164297},{\"name\":\"MapPanel-CtOLZ7Ug.js\",\"before\":\"f6d039eeebefef49157e090bdbd801c0a603103b218b9a152d9bf238621c6176\",\"after\":\"fcbb122d2ceaf797bb560ceb8bf6bb97713461d8bb7cc5d4846cba1a6c56ac34\",\"edits\":[{\"offset\":57892,\"old\":\"\",\"new\":\"?rev=77e7d9f8cc37cace\"}],\"oldChars\":108594,\"newChars\":108615}]")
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
