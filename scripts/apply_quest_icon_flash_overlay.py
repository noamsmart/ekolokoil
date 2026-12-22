#!/usr/bin/env python3
"""Apply the reviewed native quest icon flash-prevention edits.

Run after the exact quest-icon cache revision overlay.
The tracked MapPanel is required; the alternative MapPanel is optional and
patched only with exact hashes. No network,
private settings or credential access. --check validates all bundles without
writing; patching is idempotent and refuses unexpected versions.
"""
from pathlib import Path
import argparse, hashlib, json, os, tempfile
ROOT=Path(__file__).resolve().parents[1]
OPTIONAL={'MapPanel-CtOLZ7Ug.js'}
PATCHES=json.loads("[{\"name\":\"MapPanel-DcnhXi3a.js\",\"before\":\"7e4cec487719580b456e7b1ccee6993a6fb2f0a3002bffd9e72ccd1f74686855\",\"after\":\"50068f69d621c204d62b9135a01056c2decc52dd350c54c6d8c2146f3d856b86\",\"edits\":[{\"offset\":9634,\"old\":\"){if(Ve(e),!e||!t)return;n>0&&n<=e.totalFrames&&e.gotoAndStop(n-1)\",\"new\":\",groupType){if(Ve(e),!e||!t)return;const preferred=n>=601&&e.totalFrames>=184&&(groupType===0||groupType===1)?182+groupType:null;if(preferred!==null)e.gotoAndStop(preferred),e.visible=!0;else e.visible=!1,n>0&&n<=182&&n<=e.totalFrames&&e.gotoAndStop(n-1);e.lib.dirty=!0\"},{\"offset\":9760,\"old\":\"A.get(e)===r&&Ve(e)\",\"new\":\"if(A.get(e)!==r)return;if(preferred!==null){clearTimeout(r.timer),A.delete(e),e.gotoAndStop(preferred),e.visible=!0,e.lib.dirty=!0}else if(n>0&&n<=182&&n<=e.totalFrames)Ve(e);else{clearTimeout(r.timer),A.delete(e),e.visible=!1,e.lib.dirty=!0}\"},{\"offset\":10144,\"old\":\"\",\"new\":\"visible=!0,e.\"},{\"offset\":61435,\"old\":\"\",\"new\":\",+this.selectedTask.groupType\"},{\"offset\":65979,\"old\":\"\",\"new\":\",+o.groupType\"},{\"offset\":84084,\"old\":\"\",\"new\":\",+s.groupType\"}],\"oldChars\":164297,\"newChars\":164791},{\"name\":\"MapPanel-CtOLZ7Ug.js\",\"before\":\"fcbb122d2ceaf797bb560ceb8bf6bb97713461d8bb7cc5d4846cba1a6c56ac34\",\"after\":\"88f48e09d52dc8b610800efbbd229ede47271e068b184d0d0b6f409129733bd5\",\"edits\":[{\"offset\":6454,\"old\":\"){if(k(e),!e||!t)return;n>0&&n<=e.totalFrames&&e.gotoAndStop(n-1)\",\"new\":\",groupType){if(k(e),!e||!t)return;const preferred=n>=601&&e.totalFrames>=184&&(groupType===0||groupType===1)?182+groupType:null;if(preferred!==null)e.gotoAndStop(preferred),e.visible=!0;else e.visible=!1,n>0&&n<=182&&n<=e.totalFrames&&e.gotoAndStop(n-1);e.lib.dirty=!0\"},{\"offset\":6579,\"old\":\"O.get(e)===r&&k(e)\",\"new\":\"if(O.get(e)!==r)return;if(preferred!==null){clearTimeout(r.timer),O.delete(e),e.gotoAndStop(preferred),e.visible=!0,e.lib.dirty=!0}else if(n>0&&n<=182&&n<=e.totalFrames)k(e);else{clearTimeout(r.timer),O.delete(e),e.visible=!1,e.lib.dirty=!0}\"},{\"offset\":6962,\"old\":\"\",\"new\":\"visible=!0,e.\"},{\"offset\":58208,\"old\":\"\",\"new\":\",+this.selectedTask.groupType\"},{\"offset\":62748,\"old\":\"\",\"new\":\",+o.groupType\"},{\"offset\":80849,\"old\":\"\",\"new\":\",+s.groupType\"}],\"oldChars\":108615,\"newChars\":109109}]")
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
