#!/usr/bin/env python3
"""Update the single reviewed native quest icon artwork manifest row.

Run after restoring reviewed release assets and the science manifest overlay.
No network, no production access, no full manifest export.
"""
from pathlib import Path
import argparse, hashlib, json, os, tempfile

ROOT=Path(__file__).resolve().parents[1]
CONTENT=ROOT/"web/content/f269c76d1a788e3d5820c6b5822ffbcf816aabe92eff33a5d40e2207da509ff3"
MANIFEST=CONTENT/"manifest.json"
ROWS=json.loads("[{\"old\":{\"path\":\"public/art/ui/questGroupImages.json\",\"hash\":\"b42f3d7ce2a68faaeb6891b4f556f8e98ec999fa\",\"size\":1151844,\"kind\":\"panel\"},\"new\":{\"path\":\"public/art/ui/questGroupImages.json\",\"hash\":\"bf7a3f92a1755c239cf1ac3ab4cc7a0c7bcc9948\",\"size\":1173671,\"kind\":\"panel\"}}]")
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
        if key not in index:raise SystemExit("Required native icon row missing")
        p=CONTENT/key.removeprefix("public/")
        b=safe_read(p);gitsha=hashlib.sha1(f"blob {len(b)}\0".encode()+b).hexdigest()
        if len(b)!=new["size"] or gitsha!=new["hash"]:raise SystemExit("Quest icon artwork metadata disagrees with tracked file")
        i=index[key]
        if d["files"][i]==new:continue
        if d["files"][i]!=old:raise SystemExit("Conflicting native icon manifest row")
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
