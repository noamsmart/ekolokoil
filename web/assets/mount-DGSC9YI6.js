import"./base-BplnmcLX.js";import{r as e}from"./diag-CqPWmgW4.js";import{b as t,x as n}from"./index-Dihs5x6t.js";import{n as r,t as i}from"./pageRules-BMfGHBGd.js";import{r as a}from"./menuMotion-DuVTrJWz.js";import{r as o}from"./chatLimit-CH3ColcR.js";import{n as s}from"./sendArrow-CuWiRDfC.js";import{_ as c,a as l,b as u,c as d,d as f,f as p,g as m,h,i as g,l as _,m as v,n as y,o as b,p as x,r as S,s as C,u as w,v as T,x as E,y as D}from"./UIScene-B4cit4Rc.js";var O=`
html.eko-kit-modern #chat { display: none !important; }
#eko-modern { position: fixed; inset: 0; z-index: 6; pointer-events: none; direction: rtl;
  font-family: var(--eko-font); font-size: var(--eko-font-size); color: var(--eko-text);
  --eko-shadow: 0 10px 30px rgba(42, 35, 64, .18), 0 2px 6px rgba(42, 35, 64, .10);
  --eko-spring: ${a}; }
#eko-modern * { box-sizing: border-box; }
#eko-modern button { font: inherit; color: inherit; cursor: pointer; border: 0; background: none; padding: 0; margin: 0; }
#eko-modern button:focus-visible, #eko-modern input:focus-visible { outline: 3px solid color-mix(in srgb, var(--eko-accent) 45%, transparent); outline-offset: 2px; }

/* ---- the bottom bar: the owner's design (bar.css), its :root values are the theme's bar* tokens (theme.js) */
#eko-modern .eb { direction: ltr; position: absolute; left: 50%; bottom: max(var(--eb-bottom, 18px), env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%); margin-left: -14px; width: var(--eb-w, min(var(--eko-bar-w), calc(100% - 70px))); height: var(--eb-h, var(--eko-bar-h));
  display: flex; align-items: center; gap: 12px; padding: 0 16px; z-index: 1; user-select: none; -webkit-user-select: none; pointer-events: auto;
  font-family: var(--eko-font); font-synthesis: none; transition: transform .35s var(--eko-spring), opacity .2s ease; }
#eko-modern .eb.is-hidden { transform: translate(-50%, 160%); opacity: 0; pointer-events: none; }
/* the strip: the design's three pictures (left end / a stretched middle / right end), recoloured green (bar/green-*.webp,
   tools/recolor_modern_bar.py) and opaque; another barBg re-tints them (--eko-bar-tint, theme.js barTint). The shadow is CSS.
   The ends' width is spelled out beside aspect-ratio: Chrome 80 (the desktop app) has no aspect-ratio and drew them 0 wide */
#eko-modern .eb-bg { position: absolute; top: 0; left: 0; right: 0; height: 100%; z-index: -1; pointer-events: none;
  filter: var(--eko-bar-tint, none) drop-shadow(0 5px 4px rgba(10, 30, 20, .7)); }
#eko-modern .eb-bg > i { position: absolute; top: 0; height: 100%; display: block; }
#eko-modern .eb-bg-left { left: 0; width: calc(var(--eb-h, var(--eko-bar-h)) * 137 / 140); aspect-ratio: 137 / 140; z-index: 1; background: var(--eb-art-left) no-repeat 0 0 / 100% 100%; }
#eko-modern .eb-bg-right { right: 0; width: calc(var(--eb-h, var(--eko-bar-h)) * 137 / 140); aspect-ratio: 137 / 140; z-index: 1; background: var(--eb-art-right) no-repeat 0 0 / 100% 100%; }
#eko-modern .eb-bg-mid { left: calc(var(--eb-h, var(--eko-bar-h)) * 137 / 140 - 1px); right: calc(var(--eb-h, var(--eko-bar-h)) * 137 / 140 - 1px);
  background: var(--eb-art-mid) repeat-x 0 0 / auto 100%; }
#eko-modern .eb-set { display: flex; align-items: center; gap: var(--eb-gap, var(--eko-bar-gap)); flex: none; }

/* a button: the design's round plate (bar.css .tool), in the green of the classic help button */
#eko-modern .eb-tool { position: relative; width: var(--eb-btn, var(--eko-bar-btn)); height: var(--eb-btn, var(--eko-bar-btn)); flex: none; padding: 0;
  border: 0; border-radius: 50%; display: grid; place-items: center; cursor: pointer; color: var(--eko-bar-icon-ink); background: var(--eko-bar-btn-bg);
  box-shadow: inset 0 2px 3px var(--eko-bar-btn-inset), 0 1px rgba(255, 255, 255, .45); transition: background-color .12s; -webkit-tap-highlight-color: transparent; }
#eko-modern .eb-tool[hidden] { display: none; }
#eko-modern .eb-tool:hover { background: var(--eko-bar-btn-hover); }
#eko-modern .eb-tool:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
#eko-modern .eb-tool.is-on { background: var(--eko-bar-btn-on); }
#eko-modern .eb-art { position: relative; width: var(--eb-icon, var(--eko-bar-icon)); height: var(--eb-icon, var(--eko-bar-icon)); display: grid; place-items: center;
  pointer-events: none; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, .35)); transition: transform .14s; }
/* the picture fills its square exactly, the same in every browser: a % height on a grid item resolved differently
   (Chrome let an 81x88 picture grow to 34x37 and hang below the middle; others fitted it to 34 high) */
#eko-modern .eb-art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; object-position: 50% 50%; -webkit-user-drag: none; }
/* attention (the quests' new task, the map's first days): the button's own picture jumps and wiggles INSIDE its plate,
   the plate's light ring pulses - every button stays in its own circle (owner 2026-11-12: the classic swinging key
   animation, drawn over the bar, left its plate empty and landed on the friends button) */
#eko-modern .eb-tool.has-attn { animation: eb-attn-ring 1.6s ease-in-out infinite; }
#eko-modern .eb-tool.has-attn .eb-art { animation: eb-attn 1.6s ease-in-out infinite; }
/* (the bar away - a game, the map, a store over it - once it has slid out: the pulse waits where it is. It ran unseen
   at the display rate, the ring's box-shadow restyled and repainted every frame: ~0.7 ms a frame on a 4x slower CPU) */
#eko-modern .eb.is-asleep .eb-tool.has-attn, #eko-modern .eb.is-asleep .eb-tool.has-attn .eb-art { animation-play-state: paused; }
@keyframes eb-attn { 0%, 55%, 100% { transform: none; } 10% { transform: translateY(-5px) rotate(-14deg) scale(1.1); }
  20% { transform: translateY(0) rotate(11deg) scale(1.05); } 30% { transform: translateY(-3px) rotate(-7deg) scale(1.05); } 42% { transform: rotate(4deg); } }
@keyframes eb-attn-ring { 0%, 100% { box-shadow: inset 0 2px 3px var(--eko-bar-btn-inset), 0 0 0 0 rgba(255, 236, 120, 0); }
  15% { box-shadow: inset 0 2px 3px var(--eko-bar-btn-inset), 0 0 0 3px rgba(255, 236, 120, .85); }
  50% { box-shadow: inset 0 2px 3px var(--eko-bar-btn-inset), 0 0 0 6px rgba(255, 236, 120, 0); } }
#eko-modern .eb-tool:hover .eb-art { transform: translateY(-2px) scale(1.07); }
/* the classic button's glow (Flash MainMenu.highlightButton: GlowFilter(colour, 1, 20, 20, 2) on the Quests button) around
   the key's own picture while the game's state holds: green = a new task to start, gold = a task done, to hand in
   (bottomBar.js glowOf; Astral "הסימן של המפתח בבר תחתון"). Two shadows = the filter's strength 2 */
#eko-modern .eb-tool[data-glow] { --eb-glow-r: calc(var(--eb-icon, var(--eko-bar-icon)) * .12); }
#eko-modern .eb-tool[data-glow="new"] { --eb-glow: ${l.new}; }
#eko-modern .eb-tool[data-glow="done"] { --eb-glow: ${l.done}; }
#eko-modern .eb-tool[data-glow] .eb-art img { filter: drop-shadow(0 0 var(--eb-glow-r) var(--eb-glow)) drop-shadow(0 0 var(--eb-glow-r) var(--eb-glow)); }
#eko-modern .eb-tool:active .eb-art { transform: translateY(1px) scale(.95); }
/* the red count: the design's 700 11px Heebo; EkoRounded has one (heavy) weight: no faux bold, a pixel larger */
#eko-modern .eb-count { position: absolute; top: -3px; right: -3px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px;
  background: var(--eko-bar-badge); color: #fff; font: 400 12px/18px var(--eko-font); text-align: center; box-shadow: 0 0 0 2px #fff; }
#eko-modern .eb-count:empty { display: none; }
#eko-modern .eb-text { font: 400 clamp(9px, calc(var(--eb-btn, var(--eko-bar-btn)) * .32), 14px)/1 var(--eko-font); letter-spacing: .5px; color: var(--eko-bar-icon-ink); text-shadow: 0 1px 2px rgba(0, 0, 0, .45); }
/* on (the light "down" plate): the text goes dark to stay readable */
#eko-modern .eb-tool.is-on .eb-text { color: var(--eko-bar-field-ink); text-shadow: 0 1px rgba(255, 255, 255, .5); }
#eko-modern .eb-tool.anim-wrench:hover .eb-art img { animation: eb-wrench .9s ease-in-out infinite; transform-origin: 50% 50%; }
@keyframes eb-wrench { 0%, 100% { rotate: 0deg; } 15% { rotate: -28deg; } 30% { rotate: 14deg; } 45% { rotate: -18deg; } 60% { rotate: 8deg; } 75% { rotate: -6deg; } }

/* the message field */
#eko-modern .eb-talk { direction: rtl; flex: 1; min-width: 0; display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 6px;
  height: var(--eb-field, 40px); padding: 0 4px; padding-inline-start: 14px; border-radius: 999px; background: var(--eko-bar-field);
  box-shadow: inset 0 2px 3px var(--eko-bar-btn-inset), 0 1px rgba(255, 255, 255, .45); }
#eko-modern .eb-talk[hidden] { display: none; }
#eko-modern .eb-talk.is-off { opacity: .55; }
#eko-modern .eb-field { min-width: 0; border: 0; outline: 0; background: transparent; padding: 0; font: 400 max(13px, calc(16px * var(--eb-k, 1))) var(--eko-font);
  color: var(--eko-bar-field-ink); caret-color: var(--eko-bar-field-ink); user-select: text; -webkit-user-select: text; }
/* no focus ring on the message field (owner 2026-11-12): the caret shows where the typing goes (the kit's general
   :focus-visible outline above is for the buttons; screen readers still get the focus) */
#eko-modern .eb-field:focus, #eko-modern .eb-field:focus-visible { outline: none; box-shadow: none; }
#eko-modern .eb-field::placeholder { color: var(--eko-bar-field-hint); }
#eko-modern .eb-go { width: calc(var(--eb-field, 40px) - 6px); height: calc(var(--eb-field, 40px) - 6px); padding: 0; border: 0; border-radius: 50%; display: grid; place-items: center; cursor: pointer;
  background: linear-gradient(180deg, color-mix(in srgb, var(--eko-bar-send) 55%, #fff), var(--eko-bar-send));
  box-shadow: inset 0 1px rgba(255, 255, 255, .5), 0 2px 3px rgba(0, 0, 0, .3); transition: filter .15s; }
/* the arrow: the classic TextBox's own arrow of the HUD library (modern/sendArrow.js), an SVG in the ink colour (white),
   pointing as in the classic bar; on hover it nudges along its own direction, as the classic button's over picture */
#eko-modern .eb-go .eb-arrow { display: block; transform: scaleX(-1); width: calc(var(--eb-field, 40px) * .55); height: calc(var(--eb-field, 40px) * .55); color: var(--eko-bar-icon-ink); overflow: visible;
  filter: drop-shadow(0 1px 1px rgba(0, 0, 0, .3)); transition: translate .15s; pointer-events: none; }
#eko-modern .eb-go:hover:not(:disabled) { filter: brightness(1.08); }
#eko-modern .eb-go:hover:not(:disabled) .eb-arrow { translate: -2px 0; }
#eko-modern .eb-go:disabled { cursor: default; filter: saturate(.45) brightness(1.12); }
#eko-modern .eb-go:disabled .eb-arrow { opacity: .75; }
/* a line within the 1.5 s chat gap: refused (the text stays) - the field shakes, the button counts the seconds down
   instead of its arrow, a small "רגע…" over it (ModernHud.waitHint) */
#eko-modern .eb-talk.is-shake { animation: eb-shake .32s ease-in-out; }
/* (by "left", not translate / transform: an animated transform makes the field a stacking context while it shakes, and
   the history's tab - z-index -1, tucked under the field - then painted OVER the field instead of behind it) */
@keyframes eb-shake { 0%, 100% { left: 0; } 20% { left: -5px; } 40% { left: 5px; } 60% { left: -3px; } 80% { left: 2px; } }
#eko-modern .eb.is-stack .eb-talk.is-shake { animation-name: eb-shake; }
#eko-modern .eb-go { position: relative; }
#eko-modern .eb-go.is-wait .eb-arrow { opacity: 0; }
#eko-modern .eb-wait-n { position: absolute; inset: 0; display: grid; place-items: center; font: 400 12px/1 var(--eko-font); color: var(--eko-bar-icon-ink);
  font-variant-numeric: tabular-nums; text-shadow: 0 1px 1px rgba(0, 0, 0, .35); pointer-events: none; }
#eko-modern .eb-go[data-wait]::after { content: attr(data-wait); position: absolute; bottom: calc(100% + 8px); left: 50%; translate: -50% 0;
  background: #fff; color: var(--eko-bar-field-ink); font: 400 13px/1 var(--eko-font); white-space: nowrap; padding: 5px 9px; border-radius: 9px;
  box-shadow: 0 3px 10px rgba(10, 30, 20, .3); pointer-events: none; z-index: 4; }

/* the room's chat history (src/ui/roomChatLog.js) - ONE element (owner 2026-11-12): closed it is a small tab of the
   panel's colour peeking from BEHIND the field's top edge; opened, that same element grows out of the tab into the
   history, attached to the field (no gap, no second box), and shrinks back into the tab when closed. The box keeps its
   size; only its clip-path animates (inset to the tab <-> inset 0: composited, no layout), the content fades in.
   Behind the field: z-index -1 in the bar's stacking context (after the strip, before the field: the field makes no
   stacking context of its own); its bottom 12 px tuck under the field. The bar's green, darker (the plates' colour) */
#eko-modern .eb-talk { position: relative; --eb-tuck: 12px; --eb-tab-w: 48px; --eb-tab-h: 14px; }
#eko-modern .eb-log { position: absolute; left: 50%; bottom: calc(100% - var(--eb-tuck)); translate: -50% 0; z-index: -1;
  width: max(100%, min(380px, calc(100vw - 24px))); max-height: min(270px, 40vh); display: flex; flex-direction: column;
  padding: 8px 6px calc(var(--eb-tuck) + 14px) 8px; border-radius: 18px 18px 0 0; background: var(--eko-bar-log);
  color: var(--eko-bar-icon-ink); direction: rtl; box-shadow: inset 0 1px rgba(255, 255, 255, .18);
  clip-path: inset(calc(100% - var(--eb-tuck) - var(--eb-tab-h)) calc(50% - var(--eb-tab-w) / 2) 0 calc(50% - var(--eb-tab-w) / 2) round 11px 11px 0 0);
  transition: clip-path .23s cubic-bezier(.3, .7, .3, 1); will-change: clip-path; }
#eko-modern .eb.log-open .eb-log { clip-path: inset(0 0 0 0 round 18px 18px 0 0); }
#eko-modern .eb-log-body { display: flex; flex-direction: column; min-height: 0; flex: 1; opacity: 0; transition: opacity .12s ease; }
#eko-modern .eb.log-open .eb-log-body { opacity: 1; transition: opacity .18s ease .06s; }
#eko-modern .eb-log-list { overflow-y: auto; overscroll-behavior: contain; min-height: 0; flex: 1; padding-inline-end: 4px;
  font: 400 15px/1.35 var(--eko-font); scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, .45) transparent; outline: none;
  user-select: text; -webkit-user-select: text; }
#eko-modern .eb-log-list::-webkit-scrollbar { width: 6px; }
#eko-modern .eb-log-list::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, .45); border-radius: 3px; }
#eko-modern .eb-line { display: flex; align-items: baseline; gap: 8px; padding: 3px 6px; border-radius: 10px; text-shadow: 0 1px 1px rgba(0, 0, 0, .25); }
#eko-modern .eb-msg { flex: 1; min-width: 0; overflow-wrap: anywhere; }
/* the line's time: small, dim, at the far end (RTL: the left, opposite the name) */
#eko-modern .eb-at { flex: none; font-size: 11px; opacity: .6; font-variant-numeric: tabular-nums; direction: ltr; text-shadow: none; cursor: default; }
#eko-modern .eb-line + .eb-line { margin-top: 1px; }
#eko-modern .eb-who { font-weight: 400; color: var(--eko-bar-btn-on); margin-inline-end: 2px; }
#eko-modern .eb-line.is-mine .eb-who { color: var(--eko-bar-icon-ink); opacity: .85; }
/* a moderator's room history (owner 12-09): the lines from before I came in, a little dimmer, then one quiet separator */
#eko-modern .eb-line.is-before { opacity: .78; }
#eko-modern .eb-sep { display: flex; align-items: center; gap: 8px; margin: 4px 6px; font-size: 11px; opacity: .65; text-shadow: none; }
#eko-modern .eb-sep::before, #eko-modern .eb-sep::after { content: ''; flex: 1; border-top: 1px dashed currentColor; opacity: .7; }
#eko-modern .eb-log-empty { margin: 0; padding: 10px 8px; text-align: center; font: 400 14px/1.3 var(--eko-font); opacity: .8; display: none; }
#eko-modern .eb.log-empty .eb-log-empty { display: block; }
#eko-modern .eb.log-empty .eb-log-list { display: none; }
/* the handle: the tab's own face (the history's bottom edge, centred, just above the field): chevron up, open: down */
#eko-modern .eb-logbtn { position: absolute; left: 50%; bottom: var(--eb-tuck); width: var(--eb-tab-w); height: var(--eb-tab-h);
  translate: -50% 0; display: grid; place-items: center; background: none; }
#eko-modern .eb-logbtn:hover { filter: brightness(1.15); }
#eko-modern .eb-logbtn:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }
#eko-modern .eb-logbtn > i { width: 7px; height: 7px; border: solid var(--eko-bar-icon-ink); border-width: 2.5px 0 0 2.5px; border-radius: 1px;
  rotate: 45deg; translate: 0 2px; transition: rotate .2s, translate .2s; }
#eko-modern .eb.log-open .eb-logbtn > i { rotate: 225deg; translate: 0 -2px; }
#eko-modern .eb-logbtn-new { position: absolute; top: 1px; right: 6px; width: 7px; height: 7px; border-radius: 50%; background: var(--eko-bar-badge);
  box-shadow: 0 0 0 1px #fff; display: none; }
#eko-modern .eb-logbtn.has-new .eb-logbtn-new { display: block; }
#eko-modern .eb-talk.is-off .eb-logbtn, #eko-modern .eb-talk.is-off .eb-log { display: none; }

/* the captioned buttons (bottomBar.js CTA: the house's "decorate" / "back to the house"): a tab above the bar's right end (RTL: where reading starts; the left end is the house's own panel: lock, gardener, the edit mode's info) -
   the bar's green strip colour, rounded, the same round plate as every button + the game's caption (i18n) in the bar's
   ink; it steps aside while the chat history is open (it would sit over it) */
#eko-modern .eb-cta { position: absolute; right: 14px; bottom: calc(100% + 6px); display: flex; gap: 6px; direction: rtl; z-index: 2;
  transition: opacity .15s ease, translate .25s var(--eko-spring); }
#eko-modern .eb-cta[hidden] { display: none; }
#eko-modern .eb.log-open .eb-cta { opacity: 0; translate: 0 6px; pointer-events: none; }
#eko-modern .eb-tool--cta { width: auto; height: auto; min-height: calc(var(--eb-btn, var(--eko-bar-btn)) * .86 + 8px); border-radius: 999px;
  display: flex; align-items: center; gap: 8px; padding: 4px; padding-inline-end: 14px; background: var(--eko-bar-bg);
  box-shadow: inset 0 1px rgba(255, 255, 255, .35), 0 3px 6px rgba(10, 30, 20, .45); }
#eko-modern .eb-tool--cta:hover { background: var(--eko-bar-bg); }
#eko-modern .eb-tool--cta .eb-plate { width: calc(var(--eb-btn, var(--eko-bar-btn)) * .86); height: calc(var(--eb-btn, var(--eko-bar-btn)) * .86); flex: none;
  border-radius: 50%; display: grid; place-items: center; background: var(--eko-bar-btn-bg);
  box-shadow: inset 0 2px 3px var(--eko-bar-btn-inset), 0 1px rgba(255, 255, 255, .45); transition: background-color .12s; }
#eko-modern .eb-tool--cta:hover .eb-plate { background: var(--eko-bar-btn-hover); }
#eko-modern .eb-tool--cta .eb-art { width: calc(var(--eb-icon, var(--eko-bar-icon)) * .86); height: calc(var(--eb-icon, var(--eko-bar-icon)) * .86); }
#eko-modern .eb-cap { font: 400 16px/1.1 var(--eko-font); color: var(--eko-bar-icon-ink); white-space: nowrap; text-shadow: 0 1px 2px rgba(0, 0, 0, .45); }
#eko-modern .eb.is-stack .eb-cta { right: 0; bottom: calc(100% + 56px); }
#eko-modern .eb.is-stack .eb-cap { font-size: 14px; }
#eko-modern .eb.is-stack.has-popup .eb-cta { visibility: hidden; }

/* sound + logout: to the right of the bar (the kit is switched in the settings window) */
#eko-modern .eb-side { position: absolute; left: calc(100% + 6px); top: 50%; transform: translateY(-50%); display: flex; flex-direction: column;
  align-items: center; gap: 3px; }
#eko-modern .eb-sbtn { position: relative; width: 22px; height: 18px; padding: 0; border: 0; background: none; cursor: pointer; display: grid;
  place-items: center; transition: transform .14s; }
#eko-modern .eb-sbtn[hidden] { display: none; }
#eko-modern .eb-sbtn img { max-width: 100%; max-height: 100%; object-fit: contain; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, .5)); pointer-events: none; }
#eko-modern .eb-sbtn--logout { height: 20px; }
#eko-modern .eb-sbtn:hover { transform: scale(1.15); }
#eko-modern .eb-sbtn:active { transform: scale(.94); }
#eko-modern .eb-sbtn:focus-visible { outline: 2px solid #fff; outline-offset: 2px; border-radius: 6px; }
#eko-modern .eb-sbtn--sound[aria-pressed="true"] img { opacity: .6; }
#eko-modern .eb-sbtn--sound[aria-pressed="true"]::after { content: ""; position: absolute; left: 50%; top: 50%; width: 24px; height: 3px;
  border-radius: 2px; background: var(--eko-bar-badge); box-shadow: 0 0 0 1.5px #fff; transform: translate(-50%, -50%) rotate(-40deg); }

/* phones (< 720 px, bottomBar.js fitBar): the field on its own row above the bar with sound / logout beside it; the buttons
   share the whole width (their size from fitBar) */
#eko-modern .eb.is-stack { width: calc(100% - 12px); margin-left: 0; gap: 0; padding: 0 12px; justify-content: space-between;
  bottom: max(var(--eb-bottom, 8px), env(safe-area-inset-bottom, 0px)); }
#eko-modern .eb.is-stack .eb-talk { position: absolute; left: 64px; right: 0; bottom: calc(100% + 8px); height: var(--eb-field, 40px);
  box-shadow: inset 0 2px 3px var(--eko-bar-btn-inset), 0 2px 6px rgba(10, 30, 20, .35); }
#eko-modern .eb.is-stack .eb-side { left: 4px; top: auto; bottom: calc(100% + 12px); transform: none; flex-direction: row; gap: 10px; }
#eko-modern .eb.is-stack .eb-sbtn { width: 24px; height: 22px; }
#eko-modern .eb.is-stack.has-popup .eb-talk, #eko-modern .eb.is-stack.has-popup .eb-side { visibility: hidden; }
#eko-modern .eb.is-stack .eb-log { width: calc(100vw - 16px); left: calc(50% - 32px); max-height: min(230px, 34vh); }
#eko-modern .eb.is-stack.has-popup .eb-log { visibility: hidden; }

/* a 1 on 1 game on screen (bottomBar.js chatOnly): the message field alone, centred low over the game
   (after the phone rules: it wins over them) */
#eko-modern .eb.is-chat-only, #eko-modern .eb.is-stack.is-chat-only { width: min(480px, calc(100% - 24px)); margin-left: 0; padding: 0; }
#eko-modern .eb.is-chat-only .eb-bg, #eko-modern .eb.is-chat-only .eb-set, #eko-modern .eb.is-chat-only .eb-cta,
#eko-modern .eb.is-chat-only .eb-side { display: none; }
#eko-modern .eb.is-chat-only .eb-talk, #eko-modern .eb.is-stack.is-chat-only .eb-talk { position: relative; left: auto; right: auto; bottom: auto; flex: 1;
  box-shadow: inset 0 2px 3px var(--eko-bar-btn-inset), 0 2px 8px rgba(10, 30, 20, .45); }

/* tooltips: white with a tail, on every icon-only control (and the bar's buttons when their label is hidden) */
#eko-modern [data-tip]::after { content: attr(data-tip); position: absolute; bottom: calc(100% + 10px); left: 50%;
  transform: translate(-50%, 4px); background: #fff; color: var(--eko-text); font: 600 12px/1.2 system-ui, Arial, sans-serif; white-space: nowrap;
  padding: 6px 10px; border-radius: 8px; box-shadow: 0 6px 18px rgba(42, 35, 64, .18); opacity: 0; pointer-events: none;
  transition: opacity .12s, transform .2s var(--eko-spring); z-index: 2; }
#eko-modern [data-tip]::before { content: ""; position: absolute; bottom: calc(100% + 4px); left: 50%; transform: translateX(-50%);
  border: 6px solid transparent; border-top-color: #fff; border-bottom: 0; opacity: 0; transition: opacity .12s; z-index: 2;
  filter: drop-shadow(0 2px 1px rgba(42, 35, 64, .08)); }
#eko-modern [data-tip]:hover::after, #eko-modern [data-tip]:focus-visible::after { opacity: 1; transform: translate(-50%, 0); }
#eko-modern [data-tip]:hover::before, #eko-modern [data-tip]:focus-visible::before { opacity: 1; }

/* a computer's bar at its windows' size (owner 12-19; bottomBar.js fitBar z - 1 on a phone and in the tutorial): the
   stylesheet's own px above, times --eb-z. Sizes only, the same selectors as above (the phone / chat-only rules still win) */
#eko-modern .eb { margin-left: calc(-14px * var(--eb-z, 1)); gap: calc(12px * var(--eb-z, 1)); padding: 0 calc(16px * var(--eb-z, 1)); }
#eko-modern .eb-count { top: calc(-3px * var(--eb-z, 1)); right: calc(-3px * var(--eb-z, 1)); min-width: calc(18px * var(--eb-z, 1));
  height: calc(18px * var(--eb-z, 1)); padding: 0 calc(4px * var(--eb-z, 1)); border-radius: calc(9px * var(--eb-z, 1));
  font-size: calc(12px * var(--eb-z, 1)); line-height: calc(18px * var(--eb-z, 1)); }
#eko-modern .eb-text { font-size: clamp(calc(9px * var(--eb-z, 1)), calc(var(--eb-btn, var(--eko-bar-btn)) * .32), calc(14px * var(--eb-z, 1))); }
#eko-modern .eb-talk { gap: calc(6px * var(--eb-z, 1)); padding: 0 calc(4px * var(--eb-z, 1)); padding-inline-start: calc(14px * var(--eb-z, 1));
  --eb-tuck: calc(12px * var(--eb-z, 1)); --eb-tab-w: calc(48px * var(--eb-z, 1)); --eb-tab-h: calc(14px * var(--eb-z, 1)); }
#eko-modern .eb-field { font-size: max(calc(13px * var(--eb-z, 1)), calc(16px * var(--eb-k, 1))); }
#eko-modern .eb-wait-n { font-size: calc(12px * var(--eb-z, 1)); }
#eko-modern .eb-go[data-wait]::after { bottom: calc(100% + 8px * var(--eb-z, 1)); font-size: calc(13px * var(--eb-z, 1));
  padding: calc(5px * var(--eb-z, 1)) calc(9px * var(--eb-z, 1)); border-radius: calc(9px * var(--eb-z, 1)); }
#eko-modern .eb-log { width: max(100%, min(calc(380px * var(--eb-z, 1)), calc(100vw - 24px))); max-height: min(calc(270px * var(--eb-z, 1)), 40vh);
  padding: calc(8px * var(--eb-z, 1)) calc(6px * var(--eb-z, 1)) calc(var(--eb-tuck) + 14px * var(--eb-z, 1)) calc(8px * var(--eb-z, 1)); }
#eko-modern .eb-log-list { font-size: calc(15px * var(--eb-z, 1)); }
#eko-modern .eb-line { gap: calc(8px * var(--eb-z, 1)); padding: calc(3px * var(--eb-z, 1)) calc(6px * var(--eb-z, 1)); }
#eko-modern .eb-at { font-size: calc(11px * var(--eb-z, 1)); }
#eko-modern .eb-sep { gap: calc(8px * var(--eb-z, 1)); margin: calc(4px * var(--eb-z, 1)) calc(6px * var(--eb-z, 1)); font-size: calc(11px * var(--eb-z, 1)); }
#eko-modern .eb-log-empty { padding: calc(10px * var(--eb-z, 1)) calc(8px * var(--eb-z, 1)); font-size: calc(14px * var(--eb-z, 1)); }
#eko-modern .eb-go { width: calc(var(--eb-field, 40px) - 6px * var(--eb-z, 1)); height: calc(var(--eb-field, 40px) - 6px * var(--eb-z, 1)); }
#eko-modern .eb-logbtn-new { top: calc(1px * var(--eb-z, 1)); right: calc(6px * var(--eb-z, 1)); width: calc(7px * var(--eb-z, 1)); height: calc(7px * var(--eb-z, 1)); }
#eko-modern .eb-logbtn > i { width: calc(7px * var(--eb-z, 1)); height: calc(7px * var(--eb-z, 1)); border-width: calc(2.5px * var(--eb-z, 1)) 0 0 calc(2.5px * var(--eb-z, 1)); }
#eko-modern .eb-cta { right: calc(14px * var(--eb-z, 1)); bottom: calc(100% + 6px * var(--eb-z, 1)); gap: calc(6px * var(--eb-z, 1)); }
#eko-modern .eb-tool--cta { gap: calc(8px * var(--eb-z, 1)); padding: calc(4px * var(--eb-z, 1)); padding-inline-end: calc(14px * var(--eb-z, 1));
  min-height: calc(var(--eb-btn, var(--eko-bar-btn)) * .86 + 8px * var(--eb-z, 1)); }
#eko-modern .eb-cap { font-size: calc(16px * var(--eb-z, 1)); }
#eko-modern .eb-side { left: calc(100% + 6px * var(--eb-z, 1)); gap: calc(3px * var(--eb-z, 1)); }
#eko-modern .eb-sbtn { width: calc(22px * var(--eb-z, 1)); height: calc(18px * var(--eb-z, 1)); }
#eko-modern .eb-sbtn--logout { height: calc(20px * var(--eb-z, 1)); }
#eko-modern .eb-sbtn--sound[aria-pressed="true"]::after { width: calc(24px * var(--eb-z, 1)); height: calc(3px * var(--eb-z, 1)); }
#eko-modern [data-tip]::after { bottom: calc(100% + 10px * var(--eb-z, 1)); font-size: calc(12px * var(--eb-z, 1));
  padding: calc(6px * var(--eb-z, 1)) calc(10px * var(--eb-z, 1)); border-radius: calc(8px * var(--eb-z, 1)); }
#eko-modern [data-tip]::before { bottom: calc(100% + 4px * var(--eb-z, 1)); border-width: calc(6px * var(--eb-z, 1)) calc(6px * var(--eb-z, 1)) 0; }

/* ---- phone option ד (ui/phoneCleanRoom.js, ?phoneui=d; ModernHud fit / setOpen): folded = the field alone, in the look the
   1 on 1 games already give it, with one round button beside it (the bar's own plate, the history tab's chevron); open =
   the bar at the design's own size with that button at its end - on a phone held upright its buttons in two rows, each on
   the bar's own strip, the field's row above them as on every phone */
#eko-modern .eb-fold, #eko-modern .eb > .eb-bg2 { display: none; }
#eko-modern .eb.is-d .eb-fold { display: grid; }
#eko-modern .eb-fold > i { width: 11px; height: 11px; border: solid var(--eko-bar-icon-ink); border-width: 3px 0 0 3px; border-radius: 1px;
  rotate: -45deg; translate: 2px 0; transition: rotate .2s, translate .2s; }
#eko-modern .eb.is-d-open .eb-fold > i { rotate: 135deg; translate: -2px 0; }
#eko-modern .eb.is-d:not(.is-d-open) { width: min(480px, calc(100% - 34px - var(--eb-btn))); margin-left: calc((var(--eb-btn) + 10px) / -2); padding: 0; }
#eko-modern .eb.is-d:not(.is-d-open) > .eb-bg, #eko-modern .eb.is-d:not(.is-d-open) .eb-set, #eko-modern .eb.is-d:not(.is-d-open) .eb-side { display: none; }
#eko-modern .eb.is-d:not(.is-d-open) .eb-talk { position: relative; left: auto; right: auto; bottom: auto; flex: 1;
  box-shadow: inset 0 2px 3px var(--eko-bar-btn-inset), 0 2px 8px rgba(10, 30, 20, .45); }
#eko-modern .eb.is-d:not(.is-d-open) .eb-fold { position: absolute; left: calc(100% + 10px); top: 50%; translate: 0 -50%;
  box-shadow: inset 0 2px 3px var(--eko-bar-btn-inset), 0 2px 8px rgba(10, 30, 20, .45); }
#eko-modern .eb.is-d.is-d-win .eb-fold { visibility: hidden; }
#eko-modern .eb.is-d:not(.is-d-open) .eb-cta { right: 0; bottom: calc(100% + 8px); }   /* (a house's button: right over the field) */
#eko-modern .eb.is-d-rows2 { display: grid; grid-template-columns: auto auto; grid-template-rows: var(--eb-h) var(--eb-h); row-gap: 6px;
  column-gap: var(--eb-gap); justify-content: center; align-items: center; height: calc(var(--eb-h) * 2 + 6px); }
#eko-modern .eb.is-d-rows2 > .eb-bg { top: auto; bottom: 0; height: var(--eb-h); }
#eko-modern .eb.is-d-rows2 > .eb-bg2 { display: block; top: 0; bottom: auto; }
#eko-modern .eb.is-d-rows2 .eb-set--left { grid-area: 1 / 1; }
#eko-modern .eb.is-d-rows2 .eb-fold { grid-area: 1 / 2; }
#eko-modern .eb.is-d-rows2 .eb-set--right { grid-area: 2 / 1 / 3 / 3; justify-content: center; }

@media (prefers-reduced-motion: reduce) { #eko-modern * { transition: none !important; } #eko-modern .eb-log { will-change: auto; } #eko-modern .eb-talk.is-shake { animation: none; } #eko-modern .eb-tool.has-attn, #eko-modern .eb-tool.has-attn .eb-art { animation: none; } }
`,k={bag:`התיק שלי`,quests:`משימות`,map:`מפה`,buddies:`חברים`,emoticons:`רגשות`,house:`הבית`,animal:`חיית מחמד`,cards:`אלבום`,ranger:`הודעות סייר`,gift:`קוד מתנה`,settings:`הגדרות`,sound:`צליל`,mute:`השתקה`,unmute:`הפעלת צליל`,logout:`יציאה`,classic:`חזרה למראה הקלאסי`,chatPlaceholder:`כתבו הודעה…`,send:`שליחה`,noChat:`הצ׳אט סגור עכשיו`,bar:`סרגל המשחק`,chatLog:`הצ׳אט בחדר`,chatLogOpen:`הצגת הצ׳אט של החדר`,chatLogClose:`הסתרת הצ׳אט של החדר`,chatLogEmpty:`עוד אין הודעות בחדר מאז שנכנסתם`,wait:`רגע…`,barOpen:`פתיחת הסרגל`,barClose:`סגירת הסרגל`,chatLogBefore:`עד כאן: לפני שנכנסתם`};function A(e,t){let n=new Set(t.map(e=>e.id)),r=e.filter(e=>!n.has(e)),i=new Set(e);return{gone:r,added:t.filter(e=>!i.has(e.id))}}function j(e,t=24){return!e||e.scrollHeight-e.scrollTop-e.clientHeight<=t}var M=[6e3,6e4],N=5e3;function P(e){let t=String(e||``).trim();if(!t||t===`transparent`)return 0;let n=t.match(/^rgba?\(([^)]*)\)$/i);if(!n)return 1;let r=n[1].split(/[\s,/]+/).filter(Boolean);if(r.length<4)return 1;let i=r[3].endsWith(`%`)?parseFloat(r[3])/100:parseFloat(r[3]);return Number.isFinite(i)?i:1}function F(e){let t=[];for(let[n,r]of Object.entries(e.pics||{}))r!==`ok`&&t.push(`pic-${n}-${r}`);let n=e.bg;n?(n.img&&n.img!==`none`||t.push(`strip-noimage`),n.w>1&&n.h>1||t.push(`strip-size`),(n.disp===`none`||n.vis===`hidden`||+n.op==0)&&t.push(`strip-hidden`)):t.push(`no-strip`),e.field!=null&&P(e.field)<.05&&t.push(`field-clear`),e.plate!=null&&P(e.plate)<.05&&t.push(`plate-clear`),e.top===!1&&t.push(`covered`);let r=e.root;return r&&(r.disp===`none`||r.vis===`hidden`||+r.op==0)&&t.push(`root-hidden`),t}var I=e=>new Promise(t=>{let n=new Image,r=setTimeout(()=>t(`slow`),N);n.onload=()=>{clearTimeout(r),t(n.naturalWidth>0?`ok`:`err`)},n.onerror=()=>{clearTimeout(r),t(`err`)},n.src=e}),L=e=>e?`${e.tagName.toLowerCase()}${e.id?`#`+e.id:``}${typeof e.className==`string`&&e.className?`.`+e.className.trim().split(/\s+/).slice(0,2).join(`.`):``}`:`-`;async function R(e,t){var n,r;let i=e=>e?getComputedStyle(e):null,a=t=>e.querySelector(t),o=a(`.eb-bg-mid`),s=a(`.eb-talk`),c=a(`.eb-tool:not([hidden])`),l=e.parentElement,u=await Promise.all(Object.entries(t).map(async([e,t])=>[e,await I(t)])),d=o==null?void 0:o.getBoundingClientRect(),f=i(o),p=i(l),m=null,h=null;return d&&d.width>1&&d.height>1&&(h=document.elementFromPoint(d.left+Math.min(40,d.width/2),d.top+d.height/2),m=!!(h&&e.contains(h))),{pics:Object.fromEntries(u),bg:o?{img:f.backgroundImage===`none`?`none`:`url`,w:Math.round(d.width),h:Math.round(d.height),vis:f.visibility,op:f.opacity,disp:f.display}:null,field:s&&!s.hidden?i(s).backgroundColor:null,plate:c?i(c).backgroundColor:null,top:m,topTag:L(h),root:p?{disp:p.display,vis:p.visibility,op:p.opacity,z:p.zIndex}:null,forced:!!((n=(r=globalThis).matchMedia)!=null&&n.call(r,`(forced-colors: active)`).matches),dpr:globalThis.devicePixelRatio||1,vw:globalThis.innerWidth,vh:globalThis.innerHeight,ua:(navigator.userAgent.match(/(Edg|OPR|YaBrowser|Firefox|Chrome|Version)\/[\d.]+/g)||[]).join(` `).slice(0,60)}}function z(e,t){let n=Object.entries(e.pics||{}).map(([e,t])=>`${e[0]}=${t}`).join(`,`),r=e.bg?`${e.bg.img} ${e.bg.w}x${e.bg.h} ${e.bg.disp}/${e.bg.vis}/${e.bg.op}`:`-`,i=e.root?`${e.root.disp}/${e.root.vis}/${e.root.op}/z${e.root.z}`:`-`;return`[uikit] bar not drawn: ${t.join(` `)} | pics ${n} | strip ${r} | field ${e.field??`-`} plate ${e.plate??`-`} | top ${e.topTag} | root ${i} | fc=${+!!e.forced} dpr=${e.dpr} ${e.vw}x${e.vh} | ${e.ua}`}function B(t,n,r=()=>!1){let i=!1,a=M.map(a=>setTimeout(async()=>{var a;if(!(i||document.visibilityState===`hidden`||r()||!((a=t.el)!=null&&a.isConnected)))try{let a=await R(t.el,n);if(i||r())return;let o=F(a);if(!o.length)return;i=!0,e(`error`,z(a,o)),console.warn(z(a,o))}catch{}},a));return()=>a.forEach(clearTimeout)}var V=e=>`${String(e.getHours()).padStart(2,`0`)}:${String(e.getMinutes()).padStart(2,`0`)}`,H=/[^א-ת a-zA-Z0-9!?.,'":;()+=_@#$%&*/<>-]/g,U=e=>`/${y}icons/${e}.webp`,W=e=>`/${y}${w(e)}`,G=class{constructor(){var e;this.blobs=new Map,this.live=new WeakMap,this.blobOk=typeof((e=URL)==null?void 0:e.createObjectURL)==`function`}preload(){for(let e of b)D(e)&&this.blob(e)}blob(e){let t=this.blobs.get(e);return t===void 0?(this.blobs.set(e,`loading`),fetch(U(e)).then(e=>e.ok?e.blob():null).then(t=>this.blobs.set(e,t)).catch(()=>this.blobs.set(e,null)),null):t instanceof Blob?t:null}free(e){let t=this.live.get(e);t&&(URL.revokeObjectURL(t),this.live.delete(e))}play(e,t){this.free(e);let n=this.blobOk&&this.blob(t);if(!n){e.src=U(t);return}let r=URL.createObjectURL(n);e.onerror=()=>{this.blobOk=!1,e.onerror=null,e.src=U(t)},e.src=r,this.live.set(e,r)}still(e,t){e.onerror=null,this.free(e);let n=U(t);e.src.endsWith(n)||(e.src=n)}},K=class{constructor({store:e,intents:t,root:r}){this.store=e,this.intents=t,this.marks=v(),this.player=new G;let i=this.el=document.createElement(`nav`);i.className=`eb`,i.setAttribute(`aria-label`,k.bar),i.dataset.surface=`hud.bar`,i.dir=`ltr`;for(let e of S)i.style.setProperty(`--eb-art-${e}`,`url("${W(e)}")`);i.innerHTML=`
      <div class="eb-bg" aria-hidden="true"><i class="eb-bg-left"></i><i class="eb-bg-mid"></i><i class="eb-bg-right"></i></div>
      <div class="eb-set eb-set--left" data-set="left"></div>
      <form class="eb-talk" data-surface="hud.chat" autocomplete="off">
        <section class="eb-log" aria-label="${k.chatLog}">
          <div class="eb-log-body" id="eb-log-body" aria-hidden="true" inert>
            <div class="eb-log-list" role="log" aria-live="polite" aria-relevant="additions" tabindex="0" dir="rtl"></div>
            <p class="eb-log-empty">${k.chatLogEmpty}</p>
          </div>
          <button type="button" class="eb-logbtn" aria-controls="eb-log-body" aria-expanded="false" aria-label="${k.chatLogOpen}" title="${k.chatLog}"><i aria-hidden="true"></i><b class="eb-logbtn-new" aria-hidden="true"></b></button>
        </section>
        <input class="eb-field" type="text" enterkeyhint="send" placeholder="${k.chatPlaceholder}" aria-label="${k.chatPlaceholder}">
        <button type="submit" class="eb-go" disabled aria-label="${k.send}"></button>
      </form>
      <div class="eb-set eb-set--right" data-set="right"></div>
      <div class="eb-cta" data-set="cta" hidden></div>
      <div class="eb-side">
        <button type="button" class="eb-sbtn eb-sbtn--sound" data-side="sound" aria-label="${k.mute}" aria-pressed="false"><img alt="" src="${U(`mute`)}"></button>
        <button type="button" class="eb-sbtn eb-sbtn--logout" data-side="logout" aria-label="${k.logout}"><img alt="" src="${U(`logout`)}"></button>
      </div>`,this.buttons=new Map;for(let[e,t]of Object.entries(d)){let n=i.querySelector(`[data-set="${e}"]`);for(let e of t)n.appendChild(this.makeTool(e))}this.cta=i.querySelector(`[data-set="cta"]`);for(let e of g)this.cta.appendChild(this.makeTool(e));if(this.dOpen=!1,n()){let e=i.querySelector(`.eb-bg`),t=e.cloneNode(!0);t.classList.add(`eb-bg2`),e.after(t);let n=this.fold=document.createElement(`button`);n.type=`button`,n.className=`eb-tool eb-fold`,n.setAttribute(`aria-expanded`,`false`),n.setAttribute(`aria-label`,k.barOpen),n.appendChild(document.createElement(`i`)),n.addEventListener(`click`,()=>{this.setOpen(!this.dOpen),n.blur()}),i.querySelector(`[data-set="right"]`).after(n),this.onOutside=e=>{this.dOpen&&!i.contains(e.target)&&!this.popupUp&&this.setOpen(!1)},document.addEventListener(`pointerdown`,this.onOutside,!0)}r.appendChild(i),this.stopBarCheck=B(this,Object.fromEntries(S.map(e=>[e,W(e)])),()=>this.el.classList.contains(`is-hidden`)||this.el.classList.contains(`is-chat-only`)||this.el.classList.contains(`is-d`)&&!this.el.classList.contains(`is-d-open`)),this.form=i.querySelector(`form`),this.input=o(i.querySelector(`.eb-field`)),this.go=i.querySelector(`.eb-go`),this.sound=i.querySelector(`[data-side="sound"]`),this.history=[],this.hptr=0,this.log=i.querySelector(`.eb-log`),this.logList=i.querySelector(`.eb-log-list`),this.logBody=i.querySelector(`.eb-log-body`),this.logBtn=i.querySelector(`.eb-logbtn`),this.logRows=new Map,this.logOpen=!1,this.logStick=!0,this.logUnseen=!1,this.logBtn.addEventListener(`click`,e=>{e.preventDefault(),e.stopPropagation(),this.toggleLog()}),this.logList.addEventListener(`scroll`,()=>{this.logStick=j(this.logList)}),this.log.addEventListener(`keydown`,e=>{e.stopPropagation(),e.key===`Escape`&&(this.toggleLog(!1),this.input.focus())}),this.form.addEventListener(`submit`,e=>{e.preventDefault(),this.send()}),this.input.addEventListener(`input`,()=>{let e=this.input.value.replace(H,``);e!==this.input.value&&(this.input.value=e),this.go.disabled=!this.input.value.trim()}),this.input.addEventListener(`keydown`,e=>{e.stopPropagation(),this.intents.run(`hud.key`,e),e.key===`ArrowUp`&&(this.hptr=Math.max(0,this.hptr-1),this.input.value=this.history[this.hptr]??``,e.preventDefault()),e.key===`ArrowDown`&&(this.hptr=Math.min(this.history.length,this.hptr+1),this.input.value=this.history[this.hptr]??``,e.preventDefault()),e.key===`Escape`&&this.logOpen?(this.toggleLog(!1),e.preventDefault()):e.key===`Escape`&&this.input.blur(),this.go.disabled=!this.input.value.trim()}),this.input.addEventListener(`keyup`,e=>e.stopPropagation()),i.addEventListener(`click`,e=>{var t,n;let r=(t=(n=e.target).closest)==null?void 0:t.call(n,`button`);if(!r||r.type===`submit`)return;let i=r.dataset.id||r.dataset.side;i&&(this.press(i),r.blur())});let a=i.querySelector(`[data-side="logout"] img`);i.querySelector(`[data-side="logout"]`).addEventListener(`mouseenter`,()=>this.player.play(a,C.logout.hover)),i.querySelector(`[data-side="logout"]`).addEventListener(`mouseleave`,()=>this.player.still(a,C.logout.still));for(let e of[`pointerdown`,`pointerup`,`mousedown`,`mouseup`,`touchstart`,`touchend`,`wheel`])i.addEventListener(e,e=>e.stopPropagation(),{passive:!0});this.onResize=()=>this.fit(),window.addEventListener(`resize`,this.onResize),this.offs=[e.on(`hud`,()=>this.render(),!0),e.on(`windows`,()=>this.render()),e.on(`tokens`,()=>this.fit()),e.on(`uiZoom`,()=>this.fit()),e.on(`uiZoomScale`,()=>this.fit()),e.on(`sendArrow`,e=>{this.go.innerHTML=s(e)},!0),e.on(`chatLog`,e=>this.renderLog(e),!0)],(window.requestIdleCallback||(e=>setTimeout(e,1500)))(()=>this.player.preload())}makeTool(e){let t=document.createElement(`button`);t.type=`button`,t.className=`eb-tool`+(e.css?` anim-${e.css}`:``),t.dataset.id=e.id,t.setAttribute(`aria-label`,e.label||e.id),e.title&&(t.title=e.title),e.toggle&&t.setAttribute(`aria-pressed`,`false`),t.hidden=!0;let n=document.createElement(`span`);n.className=`eb-art`,e.scale&&(n.style.scale=String(e.scale));let r=null;if(e.still?(r=document.createElement(`img`),r.alt=``,r.src=U(e.still),r.draggable=!1,e.nudge&&(r.style.translate=`${e.nudge[0]*100}% ${e.nudge[1]*100}%`),n.appendChild(r)):e.text&&(n.innerHTML=`<span class="eb-text">${e.text}</span>`),e.cta){t.classList.add(`eb-tool--cta`);let e=document.createElement(`span`);e.className=`eb-plate`,e.appendChild(n),t.appendChild(e)}else t.appendChild(n);if(e.caption){let e=document.createElement(`span`);e.className=`eb-cap`,e.dir=`rtl`,t.appendChild(e)}let i=document.createElement(`span`);i.className=`eb-count`,t.appendChild(i);let a={t:e,b:t,img:r,art:n,count:i,hover:!1,on:!1,attn:!1};return t.addEventListener(`mouseenter`,()=>{a.hover=!0,this.show(a)}),t.addEventListener(`mouseleave`,()=>{a.hover=!1,this.show(a)}),this.buttons.set(e.id,a),t}show(e){let{t,img:n}=e;if(!n)return;let r=e.on&&t.active||e.hover&&t.hover,i=e.on&&t.active?t.active:e.hover&&t.hover?t.hover:t.still;e.art.style.scale=String(r&&t.animScale||t.scale||``),e.pic!==i&&(e.pic=i,i===t.still?this.player.still(n,i):this.player.play(n,i))}press(e){let t=this.store.get(`hud`);this.marks.press(e);let n=T(e,{afk:!1});n&&this.intents.run(...n),this.render(t)}send(){let e=this.input.value;if(!e.trim())return;let t=+this.intents.run(`chat.gap`)||0;if(t>0)this.waitHint(t);else if(this.intents.run(`chat.send`,e)===!1){let e=+this.intents.run(`chat.gap`)||0;e>0&&this.waitHint(e)}else this.history.push(e),this.history.length>10&&this.history.shift(),this.hptr=this.history.length,this.input.value=``,this.go.disabled=!0}waitHint(e){let t=performance.now()+e;this.form.classList.remove(`is-shake`),this.form.offsetWidth,this.form.classList.add(`is-shake`),this.go.classList.add(`is-wait`),this.go.dataset.wait=k.wait;let n=this.go.querySelector(`.eb-wait-n`);n||(n=document.createElement(`span`),n.className=`eb-wait-n`,this.go.appendChild(n)),clearInterval(this.waitTimer);let r=()=>{let e=t-performance.now();e<=0?(clearInterval(this.waitTimer),this.go.classList.remove(`is-wait`),n.remove(),delete this.go.dataset.wait):n.textContent=(e/1e3).toFixed(1)};r(),this.waitTimer=setInterval(r,100)}toggleLog(e=!this.logOpen){this.logOpen=!!e,this.el.classList.toggle(`log-open`,this.logOpen),this.logBody.setAttribute(`aria-hidden`,this.logOpen?`false`:`true`),this.logBody.inert=!this.logOpen,this.logBtn.setAttribute(`aria-expanded`,this.logOpen?`true`:`false`),this.logBtn.setAttribute(`aria-label`,this.logOpen?k.chatLogClose:k.chatLogOpen),this.logOpen&&(this.logUnseen=!1,this.logBtn.classList.remove(`has-new`),this.logStick=!0,this.scrollLog())}scrollLog(){let e=this.logList;e.scrollTop=e.scrollHeight}renderLog(e){let t=(e==null?void 0:e.lines)||[],n=this.logStick||j(this.logList),{gone:r,added:i}=A([...this.logRows.keys()],t);for(let e of r){var a;(a=this.logRows.get(e))==null||a.remove(),this.logRows.delete(e)}let o=new Set(i.map(e=>e.id)),s=null;for(let e=t.length-1;e>=0;e--){let n=t[e];if(!o.has(n.id)){s=this.logRows.get(n.id)||s;continue}if(n.sep){let e=document.createElement(`div`);e.className=`eb-sep`,e.setAttribute(`role`,`separator`),e.textContent=k.chatLogBefore,this.logList.insertBefore(e,s),this.logRows.set(n.id,e),s=e;continue}let r=document.createElement(`div`);r.className=`eb-line`+(n.mine?` is-mine`:``)+(n.before?` is-before`:``);let i=document.createElement(`b`);i.className=`eb-who`,i.textContent=n.name?`${n.name}:`:``;let a=document.createElement(`span`);a.className=`eb-said`,a.dir=`auto`,a.textContent=n.text;let c=new Date(n.at),l=document.createElement(`time`);l.className=`eb-at`,l.dateTime=c.toISOString(),l.textContent=V(c),l.title=c.toLocaleString(`he-IL`,{dateStyle:`full`,timeStyle:`medium`});let u=document.createElement(`span`);u.className=`eb-msg`,u.append(i,` `,a),r.append(u,l),this.logList.insertBefore(r,s),this.logRows.set(n.id,r),s=r}this.el.classList.toggle(`log-empty`,!t.length),i.length&&!this.logOpen&&i.some(e=>!e.mine&&!e.before)&&(this.logUnseen=!0,this.logBtn.classList.add(`has-new`)),t.length||(this.logUnseen=!1,this.logBtn.classList.remove(`has-new`)),n&&(this.logStick=!0,this.scrollLog())}setAttention(e,t){!!e.attn!==t&&(e.attn=t,e.b.classList.toggle(`has-attn`,t))}setGlow(e,t){(e.glow||``)!==t&&(e.glow=t,t?e.b.dataset.glow=t:delete e.b.dataset.glow)}render(e=this.store.get(`hud`)){if(!e)return;this.el.classList.toggle(`is-hidden`,f(e)),this.asleep(f(e)),this.el.classList.toggle(`is-chat-only`,x(e)),this.el.classList.toggle(`has-popup`,!!(e.buddiesOpen||e.emoticonsOpen)),this.fold&&(this.popupUp=!!(e.buddiesOpen||e.emoticonsOpen),this.dOpen&&(f(e)||e.anyWindow)&&this.setOpen(!1),this.el.classList.toggle(`is-d-win`,!!e.anyWindow)),f(e)&&this.logOpen&&this.toggleLog(!1);let t=this.store.get(`windows`)||{},n=!1,r=0,i=0;for(let a of this.buttons.values()){let o=a.t.id,s=E(o,e);if(a.b.hidden=!s,s&&a.t.cta?i++:s&&r++,a.t.caption){let t=p(a.t,e)||a.t.label;a.cap!==t&&(a.cap=t,a.b.querySelector(`.eb-cap`).textContent=t,a.b.setAttribute(`aria-label`,t))}let l=u(o,e,t,n);if(a.t.toggle&&a.b.setAttribute(`aria-pressed`,l?`true`:`false`),a.b.classList.toggle(`is-on`,l),l!==a.on&&(a.on=l,this.show(a)),a.t.attention&&this.setAttention(a,s&&this.marks.attention(o,_(o,e))),a.t.glow&&this.setGlow(a,s?c(o,e):``),a.t.badge){let t=this.marks.count(o,e.buddyRequests||0);a.count.textContent=t?String(t):``}}this.sound.setAttribute(`aria-pressed`,e.muted?`true`:`false`),this.sound.setAttribute(`aria-label`,e.muted?k.unmute:k.mute),this.sound.hidden=!e.mute,this.el.querySelector(`[data-side="logout"]`).hidden=!e.logout;let a=!!e.chat&&!e.noChat&&!e.offline;this.form.classList.toggle(`is-off`,!a),this.input.disabled=!a,this.input.placeholder=e.offline?e.offlineText||k.chatPlaceholder:e.noChat?k.noChat:k.chatPlaceholder,this.form.hidden=!e.chat&&!e.noChat,this.cta.hidden=!i,r!==this.shownN&&(this.shownN=r,this.fit())}asleep(e){e?this.sleepTimer||this.el.classList.contains(`is-asleep`)||(this.sleepTimer=setTimeout(()=>{this.sleepTimer=null,this.el.classList.contains(`is-hidden`)&&this.el.classList.add(`is-asleep`)},500)):(clearTimeout(this.sleepTimer),this.sleepTimer=null,this.el.classList.remove(`is-asleep`))}setOpen(e){this.fold&&this.dOpen!==e&&(this.dOpen=e,this.el.classList.toggle(`is-d-open`,e),this.fold.setAttribute(`aria-expanded`,e?`true`:`false`),this.fold.setAttribute(`aria-label`,e?k.barClose:k.barOpen),this.fit())}fit(){let e=this.store.get(`tokens`);if(!e||typeof window>`u`)return;let n=this.store.get(`uiZoom`)||0,r=!!this.fold&&t(window.innerWidth,window.innerHeight);!r&&this.dOpen&&(this.dOpen=!1,this.el.classList.remove(`is-d-open`),this.fold.setAttribute(`aria-expanded`,`false`)),this.el.classList.toggle(`is-d`,r);let i=r?m(window.innerWidth,(this.shownN||12)+1,e):h(window.innerWidth,this.shownN||12,e,window.innerHeight,n,this.store.get(`uiZoomScale`)||1);this.el.classList.toggle(`is-d-rows2`,r&&this.dOpen&&i.rows===2);let a=this.el.style;this.el.classList.toggle(`is-stack`,i.stack),a.setProperty(`--eb-btn`,`${i.btn}px`),a.setProperty(`--eb-icon`,`${i.icon}px`),a.setProperty(`--eb-gap`,`${i.gap}px`),a.setProperty(`--eb-h`,`${i.height}px`),i.stack||i.barW>=i.width&&!(n>0)?a.removeProperty(`--eb-w`):a.setProperty(`--eb-w`,`${i.barW}px`),a.setProperty(`--eb-k`,String(i.k)),a.setProperty(`--eb-field`,`${i.field}px`),a.setProperty(`--eb-bottom`,`${i.bottom}px`),a.setProperty(`--eb-z`,String(i.z))}destroy(){var e;(e=this.stopBarCheck)==null||e.call(this),this.onOutside&&document.removeEventListener(`pointerdown`,this.onOutside,!0);for(let e of this.offs)e();window.removeEventListener(`resize`,this.onResize),clearTimeout(this.sleepTimer),this.el.remove()}};function q(e){r(),i(`eko-modern-css`,O);let t=document.createElement(`div`);t.id=`eko-modern`,t.dir=`rtl`,t.lang=`he`,document.body.appendChild(t);let n={store:e.store,intents:e.intents,root:t};return e.surfaces.push(new K(n)),t}export{q as mountModernKit};