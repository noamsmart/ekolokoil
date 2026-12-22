#!/usr/bin/env python3
"""Apply the narrowly reviewed tutorial-client handoff to the restored pet client.

No network or production access. Run only after apply_pet_client_overlay.py.
"""
from pathlib import Path
import argparse, hashlib, json, tempfile, os

ROOT=Path(__file__).resolve().parents[1]
CLIENT=ROOT/"web/assets/TsWorld-CKGfZmOi.js"
BEFORE="0195de8f903259a073895b86be486b894389db9c85f6f9fe1354a3d346f71cf5"
AFTER="b0fb33c301a485b8c46e3421231e48dfbfc809ad0b00c3b1aa4df57560c6e211"
BLOCKS=json.loads("[{\"old\":\"r.route(`71`,`71`,()=>t.call(`tutorial.complete`,{}).then(t=>{e.tutorialStep=30,n.me[41]=30;for(let e of t.items||[])r.push({21:`234`,122:[{36:String(e.id),133:e.slot,348:0,349:0}]});let i=e.ui;i!=null&&i.inv&&(async()=>{var n,r;for(let n of t.items||[]){let t=await Ie(e,n.id,n.slot,n.days);t&&(i.inv.catalog=[...i.inventory().filter(e=>+e.slot!=+n.slot),t])}(n=t.items)!=null&&n.length&&((r=i.inventoryChanged)==null||r.call(i))})().catch(e=>console.warn(`[ts] tutorial bag`,(e==null?void 0:e.code)||e)),r.push({21:`593`,235:t.gold})}).catch(e=>console.warn(`[ts tutorial] complete`,e.code))),r.route(`22`,`22`,()\",\"new\":\"r.route(`71`,`71`,()=>{\\n  if(e._tutorialHandoff)return;\\n  const handoff=e._tutorialHandoff={eventSeen:false,applying:false,accepted:false};\\n  const recoverRoom=()=>{if(e._tutorialHandoff!==handoff||handoff.eventSeen)return;\\n    t.join(\\\"101\\\").then(room=>{if(e._tutorialHandoff===handoff&&!handoff.eventSeen)qi(e,{room,reason:\\\"game\\\"})}).catch(err=>console.warn(\\\"[ts tutorial] recovery\\\",err?.code));\\n  };\\n  const complete=()=>t.call(\\\"tutorial.complete\\\",{},{retry:true});\\n  return complete().catch(err=>t.call(\\\"tutorial.state\\\",{}).then(state=>{\\n    if(state.done)return {items:[],replayed:true,recovered:true};\\n    if([\\\"DISCONNECTED\\\",\\\"TIMEOUT\\\",\\\"SERVER_ERROR\\\"].includes(err?.code))return complete();\\n    throw err;\\n  })).then(result=>{\\n    handoff.accepted=true;e.tutorialStep=30;n.me[41]=30;n.me[54]=0;e.tutorialFinished=true;if(e.tutorial)e.tutorial._active=false;\\n    for(const item of result.items||[])r.push({21:\\\"234\\\",122:[{36:String(item.id),133:item.slot,348:0,349:0}]});\\n    const ui=e.ui;if(ui?.inv)(async()=>{for(const item of result.items||[]){const data=await Ie(e,item.id,item.slot,item.days);if(data)ui.inv.catalog=[...ui.inventory().filter(x=>+x.slot!==+item.slot),data]}if(result.items?.length)ui.inventoryChanged?.()})().catch(err=>console.warn(\\\"[ts] tutorial bag\\\",err?.code||err));\\n    if(typeof result.gold===\\\"number\\\")r.push({21:\\\"593\\\",235:result.gold});\\n    // Refresh actual normal list/level, even if the original login catalog was onboarding-only.\\n    t.call(\\\"quest.list\\\",{}).then(data=>{n.me[191][2]=data.level;n.myVars[10]=data.level;n.me[30]=+!!data.premium;n.me[218]=[];r.push({21:\\\"217\\\",218:data.tasks.map(kt)})}).catch(err=>console.warn(\\\"[ts tutorial] quest refresh\\\",err?.code));\\n    if(result.replayed&&!result.recovered&&!handoff.eventSeen&&e.R&&e.tsRoomId&&!e.switching&&!String(e.R.ck??\\\"\\\").startsWith(\\\"tutorial_\\\")){e._tutorialHandoff=null;return;}\\n    setTimeout(recoverRoom,1500);\\n    // Only after server-confirmed completion, recover a genuinely stuck client by normal reload.\\n    setTimeout(()=>{if(e._tutorialHandoff===handoff&&handoff.accepted){console.warn(\\\"[ts tutorial] normal room handoff timeout; reloading\\\");location.reload()}},15000);\\n  }).catch(err=>{if(e._tutorialHandoff===handoff)e._tutorialHandoff=null;console.warn(\\\"[ts tutorial] complete\\\",err?.code);e.ui?.popupText?.(\\\"המעבר לעולם הרגיל לא הושלם. אפשר לרענן את המשחק ולנסות שוב.\\\")});\\n}),r.route(`22`,`22`,()\"},{\"old\":\":1,eyes:0}},home:a.homeRoomId}}function qi(e,t){if(!(t!=null&&t.room))return;let n=J(e),r=r=>{if\",\"new\":\":1,eyes:0}},home:a.homeRoomId}}// Tutorial's logical room id may already match while its tutorial-specific art remains loaded.\\nfunction qi(e,t){if(!(t!=null&&t.room))return;\\n  const handoff=e._tutorialHandoff;\\n  if(handoff&&t.reason===\\\"game\\\"&&String(t.room.roomId)===\\\"101\\\"){\\n    handoff.eventSeen=true;\\n    if(handoff.applying)return;\\n    handoff.applying=true;\\n    // Authoritative tutorial completion supersedes stale earlier door/placement callbacks.\\n    J(e);e.clickedDoor=null;\\n    const apply=()=>{\\n      if(e._tutorialHandoff!==handoff)return;\\n      e.tutorialFinished=true;if(e.tutorial)e.tutorial._active=false;\\n      const room=+e.roomIdForSfs(t.room.roomId);\\n      if(!room)return;\\n      e.tsPendingSnap=t.room;Ji(e);We(e,room);\\n      X(e,()=>{\\n        if(e._tutorialHandoff!==handoff)return;\\n        if(String(e.tsRoomId)===\\\"101\\\"&&e.R&&!String(e.R.ck??\\\"\\\").startsWith(\\\"tutorial_\\\"))e._tutorialHandoff=null;\\n      });\\n    };\\n    e.switching?X(e,apply):apply();\\n    return;\\n  }\\n  let n=J(e),r=r=>{if\"},{\"old\":\"door){\\n  if(world.switching||world.tsDoorBusy||!door.open)return;\\n  if(world.\",\"new\":\"door){\\n  if(world.switching||world.tsDoorBusy||world._tutorialHandoff||!door.open)return;\\n  if(world.\"}]")
def digest(b):return hashlib.sha256(b).hexdigest()
def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--check",action="store_true");args=ap.parse_args()
    if not CLIENT.is_file() or not CLIENT.resolve().is_relative_to(ROOT.resolve()) or any(p.is_symlink() for p in [CLIENT,*CLIENT.parents] if p != ROOT.parent):
        raise SystemExit("Missing or unsafe public client bundle")
    original=CLIENT.read_bytes()
    if digest(original)==AFTER:print(json.dumps({"sha256":AFTER,"alreadyApplied":True}));return
    if digest(original)!=BEFORE:raise SystemExit("Expected verified pet client baseline; apply pet overlay first")
    s=original.decode("utf-8")
    for block in BLOCKS:
        if s.count(block["old"])!=1:raise SystemExit("Tutorial client patch context not unique")
        s=s.replace(block["old"],block["new"],1)
    b=s.encode("utf-8")
    if digest(b)!=AFTER:raise SystemExit("Client hash mismatch; no file written")
    if not args.check:
        tmp=None
        try:
            with tempfile.NamedTemporaryFile(dir=CLIENT.parent,delete=False) as f:
                tmp=Path(f.name);f.write(b)
            os.chmod(tmp,CLIENT.stat().st_mode&0o777);os.replace(tmp,CLIENT)
        finally:
            if tmp is not None:tmp.unlink(missing_ok=True)
    print(json.dumps({"sha256":AFTER,"checkOnly":args.check,"blocks":len(BLOCKS)}))
if __name__=="__main__":main()
