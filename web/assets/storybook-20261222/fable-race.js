(() => {"use strict";
const $=id=>document.getElementById(id),all=q=>Array.from(document.querySelectorAll(q));
const chapters=all(".full-story li").map(li=>({title:li.querySelector("strong").textContent,text:li.querySelector("p").textContent}));
const scenes=["על שפת האגם","קו הזינוק","בצל העץ","המרוץ לקראת הסיום","מגיעים לקו הסיום"];
const positions=[{t:16,h:44},{t:28,h:56},{t:82,h:56},{t:88,h:60},{t:88,h:60}];
let current=0;

/* Render the same native game pet frame sheet without synthetic geometry or whole-character bouncing. */
const turtleArt=document.querySelector("#runner-turtle .native-turtle-art"),walkSheet=new Image();
const turtleCanvas=turtleArt?.querySelector("canvas"),turtleCtx=turtleCanvas?.getContext("2d");
let turtleWalkToken=0,turtleWalkLast=-1,priorChapter=-1;
function stopNativeTurtle(){if(turtleWalkToken)cancelAnimationFrame(turtleWalkToken);turtleWalkToken=0;turtleArt?.classList.remove("is-playing");if(turtleArt)turtleArt.dataset.nativeFrame="still"}
function nativeTurtleWalk(chapter){
 const forward=chapter>priorChapter&&priorChapter>=0&&chapter>=1&&chapter<=3;priorChapter=chapter;stopNativeTurtle();
 if(!forward||!walkSheet.complete||!walkSheet.naturalWidth||!turtleCtx||document.hidden||document.body.classList.contains("motion-paused")||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
 const start=performance.now();turtleArt.classList.add("is-playing");
 function frame(now){
  const elapsed=now-start;
  if(elapsed>=1450||document.hidden||document.body.classList.contains("motion-paused")||matchMedia("(prefers-reduced-motion: reduce)").matches){stopNativeTurtle();return}
  const i=Math.floor(elapsed*12/1000)%16;
  if(turtleWalkLast!==i){turtleCtx.clearRect(0,0,208,118);turtleCtx.drawImage(walkSheet,(i%4)*208,Math.floor(i/4)*118,208,118,0,0,208,118);turtleArt.dataset.nativeFrame=String(i);turtleWalkLast=i}
  turtleWalkToken=requestAnimationFrame(frame);
 }
 turtleWalkLast=-1;frame(start);
}
walkSheet.src="/assets/storybook-20261222/fable-turtle-native-walk.png";
document.addEventListener("visibilitychange",()=>{if(document.hidden)stopNativeTurtle()});

function render(){
 nativeTurtleWalk(current);
 const chapter=chapters[current],scene=$("race-illustration");
 scene.dataset.step=String(current);document.querySelector(".race-reader").dataset.turn=document.querySelector(".race-reader").dataset.turn==="a"?"b":"a";scene.setAttribute("aria-label",scenes[current]+": הצב והארנב");
 $("scene-label").textContent=scenes[current];$("race-progress").textContent="פרק "+(current+1)+" מתוך "+chapters.length;
 $("race-chapter-title").textContent=chapter.title;$("race-chapter-text").textContent=chapter.text;
 $("runner-turtle").style.setProperty("--p",positions[current].t+"%");$("runner-hare").style.setProperty("--p",positions[current].h+"%");$("sleepy").style.setProperty("--sleep",positions[current].h+"%");
 $("race-prev").disabled=current===0;$("race-next").textContent=current===chapters.length-1?"לקרוא שוב":"המשך הסיפור";
 all("[data-race]").forEach((button,i)=>i===current?button.setAttribute("aria-current","step"):button.removeAttribute("aria-current"));all("[data-race-jump]").forEach(a=>Number(a.dataset.raceJump)===current?a.setAttribute("aria-current","page"):a.removeAttribute("aria-current"));
}
$("race-prev").addEventListener("click",()=>{if(current>0){current--;render()}});
$("race-next").addEventListener("click",()=>{current=(current+1)%chapters.length;render()});
all("[data-race]").forEach(button=>button.addEventListener("click",()=>{const i=Number(button.dataset.race);if(i>=0&&i<chapters.length){current=i;render()}}));
all("[data-race-jump]").forEach(a=>a.addEventListener("click",()=>{current=Number(a.dataset.raceJump);render()}));
const feedback=["גם כשקשה, אפשר להתחיל מצעד קטן. נסו שוב!","בדיוק! התמדה, בקשת עזרה וכבוד לחברים הם דרך נהדרת להתקדם.","אנחנו לא צריכים להשוות את הקצב של אחרים לשלנו. עודדו חברים ונסו שוב!"];
all("[data-reflect]").forEach(button=>button.addEventListener("click",()=>{const value=Number(button.dataset.reflect);all("[data-reflect]").forEach(b=>b.dataset.chosen=String(b===button));$("reflect-feedback").textContent=feedback[value]}));
render();
})();