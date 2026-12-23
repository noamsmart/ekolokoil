#!/usr/bin/env python3
"""Apply the reviewed leadership HUD display-only formatting.

Run after the prior storage/collection/pet UI overlays.
The tracked UIScene bundle is required; the alternative UIScene bundle is optional and
patched only with exact hashes. No network,
private settings or credential access. --check validates all bundles without
writing; patching is idempotent and refuses unexpected versions.
"""
from pathlib import Path
import argparse, hashlib, json, os, tempfile
ROOT=Path(__file__).resolve().parents[1]
OPTIONAL={'UIScene-DgOXFZlJ.js'}
PATCHES=json.loads("[{\"name\":\"UIScene-B4cit4Rc.js\",\"before\":\"a4aa1e43fbb28b8a9e6b2c50a51a23449d5cb90d2159b7bb5bf88a20ad11b1d5\",\"after\":\"1bb3cc2a6d07c6ceab1c7540b9ee386e2da286d1bb78cb917266619036e06c7c\",\"oldChars\":531965,\"newChars\":532544,\"edits\":[{\"offset\":296923,\"old\":\"e=n(`leadershipText`,16);e&&(e.format.fitW=34)\",\"new\":\"lead=n(`leadershipText`,16);if(lead){lead.format.fitW=34;lead.mouseEnabled=!0;Qe(this.ui,lead,{host:this.root,area:this.root,dirty:()=>{this.lib.dirty=!0},text:()=>lead.text?`נקודות מנהיגות: `+Math.trunc(Number(this.ui.world.pd?.me?.[191]?.[12])||0).toLocaleString(\\\"en-US\\\"):``})}\"},{\"offset\":334410,\"old\":\"+c[12]||0\",\"new\":\"qFmtLeadership(c[12])\"},{\"offset\":531477,\"old\":\"\",\"new\":\"Leadership(v){let n=Number(v);if(!Number.isFinite(n))return \\\"0\\\";n=Math.trunc(n);let a=Math.abs(n),sign=n<0?\\\"-\\\":\\\"\\\";if(a<1e4)return String(n);for(let [unit,suffix] of [[1e15,\\\"Q\\\"],[1e12,\\\"T\\\"],[1e9,\\\"B\\\"],[1e6,\\\"M\\\"],[1e3,\\\"k\\\"]])if(a>=unit){let x=a/unit;return sign+(x<10?Math.floor(x*10)/10:Math.floor(x))+suffix}return String(n)}function qFmt\"}]},{\"name\":\"UIScene-DgOXFZlJ.js\",\"before\":\"164a3f54a4ab29b47bb49a12ce82a0cbeb48cd477bf5ae7ba4ff07343c7f53f3\",\"after\":\"80e8878a54e42acbbf67ab539d0e0109902a773fa0cc07bf38e15e09b25d867e\",\"oldChars\":538139,\"newChars\":538718,\"edits\":[{\"offset\":298272,\"old\":\"e=n(`leadershipText`,16);e&&(e.format.fitW=34)\",\"new\":\"lead=n(`leadershipText`,16);if(lead){lead.format.fitW=34;lead.mouseEnabled=!0;ot(this.ui,lead,{host:this.root,area:this.root,dirty:()=>{this.lib.dirty=!0},text:()=>lead.text?`נקודות מנהיגות: `+Math.trunc(Number(this.ui.world.pd?.me?.[191]?.[12])||0).toLocaleString(\\\"en-US\\\"):``})}\"},{\"offset\":335837,\"old\":\"+c[12]||0\",\"new\":\"qFmtLeadership(c[12])\"},{\"offset\":537612,\"old\":\"\",\"new\":\"Leadership(v){let n=Number(v);if(!Number.isFinite(n))return \\\"0\\\";n=Math.trunc(n);let a=Math.abs(n),sign=n<0?\\\"-\\\":\\\"\\\";if(a<1e4)return String(n);for(let [unit,suffix] of [[1e15,\\\"Q\\\"],[1e12,\\\"T\\\"],[1e9,\\\"B\\\"],[1e6,\\\"M\\\"],[1e3,\\\"k\\\"]])if(a>=unit){let x=a/unit;return sign+(x<10?Math.floor(x*10)/10:Math.floor(x))+suffix}return String(n)}function qFmt\"}]}]")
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
