#!/usr/bin/env python3
"""Update the two public room-manifest rows for hidden lake portals and final education links.

Run after the lake manifest overlay; this validates the same final education room rows.
No network, no production access, no full manifest export.
"""
from pathlib import Path
import argparse, hashlib, json, os, tempfile

ROOT=Path(__file__).resolve().parents[1]
CONTENT=ROOT/"web/content/f269c76d1a788e3d5820c6b5822ffbcf816aabe92eff33a5d40e2207da509ff3"
MANIFEST=CONTENT/"manifest.json"
ROWS=json.loads("[{\"old\":{\"path\":\"public/art/rooms/220/room.json\",\"hash\":\"d9857646320b91f710204b627ad7ab881741ed98\",\"size\":2635,\"kind\":\"room\"},\"previous\":[{\"path\":\"public/art/rooms/220/room.json\",\"hash\":\"d9857646320b91f710204b627ad7ab881741ed98\",\"size\":2635,\"kind\":\"room\"},{\"path\":\"public/art/rooms/220/room.json\",\"hash\":\"a2e64997bf7c25feef4cdf17c95158d99c5a7507\",\"size\":1331,\"kind\":\"room\"},{\"path\":\"public/art/rooms/220/room.json\",\"hash\":\"6c04348ddf9475e8b9b3e711a5ea1330533fb39a\",\"size\":1343,\"kind\":\"room\"}],\"new\":{\"path\":\"public/art/rooms/220/room.json\",\"hash\":\"8ae13715b8f99b284cffdb08eedd5796a658a8cb\",\"size\":1338,\"kind\":\"room\"}},{\"old\":{\"path\":\"public/art/rooms/5/room.json\",\"hash\":\"1c00a5e4f5c651bea4c2152f030992ab1d734e3a\",\"size\":5994,\"kind\":\"room\"},\"previous\":[{\"path\":\"public/art/rooms/5/room.json\",\"hash\":\"1c00a5e4f5c651bea4c2152f030992ab1d734e3a\",\"size\":5994,\"kind\":\"room\"},{\"path\":\"public/art/rooms/5/room.json\",\"hash\":\"bf1d32a1c7d8e2de49a6ab94f2b54e7c2bb15687\",\"size\":5547,\"kind\":\"room\"},{\"path\":\"public/art/rooms/5/room.json\",\"hash\":\"c198aaf5990d50ae8dbbf50412af641050985722\",\"size\":5547,\"kind\":\"room\"}],\"new\":{\"path\":\"public/art/rooms/5/room.json\",\"hash\":\"559357c9c50c955b1da18cab694b646ebd355728\",\"size\":5530,\"kind\":\"room\"}}]")
def safe_read(path):
    if not path.is_file() or not path.resolve().is_relative_to(ROOT.resolve()) or any(p.is_symlink() for p in [path,*path.parents] if p!=ROOT.parent):
        raise SystemExit("Missing or unsafe public asset")
    return path.read_bytes()
def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--check",action="store_true");args=ap.parse_args()
    raw=safe_read(MANIFEST);d=json.loads(raw)
    if not isinstance(d.get("files"),list):raise SystemExit("Unexpected asset manifest")
    index={r["path"]:i for i,r in enumerate(d["files"])}
    if len(index)!=len(d["files"]):raise SystemExit("Duplicate asset paths")
    changed=0
    for row in ROWS:
        old,new=row["old"],row["new"];key=new["path"]
        if key not in index:raise SystemExit("Required native room row missing")
        p=CONTENT/key.removeprefix("public/")
        b=safe_read(p);gitsha=hashlib.sha1(b).hexdigest()  # Final released education room rows use raw SHA1.
        if len(b)!=new["size"] or gitsha!=new["hash"]:raise SystemExit("Room artwork metadata disagrees with tracked file")
        i=index[key]
        if d["files"][i]==new:continue
        if d["files"][i] not in row["previous"]:raise SystemExit("Conflicting native room manifest row")
        d["files"][i]=new;changed+=1
    result=json.dumps(d,ensure_ascii=False,separators=(",",":")).encode() if changed else raw
    if changed and not args.check:
        tmp=None
        try:
            with tempfile.NamedTemporaryFile(dir=MANIFEST.parent,delete=False) as f:tmp=Path(f.name);f.write(result)
            os.chmod(tmp,MANIFEST.stat().st_mode&0o777);os.replace(tmp,MANIFEST)
        finally:
            if tmp is not None:tmp.unlink(missing_ok=True)
    print(json.dumps({"updatedRows":changed,"manifestSha256":hashlib.sha256(result).hexdigest(),"checkOnly":args.check}))
if __name__=="__main__":main()
