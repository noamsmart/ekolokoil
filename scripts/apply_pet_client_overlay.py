#!/usr/bin/env python3
"""Apply only the reviewed public pet client/asset-manifest overlay after restore.

No network, account data or configuration reads. Run in the extracted sanitized
source directory, never on a live server. --check validates without writing.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "web/content/f269c76d1a788e3d5820c6b5822ffbcf816aabe92eff33a5d40e2207da509ff3"
CLIENT = ROOT / "web/assets/TsWorld-CKGfZmOi.js"
MANIFEST = CONTENT / "manifest.json"
CLIENT_OLD_SHA = "df5dc884a8fa2a103fb68e1608f3cfd1fddc42addf3553cc7458126c683c638b"
CLIENT_NEW_SHA = "0195de8f903259a073895b86be486b894389db9c85f6f9fe1354a3d346f71cf5"
OLD = "o.gamePrice)??15))})}),e.animalButClick=()=>{var t,n,i;if((t=e.tradeGuard)!=null&&t.call(e))return;let a=r.me,o=(n=e.myAnimal)==null?void 0:n.kind;if(o===`panel`){var s;if(!e.myAnimal.root.visible)for(let t of e.menus||[])t!==e.myAnimal&&t.isOpen&&((s=t.immediateClose)==null||s.call(t));e.myAnimal.toggleFromButton()}else if(o!==`byebye`){for(let t of e.menus||[])t.isOpen&&((i=t.immediateClose)==null||i.call(t));+a[191][52]>0?e.showAnimalStoreMenu(+a[403]):e.initialAnimalStore.setStore(+a[403])}}}},Yr={name:`mpt`,hud:[],install(e,t){"
NEW = "o.gamePrice)??15))})}),e.animalButClick=async()=>{if(e.tradeGuard?.()||r.petMenuBusy||!e.myAnimal)return;let m=e.myAnimal;if(m.kind===`panel`&&m.root?.visible){m.toggleFromButton();return}if(m.kind===`byebye`&&m.root?.visible)return;r.petMenuBusy=!0;try{await r.load();await m.fromLogin();if(r.info?.hidden&&m.kind===`panel`){m.isHidden=!0;Ge.pause()}let a=r.me;if(m.kind===`panel`){for(let x of e.menus||[])if(x!==m&&x.isOpen)x.immediateClose?.();m.toggleFromButton()}else if(m.kind!==`byebye`){for(let x of e.menus||[])if(x.isOpen)x.immediateClose?.();+a[191][52]>0?e.showAnimalStoreMenu(+a[403]):e.initialAnimalStore.setStore(+a[403])}}catch(x){console.warn(\"[ts] pet refresh\",x.code||x.message||x)}finally{r.petMenuBusy=!1}}}},Yr={name:`mpt`,hud:[],install(e,t){"
ROWS = json.loads("[{\"path\":\"public/art/animals/ANI_1100.json\",\"hash\":\"cd774d4abe1416beea4ee7f57d757f207ed09d25\",\"size\":1296234,\"kind\":\"art\"},{\"path\":\"public/art/animals/lib/ANI_1100.json\",\"hash\":\"0ebfe03714b7a8caaf93a7087a8751efaa9da820\",\"size\":477810,\"kind\":\"art\"}]")

def sha(b):
    return hashlib.sha256(b).hexdigest()

def safe_read(path):
    if not path.is_file() or not path.resolve().is_relative_to(ROOT.resolve()) or any(p.is_symlink() for p in [path, *path.parents] if p != ROOT.parent):
        raise SystemExit(f"Missing or unsafe file: {path.relative_to(ROOT)}")
    return path.read_bytes()

def atomic_write(path, data):
    mode = path.stat().st_mode & 0o777
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
            tmp = Path(f.name); f.write(data)
        os.chmod(tmp, mode); os.replace(tmp, path)
    finally:
        if tmp is not None: tmp.unlink(missing_ok=True)

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--check", action="store_true", help="Validate only, without changing files")
    args = ap.parse_args()
    original = safe_read(CLIENT)
    if sha(original) == CLIENT_NEW_SHA:
        client = original
    elif sha(original) == CLIENT_OLD_SHA:
        text = original.decode("utf-8")
        if text.count(OLD) != 1: raise SystemExit("Pet UI patch context is not unique")
        client = text.replace(OLD, NEW, 1).encode("utf-8")
        if sha(client) != CLIENT_NEW_SHA: raise SystemExit("Patched client hash mismatch")
    else: raise SystemExit("Unexpected client hash; do not overwrite another build")
    raw = safe_read(MANIFEST)
    doc = json.loads(raw)
    if not isinstance(doc.get("files"), list): raise SystemExit("Unexpected asset manifest")
    index = {r["path"]:r for r in doc["files"]}
    if len(index) != len(doc["files"]): raise SystemExit("Manifest contains duplicate paths")
    for row in ROWS:
        asset = CONTENT / row["path"].removeprefix("public/")
        b = safe_read(asset)
        oid = hashlib.sha1(f"blob {len(b)}\0".encode() + b).hexdigest()
        if len(b) != row["size"] or oid != row["hash"]: raise SystemExit("Native pet artwork hash mismatch")
        if row["path"] in index:
            if index[row["path"]] != row: raise SystemExit("Conflicting existing pet manifest entry")
        else: doc["files"].append(row); index[row["path"]] = row
    manifest = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    # Preserve an already valid manifest byte-for-byte; serialize only upon append.
    if len(json.loads(raw)["files"]) == len(doc["files"]): manifest = raw
    if not args.check:
        if client != original: atomic_write(CLIENT, client)
        if manifest != raw: atomic_write(MANIFEST, manifest)
    print(json.dumps({"clientSha256":sha(client), "manifestSha256":sha(manifest), "validatedPetRows":len(ROWS), "checkOnly":args.check}))

if __name__ == "__main__":
    main()
