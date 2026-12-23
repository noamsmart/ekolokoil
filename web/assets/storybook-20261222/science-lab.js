(() => {
"use strict";
const $=id=>document.getElementById(id), all=(q)=>Array.from(document.querySelectorAll(q));
const topics=["water","light","plants","gravity"];
function topicView(id){
 if(!topics.includes(id))return;
 topics.forEach(k=>{$(k).hidden=k!==id;});
 all("[data-topic]").forEach(x=>x.dataset.topic===id?x.setAttribute("aria-current","true"):x.removeAttribute("aria-current"));
}
all("[data-topic]").forEach(a=>a.addEventListener("click",()=>topicView(a.dataset.topic)));
window.addEventListener("hashchange",()=>topicView(location.hash.slice(1)));
topicView(topics.includes(location.hash.slice(1))?location.hash.slice(1):"water");
const water=[
 "התאדות: חום השמש גורם למים נוזליים להפוך לאדי מים בלתי נראים. החצים מסמנים את התהליך.",
 "התעבות: כשהאוויר מתקרר, אדי מים יכולים להפוך לטיפות מים זעירות או לגבישי קרח, וכך נוצרים עננים.",
 "משקעים: מים חוזרים ארצה מהעננים כגשם, שלג או ברד.",
 "הצטברות וזרימה: חלק מהמים זורם בנחלים ובנהרות אל אגמים וימים, וחלק מחלחל לאדמה. המחזור נמשך!"
];
all("[data-cycle]").forEach(button=>button.addEventListener("click",()=>{
 const i=Number(button.dataset.cycle);$("water-figure").dataset.step=String(i);
 all("[data-cycle]").forEach(b=>b.setAttribute("aria-pressed",String(b===button)));
 $("water-status").textContent=water[i];
}));
const channels=["red","green","blue"];
const names=["אדום","ירוק","כחול"];
function light(){
 const vals=channels.map(k=>Number($(k).value));
 channels.forEach((k,i)=>{$(k+"-value").value=String(vals[i]);$(k+"-value").textContent=String(vals[i]);});
 const rgb=vals.join(",");$("light-output").style.backgroundColor="rgb("+rgb+")";
 $("light-output").style.boxShadow="0 0 24px rgba("+rgb+",.7)";
 Array.from($("light-display").querySelectorAll("span")).forEach((el,i)=>el.style.opacity=String(vals[i]/255*.63));
 const preset={"255,255,0":"אור אדום + ירוק = צהוב.","0,255,255":"אור ירוק + כחול = ציאן (טורקיז זוהר).","255,0,255":"אור אדום + כחול = מג׳נטה.","255,255,255":"שלושת האורות בעוצמה מלאה נותנים אור לבן.","0,0,0":"כל האורות כבויים: המסך שחור.","255,0,0":"רק אור אדום דולק.","0,255,0":"רק אור ירוק דולק.","0,0,255":"רק אור כחול דולק."};
 $("light-status").textContent=preset[rgb]||("תערובת האור: "+vals.map((v,i)=>names[i]+" "+v).join(" · ")+". שינוי העוצמה משנה את הצבע.");
}
channels.forEach(k=>$(k).addEventListener("input",light));
all("[data-rgb]").forEach(b=>b.addEventListener("click",()=>{b.dataset.rgb.split(",").forEach((v,i)=>$(channels[i]).value=v);light()}));
light();
const plant=new Set();
const plantNames={sun:"אור",water:"מים",air:"פחמן דו־חמצני"};
all("[data-plant]").forEach(button=>button.addEventListener("click",()=>{
 const key=button.dataset.plant;plant.has(key)?plant.delete(key):plant.add(key);
 button.setAttribute("aria-pressed",String(plant.has(key)));
 $("plant-"+key).style.opacity=plant.has(key)?"1":".23";
 const ready=plant.size===3;$("plant-figure").dataset.ready=String(ready);
 $("plant-status").textContent=ready?"כל הכבוד! במודל יש אור, מים ופחמן דו־חמצני. הצמח יכול לייצר סוכרים בתהליך הפוטוסינתזה.":"עוד לא כל התנאים קיימים. חסרים: "+Object.keys(plantNames).filter(k=>!plant.has(k)).map(k=>plantNames[k]).join(", ")+".";
}));
const gravityButton=$("drop-start"),earth=$("earth-ball"),moon=$("moon-ball");
let gravityFrame=0;
const heights=2, gs=[9.8,1.62], times=gs.map(g=>Math.sqrt(2*heights/g));
function drawFall(t){
 [earth,moon].forEach((el,i)=>{
  const distance=Math.min(heights,.5*gs[i]*t*t), track=el.parentElement, pixels=Math.max(0,track.clientHeight-el.offsetHeight);
  el.style.setProperty("--fall",(pixels*distance/heights)+"px");
  const lane=el.closest(".lane"); lane.style.setProperty("--progress",String(distance/heights));lane.dataset.landed=String(t>=times[i]);
  $(i===0?"earth-time":"moon-time").textContent=Math.min(t,times[i]).toFixed(2);
 });
}
function completeFall(){
 drawFall(times[1]);gravityButton.disabled=false;gravityButton.textContent="נסו שוב";
 $("gravity-status").textContent="כדור הארץ: "+times[0].toFixed(2)+" שניות. הירח: "+times[1].toFixed(2)+" שניות. במודל ללא התנגדות אוויר, הכדור הגיע לקרקע בכדור הארץ קודם!";
}
gravityButton.addEventListener("click",()=>{
 cancelAnimationFrame(gravityFrame);drawFall(0);gravityButton.disabled=true;$("gravity-status").textContent="הכדורים משתחררים מאותו גובה…";
 if(window.matchMedia("(prefers-reduced-motion: reduce)").matches||document.body.classList.contains("motion-paused")){completeFall();return}
 let start=null;
 function frame(now){
  if(document.body.classList.contains("motion-paused")||window.matchMedia("(prefers-reduced-motion: reduce)").matches){completeFall();return}
  if(start===null)start=now;const simulated=(now-start)/2500;
  drawFall(simulated);
  if(simulated<times[1])gravityFrame=requestAnimationFrame(frame);else completeFall();
 }
 gravityFrame=requestAnimationFrame(frame);
});
const quiz=[
 {q:"מהם אדי מים?",a:["טיפות מים גדולות בענן","מים במצב גז, בדרך כלל בלתי נראים","קרח על ההרים"],right:1,why:"אדי מים הם מים במצב גז. העננים עצמם מורכבים מטיפות זעירות או גבישי קרח."},
 {q:"מה מקבלים כשמשלבים אור אדום ואור ירוק בעוצמה מלאה?",a:["צהוב","שחור","כחול"],right:0,why:"בערבוב אורות במסך, אור אדום וירוק יוצרים צהוב."},
 {q:"באילו שלושה מרכיבים משתמש הצמח לפוטוסינתזה?",a:["אור, אדמה בלבד וקרח","מים בלבד","אור, מים ופחמן דו־חמצני"],right:2,why:"אנרגיה מהאור מאפשרת לצמח לייצר סוכרים ממים ומפחמן דו־חמצני."},
 {q:"במודל ללא התנגדות אוויר, איפה כדור מאותו גובה יגיע לקרקע קודם?",a:["על הירח","על כדור הארץ","בשניהם באותו הזמן"],right:1,why:"כבידת כדור הארץ חזקה יותר מכבידת הירח, ולכן תאוצת הנפילה שם גדולה יותר."}
];
let qi=0,solved=false;
function showQuestion(){
 solved=false;let item=quiz[qi];$("quiz-progress").textContent="שאלה "+(qi+1)+" מתוך "+quiz.length;
 $("quiz-question").textContent=item.q;$("quiz-options").replaceChildren();$("quiz-feedback").textContent="בחרו תשובה אחת.";$("quiz-feedback").removeAttribute("data-kind");$("quiz-next").hidden=true;$("quiz-reset").hidden=true;
 item.a.forEach((answer,i)=>{
  const b=document.createElement("button");b.type="button";b.textContent=answer;
  b.addEventListener("click",()=>{
   if(solved)return;
   all("#quiz-options button").forEach(el=>el.classList.remove("is-wrong"));
   if(i===item.right){
    solved=true;b.classList.add("is-right");$("quiz-feedback").dataset.kind="correct";$("quiz-feedback").textContent="נכון! "+item.why;
    all("#quiz-options button").forEach(el=>el.disabled=true);
    $("quiz-next").hidden=false;$("quiz-next").textContent=qi===quiz.length-1?"לסיכום התגליות":"לשאלה הבאה";$("quiz-next").focus();
   }else{
    b.classList.add("is-wrong");$("quiz-feedback").dataset.kind="retry";$("quiz-feedback").textContent="כמעט! חזרו לרמז בשיעור ונסו שוב. "+item.why;
   }
  });$("quiz-options").append(b);
 });
}
$("quiz-next").addEventListener("click",()=>{
 if(!solved)return;
 if(qi+1<quiz.length){qi++;showQuestion();$("quiz-options").querySelector("button").focus();return}
 $("quiz-progress").textContent="השלמתם את כל ארבע התגליות!";
 $("quiz-question").textContent="כל הכבוד, חוקרים צעירים!";
 $("quiz-options").replaceChildren();$("quiz-feedback").textContent="גיליתם איך מים נעים, כיצד אורות משתלבים, מה מאפשר פוטוסינתזה ולמה כבידה משנה את מהירות הנפילה.";
 $("quiz-next").hidden=true;$("quiz-reset").hidden=false;$("quiz-reset").focus();
});
$("quiz-reset").addEventListener("click",()=>{qi=0;showQuestion();$("quiz-options").querySelector("button").focus()});
showQuestion();
})();