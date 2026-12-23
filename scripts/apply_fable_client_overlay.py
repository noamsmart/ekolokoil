#!/usr/bin/env python3
"""Apply the reviewed native fable room navigation revision.

Run after the collection/science client overlay.
The tracked MapPanel is required; the alternative MapPanel is optional and
patched only with exact hashes. No network,
private settings or credential access. --check validates all bundles without
writing; patching is idempotent and refuses unexpected versions.
"""
from pathlib import Path
import argparse, hashlib, json, os, tempfile
ROOT=Path(__file__).resolve().parents[1]
OPTIONAL={'WorldScene-CENhCxDd.js'}
PATCHES=json.loads("[{\"name\":\"WorldScene-QVaL0L0k.js\",\"before\":\"0455e6e570525389d5273708b36333544036c03110adbba30299c09360d434f0\",\"after\":\"4662f76011f365894c61f0ae61df74219ab2bc5feb93bf2389aa65288f7eb147\",\"oldChars\":426937,\"newChars\":427145,\"edits\":[{\"offset\":6107,\"old\":\"1\",\"new\":\"2\"},{\"offset\":261370,\"old\":\"\",\"new\":\"waterEvent`&&t.page===`world_room_links/waterEventGallery/index.html`&&[`unavailable`,`page`].includes(t.do))t={...t,do:`url`,url:`https://ekolokoil.com/fun/tortoise-hare`,tag:`tortoise_hare`};if(t&&t.tag===`\"},{\"offset\":315508,\"old\":\"1\",\"new\":\"2\"}]},{\"name\":\"WorldScene-CENhCxDd.js\",\"before\":\"5f89861eca8521e492edbb7ab11b9ba318f28d442da784736b9da75417e7711b\",\"after\":\"82290b66d7b943647c8a7d18bf22282e96c8a0d9cde457553635ecdc8116bd85\",\"oldChars\":398044,\"newChars\":398252,\"edits\":[{\"offset\":6466,\"old\":\"1\",\"new\":\"2\"},{\"offset\":239716,\"old\":\"\",\"new\":\"waterEvent`&&t.page===`world_room_links/waterEventGallery/index.html`&&[`unavailable`,`page`].includes(t.do))t={...t,do:`url`,url:`https://ekolokoil.com/fun/tortoise-hare`,tag:`tortoise_hare`};if(t&&t.tag===`\"},{\"offset\":290547,\"old\":\"1\",\"new\":\"2\"}]}]")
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
