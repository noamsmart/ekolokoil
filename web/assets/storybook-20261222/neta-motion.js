/* Native Neta idle, exact native ~rest/w1/w2 Art.draw frames. No synthetic motion or tracking. */
(()=>{"use strict";
const nodes=[...document.querySelectorAll('[data-neta-actor]')];if(!nodes.length)return;
const W=340,H=460,COLS=10,FPS=18,sequence=[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,15,17,18,19,11,11,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,38,39,38,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,38,39,38,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,40,41,42,43,44,45,46,47,48,49,50,50,51,51,51,51,51,50,50,50,50,50,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,0,0,0,0,0];
const reduce=matchMedia('(prefers-reduced-motion: reduce)'),sheet=new Image,actors=[];let frameToken=0,lastTime=0,ready=false;
const paused=()=>reduce.matches||document.hidden||document.body.classList.contains('motion-paused');
function draw(x,i){if(x.frame===i)return;x.ctx.clearRect(0,0,W,H);x.ctx.drawImage(sheet,(i%COLS)*W,Math.floor(i/COLS)*H,W,H,0,0,W,H);x.frame=i;x.node.dataset.netaFrame=String(i)}
function stop(){if(frameToken)cancelAnimationFrame(frameToken);frameToken=0;lastTime=0}
function schedule(){if(!ready||paused()||!actors.some(x=>x.visible)){stop();return}if(!frameToken)frameToken=requestAnimationFrame(tick)}
function tick(t){frameToken=0;if(paused())return;let dt=lastTime?Math.min(100,t-lastTime):0;lastTime=t;for(const x of actors){if(!x.visible)continue;x.elapsed=(x.elapsed+dt)%(sequence.length/FPS*1000+1400);const i=sequence[Math.floor(x.elapsed*FPS/1000)]??0;draw(x,i)}schedule()}
const observer='IntersectionObserver' in window?new IntersectionObserver(entries=>{for(const e of entries){let x=actors.find(a=>a.node===e.target);if(x)x.visible=e.isIntersecting}schedule()},{rootMargin:'60px'}):null;
for(const node of nodes){const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;canvas.setAttribute('aria-hidden','true');node.append(canvas);let x={node,ctx:canvas.getContext('2d'),visible:!observer,frame:-1,elapsed:0};actors.push(x);observer?.observe(node)}
sheet.onload=()=>{ready=true;for(const x of actors){draw(x,0);x.node.classList.add('neta-is-ready')}schedule()};sheet.onerror=()=>stop();sheet.src='/assets/storybook-20261222/neta-native-idle.png';
new MutationObserver(schedule).observe(document.body,{attributes:true,attributeFilter:['class']});
document.addEventListener('visibilitychange',schedule);reduce.addEventListener?.('change',schedule);
})();