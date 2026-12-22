/* Client-side search is optional: every resident page is a plain accessible link. */
(() => {
  const input = document.getElementById('resident-query');
  const clear = document.getElementById('resident-clear');
  const status = document.getElementById('resident-search-status');
  const noResults = document.getElementById('resident-no-results');
  const regions = [...document.querySelectorAll('.resident-region')];
  if (!input || !clear || !status || !noResults || !regions.length) return;
  const normalize = s => s.normalize('NFKD').replace(/[\u0591-\u05bd\u05bf\u05c1-\u05c2\u05c4-\u05c5]/g, '').replace(/['״׳"\x60]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').toLowerCase().trim().replace(/\s+/g, ' ');
  const cards = regions.flatMap(r => [...r.querySelectorAll('.resident')]);
  const indexes = cards.map(card => ({card, text: normalize((card.dataset.search || '') + ' ' + card.textContent)}));
  function filter() {
    const words = normalize(input.value).split(' ').filter(Boolean);
    let shown = 0;
    for (const {card, text} of indexes) {
      const visible = words.every(word => text.includes(word));
      card.hidden = !visible;
      if (visible) shown++;
    }
    for (const region of regions) region.hidden = ![...region.querySelectorAll('.resident')].some(card => !card.hidden);
    for (const link of document.querySelectorAll('.resident-region-links a')) {
      const target = document.getElementById(link.getAttribute('href').slice(1));
      link.hidden = !!target?.hidden;
    }
    clear.hidden = input.value.length === 0;
    noResults.hidden = shown !== 0;
    status.textContent = words.length ? 'נמצאו ' + shown + ' מתוך ' + cards.length + ' דמויות' : cards.length + ' דמויות בספר ההיכרות';
  }
  input.addEventListener('input', filter);
  clear.addEventListener('click', () => {input.value = ''; filter(); input.focus();});
  filter();
})();
