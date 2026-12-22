/* EKOLOKOIL ALL-IDEAS 2026-12-21 — progressive enhancement layer for the
   website's 20 improvement ideas. Loaded (classic, deferred) on every
   website page after site.js. Every feature checks for its hooks and
   no-ops when they are absent, so a page without a scene keeps working
   exactly as before. Source content and links are never rewritten —
   scene transforms only re-wrap and re-parent existing nodes. */
(function () {
  'use strict';
  var d = document, b = d.body;
  if (!b) return;

  /* ---------- page classification (drives the CSS scene blocks) ---------- */
  var path = location.pathname.replace(/\/+$/, '') || '/';
  var seg = path.split('/').filter(Boolean);
  var SECTIONS = ['help', 'parents', 'pioneers', 'fun', 'info'];
  var sec = null;
  var sideCv = d.querySelector('canvas.side-swf');
  if (sideCv && sideCv.dataset && sideCv.dataset.section) sec = sideCv.dataset.section;
  if (!sec && SECTIONS.indexOf(seg[0]) >= 0) sec = seg[0];
  if (sec) { b.classList.add('sec-' + sec); b.classList.add('host-' + sec); }
  b.classList.add('pg-' + (seg.join('-') || 'home'));
  var LANDING = { '/': 1, '/help': 1, '/parents': 1, '/pioneers': 1, '/fun': 1, '/info': 1,
    '/help/faq': 1, '/parents/about': 1, '/pioneers/become': 1, '/fun/clips': 1, '/info/plants': 1 };
  if (LANDING[path]) b.classList.add('is-landing');

  /* ---------- idea 19: seasonal dressing, switched by date ----------
     Windows are civil-date approximations of the game's holidays; the
     CSS hangs the matching holiday item on the window's corner. */
  (function season() {
    var now = new Date(), m = now.getMonth() + 1, day = now.getDate(), cls = '';
    if (m === 12 && day >= 13 && day <= 24) cls = 'season-hanukkah';        /* Hanukkah 5787: 15–22 Dec 2026, padded */
    else if ((m === 12 && day >= 28) || (m === 1 && day <= 2)) cls = 'season-newyear';
    else if (m === 3 && day >= 20 && day <= 27) cls = 'season-purim';       /* Purim 5787: ~24 Mar 2027 */
    if (cls) d.documentElement.classList.add(cls);
  })();

  /* ---------- ideas 7+3: the FAQ becomes a conversation with Mama ----------
     Finds the site's own pattern (index links a.faqQuestions -> #name,
     answers <p> holding a[name] + .FAQTitle + .BodyText) and rebuilds it
     in place: each question is a player bubble; its answer moves under
     it as Mama's bubble, labelled מאמא קולט (project rule), closed until
     asked. Her speech bubble on top carries the live search. Any
     failure leaves the original page untouched. */
  (function faqConversation() {
    if (b.classList.contains('sec-info')) return; /* info entries are the field guide, not Q&A */
    var text = d.querySelector('.text');
    if (!text) return;
    try {
      var answers = {};
      var ps = text.querySelectorAll('p');
      for (var i = 0; i < ps.length; i++) {
        var an = ps[i].querySelector('a[name]');
        if (an && ps[i].querySelector('.FAQTitle') && ps[i].querySelector('.BodyText')) answers[an.getAttribute('name')] = ps[i];
      }
      var qlinks = [];
      var all = text.querySelectorAll('a.faqQuestions[href^="#"]');
      for (var j = 0; j < all.length; j++) {
        var h = all[j].getAttribute('href');
        if (h.length > 1 && h !== '#top' && answers[h.slice(1)]) qlinks.push(all[j]);
      }
      if (Object.keys(answers).length < 3 || qlinks.length < 3) return;

      /* hero: Mama + her bubble with the search */
      var hero = d.createElement('div');
      hero.className = 'eko-hero';
      var mama = d.createElement('img');
      mama.className = 'eko-mama';
      mama.src = '/ekoloko/website/site/scenes/mama-full.webp';
      mama.alt = 'מאמא קולט';
      var bubble = d.createElement('div');
      bubble.className = 'eko-bubble';
      var greet = d.createElement('p');
      greet.innerHTML = 'שלום, מתוקים! אני <b>מאמא קולט</b>. שאלו אותי על כל דבר באקולוקו, ואני עונה מיד, בלי לחכות.';
      var ask = d.createElement('div');
      ask.className = 'eko-ask';
      var input = d.createElement('input');
      input.type = 'search';
      input.placeholder = 'כתבו שאלה למאמא...';
      input.setAttribute('aria-label', 'חיפוש בשאלות הנפוצות');
      var btn = d.createElement('button');
      btn.type = 'button';
      btn.textContent = 'שאל';
      ask.appendChild(input); ask.appendChild(btn);
      var nores = d.createElement('div');
      nores.className = 'eko-nores';
      nores.hidden = true;
      nores.innerHTML = 'הממ, על זה אין לי תשובה כאן. נסו ניסוח אחר, או שאלו אותי ב<a href="/help/contact">דף יצירת הקשר</a>.';
      bubble.appendChild(greet); bubble.appendChild(ask); bubble.appendChild(nores);
      hero.appendChild(mama); hero.appendChild(bubble);
      var firstP = text.querySelector('p');
      if (firstP && firstP.parentNode === text) text.insertBefore(hero, firstP.nextSibling);
      else text.insertBefore(hero, text.firstChild);

      /* questions become player bubbles; answers move under them */
      var items = [];
      qlinks.forEach(function (a) {
        var holder = a.closest('li') || a.parentElement;
        var ansP = answers[a.getAttribute('href').slice(1)];
        var box = d.createElement('div');
        box.className = 'eko-a';
        box.hidden = true;
        var tag = d.createElement('span');
        tag.className = 'eko-tag';
        tag.textContent = 'מאמא קולט';
        box.appendChild(tag);
        box.appendChild(ansP);
        holder.appendChild(box);
        items.push({ holder: holder, a: a, box: box, text: (a.textContent + ' ' + ansP.textContent).toLowerCase() });
        a.addEventListener('click', function (e) {
          e.preventDefault();
          box.hidden = !box.hidden;
          if (!box.hidden) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
      });

      /* decorative separators of the old layout retire in conversation mode */
      text.querySelectorAll('p[align="center"]').forEach(function (p) {
        if (p.querySelector('img[src*="strip_"]')) p.classList.add('eko-sep');
      });
      text.querySelectorAll('img[src*="faq_image"]').forEach(function (im) { im.classList.add('eko-deco'); });

      /* category banners become chapter sections + chips */
      var CATNAMES = { 1: 'משחקים ומשימות', 2: 'קבלת עזרה', 3: 'תהליך ההרשמה', 4: 'חלוצי אקולוקו', 5: 'אימוץ חיות', 6: 'סיסמאות ופרטיות', 7: 'סיירת אקולוקו', 8: 'כללי ההתנהגות' };
      var banners = Array.prototype.slice.call(text.querySelectorAll('img[src*="faq_title"]'));
      var cats = d.createElement('div');
      cats.className = 'eko-cats';
      var hasCats = false;
      banners.forEach(function (img) {
        var section = d.createElement('div');
        section.className = 'eko-cat';
        img.parentNode.insertBefore(section, img);
        section.appendChild(img);
        var sib = section.nextSibling;
        while (sib && !(sib.tagName === 'IMG' && (sib.getAttribute('src') || '').indexOf('faq_title') >= 0)) {
          var next = sib.nextSibling;
          if (sib.tagName === 'UL') { sib.classList.add('eko-chat'); section.appendChild(sib); }
          sib = next;
        }
        var m = /faq_title_(\d+)/.exec(img.getAttribute('src') || '');
        var label = (m && CATNAMES[m[1]]) || img.alt || '';
        if (label) {
          hasCats = true;
          var chip = d.createElement('button');
          chip.type = 'button';
          chip.className = 'eko-chip';
          chip.textContent = label;
          chip.addEventListener('click', function () { section.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
          cats.appendChild(chip);
        }
      });
      if (hasCats) hero.parentNode.insertBefore(cats, hero.nextSibling);
      text.querySelectorAll('ul').forEach(function (ul) { if (ul.querySelector('a.faqQuestions')) ul.classList.add('eko-chat'); });

      /* the search: filter the conversation as you type */
      var run = function () {
        var q = input.value.trim().toLowerCase();
        var anyVisible = false;
        items.forEach(function (it) {
          var show = !q || it.text.indexOf(q) >= 0;
          it.holder.style.display = show ? '' : 'none';
          if (show) { anyVisible = true; if (q) it.box.hidden = false; }
        });
        text.querySelectorAll('.eko-cat').forEach(function (s) {
          var vis = s.querySelectorAll('li:not([style*="none"])');
          s.style.display = (!q || vis.length) ? '' : 'none';
        });
        nores.hidden = anyVisible;
      };
      input.addEventListener('input', run);
      btn.addEventListener('click', function () { run(); input.focus(); });

      /* a #a12 link from another page still lands on its answer */
      if (location.hash.length > 1) {
        var target = answers[location.hash.slice(1)];
        if (target) {
          var box = target.closest('.eko-a');
          if (box) { box.hidden = false; setTimeout(function () { box.scrollIntoView({ block: 'center' }); }, 60); }
        }
      }
      text.classList.add('eko-conv');
    } catch (err) { /* the original layout stays */ }
  })();

  /* ---------- idea 8: the pioneers camp ----------
     A camp header on every pioneers page: the clearing scene with the
     leader at its foot, the section's own pages as wooden signs (built
     from the page's own fallback nav — same hrefs, same labels), and on
     the join page the intro text moves into the leader's bubble. */
  (function pioneersCamp() {
    if (!b.classList.contains('sec-pioneers')) return;
    var text = d.querySelector('.text');
    var nav = d.querySelector('.side-nav');
    if (!text || !nav || text.querySelector('.eko-camp')) return;
    try {
      var camp = d.createElement('div');
      camp.className = 'eko-camp';

      if (path === '/pioneers/become' || path === '/pioneers') {
        var intro = text.querySelector('.BodyText');
        if (intro) {
          var bubble = d.createElement('div');
          bubble.className = 'eko-bubble eko-leader-bubble';
          bubble.appendChild(intro);
          camp.appendChild(bubble);
        }
      }
      var scene = d.createElement('div');
      scene.className = 'eko-camp-scene';
      var bg = d.createElement('img');
      bg.className = 'eko-camp-bg';
      bg.src = '/ekoloko/website/site/scenes/camp-scene.webp';
      bg.alt = 'מחנה החלוצים בקרחת היער';
      var leader = d.createElement('img');
      leader.className = 'eko-leader';
      leader.src = '/ekoloko/website/site/scenes/leader.webp';
      leader.alt = 'מנהיג החלוצים';
      leader.onerror = function () { leader.remove(); };
      scene.appendChild(bg); scene.appendChild(leader);
      camp.appendChild(scene);

      var signs = d.createElement('div');
      signs.className = 'eko-signs';
      nav.querySelectorAll('a').forEach(function (a) {
        var s = d.createElement('a');
        s.className = 'eko-sign';
        s.href = a.getAttribute('href');
        s.textContent = a.textContent;
        if (a.hasAttribute('aria-current')) s.setAttribute('aria-current', 'page');
        signs.appendChild(s);
      });
      camp.appendChild(signs);

      if (path === '/pioneers/become' || path === '/pioneers') {
        var join = d.createElement('a');
        join.className = 'eko-join';
        join.href = '/pioneers/form';
        join.textContent = 'אני רוצה להיות חלוץ';
        camp.appendChild(join);
      }
      var firstP = text.querySelector('p');
      if (firstP && firstP.parentNode === text) text.insertBefore(camp, firstP.nextSibling);
      else text.insertBefore(camp, text.firstChild);
      var swf = d.querySelector('canvas.side-swf');
      if (swf) swf.classList.add('eko-retired'); /* the camp signs carry the menu now — retire the duplicated blue window */
    } catch (err) { /* the original layout stays */ }
  })();

  /* ---------- ideas 10+4: the downloads stall ----------
     The wallpaper table becomes posters on the stall's shelves; the
     stall scene heads the page; each poster's three resolution links
     move into its size panel behind ONE download button. */
  (function downloadsStall() {
    if (path !== '/fun/downloads') return;
    var text = d.querySelector('.text');
    if (!text) return;
    var table = text.querySelector('table');
    if (!table || text.querySelector('.eko-shelf')) return;
    try {
      var cells = Array.prototype.slice.call(table.querySelectorAll('td')).filter(function (td) {
        return td.querySelector('img') && td.querySelectorAll('a[href*="/fun/wallpapers/"]').length >= 2;
      });
      if (!cells.length) return;

      var stall = d.createElement('div');
      stall.className = 'eko-stall';
      var simg = d.createElement('img');
      simg.src = '/ekoloko/website/site/scenes/stall-scene.webp';
      simg.alt = 'הדוכן של קרחת היער';
      var cap = d.createElement('span');
      cap.className = 'eko-cap';
      cap.innerHTML = 'הפוסטרים תלויים ב<b>דוכן של קרחת היער</b>, בואו לבחור אחד הביתה';
      stall.appendChild(simg); stall.appendChild(cap);
      var firstP = text.querySelector('p');
      if (firstP && firstP.parentNode === text) text.insertBefore(stall, firstP.nextSibling);
      else text.insertBefore(stall, text.firstChild);

      var shelf = d.createElement('div');
      shelf.className = 'eko-shelf';
      cells.forEach(function (td) {
        var poster = d.createElement('div');
        poster.className = 'eko-poster';
        var fr = d.createElement('div');
        fr.className = 'eko-poster-fr';
        fr.appendChild(td.querySelector('img'));
        var tag = d.createElement('span');
        tag.className = 'eko-ptag';
        tag.textContent = 'כל הגדלים בפנים';
        var dl = d.createElement('button');
        dl.type = 'button';
        dl.className = 'eko-dl';
        dl.textContent = 'הורדה';
        var sizes = d.createElement('div');
        sizes.className = 'eko-sizes';
        sizes.hidden = true;
        var st = d.createElement('span');
        st.className = 'eko-sizes-title';
        st.textContent = 'בחרו את גודל המסך שלכם:';
        sizes.appendChild(st);
        td.querySelectorAll('a[href*="/fun/wallpapers/"]').forEach(function (a) { sizes.appendChild(a); });
        var toggle = function () { sizes.hidden = !sizes.hidden; };
        dl.addEventListener('click', toggle);
        fr.addEventListener('click', toggle);
        poster.appendChild(fr); poster.appendChild(tag); poster.appendChild(dl); poster.appendChild(sizes);
        shelf.appendChild(poster);
      });
      table.parentNode.insertBefore(shelf, table);
      table.remove();
      var note = d.createElement('p');
      note.className = 'eko-note';
      note.textContent = 'לוחצים על פוסטר, בוחרים את הגודל של המסך שלכם, והטפט יורד. פשוט כמו לקחת פרי מהדוכן.';
      text.appendChild(note);
    } catch (err) { /* the original layout stays */ }
  })();

  /* ---------- idea 9: the newspaper as the in-world paper ---------- */
  var SC = '/ekoloko/website/site/scenes/';
  (function newspaper() {
    if (!b.classList.contains('pg-fun-newspaper')) return;
    var text = d.querySelector('.text');
    var fb = text && text.querySelector('.flipbook');
    if (!fb) return;
    try {
      var label = fb.getAttribute('aria-label') || 'חדשות אקולוקו';
      var hero = d.createElement('div'); hero.className = 'eko-paper';
      hero.innerHTML = '<span class="eko-cover"><img src="' + SC + 'paper-cover.webp" alt="">' +
        '<span class="eko-cover-tag">' + label + '</span></span>';
      var line = d.createElement('div'); line.className = 'eko-line';
      line.innerHTML = '<span class="eko-peg" style="left:12%"><img src="' + SC + 'paper-cover.webp" alt=""></span>' +
        '<span class="eko-peg-note" style="right:10%">' + label + '</span>';
      text.insertBefore(hero, fb); text.insertBefore(line, fb);
    } catch (err) { /* the plain flipbook stays */ }
  })();

  /* ---------- ideas 11 + 5: info pages as the ranger's field guide ---------- */
  var INFO_ICONS = {"plants":{"101":"Info_Plants-101.png","102":"Info_Plants-102.png","103":"Info_Plants-103.png","104":"Info_Plants-104.png","105":"Info_Plants-105.png","106":"Info_Plants-106.png","203":"Info_Plants-203.png","301":"Info_Plants-301.png","302":"Info_Plants-302.png","303":"Info_Plants-303.png","401":"Info_Plants-401.png","402":"Info_Plants-402.png","403":"Info_Plants-403.png"},"birds":{"211":"Info_Birds-211.png","220":"Info_Birds-220.png"},"dinos":{"2000":"Info_Dinos-2000.png","2200":"Info_Dinos-2200.png","2100":"Info_Dinos-2100.png","2300":"Info_Dinos-2300.png","2400":"Info_Dinos-2400.png"},"mammals":{"100":"Info_Mammals-100.png","200":"Info_Mammals-200.png","400":"Info_Mammals-400.png","300":"Info_Mammals-300.png","500":"Info_Mammals-500.png","700":"Info_Mammals-700.png","600":"Info_Mammals-600.png","800":"Info_Mammals-800.png","900":"Info_Mammals-900.png","1000":"Info_Mammals-1000.png"},"legendary":{"3010":"Info_Legendary-3010.png","4000":"Info_Legendary-4000.png"}};
  (function fieldGuide() {
    if (!b.classList.contains('sec-info')) return;
    var text = d.querySelector('.text');
    if (!text) return;
    var map = INFO_ICONS[path.split('/').pop()]; if (!map) return;
    try {
      var titles = Array.prototype.slice.call(text.querySelectorAll('.FAQTitle'));
      titles.forEach(function (t) {
        var head = t.closest('p') || t.parentNode;
        var anchor = head.querySelector('a[name], a[id]');
        if (!anchor) return;
        var key = anchor.getAttribute('name') || anchor.getAttribute('id');
        /* collect the entry's nodes: from the title block until the next
           entry title, a back-to-top link, or the end of the text column */
        var nodes = [head], n = head.nextElementSibling;
        while (n) {
          if (n.querySelector && n.querySelector('.FAQTitle')) break;
          if (n.querySelector && n.querySelector('a[href="#top"]')) break;
          nodes.push(n); n = n.nextElementSibling;
        }
        var card = d.createElement('div'); card.className = 'eko-entry';
        head.parentNode.insertBefore(card, head);
        var hd = d.createElement('div'); hd.className = 'eko-entry-hd';
        if (map[key]) {
          var im = d.createElement('img');
          im.className = 'eko-entry-ic'; im.alt = '';
          im.src = SC + 'icons/' + map[key];
          hd.appendChild(im);
        }
        hd.appendChild(t); card.appendChild(hd);
        card.insertBefore(anchor, hd);
        /* any other content that shared the title block moves into the card */
        if (head.textContent.trim()) card.insertBefore(head, hd.nextSibling);
        var rest = nodes.slice(1);
        if (rest.length) card.appendChild(rest[0]);
        if (rest.length > 1) {
          var more = d.createElement('div'); more.className = 'eko-more';
          rest.slice(1).forEach(function (x) { more.appendChild(x); });
          card.appendChild(more);
          var btn = d.createElement('button');
          btn.type = 'button'; btn.className = 'eko-readmore'; btn.textContent = 'קרא עוד';
          btn.addEventListener('click', function () {
            var open = card.classList.toggle('open');
            btn.textContent = open ? 'סגור' : 'קרא עוד';
          });
          card.appendChild(btn);
        }
        head.remove();
      });
      /* idea 5: index links carry the entry's real game art */
      Array.prototype.forEach.call(text.querySelectorAll('a[href^="#"]'), function (a) {
        var k = a.getAttribute('href').slice(1);
        if (map[k] && !a.closest('.eko-entry')) {
          var im = d.createElement('img');
          im.className = 'eko-idx-ic'; im.alt = '';
          im.src = SC + 'icons/' + map[k];
          a.insertBefore(im, a.firstChild);
        }
      });
    } catch (err) { /* the original text layout stays */ }
  })();

  /* ---------- idea 12: parents pages as Mama's porch ---------- */
  (function porch() {
    if (!b.classList.contains('sec-parents')) return;
    var text = d.querySelector('.text');
    if (!text) return;
    if (text.querySelector('.eko-chat')) return; /* FAQ pages are the conversation */
    try {
      Array.prototype.forEach.call(text.querySelectorAll('p'), function (p) {
        if (p.querySelector('.Title') || p.querySelector('.eko-bubble')) return;
        if (!p.querySelector('.BodyText') && p.textContent.trim().length < 40) return;
        p.classList.add('eko-bubble');
      });
    } catch (err) { /* the original layout stays */ }
  })();

  /* ---------- idea 13: fun clips as a screening room ---------- */
  (function screening() {
    if (!b.classList.contains('pg-fun-clips')) return;
    var text = d.querySelector('.text');
    if (!text) return;
    try {
      var link = text.querySelector('a[href*="youtube.com/watch"]');
      if (!link) return;
      var m = /[?&]v=([\w-]{6,})/.exec(link.getAttribute('href'));
      if (!m) return;
      var screen = d.createElement('div'); screen.className = 'eko-screen';
      var title = text.querySelector('.Title');
      screen.innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + m[1] +
        '" title="אקו קליפים" loading="lazy" allowfullscreen ' +
        'allow="accelerometer; encrypted-media; picture-in-picture"></iframe>' +
        '<div class="eko-screen-cap">' + (title ? title.textContent.trim() : 'אקו קליפים') + '</div>';
      var holder = link.closest('p') || link;
      holder.parentNode.insertBefore(screen, holder);
      /* the section's other pages hang as posters under the screen */
      var nav = d.querySelector('.side-nav');
      if (nav) {
        var art = { clips: 'host-fun.webp', studio: 'camp-scene.webp', 'new-year': 'paper-cover.webp', downloads: 'stall-scene.webp', newspaper: 'paper-cover.webp' };
        var row = d.createElement('div'); row.className = 'eko-posters';
        var hd = d.createElement('span'); hd.className = 'eko-posters-hd'; hd.textContent = 'עוד מהכיף של אקולוקו';
        row.appendChild(hd);
        Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
          var href = a.getAttribute('href') || '';
          var s = href.split('/').filter(Boolean).pop() || '';
          if (s === 'clips') return;
          var card = d.createElement('a');
          card.className = 'eko-poster-card'; card.href = href;
          var im = d.createElement('img'); im.alt = '';
          im.src = SC + (art[s] || 'camp-scene.webp');
          card.appendChild(im);
          card.appendChild(d.createTextNode(a.textContent.trim()));
          row.appendChild(card);
        });
        if (row.children.length > 1) text.appendChild(row);
      }
    } catch (err) { /* the original link stays */ }
  })();

  /* ---------- idea 14: contact as Mama's counter ---------- */
  (function counter() {
    if (!b.classList.contains('pg-help-contact')) return;
    var text = d.querySelector('.text');
    if (!text) return;
    try {
      var routes = text.querySelector('.contact-routes');
      if (!routes) return;
      var wrap = d.createElement('div'); wrap.className = 'eko-counter';
      /* one Mama per page: she lives in the side-window scene;
         the counter keeps just the bar (page-defect fix 2026-12-21) */
      var bar = d.createElement('div'); bar.className = 'eko-counter-bar';
      routes.parentNode.insertBefore(wrap, routes);
      bar.appendChild(routes);
      wrap.appendChild(bar);
    } catch (err) { /* the original buttons stay */ }
  })();

  /* ---------- idea 6b: floating wooden back-to-top sign on long pages ---------- */
  (function topSign() {
    var a = d.createElement('a');
    a.className = 'eko-top-sign';
    a.href = '#';
    a.textContent = 'חזרה למעלה ↑';
    a.setAttribute('aria-label', 'חזרה לראש הדף');
    a.addEventListener('click', function (e) { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    b.appendChild(a);
    var on = function () {
      a.classList.toggle('on', (window.scrollY || 0) > 600 && d.documentElement.scrollHeight > window.innerHeight * 1.7);
    };
    addEventListener('scroll', on, { passive: true });
    on();
  })();
})();
