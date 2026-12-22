#!/usr/bin/env python3
"""Add/update only the two reviewed native sandworm artwork rows to restored manifest.

Run after prior pet, Sunshine and lake manifest overlays. No network or private data.
"""
from pathlib import Path
import argparse, hashlib, json, os, tempfile
ROOT=Path(__file__).resolve().parents[1]
CONTENT=ROOT/"web/content/f269c76d1a788e3d5820c6b5822ffbcf816aabe92eff33a5d40e2207da509ff3"
MANIFEST=CONTENT/"manifest.json"
ROWS=json.loads("[{\"path\":\"public/art/animals/ANI_3050.json\",\"hash\":\"60a9a218d9336ce56016ea1aa0146f1eeaf5c466\",\"size\":459688,\"kind\":\"art\"},{\"path\":\"public/art/animals/lib/ANI_3050.json\",\"hash\":\"72f7c16ba6215c57dfb7d09b52244d1a191ad744\",\"size\":509926,\"kind\":\"art\"}]")
PREVIOUS=json.loads("[{\"path\":\"public/art/animals/ANI_3050.json\",\"hash\":\"102c6aa7fb5d0e301a20c2267377b0af72739a59\",\"size\":450559,\"kind\":\"art\"},{\"path\":\"public/art/animals/lib/ANI_3050.json\",\"hash\":\"897da1898ab801190a6712c550887cb66b203005\",\"size\":500588,\"kind\":\"art\"},{\"path\":\"public/art/animals/ANI_3050.json\",\"hash\":\"8a83c0eeaff36616596f38e1f7455122bfb8abdc\",\"size\":434508,\"kind\":\"art\"},{\"path\":\"public/art/animals/lib/ANI_3050.json\",\"hash\":\"c1f7b23b893aa6b11d07e15c1460780afdf0734b\",\"size\":483589,\"kind\":\"art\"}]")
def safe_read(p):
    if not p.is_file() or not p.resolve().is_relative_to(ROOT.resolve()) or any(q.is_symlink() for q in [p,*p.parents] if q!=ROOT.parent):raise SystemExit("Missing or unsafe public asset")
    return p.read_bytes()
def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--check",action="store_true");args=ap.parse_args()
    raw=safe_read(MANIFEST);d=json.loads(raw)
    if not isinstance(d.get("files"),list):raise SystemExit("Unexpected asset manifest")
    index={r["path"]:r for r in d["files"]}
    if len(index)!=len(d["files"]):raise SystemExit("Duplicate manifest paths")
    changed=0
    for row in ROWS:
        p=CONTENT/row["path"].removeprefix("public/")
        b=safe_read(p);gitsha=hashlib.sha1(f"blob {len(b)}\0".encode()+b).hexdigest()
        if len(b)!=row["size"] or gitsha!=row["hash"]:raise SystemExit("Native sandworm artwork hash mismatch")
        if row["path"] in index:
            if index[row["path"]]!=row:
                previous=[r for r in PREVIOUS if r["path"]==row["path"]]
                if index[row["path"]] not in previous:raise SystemExit("Conflicting sandworm manifest row")
                index[row["path"]].update(row);changed+=1
        else:d["files"].append(row);index[row["path"]]=row;changed+=1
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
