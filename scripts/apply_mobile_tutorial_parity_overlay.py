#!/usr/bin/env python3
"""Apply only the approved mobile tutorial handoff parity edits to the exact optional build."""
import argparse
import hashlib
import os
from pathlib import Path

BEFORE = "cdd081243f43c6b2451ab4da3afcf0bd6e090821979f495fa3a32b952c89eb4f"
AFTER = "dcb3a3e4fc18d08a4a540f376327ebf4ace3da4014acf141d552fa68688c83db"
EDITS = [
  {
    "offset": 48036,
    "old": "t.call(`tutorial.complete`,{}).then(t=>{e.tutorialStep=30,n.me[41]=30;for(let e of t.items||[])r.push({21:`234`,122:[{36:String(e.id),133:e.slot,348:0,349:0}]});let i=e.ui;i!=null&&i.inv&&(async()=>{var n,r;for(let n of t.items||[]){let t=await Re(e,n.id,n.slot,n.days);t&&(i.inv.catalog=[...i.inventory().filter(e=>+e.slot!=+n.slot),t])}(n=t.items)!=null&&n.length&&((r=i.inventoryChanged)==null||r.call(i))})().catch(e=>console.warn(`[ts] tutorial bag`,(e==null?void 0:e.code)||e)),r.push({21:`593`,235:t.gold})}).catch(e=>console.warn(`[ts tutorial] complete`,e.code))",
    "new": "{\n  if(e._tutorialHandoff)return;\n  const handoff=e._tutorialHandoff={eventSeen:false,applying:false,accepted:false};\n  // Mobile has a speculative pre-door request, unlike current desktop.\n  // Invalidate it before completing onboarding so late replies cannot supersede the handoff.\n  K(e);e.clickedDoor=null;if(e.tsDoorAsk){e.tsDoorAsk.played=true;e.tsDoorAsk=null;try{e.ts.cancelDoor?.()}catch{}}\n  const recoverRoom=()=>{if(e._tutorialHandoff!==handoff||handoff.eventSeen)return;\n    t.join(\"101\").then(room=>{if(e._tutorialHandoff===handoff&&!handoff.eventSeen)Yi(e,{room,reason:\"game\"})}).catch(err=>console.warn(\"[ts tutorial] recovery\",err?.code));\n  };\n  const complete=()=>t.call(\"tutorial.complete\",{},{retry:true});\n  return complete().catch(err=>t.call(\"tutorial.state\",{}).then(state=>{\n    if(state.done)return {items:[],replayed:true,recovered:true};\n    if([\"DISCONNECTED\",\"TIMEOUT\",\"SERVER_ERROR\"].includes(err?.code))return complete();\n    throw err;\n  })).then(result=>{\n    handoff.accepted=true;e.tutorialStep=30;n.me[41]=30;n.me[54]=0;e.tutorialFinished=true;if(e.tutorial)e.tutorial._active=false;\n    for(const item of result.items||[])r.push({21:\"234\",122:[{36:String(item.id),133:item.slot,348:0,349:0}]});\n    const ui=e.ui;if(ui?.inv)(async()=>{for(const item of result.items||[]){const data=await Re(e,item.id,item.slot,item.days);if(data)ui.inv.catalog=[...ui.inventory().filter(x=>+x.slot!==+item.slot),data]}if(result.items?.length)ui.inventoryChanged?.()})().catch(err=>console.warn(\"[ts] tutorial bag\",err?.code||err));\n    if(typeof result.gold===\"number\")r.push({21:\"593\",235:result.gold});\n    // Refresh actual normal list/level, even if the original login catalog was onboarding-only.\n    t.call(\"quest.list\",{}).then(data=>{n.me[191][2]=data.level;n.myVars[10]=data.level;n.me[30]=+!!data.premium;n.me[218]=[];r.push({21:\"217\",218:data.tasks.map(jt)})}).catch(err=>console.warn(\"[ts tutorial] quest refresh\",err?.code));\n    if(result.replayed&&!result.recovered&&!handoff.eventSeen&&e.R&&e.tsRoomId&&!e.switching&&!String(e.R.ck??\"\").startsWith(\"tutorial_\")){e._tutorialHandoff=null;return;}\n    setTimeout(recoverRoom,1500);\n    // Only after server-confirmed completion, recover a genuinely stuck client by normal reload.\n    setTimeout(()=>{if(e._tutorialHandoff===handoff&&handoff.accepted){console.warn(\"[ts tutorial] normal room handoff timeout; reloading\");location.reload()}},15000);\n  }).catch(err=>{if(e._tutorialHandoff===handoff)e._tutorialHandoff=null;console.warn(\"[ts tutorial] complete\",err?.code);e.ui?.popupText?.(\"המעבר לעולם הרגיל לא הושלם. אפשר לרענן את המשחק ולנסות שוב.\")});\n}"
  },
  {
    "offset": 142564,
    "old": "",
    "new": "\n  const handoff=e._tutorialHandoff;\n  if(handoff&&t.reason===\"game\"&&String(t.room.roomId)===\"101\"){\n    handoff.eventSeen=true;\n    if(handoff.applying)return;\n    handoff.applying=true;\n    // Authoritative tutorial completion supersedes stale earlier door/placement callbacks.\n    K(e);e.clickedDoor=null;\n    const apply=()=>{\n      if(e._tutorialHandoff!==handoff)return;\n      e.tutorialFinished=true;if(e.tutorial)e.tutorial._active=false;\n      const room=+e.roomIdForSfs(t.room.roomId);\n      if(!room)return;\n      e.tsPendingSnap=t.room;Xi(e);Ke(e,room);\n      J(e,()=>{\n        if(e._tutorialHandoff!==handoff)return;\n        if(String(e.tsRoomId)===\"101\"&&e.R&&!String(e.R.ck??\"\").startsWith(\"tutorial_\"))e._tutorialHandoff=null;\n      });\n    };\n    e.switching?J(e,apply):apply();\n    return;\n  }\n  "
  },
  {
    "offset": 151814,
    "old": "",
    "new": "if(e._tutorialHandoff)return;"
  },
  {
    "offset": 152332,
    "old": "",
    "new": "_tutorialHandoff||e."
  },
  {
    "offset": 152718,
    "old": "",
    "new": "if(o.played||e._tutorialHandoff)return;"
  },
  {
    "offset": 153181,
    "old": "",
    "new": "if(e._tutorialHandoff)return;"
  },
  {
    "offset": 153364,
    "old": "",
    "new": "!e._tutorialHandoff&&"
  },
  {
    "offset": 153615,
    "old": "",
    "new": "if(e._tutorialHandoff)return false;"
  },
  {
    "offset": 153841,
    "old": "",
    "new": "_tutorialHandoff||i.played)return!1;if(e."
  },
  {
    "offset": 154386,
    "old": "",
    "new": "!e._tutorialHandoff&&"
  }
]

def sha(b):
    return hashlib.sha256(b).hexdigest()

def transform(b):
    if sha(b) == AFTER:
        return b
    if sha(b) != BEFORE:
        raise ValueError("unexpected mobile build; restore prior overlays first")
    data = b.decode("utf-8")
    if len(data) != 159220:
        raise ValueError("character count mismatch")
    for e in reversed(EDITS):
        offset = e["offset"]
        end = offset + len(e["old"])
        if data[offset:end] != e["old"]:
            raise ValueError("edit preimage mismatch")
        data = data[:offset] + e["new"] + data[end:]
    result = data.encode("utf-8")
    if len(data) != 162340 or sha(result) != AFTER:
        raise ValueError("result checksum mismatch")
    return result

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root", type=Path, default=Path(__file__).resolve().parent.parent)
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    p = args.root / "web/assets/TsWorld-DQC7TrcD.js"
    if p.is_symlink():
        ap.error("refusing symlink")
    if not p.exists():
        print("optional mobile bundle absent; skipped")
        return
    if not p.is_file() or not p.resolve().is_relative_to(args.root.resolve()):
        ap.error("invalid bundle path")
    b = p.read_bytes()
    try:
        result = transform(b)
    except ValueError as e:
        ap.error(str(e))
    if b != result and not args.check:
        import tempfile
        fd, name = tempfile.mkstemp(dir=p.parent, prefix=".tutorial-parity.")
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(result)
            os.chmod(name, p.stat().st_mode & 0o777)
            os.replace(name, p)
        finally:
            if os.path.exists(name):
                os.unlink(name)
    print("mobile tutorial parity verified", sha(result))

if __name__ == "__main__":
    main()
