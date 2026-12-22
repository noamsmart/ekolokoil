(()=>{
const $=id=>document.getElementById(id),format=n=>new Intl.NumberFormat('he-IL').format(n);
const keyMap={week:6,month:3,half:1162,year:1163}, labels={6:'שבוע',3:'חודש',1162:'חצי שנה',1163:'שנה'};
let state=null,choice=null,armed=false,busy=false,pending=null,uncertain=false;
const btn=$('purchase'),notice=$('store-notice'),status=$('account-status'),summary=$('choice-details'),heading=$('choice-heading');
function select(id){ if(busy||uncertain)return; choice=state?.plans.find(x=>x.id===id)||null;armed=false;pending=null;document.querySelectorAll('.select-plan[data-key]').forEach(b=>{const selected=keyMap[b.dataset.key]===id;b.setAttribute('aria-pressed',String(selected));b.closest('.plan').classList.toggle('selected',selected)});render();}
function render(){
 btn.disabled=busy||!state||!choice||(!uncertain&&state.credits<choice.price);btn.textContent=busy?'מבצעים בדיקה…':uncertain?'בדקו את הרכישה שוב':armed?'כן, אשרו רכישה':'המשך לאישור';
 if(!choice||!state)return;
 heading.textContent='המנוי שבחרתם: '+labels[choice.id];
 summary.textContent=format(choice.price)+' אקו קוינז · '+choice.premiumDays+' ימי חלוץ נוספים. '+(state.credits>=choice.price?'לאחר הרכישה יישארו '+format(state.credits-choice.price)+' אקו קוינז.':'אין לכם מספיק אקו קוינז כרגע.');
 if(armed&&!uncertain)summary.textContent+=' לחצו שוב כדי לאשר את החיוב במטבע המשחק.';
}
function apply(s){
 if(!s||typeof s.username!=='string'||!Number.isSafeInteger(s.credits)||!Number.isSafeInteger(s.premiumDaysLeft)||!Array.isArray(s.plans)||s.plans.length!==4||s.plans.some(p=>!Object.values(keyMap).includes(p.id)||!Number.isSafeInteger(p.price)||p.price<=0))throw Error('invalid catalog');
 state=s;$('account-heading').textContent='שלום, '+s.username;$('coin-balance').textContent=format(s.credits);$('pioneer-days').textContent=format(s.premiumDaysLeft);status.textContent='היתרה שלכם מעודכנת. אפשר לרכוש כאן או בחנות המשחק.';
 document.querySelectorAll('.plan').forEach(card=>{const plan=s.plans.find(p=>p.id===keyMap[card.dataset.plan]);if(!plan)return;const price=card.querySelector('.price');price.firstChild.textContent=format(plan.price)+' ';});
 if(choice)choice=s.plans.find(p=>p.id===choice.id)||null;render();
}
async function load(){try{const r=await fetch('/nx/pioneer/store',{credentials:'same-origin',cache:'no-store'});
if(!r.ok){$('account-heading').textContent=r.status===401?'עדיין לא התחברתם':'החנות עדיין לא זמינה';status.textContent=r.status===401?'התחברו למשחק כדי לראות את היתרה.':r.status===409?'כנסו למשחק פעם ראשונה כדי לפתוח את החשבון.':'נסו שוב מאוחר יותר.';return}
apply(await r.json());
if(!pending){try{const saved=JSON.parse(sessionStorage.getItem('ekoloko-pioneer-pending')||'null');if(saved&&saved.username===state.username&&state.plans.some(x=>x.id===saved.request.productId)){choice=state.plans.find(x=>x.id===saved.request.productId);pending=saved.request;uncertain=true;notice.textContent='יש רכישה שעדיין לא אומתה. לחצו לבדוק אותה שוב בלי חיוב כפול.';render();}}catch{}}
}catch{status.textContent='לא הצלחנו לטעון את מצב החשבון. נסו שוב מאוחר יותר.'}}
document.querySelectorAll('.select-plan[data-key]').forEach(b=>b.addEventListener('click',()=>select(keyMap[b.dataset.key])));
const errors={NOT_ENOUGH_CREDITS:'אין מספיק אקו קוינז.',INVENTORY_FULL:'התיק מלא. פנו מקום למתנה ונסו שוב.',PRICE_CHANGED:'המחיר השתנה. בחרו שוב את המסלול.',LOGIN_REQUIRED:'התחברו שוב למשחק.',ITEM_NOT_AVAILABLE:'המנוי אינו זמין כרגע.',ACCOUNT_UNAVAILABLE:'החשבון אינו יכול לבצע רכישה כרגע.',DRAINING:'המשחק בעדכון, נסו שוב מאוחר יותר.',REQUEST_CONFLICT:'לא ניתן לאמת את בקשת הרכישה.',FORBIDDEN:'בקשת הרכישה נדחתה.'};
btn.addEventListener('click',async()=>{
 if(busy||!choice||!state)return;
 if(!armed&&!uncertain){armed=true;render();return}
 if(!pending)pending={productId:choice.id,expectedPrice:choice.price,requestId:crypto.randomUUID()};
 try{sessionStorage.setItem('ekoloko-pioneer-pending',JSON.stringify({username:state.username,request:pending}));}catch{}
 busy=true; render(); notice.textContent='בודקים את הרכישה מול שרת המשחק…';
 try{
 const r=await fetch('/nx/pioneer/buy',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)});
 const result=await r.json();
 if(!r.ok){if(r.status>=500)throw Error('unknown');notice.textContent=errors[result.error]||'הרכישה לא בוצעה.';pending=null;try{sessionStorage.removeItem('ekoloko-pioneer-pending')}catch{}uncertain=false;armed=false;await load();return}
 if(!Number.isSafeInteger(result.credits)||!Number.isSafeInteger(result.premiumDaysLeft)||!result.grant)throw Error('unknown');
 state.credits=result.credits;state.premiumDaysLeft=result.premiumDaysLeft;apply(state);
 notice.textContent='איזה כיף! נוספו '+result.grant.premiumDays+' ימי חלוץ לחשבון שלכם. המטבעות והתגמולים מעודכנים.';
 pending=null;try{sessionStorage.removeItem('ekoloko-pioneer-pending')}catch{}uncertain=false;armed=false;choice=null;heading.textContent='הרכישה הושלמה';summary.textContent='נתראה באקולוקו!';
 document.querySelectorAll('.select-plan[data-key]').forEach(b=>{b.setAttribute('aria-pressed','false');b.closest('.plan').classList.remove('selected')});
 }catch{uncertain=true;notice.textContent='קיבלנו תשובה לא ברורה. לחצו על בדיקת הרכישה שוב עם אותה בקשה, בלי חיוב כפול. אין לבחור מנוי אחר עד הבדיקה.'}
 finally{busy=false;render()}
});
load();
})();