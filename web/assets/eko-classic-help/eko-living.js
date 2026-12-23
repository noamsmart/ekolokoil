/* Original actor frames, no remote tracking, no gameplay code, no global listeners except motion preference.*/
(()=>{"use strict";
const root=document.body;if(!root.classList.contains('eko-living'))return;
const reduced=matchMedia('(prefers-reduced-motion: reduce)'),toggle=document.querySelector('.motion-toggle');
let paused=reduced.matches;
try{paused=paused||sessionStorage.getItem('eko-living-paused')==='true'}catch{}
const all=[];let token=0,last=0;
function sync(){root.classList.toggle('motion-paused',paused);if(toggle){toggle.setAttribute('aria-pressed',String(paused));toggle.querySelector('.motion-sign').textContent=paused?'▶':'Ⅱ';toggle.querySelector('.motion-label').textContent=paused?'הפעלת תנועה':'עצירת תנועה';}if(!paused&&!document.hidden)start();else stop();}
function stop(){if(token){cancelAnimationFrame(token);token=0}last=0;}
function start(){if(!token&&all.some(x=>x.visible&&x.ready))token=requestAnimationFrame(animate);}
function animate(t){token=0;if(paused||document.hidden)return;if(!last)last=t;const delta=Math.min(100,t-last);last=t;
for(const x of all){if(!x.ready||!x.visible)continue;x.elapsed+=delta;const period=x.meta.sequence.length/x.meta.fps*1000+ (x.name==='boopy'?7000:x.name==='max'?1800:2200);const cycle=x.elapsed%period;const index=Math.floor(cycle*x.meta.fps/1000),frame=x.meta.sequence[index]??0;if(x.last!==frame){draw(x,frame);x.last=frame;}}
start();}
function draw(x,i){const m=x.meta,c=x.canvas.getContext('2d');c.clearRect(0,0,m.w,m.h);c.drawImage(x.sheet,(i%m.cols)*m.w,Math.floor(i/m.cols)*m.h,m.w,m.h,0,0,m.w,m.h);}
const observer='IntersectionObserver' in window?new IntersectionObserver(entries=>{for(const e of entries){const x=all.find(z=>z.node===e.target);if(x)x.visible=e.isIntersecting}start();},{rootMargin:'60px'}):null;
function setup(meta){for(const node of document.querySelectorAll('[data-eko-actor]')){
 const name=node.dataset.ekoActor,m=meta.find(x=>x.name===name);if(!m)continue;
 const canvas=document.createElement('canvas');canvas.width=m.w;canvas.height=m.h;canvas.setAttribute('aria-hidden','true');node.append(canvas);
 const sheet=new Image, x={name,node,canvas,meta:m,sheet,visible:!observer,ready:false,elapsed:name==='max'?800:0,last:-1};all.push(x);if(observer)observer.observe(node);
 sheet.onload=()=>{x.ready=true;draw(x,0);x.last=0;node.classList.add('is-ready');if(!paused)start()};sheet.onerror=()=>node.classList.remove('is-ready');
 sheet.src=m.src||('/assets/eko-classic-help/'+name+'.png');
}}
if(toggle)toggle.addEventListener('click',()=>{paused=!paused;try{sessionStorage.setItem('eko-living-paused',String(paused))}catch{}sync()});
reduced.addEventListener?.('change',e=>{if(e.matches){paused=true;sync()}});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else if(!paused)start()});
sync();if(Array.isArray(window.EKO_LIVING_SHEETS))setup(window.EKO_LIVING_SHEETS);
else fetch('/assets/eko-classic-help/sheet-data.json',{credentials:'same-origin'}).then(r=>r.ok?r.json():Promise.reject()).then(setup).catch(()=>{if(toggle)toggle.hidden=true;});
})();
