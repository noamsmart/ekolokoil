/* Story URL navigation, independent of the original content and artwork. */
(function () {
 'use strict';
 const sections = new Set(["beginning","chapters","atlas","characters","resident-region-jungle","resident-adam","resident-lomi","resident-heathcliff","resident-max","resident-bongo","resident-dida","resident-mama-kolt","resident-rrrick","resident-dolphinfin","resident-samra","resident-boopy","resident-charles","resident-leaf-life","resident-guakamayo","resident-massaimara","resident-coco","resident-dr-gesundheit","resident-celest-joyride","resident-chocolate-jim","resident-region-desert","resident-never-speaks","resident-thunder","resident-ron-honky","resident-dustodust","resident-dolcinea-breeza","resident-big-john","resident-gila","resident-sheikh-asraff","resident-cat-balloon","resident-sunny","resident-edgar","resident-bonanza","resident-jenny","resident-blade-sharp","resident-star-joyride","resident-region-ekoluna","resident-pump-pump","resident-dizzy","resident-yuri-reusovitz","resident-tom-greenfingers","resident-cassiopeia","resident-emerald","resident-pierre-milkyway","resident-treetop","resident-mouse-head","resident-kilo-wati","resident-greentelligence","resident-automatico","resident-corey-volcano","resident-maya-gaya","resident-dewey","resident-region-ekolopolis","resident-philippus","resident-dramady","resident-athleticos","resident-region-prehistoric","resident-dino","resident-pangaia","resident-region-beach","resident-ruben-van-messi","resident-region-rivals","resident-goliath-smog","resident-sina-malaagua","resident-simon-gigamat","lomi-life"]);
 const pathFor = section => section ? '/story/' + section : '/story';
 function fromPath(path) {
  if (path === '/story' || path === '/story/' || path === '/story.html') return '';
  const match = /^\/story\/([a-z0-9-]+)\/?$/.exec(path);
  return match && sections.has(match[1]) ? match[1] : null;
 }
 function hashSection() {
  try { const h = decodeURIComponent(location.hash.slice(1)); return sections.has(h) ? h : ''; } catch (_) { return ''; }
 }
 function scrollSection(section) {
  const el = section && document.getElementById(section);
  if (el) el.scrollIntoView({block:'start',behavior:'instant'});
  else if (!section) window.scrollTo(0,0);
 }
 function applyLocation() {
  const fromHash = hashSection(), fromUrl = fromPath(location.pathname);
  if (fromUrl === null && !fromHash) return;
  const section = fromHash || fromUrl || '';
  const canonical = pathFor(section) + location.search;
  if (location.pathname + location.search + location.hash !== canonical && (!location.hash || fromHash)) history.replaceState(history.state,'',canonical);
  if (section) requestAnimationFrame(() => scrollSection(section));
 }
 document.addEventListener('click', function(e) {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const link=e.target.closest && e.target.closest('a[href]');
  if (!link || link.target && link.target !== '_self' || link.hasAttribute('download')) return;
  const u=new URL(link.href,location.href);
  if (u.origin!==location.origin || u.hash) return;
  const section=fromPath(u.pathname);
  if (section===null || !u.pathname.startsWith('/story')) return;
  e.preventDefault();
  const to=pathFor(section)+u.search;
  if (location.pathname+location.search+location.hash!==to) history.pushState(null,'',to);
  scrollSection(section);
 });
 window.addEventListener('popstate',()=>{applyLocation();if (!hashSection() && fromPath(location.pathname)==='')scrollSection('');});
 window.addEventListener('hashchange',applyLocation);
 if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',applyLocation,{once:true}); else applyLocation();
})();
