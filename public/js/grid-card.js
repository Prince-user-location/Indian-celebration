(function () {
  'use strict';
  var PRODUCT_URL = 'product.html?id=';   // product page ka link alag ho to yahi badlo
  var CATEGORY_URL = 'category.html?cat=';
  var HOST_ID = 'gridCardsHost';
  var ARROW = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';

  function thumb(p) {
    var u = String(p.imageUrl || '');
    if (u.indexOf('/upload/') === -1) return u;
    if (p.mediaType === 'video') {
      return u.replace('/upload/', '/upload/w_300,q_auto/').replace(/\.(mp4|mov|webm)(\?.*)?$/i, '.jpg');
    }
    return u.replace('/upload/', '/upload/w_300,q_auto,f_auto/');
  }

  // Card n ke products = category "grid" + n (admin ke Grid Card n tab se)
  function pick(products, n) {
    return products.filter(function (p) { return p.category === 'grid' + n && p.imageUrl; }).slice(0, 9);
  }

  function createCard(section, products, n) {
    var items = pick(products, n);
    if (!items.length) return null;

    var card = document.createElement('div');
    card.className = 'gc-card';
    var head = document.createElement('div');
    head.className = 'gc-head';
    var h = document.createElement('h3');
    h.className = 'gc-title';
    h.textContent = section.title || '';
    head.appendChild(h);
    if (section.category) {
      var arrow = document.createElement('a');
      arrow.className = 'gc-arrow';
      arrow.href = CATEGORY_URL + encodeURIComponent(section.category);
      arrow.setAttribute('aria-label', 'See all');
      arrow.innerHTML = ARROW;
      head.appendChild(arrow);
    }
    card.appendChild(head);

    var grid = document.createElement('div');
    grid.className = 'gc-grid';
    items.forEach(function (p) {
      var a = document.createElement('a');
      a.className = 'gc-tile';
      a.href = PRODUCT_URL + encodeURIComponent(p._id);
      var img = document.createElement('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = p.name || '';
      img.src = thumb(p);
      a.appendChild(img);
      grid.appendChild(a);
    });
    card.appendChild(grid);
    return card;
  }

  function init() {
    var host = document.getElementById(HOST_ID);
    if (!host) return;
    Promise.all([
      fetch('/api/settings').then(function (r) { return r.ok ? r.json() : {}; }),
      fetch('/api/products?limit=500').then(function (r) { return r.ok ? r.json() : []; })
    ]).then(function (res) {
      var s = res[0] || {};
      var products = Array.isArray(res[1]) ? res[1] : [];
      if (s.gridCardsEnabled === false) return;
      host.textContent = '';
      (Array.isArray(s.gridCards) ? s.gridCards : []).forEach(function (sec, idx) {
        if (!sec || !sec.enabled) return;
        var el = createCard(sec, products, idx + 1);
        if (el) host.appendChild(el);
      });
    }).catch(function (e) { console.error('grid-card:', e); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
