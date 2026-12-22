import{t as e}from"./rolldown-runtime-DK3Fl9T5.js";import{T as t,n}from"./itemSprites-DOCP7Ka_.js";function r(e,t){let n=e??t??``;return n===`0`||n===``?new Set:n===`1`||n===`all`?new Set([`*`]):new Set(String(n).split(`,`).map(e=>e.trim()).filter(Boolean))}var i=new URLSearchParams(typeof location<`u`&&location.search||``),a=null,o=()=>{var e;return a??(a=r(i.get(`sprites`),typeof window<`u`?(e=window.__ekoFlags)==null?void 0:e.sprites:null))};function s(e,t=null){let n=t?i.get(t):null;if(n===`1`)return!0;if(n===`0`)return!1;let r=o();return r.has(`*`)||r.has(e)}function c(e){return o().has(e)}typeof window<`u`&&(window.__spriteAreas={get areas(){return[...o()]},on:s});var l=e({FB:()=>d,batchFigure:()=>v,figBatchWanted:()=>f,installFigBatch:()=>y,pageWrap:()=>g}),u=typeof location<`u`?new URLSearchParams(location.search):new URLSearchParams(``),d={node:null,stock:null,on:!1};function f(){return!n.direct||u.get(`dxstep`)===`extern`||u.get(`figbatch`)!==`1`&&c(`nofigbatch`)?!1:s(`figs`,`figbatch`)}var p=e=>`
#define FIG_THICK ${+!!e}
#define FIG_LIT ${+!!t}
vec4 figCR(vec2 uv, vec2 ts) {
  vec2 sp = uv * ts, tp = floor(sp - 0.5) + 0.5, f = sp - tp;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (tp - 1.0) / ts, t3 = (tp + 2.0) / ts, t12 = (tp + w2 / w12) / ts;
  vec4 r = getTexture(vec2(t0.x, t0.y)) * w0.x * w0.y + getTexture(vec2(t12.x, t0.y)) * w12.x * w0.y + getTexture(vec2(t3.x, t0.y)) * w3.x * w0.y
    + getTexture(vec2(t0.x, t12.y)) * w0.x * w12.y + getTexture(vec2(t12.x, t12.y)) * w12.x * w12.y + getTexture(vec2(t3.x, t12.y)) * w3.x * w12.y
    + getTexture(vec2(t0.x, t3.y)) * w0.x * w3.y + getTexture(vec2(t12.x, t3.y)) * w12.x * w3.y + getTexture(vec2(t3.x, t3.y)) * w3.x * w3.y;
  r.a = clamp(r.a, 0.0, 1.0);
  return vec4(clamp(r.rgb, vec3(0.0), vec3(r.a)), r.a);
}
vec4 figColor() {
  vec4 p = outFigT.z > 1.5 ? figCR(outTexCoord, floor(outFigT.xy + 0.5)) : getTexture(outTexCoord);
  vec4 vMul = outFigM, vAdd = outFigA;
  if (p.a > 0.0 && vAdd.a > -1.5) { float a0 = clamp(p.a * vMul.a + vAdd.a, 0.0, 1.0); p = vec4(clamp(p.rgb / p.a * vMul.rgb + vAdd.rgb, 0.0, 1.0) * a0, a0); }
  float a = p.a;
  if (a <= 0.0) return vec4(0.0);
#if FIG_LIT == 0
  return p;                                        // (the figure light off - figLight.js: the art's own colours, as Flash)
#endif
  vec2 D = floor(outFigQ.zw + 0.5);
  float dx = D.x * 0.45, dy = D.y, dd = max(dx * dx + dy * dy, 1.0);
  float t = (outFigQ.x * dx + outFigQ.y * dy) / dd;
  float k = clamp(t / 0.5, 0.0, 1.0);
  float sh = t <= 0.5 ? 0.0 : (t >= 1.0 ? 0.22 : 0.22 * (t - 0.5) / 0.5);
  vec3 S = vec3(158.0 - 30.0 * k, 154.0 - 26.0 * k, 140.0 - 12.0 * k) / 255.0;
  vec3 SH = vec3(8.0, 28.0, 44.0) / 255.0;
  vec3 cb = clamp(p.rgb / a, 0.0, 1.0);
  vec3 B = mix(1.0 - 2.0 * (1.0 - cb) * (1.0 - S), 2.0 * cb * S, step(cb, vec3(0.5)));
#if FIG_THICK == 0
  return vec4((B * (1.0 - sh) + SH * sh) * a, a);
#else
  float ao = a * (2.0 - a);
  vec3 o = (a * a * B + a * (1.0 - a) * (S + cb)) * (1.0 - sh) + SH * sh * ao;
  return vec4(o, ao);
#endif
}`,m=23;function h(e,t){let n=e.Renderer.WebGL.RenderNodes.BatchHandlerQuad,r=n.prototype.defaultConfig,i={name:`FigLight`,additions:{vertexHeader:`attribute vec4 inFigQ;
attribute vec4 inFigT;
attribute vec4 inFigM;
attribute vec4 inFigA;`,outVariables:`varying vec4 outFigQ;
varying vec4 outFigT;
varying vec4 outFigM;
varying vec4 outFigA;`,vertexProcess:`outFigQ = inFigQ; outFigT = inFigT; outFigM = inFigM; outFigA = inFigA;`,fragmentHeader:p(t),fragmentProcess:`if (outFigT.z > 0.5) fragColor = figColor();`},tags:[`FIGLIGHT`]},a={name:`BatchHandlerFig`,shaderName:`FIGBATCH`,shaderAdditions:[...r.shaderAdditions,i],vertexBufferLayoutAdd:[{name:`inFigQ`,size:4},{name:`inFigT`,size:4},{name:`inFigM`,size:4},{name:`inFigA`,size:4}]},o=e.Renderer.WebGL.Utils.getTintAppendFloatAlpha;return class extends n{constructor(e){super(e,a)}_begin(e,t,n){return this.instanceCount===0&&this.manager.setCurrentBatchNode(this,e),n.alphaStrategy=e.alphaStrategy,this.updateRenderOptions(n),this._renderOptionsChanged&&(this.run(e),this.updateShaderConfig()),this.batchTextures(t,n)}_end(e){this.instanceCount++,this.currentBatchEntry.count++,this.instanceCount===this.instancesPerBatch&&this.run(e)}batch(e,t,n,r,i,a,o,s,c,l,u,d,f,p,m,h,g,_,v,y,b,x,S,C){this.batchWithUV(e,t,n,r,i,a,o,s,c,l,u,d,u,d+p,u+f,d,u+f,d+p,m,h,g,_,v,y,b,x,S,C)}batchWithUV(e,t,n,r,i,a,s,c,l,u,d,f,p,m,h,g,_,v,y,b,x,S,C,w,T,E,D,O){let k=this._begin(e,t,w);T===void 0?T=E=D=O=y<<24:(T=o(T,y/255),E=o(E,y/255),D=o(D,y/255),O=o(O,y/255));let A=this.instanceCount*this.floatsPerInstance,j=this.vertexBufferLayout.buffer,M=j.viewF32,N=j.viewU32;M[A]=i,M[A+1]=a,M[A+2]=p,M[A+3]=m,M[A+4]=k,N[A+5]=E,N[A+6]=x,M[A+13]=0,M[A+23]=n,M[A+24]=r,M[A+25]=d,M[A+26]=f,M[A+27]=k,N[A+28]=T,N[A+29]=b,M[A+36]=0,M[A+46]=l,M[A+47]=u,M[A+48]=_,M[A+49]=v,M[A+50]=k,N[A+51]=O,N[A+52]=C,M[A+59]=0,M[A+69]=s,M[A+70]=c,M[A+71]=h,M[A+72]=g,M[A+73]=k,N[A+74]=D,N[A+75]=S,M[A+82]=0,this._end(e)}}}function g(e){let t=e.fbw;return t&&t.webGLTexture===e.tex||(t=e.fbw={webGLTexture:e.tex,batchUnit:-1,width:e.w,height:e.h,needsMipmapRegeneration:!1}),t}var _={multiTexturing:!0,lighting:null,smoothPixelArt:null};function v(e,t,n,r,i,a,o=!1,s=1){let c=d.node,l=e.verts,u=e.k,f=e.ux,p=e.uy,h=e.lw,v=e.lh,y=n[0],b=n[1],x=n[2],S=n[3],C=n[4],w=n[5],T=!0;for(let n of e.runs){if(!n.page.tex){T=!1;continue}n.pack.drawnAt=r,o||(n.pack.used=r);let e=g(n.page),d=n.page.w,E=n.page.h,D=i&&!n.pack.tiles&&!n.pack.sym?2:1;for(let r=n.from,i=n.from+n.n;r<i;r+=6){let n=c._begin(t,e,_),i=c.vertexBufferLayout.buffer.viewF32,o=c.vertexBufferLayout.buffer.viewU32,g=c.instanceCount*c.floatsPerInstance;for(let e=0;e<4;e++){let t=(r+(e===3?5:e))*12,a=l[t],c=l[t+1],_=a/u,T=c/u;i[g]=y*_+x*T+C,i[g+1]=b*_+S*T+w,i[g+2]=l[t+2],i[g+3]=l[t+3],i[g+4]=n,o[g+5]=0,o[g+6]=4294967295,i[g+7]=a+f,i[g+8]=c+p,i[g+9]=h,i[g+10]=v,i[g+11]=d,i[g+12]=E,i[g+13]=D,i[g+14]=0,i[g+15]=l[t+4],i[g+16]=l[t+5],i[g+17]=l[t+6],i[g+18]=l[t+7],i[g+19]=l[t+8],i[g+20]=l[t+9],i[g+21]=l[t+10],i[g+22]=l[t+11],s!==1&&s>0&&(l[t+11]<-1.5?(i[g+15]=i[g+16]=i[g+17]=s,i[g+18]=1,i[g+19]=i[g+20]=i[g+21]=i[g+22]=0):(i[g+15]*=s,i[g+16]*=s,i[g+17]*=s,i[g+19]*=s,i[g+20]*=s,i[g+21]*=s)),g+=m}c._end(t),a.draws++}}return T}function y(e,t){var n;let r=u.get(`dxedge`)!==`plain`;if(d.node||!f())return d.node;let i=e.renderer,a=i==null?void 0:i.renderNodes;if(!(i!=null&&i.gl)||!(a!=null&&a.getNode)||!(t!=null&&(n=t.Renderer)!=null&&(n=n.WebGL)!=null&&(n=n.RenderNodes)!=null&&n.BatchHandlerQuad))return null;try{let e=new(h(t,r))(a);if(e.floatsPerInstance!==92)throw Error(`vertex layout ${e.floatsPerInstance/4} words`);a.addNode(`BatchHandlerFig`,e);let n=a.getNode(`BatchHandlerQuad`),i=n.batch,o=n.batchWithUV;n.batch=function(){return a.currentBatchNode===e&&d.on?e.batch.apply(e,arguments):i.apply(this,arguments)},n.batchWithUV=function(){return a.currentBatchNode===e&&d.on?e.batchWithUV.apply(e,arguments):o.apply(this,arguments)},d.node=e,d.stock=n,d.on=!0}catch(e){console.warn(`[figbatch] off:`,(e==null?void 0:e.message)||e),d.node=null}return d.node}typeof window<`u`&&(window.__figBatch=d);export{c as a,s as i,v as n,l as r,d as t};