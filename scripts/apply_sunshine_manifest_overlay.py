#!/usr/bin/env python3
"""Update the three public room-manifest rows for the Bongo Sunshine rename.

Run after restoring reviewed release assets and the pet manifest overlay.
No network, no production access, no full manifest export.
"""
from pathlib import Path
import argparse, hashlib, json, os, tempfile

ROOT=Path(__file__).resolve().parents[1]
CONTENT=ROOT/"web/content/f269c76d1a788e3d5820c6b5822ffbcf816aabe92eff33a5d40e2207da509ff3"
MANIFEST=CONTENT/"manifest.json"
ROWS=json.loads("[{\"old\":{\"path\":\"public/art/rooms/151/room.json\",\"hash\":\"da0f88359e312a7994cacf974c49a784c4917f95\",\"size\":4978,\"kind\":\"room\"},\"new\":{\"path\":\"public/art/rooms/151/room.json\",\"hash\":\"1ded4127f017b44ac318b8d6cecf42e8a1c5d7a2\",\"size\":4993,\"kind\":\"room\"}},{\"old\":{\"path\":\"public/art/rooms/8/room.json\",\"hash\":\"ad42306a5a968a2c78c4ab99b3c93554c2d67127\",\"size\":5599,\"kind\":\"room\"},\"new\":{\"path\":\"public/art/rooms/8/room.json\",\"hash\":\"6aff420757243378173779bac74b1ebb481c54c0\",\"size\":5614,\"kind\":\"room\"}},{\"old\":{\"path\":\"public/art/rooms/tutorial_106/room.json\",\"hash\":\"a9bad349223993a3edc50fd7a78f10a8d608d1ec\",\"size\":6299,\"kind\":\"room\"},\"new\":{\"path\":\"public/art/rooms/tutorial_106/room.json\",\"hash\":\"07f74008698daacb4eeab1404342a87a8e64cb69\",\"size\":6314,\"kind\":\"room\"}}]")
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
        b=safe_read(p);gitsha=hashlib.sha1(f"blob {len(b)}\0".encode()+b).hexdigest()
        if len(b)!=new["size"] or gitsha!=new["hash"]:raise SystemExit("Room artwork metadata disagrees with tracked file")
        i=index[key]
        if d["files"][i]==new:continue
        if d["files"][i]!=old:raise SystemExit("Conflicting native room manifest row")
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
