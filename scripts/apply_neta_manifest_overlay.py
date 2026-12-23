#!/usr/bin/env python3
"""Add/update only the 18 reviewed Neta room/NPC native artwork rows to restored manifest.

Run after the turtle and prior manifest overlays. No network or private data.
"""
from pathlib import Path
import argparse, hashlib, json, os, tempfile
ROOT=Path(__file__).resolve().parents[1]
CONTENT=ROOT/"web/content/f269c76d1a788e3d5820c6b5822ffbcf816aabe92eff33a5d40e2207da509ff3"
MANIFEST=CONTENT/"manifest.json"
ROWS=json.loads("[{\"old\":{\"path\":\"public/art/npcs/meta.json\",\"hash\":\"0602de7691cdae3eb3146dca5dd3e36611230fe4\",\"size\":15872,\"kind\":\"art\"},\"new\":{\"path\":\"public/art/npcs/meta.json\",\"hash\":\"125182196d6fd0be66d376f307d905f3f5a4ff40\",\"size\":11984,\"kind\":\"art\"}},{\"old\":{\"path\":\"public/art/npcs/timeline.json\",\"hash\":\"34f6f2ed67b6eed7baa13544dd37ccd7f1051710\",\"size\":14323,\"kind\":\"art\"},\"new\":{\"path\":\"public/art/npcs/timeline.json\",\"hash\":\"d5c71872fa4b9eeb786c2b97baa61492eb55ea3e\",\"size\":14645,\"kind\":\"art\"}},{\"old\":{\"path\":\"public/art/rooms/index.json\",\"hash\":\"a1f8ffca7c34f36d8c03dc1de44166d5eeceabbe\",\"size\":12126,\"kind\":\"room\"},\"new\":{\"path\":\"public/art/rooms/index.json\",\"hash\":\"49e7670bb7a43eba4252c08ef200c720d15d4181\",\"size\":10556,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/npcs/121_Neta_Alala.json\",\"hash\":\"0ede7cc0f80d35fd898a64f3d7a98b884071848e\",\"size\":192088,\"kind\":\"art\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/118/room.json\",\"hash\":\"80723ed474610f31eb05495791d137d0edbbc6ac\",\"size\":4317,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/art.json\",\"hash\":\"1c628933395cf57a83805d82a335e69cbc889fa0\",\"size\":196896,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/art_bmp/scene-bg.webp\",\"hash\":\"f702cdcdc66867605541ae290f23a9a7c1b018ac\",\"size\":139032,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/art_bmp/scene-fg.webp\",\"hash\":\"2c58c9d22e3492ac3f66da5fc442c17dfc8f29dd\",\"size\":7976,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/bg.json\",\"hash\":\"a9229441d9a5b511f1968d0c0067e8e75d99e81e\",\"size\":242,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/layers/ground.a.webp\",\"hash\":\"d0f851b42ca38a779f861652dc7edb31cd6114b5\",\"size\":71080,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/layers/ground.b.webp\",\"hash\":\"015e8a96401116ce9a0e8e4919a78e4130907e30\",\"size\":65968,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/layers/overlay.a.webp\",\"hash\":\"4298197b84f19273d68fd6e6e1e90a5f615a0988\",\"size\":7218,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/layers/overlay.b.webp\",\"hash\":\"088b650baad5d3548e8b9caf98905d99f7fb9774\",\"size\":1094,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/room.json\",\"hash\":\"c66d59c35666abf73f03be9f092f36c8613a22e7\",\"size\":3986,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/v1/layers/ground.a.webp\",\"hash\":\"d0f851b42ca38a779f861652dc7edb31cd6114b5\",\"size\":71080,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/v1/layers/ground.b.webp\",\"hash\":\"015e8a96401116ce9a0e8e4919a78e4130907e30\",\"size\":65968,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/v1/layers/overlay.a.webp\",\"hash\":\"4298197b84f19273d68fd6e6e1e90a5f615a0988\",\"size\":7218,\"kind\":\"room\"}},{\"old\":null,\"new\":{\"path\":\"public/art/rooms/119/v1/layers/overlay.b.webp\",\"hash\":\"088b650baad5d3548e8b9caf98905d99f7fb9774\",\"size\":1094,\"kind\":\"room\"}}]")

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
    for rec in ROWS:
        row=rec['new'];previous=rec['old']
        p=CONTENT/row["path"].removeprefix("public/")
        b=safe_read(p);gitsha=hashlib.sha1(f"blob {len(b)}\0".encode()+b).hexdigest()
        if len(b)!=row["size"] or row["hash"] not in (gitsha,hashlib.sha1(b).hexdigest()):raise SystemExit("Native Neta artwork hash mismatch")
        if row["path"] in index:
            if index[row["path"]]!=row:
                if index[row["path"]]!=previous:raise SystemExit("Conflicting Neta manifest row")
                index[row["path"]].update(row);changed+=1
        else:
            if previous is not None:raise SystemExit("Missing expected prior Neta manifest row")
            d["files"].append(row);index[row["path"]]=row;changed+=1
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
