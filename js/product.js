/* Home Weavers — product detail page (simple products and color × size collections). */
(function (HW) {
  'use strict';

  var u = HW.u, esc = u.esc, m = HW.m;
  var sel = { pid: null, colorId: null, sizeId: null, qty: 1 };
  var gal = null;

  var ICON_TRUCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 6.5h10.5v8H3zM13.5 9.5H17l3.5 3v2h-7zM7 18a1.6 1.6 0 1 0 0-3.2A1.6 1.6 0 0 0 7 18zM17.5 18a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z" stroke-linejoin="round"/></svg>';
  var ICON_RETURN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function current() { return (HW.DB.products || []).find(function (p) { return p.id === sel.pid; }); }

  /* ---------- gallery ---------- */
  function videoPlayer(url) {
    url = (url || '').trim(); if (!url) return '';
    var mm = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    if (mm) return '<iframe src="https://www.youtube-nocookie.com/embed/' + mm[1] + '?rel=0&modestbranding=1&playsinline=1" title="Product video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>';
    mm = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (mm) return '<iframe src="https://player.vimeo.com/video/' + mm[1] + '" title="Product video" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>';
    if (/\.(mp4|webm|ogg)(\?|#|$)/i.test(url)) return '<video src="' + esc(url) + '" controls playsinline></video>';
    return '';
  }

  function mediaItems(photos, video, fallback) {
    var items = photos.map(function (src) { return { type: 'img', src: src }; });
    if (video && videoPlayer(video)) items.push({ type: 'video', src: video.trim(), poster: photos[0] || '' });
    if (!items.length) items.push({ type: 'img', src: fallback });
    return items;
  }

  function mainHTML(it, alt, eager) {
    if (it.type === 'video') return '<div class="galvideo">' + videoPlayer(it.src) + '</div>';
    return '<button class="zoombtn" type="button" data-act="zoom" aria-label="Zoom photo: ' + esc(alt) + '">' +
      '<img class="ph" src="' + esc(HW.asset(m.shownImage(it.src))) + '"' + (m.srcset(it.src) ? ' srcset="' + esc(m.srcset(it.src)) + '" sizes="(max-width: 980px) 92vw, 50vw"' : '') + ' alt="' + esc(alt) + '" width="900" height="900" decoding="async"' + (eager ? ' fetchpriority="high"' : '') + '>' +
      '<span class="zoomhint" aria-hidden="true">⤢ Zoom</span></button>';
  }

  /* The corner tag on the main photo. Switched on in Admin, off by default. The figure on it is
     the one the price line on the same page is using, so the tag cannot promise a saving the shop
     is not giving — whatever gets typed anywhere else. It is hidden from screen readers because
     the price line beside it already says the same thing in words. */
  function saleTag(p, pr) {
    var t = ((HW.DB || {}).sale || {}).tag;
    if (!t || !t.enabled) return '';
    if (!pr || !pr.onSale || !(pr.percentOff > 0) || !m.saleFor(p)) return '';
    var col = /^#[0-9a-fA-F]{3,8}$/.test(String(t.color || '')) ? t.color : '#C0261C';
    var label = String(t.text == null ? 'Black Friday' : t.text).trim();
    return '<span class="saletag ' + (t.corner === 'right' ? 'right' : 'left') + '"' +
      ' style="background:' + esc(col) + '" aria-hidden="true">' +
      (label ? '<i>' + esc(label) + '</i>' : '') +
      '<b>' + pr.percentOff + '% off</b></span>';
  }

  function galleryHTML(items, start, alt, tag) {
    var idx = Math.min(Math.max(start || 0, 0), items.length - 1);
    gal = { items: items, idx: idx, alt: alt };
    var thumbs = items.map(function (it, i) {
      var src = it.type === 'video' ? it.poster : it.src;
      return '<button class="vth ' + (i === idx ? 'active' : '') + '" type="button" data-act="gal" data-i="' + i + '" aria-label="' + (it.type === 'video' ? 'Play video' : 'Show photo ' + (i + 1) + ' of ' + items.length) + '"' + (i === idx ? ' aria-current="true"' : '') + '>' +
        (src ? '<img src="' + esc(HW.asset(m.thumb(src))) + '" alt="" loading="lazy" decoding="async" width="76" height="76">' : '') +
        (it.type === 'video' ? '<span class="vth-play" aria-hidden="true">▶</span>' : '') + '</button>';
    }).join('');
    var arrows = items.length > 6;
    return '<div class="galleryV">' +
      '<div class="vthumbs-wrap">' +
      (arrows ? '<button class="vth-nav" type="button" data-act="gal-scroll" data-dir="-1" aria-label="Scroll thumbnails up">▲</button>' : '') +
      '<div class="vthumbs" id="vthumbs">' + thumbs + '</div>' +
      (arrows ? '<button class="vth-nav" type="button" data-act="gal-scroll" data-dir="1" aria-label="Scroll thumbnails down">▼</button>' : '') +
      '</div><div class="vmain">' +
      '<div class="gallery" id="galMain" aria-live="polite">' + mainHTML(items[idx], alt, true) + '</div>' + (tag || '') +
      (items.length > 1 ? '<button class="gnav prev" type="button" data-act="gal-step" data-dir="-1" aria-label="Previous photo">‹</button><button class="gnav next" type="button" data-act="gal-step" data-dir="1" aria-label="Next photo">›</button>' : '') +
      '</div></div>';
  }

  /* Hover magnifier on the main photo. The image is scaled from the point under the pointer, so
     moving the mouse pans around the rug. Click still opens the full-screen lightbox. The main
     photo is replaced whenever the shopper changes picture, so this listens on the document. */
  (function () {
    var fine = window.matchMedia ? window.matchMedia('(hover: hover) and (pointer: fine)') : null;
    var clear = function (btn) {
      btn.classList.remove('zooming');
      var img = btn.querySelector('img.ph');
      if (img) img.style.transformOrigin = '';
    };
    document.addEventListener('mousemove', function (e) {
      var btn = e.target && e.target.closest && e.target.closest('.zoombtn');
      if (!btn) return;
      if (!fine || !fine.matches) return;
      var img = btn.querySelector('img.ph');
      if (!img) return;
      var r = btn.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      var y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      img.style.transformOrigin = (x * 100).toFixed(2) + '% ' + (y * 100).toFixed(2) + '%';
      btn.classList.add('zooming');
    }, { passive: true });
    document.addEventListener('mouseout', function (e) {
      var btn = e.target && e.target.closest && e.target.closest('.zoombtn');
      if (!btn) return;
      if (e.relatedTarget && btn.contains(e.relatedTarget)) return;
      clear(btn);
    }, { passive: true });
    // Opening the lightbox or stepping to the next photo should not leave a zoomed image behind.
    document.addEventListener('click', function () {
      u.qsa('.zoombtn.zooming').forEach(clear);
    }, true);
  }());

  /* The frame takes the shape of the picture in it, so nothing is cropped and no empty
     bands are left over. Photos vary: square product shots, taller dimension charts, wider
     care cards. The shape is read off the file once the browser has it, which is why this
     listens for the load rather than trusting the width and height on the tag.

     The range is held between 3:4 and 4:3. Without it a panorama would squash the frame
     into a strip and shove the page about every time the shopper steps a photo; anything
     past the limit is shown whole inside the nearest allowed shape instead. The canvas is
     white and so are the backgrounds of those photos, so the leftover reads as part of the
     picture. A video keeps the square.

     No transition on aspect-ratio: animating it leaves the computed value behind the one
     that was set, and the frame stops following the photo. */
  (function () {
    var MIN = 3 / 4, MAX = 4 / 3;

    function shape(img) {
      var g = img.parentNode;
      while (g && !(g.classList && g.classList.contains('gallery'))) g = g.parentNode;
      if (!g) return;
      var w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) return;
      var r = Math.max(MIN, Math.min(MAX, w / h));
      g.style.aspectRatio = r.toFixed(4);
      if (HW.gallery && HW.gallery.fit) HW.gallery.fit();
    }

    /* load does not bubble, so it is caught on the way down instead. */
    document.addEventListener('load', function (e) {
      var t = e.target;
      if (t && t.tagName === 'IMG' && t.classList.contains('ph')) shape(t);
    }, true);

    /* A picture already in the cache can be complete before the listener is reached. */
    HW.shapeGallery = function () {
      u.qsa('.pdp .gallery img.ph').forEach(function (img) { if (img.complete) shape(img); });
      u.qsa('.pdp .gallery .galvideo').forEach(function (v) {
        var g = v.parentNode; if (g && g.style) g.style.aspectRatio = '1';
      });
    };
  }());

  HW.gallery = {
    set: function (i) {
      if (!gal || !gal.items[i]) return;
      gal.idx = i;
      var mEl = document.getElementById('galMain');
      if (mEl) { mEl.innerHTML = mainHTML(gal.items[i], gal.alt + (gal.items.length > 1 ? ' — photo ' + (i + 1) : ''), false); HW.shapeGallery(); }
      u.qsa('.vthumbs .vth').forEach(function (b, j) {
        b.classList.toggle('active', j === i);
        if (j === i) { b.setAttribute('aria-current', 'true'); if (b.scrollIntoView) b.scrollIntoView({ block: 'nearest' }); }
        else b.removeAttribute('aria-current');
      });
    },
    step: function (d) {
      if (!gal) return;
      var i = gal.idx + d;
      if (i < 0) i = gal.items.length - 1;
      if (i >= gal.items.length) i = 0;
      HW.gallery.set(i);
    },
    scroll: function (d) { var t = document.getElementById('vthumbs'); if (t) t.scrollBy({ top: d * 200, behavior: 'smooth' }); },
    fit: function () {
      var main = document.querySelector('.vmain'), wrap = document.querySelector('.vthumbs-wrap');
      if (!main || !wrap) return;
      /* Beside the image the strip is matched to its height. On a phone it sits in a row
         underneath instead, where that height would stretch it down the page — so the
         measurement is cleared rather than applied, and re-applied on the way back. */
      if (window.matchMedia('(max-width:720px)').matches) { wrap.style.height = ''; return; }
      var set = function () { var h = Math.round(main.getBoundingClientRect().height); if (h > 40) wrap.style.height = h + 'px'; };
      set(); requestAnimationFrame(set);
    }
  };

  /* ---------- pieces ---------- */
  /* Long descriptions: one or two sentences at the top, the full text in the Description tab below. */
  var SHORT = 240;
  function descText(p) { return HW.htmlToText(p.description).replace(/\s*[•▪●◦]\s*/g, ' ').replace(/\s+/g, ' ').trim(); }
  function isLongDesc(p) { return descText(p).length > SHORT; }
  function summary(text) {
    var parts = text.match(/[^.!?]+[.!?]+(\s|$)/g) || [text], out = '';
    for (var i = 0; i < parts.length; i++) {
      if (out && (out + parts[i]).length > 220) break;
      out += parts[i];
      if (out.length >= 90) break;
    }
    out = out.trim();
    return out.length > 220 ? HW.seo.clip(out, 200) : out;
  }
  function descHTML(p) {
    var html = HW.sanitizeHtml(p.description);
    if (!html) return '';
    if (!isLongDesc(p)) return '<div class="desc" id="pdpDesc">' + html + '</div>';
    return '<div class="desc" id="pdpDesc"><p>' + esc(summary(descText(p))) + '</p></div>' +
      '<button class="desc-more" type="button" data-act="desc-more" aria-controls="pdt-description">Read full description</button>';
  }

  /* With stock untracked, one shopper can still only take a reasonable number of a line. */
  var UNTRACKED_MAX = 10;

  function stepper(max) {
    sel.max = Math.max(1, Math.min(99, max || UNTRACKED_MAX));
    if (sel.qty > sel.max) sel.qty = sel.max;
    return '<div class="stepper" role="group" aria-label="Quantity">' +
      '<button type="button" data-act="qty" data-d="-1" aria-label="Decrease quantity"' + (sel.qty <= 1 ? ' disabled' : '') + '>–</button>' +
      '<span id="pdpQty" aria-live="polite">' + sel.qty + '</span>' +
      '<button type="button" data-act="qty" data-d="1" aria-label="Increase quantity"' + (sel.qty >= sel.max ? ' disabled' : '') + '>+</button></div>';
  }

  /* The chosen colour and size live in the address bar, so a shared link opens the same option. */
  function writeVariant() {
    var p = current(); if (!p || !m.isCollection(p)) return;
    try {
      var v = m.resolveVariant(p, sel.colorId, sel.sizeId), url = new URL(location.href);
      url.searchParams.set('color', u.slugify(v.color.label)); url.searchParams.set('size', u.slugify(v.size.label));
      history.replaceState(history.state, '', url.pathname + url.search);
    } catch (e) {}
  }

  function notifyHTML(p, sku, what) {
    return '<form class="notify" data-form="notify" data-pid="' + esc(p.id) + '" data-sku="' + esc(sku) + '" novalidate>' +
      '<p><b>' + esc(what) + ' is out of stock.</b> Get an email when it’s back.</p>' +
      '<div class="nrow"><label class="sr-only" for="notifyEmail">Email address</label>' +
      '<input id="notifyEmail" type="email" name="email" autocomplete="email" placeholder="Email address" required>' +
      '<button class="btn loom sm" type="submit">Notify me</button></div>' +
      '<p class="form-msg" role="status" hidden></p></form>';
  }

  function tabsHTML(specs, features, care, inStock, p) {
    var tabs = [];
    if (p && isLongDesc(p)) tabs.push({ id: 'description', label: 'Description', html: '<div class="desc">' + HW.sanitizeHtml(p.description) + '</div>' });
    var sp = specs.filter(function (s) { return s.value != null && String(s.value).trim() !== ''; });
    if (sp.length) tabs.push({ id: 'details', label: 'Details', html: '<ul class="detail-list flat">' + sp.map(function (s) { return '<li><b>' + esc(s.label) + '</b> ' + esc(s.value) + '</li>'; }).join('') + '</ul>' });
    var ft = (features || []).map(function (s) { return String(s || '').trim(); }).filter(Boolean);
    if (ft.length) tabs.push({ id: 'features', label: 'Features', html: '<ul class="bullets">' + ft.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' });
    var cl = String(care || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    if (cl.length) tabs.push({ id: 'care', label: 'Care', html: '<ul class="bullets">' + cl.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>' });

    var sh = HW.DB.shipping || {};
    /* Once there is something in the basket, the useful line is how much more they need, not
       the threshold they can already read in the announcement bar. */
    var cartSub = HW.cart && HW.cart.totals ? HW.cart.totals() : null;
    var nudge = cartSub && sh.enabled && sh.freeThreshold && cartSub.sub > 0 && !cartSub.freeShip
      ? 'You’re ' + u.money(cartSub.remaining) + ' away from free shipping' : '';
    var shipTitle = nudge ? nudge
      : sh.enabled && sh.freeThreshold ? 'Free shipping on orders of ' + u.money(sh.freeThreshold).replace(/\.00$/, '') + ' or more' : 'Fast, tracked shipping';
    var f0 = (HW.DB.features || [])[0] || {};
    var row = function (ic, t, s) { return '<div class="passure"><span class="pa-ic">' + ic + '</span><div><b>' + esc(t) + '</b>' + (s ? '<span>' + esc(s) + '</span>' : '') + '</div></div>'; };
    var aside = '<aside class="pdp-aside" aria-label="Shipping and returns">' +
      (inStock === false ? '' : row(ICON_TRUCK, shipTitle, 'Ships in ' + m.shippingDays())) +
      row(ICON_RETURN, 'Easy returns', 'Not right? See our refund policy') +
      row(HW.SVG.logo, f0.title || 'Woven, not printed', f0.body || 'Crafted to last for years') + '</aside>';

    if (!tabs.length) return '<div class="pdp-tabs"><div class="pdp-tabwrap"><div></div>' + aside + '</div></div>';
    return '<div class="pdp-tabs">' +
      '<div class="pdp-tabnav" role="tablist" aria-label="Product information">' + tabs.map(function (t, i) {
        return '<button class="pdt-btn ' + (i === 0 ? 'active' : '') + '" type="button" role="tab" id="tab-' + t.id + '" aria-controls="pdt-' + t.id + '" aria-selected="' + (i === 0) + '" tabindex="' + (i === 0 ? 0 : -1) + '" data-act="tab" data-tab="' + t.id + '">' + esc(t.label) + '</button>';
      }).join('') + '</div>' +
      '<div class="pdp-tabwrap"><div class="pdp-tabbody">' + tabs.map(function (t, i) {
        return '<div class="pdt-panel ' + (i === 0 ? 'active' : '') + '" id="pdt-' + t.id + '" role="tabpanel" aria-labelledby="tab-' + t.id + '" tabindex="0">' + t.html + '</div>';
      }).join('') + '</div>' + aside + '</div></div>';
  }

  function related(p, cat) {
    var list = m.stockSort((HW.DB.products || []).filter(function (x) { return x.categoryId === p.categoryId && x.id !== p.id && m.listable(x); })).slice(0, 4);
    if (!list.length || !cat) return '';
    return '<section class="section tight" aria-labelledby="relHead"><div class="shead" style="margin-bottom:30px"><div class="eyebrow">You may also like</div>' +
      '<h2 id="relHead" style="font-size:30px;margin-top:10px">More from ' + esc(cat.name) + '</h2></div>' +
      '<div class="p-grid">' + list.map(function (x) { return HW.productCard(x); }).join('') + '</div></section>';
  }

  /* ---------- info column ---------- */
  function simpleInfo(p, cat, sub) {
    var sp = m.simplePrice(p);
    var inStock = m.simpleInStock(p);
    var qtyKey = m.simpleQtyKey(p);
    var buy;
    if (!inStock) buy = '<button class="btn loom" type="button" style="flex:1;justify-content:center" disabled>Out of stock</button>';
    else if (HW.snip.enabled()) buy = '<button id="buyBtn" class="btn loom snipcart-add-item" type="button" style="flex:1;justify-content:center" data-item-quantity="' + sel.qty + '" ' + HW.snip.attrs(HW.snip.simpleItem(p)) + '>Add to cart</button>';
    else buy = '<button id="buyBtn" class="btn loom" type="button" style="flex:1;justify-content:center" data-act="add" data-id="' + esc(p.id) + '" data-from="pdp">Add to cart</button>';
    return {
      tag: saleTag(p, sp),
      html: '<div class="eyebrow">' + esc(cat ? cat.name : '') + (sub ? ' · ' + esc(sub.name) : '') + '</div>' +
        '<h1>' + esc(p.name) + '</h1>' +
        '<a class="rvtop" id="rvTop" href="#rvMount" hidden></a>' +
        saleBand(p) +
        priceBlock(sp, false) +
        '<p class="socialproof" id="socialProof" role="status" hidden></p>' +
        descHTML(p) +
        (p.sku ? '<div class="skuline">SKU ' + esc(p.sku) + (p.upc ? ' · UPC ' + esc(p.upc) : '') + '</div>' : '') + shipBox() +
        '<div class="stocknote ' + (inStock ? 'in' : 'out') + '"><span aria-hidden="true">● </span>' + esc(m.stockLabel(qtyKey, inStock)) + '</div>' +
        (inStock ? '<p class="cutoff" data-cutoff hidden></p>' : '') +
        '<div class="qtyrow">' + (inStock ? stepper(m.invTracked(qtyKey) ? m.invQty(qtyKey) : UNTRACKED_MAX) : '') + buy + '</div>' +
        '<div class="pdpwish">' + HW.wishlist.button(p, 'wishbtn') + '</div>' +
        '<p class="liveview" id="liveView" role="status" hidden></p>' +
        (inStock ? '' : notifyHTML(p, m.simpleSku(p), 'This item')),
      inStock: inStock,
      specs: [{ label: 'SKU', value: p.sku }, { label: 'UPC', value: p.upc }, { label: 'Dimensions', value: p.dims }, { label: 'Pile height', value: p.pileHeight },
        { label: 'Backing', value: p.backing }, { label: 'Shape', value: p.shape }, { label: 'Material', value: p.material }, { label: 'Origin', value: p.origin }, { label: 'Availability', value: m.stockLabel(qtyKey, inStock) }]
    };
  }

  /* Size / pack buttons. Sizes with a "group" (e.g. Bath towels, Sets) are shown under small headings. */
  function sizeButtons(p, list, v) {
    var btn = function (s) {
      var rv = m.resolveVariant(p, v.color.id, s.id);
      var on = s.id === v.size.id;
      return '<button class="size-btn ' + (on ? 'active' : '') + (rv.inStock ? '' : ' oos') + '" type="button" data-act="size" data-id="' + esc(s.id) + '" aria-pressed="' + on + '" aria-label="' + esc(s.label) + (rv.inStock ? '' : ' (sold out)') + '">' + esc(s.label) + '</button>';
    };
    if (!list.some(function (s) { return s.group; })) return '<div class="sizes">' + list.map(btn).join('') + '</div>';
    var groups = [], by = {};
    list.forEach(function (s) { var g = s.group || 'Other'; if (!by[g]) { by[g] = []; groups.push(g); } by[g].push(s); });
    return groups.map(function (g) { return '<div class="sizegroup"><div class="sg-h">' + esc(g) + '</div><div class="sizes">' + by[g].map(btn).join('') + '</div></div>'; }).join('');
  }

  /* The price, and — when there is one — what the shopper is actually saving. The old page struck
     out the price the last discount was taken off, so a $5.17 saving read as $2.97. Everything is
     now measured from the list price, which is the number the saving should be judged against. */
  function priceBlock(pr, live) {
    return '<div class="price"' + (live ? ' aria-live="polite"' : '') + '>' +
      '<span class="now ' + (pr.onSale ? 'on' : '') + '" style="font-weight:600">' + u.money(pr.effective) + '</span>' +
      (pr.onSale
        ? '<span class="was"><span class="sr-only">Was </span>' + u.money(pr.wasPrice) + '</span>' +
          '<span class="saved">Save ' + u.money(pr.saved) + (pr.percentOff ? ' (' + pr.percentOff + '% off)' : '') + '</span>'
        : '') + '</div>';
  }

  /* The sale band: the name of the sale and how long is left. One clock ticks it (js/features.js). */
  function saleBand(p) {
    var sale = m.saleFor(p);
    if (!sale) return '';
    return '<div class="saleband" role="note" data-sale-ends="' + sale.endsAt + '">' +
      '<span class="t">' + esc(sale.name) + '</span>' +
      '<span class="c" data-sale-clock="parts"></span></div>';
  }

/* "Deliver to 08854" — the real carrier price for this item plus an estimated arrival window.
     The window is distance-based, not a carrier promise, and is worded that way. */
  function shipBox() {
    var saved = '';
    try { saved = localStorage.getItem('hw:zip') || ''; } catch (e) {}
    return '<div class="shipest" id="shipEst">' +
      '<label class="t" for="shipZip">Delivery to</label>' +
      '<div class="shipest-row">' +
      '<input id="shipZip" type="text" inputmode="numeric" maxlength="10" placeholder="ZIP code" value="' + esc(saved) + '" autocomplete="postal-code">' +
      '<button class="btn ghost sm" type="button" data-act="ship-est">Check</button></div>' +
      '<p class="shipest-out" id="shipEstOut" aria-live="polite"></p></div>';
  }

  function collectionInfo(p, cat, sub) {
    var cOpt = m.optColor(p), sOpt = m.optSize(p);
    var v = m.resolveVariant(p, sel.colorId, sel.sizeId);
    var swatches = '<fieldset class="optblock"><legend class="sr-only">' + esc(cOpt.name || 'Color') + '</legend>' +
      '<div class="lab" aria-hidden="true"><span class="t">' + esc(cOpt.name || 'Color') + '</span><span class="v" id="swatchName" data-sel="' + esc(v.color.label) + '">' + esc(v.color.label) + '</span></div>' +
      '<div class="swatchwrap" id="swatchWrap">' +
      '<button class="sw-nav prev" type="button" data-act="sw-scroll" data-dir="-1" aria-label="Show earlier colors" hidden>‹</button>' +
      '<button class="sw-nav next" type="button" data-act="sw-scroll" data-dir="1" aria-label="Show more colors" hidden>›</button>' +
      '<div class="swatches" id="swatchRow">' + m.offeredColors(p).map(function (c) {
        var anyIn = sOpt.values.some(function (s) { return m.resolveVariant(p, c.id, s.id).inStock; });
        var on = c.id === v.color.id;
        var sw = m.swatchImage(p, c);
        return '<button class="swatch-btn ' + (on ? 'active' : '') + (anyIn ? '' : ' oos') + (sw ? ' has-img' : '') + '" type="button" style="background:' + esc(c.hex) + '" data-act="color" data-id="' + esc(c.id) + '" data-tip="' + esc(c.label) + '" title="' + esc(c.label) + '" aria-label="' + esc(c.label) + (anyIn ? '' : ' (sold out)') + '" aria-pressed="' + on + '">' +
          (sw ? '<span class="sw-img" aria-hidden="true" style="background-image:url(' + esc(JSON.stringify(HW.asset(m.thumb(sw)))) + ');background-position:50% ' + (/swatch/i.test(sw.split('/').pop()) ? '85%' : '25%') + '"></span>' : '') + '</button>';
      }).join('') + '</div></div></fieldset>';
    var sizes = '<fieldset class="optblock"><legend class="sr-only">' + esc(sOpt.name || 'Size') + '</legend>' +
      '<div class="lab"><span class="t" aria-hidden="true">' + esc(sOpt.name || 'Size') + '</span><span class="v"><span aria-hidden="true">' + esc(v.size.label) + '</span>' +
      (HW.sizeGuide && HW.sizeGuide.available() ? ' <button class="sglink" type="button" data-act="size-guide">Size guide</button>' : '') + '</span></div>' +
      sizeButtons(p, sOpt.values.filter(function (s) { return m.isOffered(p, v.color.id, s.id); }), v) +
      (v.size.note ? '<p class="sizenote" aria-live="polite">' + esc(v.size.note) + '</p>' : '') + '</fieldset>';

    var buy;
    if (!v.inStock) buy = '<button class="btn loom" type="button" style="flex:1;justify-content:center" disabled>Sold out</button>';
    else if (HW.snip.enabled()) buy = '<button id="buyBtn" class="btn loom snipcart-add-item" type="button" style="flex:1;justify-content:center" data-item-quantity="' + sel.qty + '" ' + HW.snip.attrs(HW.snip.variantItem(p, v)) + '>Add to cart</button>';
    else buy = '<button id="buyBtn" class="btn loom" type="button" style="flex:1;justify-content:center" data-act="add" data-id="' + esc(p.id) + '" data-color="' + esc(v.color.id) + '" data-size="' + esc(v.size.id) + '" data-from="pdp">Add to cart</button>';

    return {
      v: v,
      tag: saleTag(p, v),
      html: '<div class="eyebrow">' + esc(cat ? cat.name : '') + (sub ? ' · ' + esc(sub.name) : '') + '</div>' +
        '<h1>' + esc(p.name) + '</h1>' +
        '<a class="rvtop" id="rvTop" href="#rvMount" hidden></a>' +
        saleBand(p) +
        priceBlock(v, true) +
        '<p class="socialproof" id="socialProof" role="status" hidden></p>' +
        descHTML(p) + swatches + sizes +
        '<div class="skuline">SKU ' + esc(v.sku) + (v.upc ? ' · UPC ' + esc(v.upc) : '') + '</div>' + shipBox() +
        '<div class="stocknote ' + (v.inStock ? 'in' : 'out') + '" aria-live="polite"><span aria-hidden="true">● </span>' + esc(v.inStock ? m.stockLabel(v.sku, true) : 'This option is currently sold out') + '</div>' +
        (v.inStock ? '<p class="cutoff" data-cutoff hidden></p>' : '') +
        '<div class="qtyrow">' + (v.inStock ? stepper(m.invTracked(v.sku) ? m.invQty(v.sku) : UNTRACKED_MAX) : '') + buy + '</div>' +
        '<div class="pdpwish">' + HW.wishlist.button(p, 'wishbtn') + '</div>' +
        '<p class="liveview" id="liveView" role="status" hidden></p>' +
        (v.inStock ? '' : notifyHTML(p, v.sku, v.color.label + ' / ' + v.size.label)),
      inStock: v.inStock,
      specs: [{ label: 'SKU', value: v.sku }, { label: 'UPC', value: v.upc }, { label: cOpt.name || 'Color', value: v.color.label },
        { label: sOpt.name || 'Size', value: v.size.label }, { label: 'Dimensions', value: v.size.dims || p.dims }, { label: 'Pile height', value: p.pileHeight },
        { label: 'Backing', value: p.backing }, { label: 'Shape', value: m.shapeFor(v.size.label) || p.shape }, { label: 'Material', value: p.material }, { label: 'Origin', value: p.origin }]
    };
  }

  function render(p) {
    var cat = m.categoryById(p.categoryId);
    var sub = cat && (cat.subcategories || []).find(function (s) { return s.id === p.subcategoryId; });
    if (sub && String(sub.name).trim().toLowerCase() === String(cat.name).trim().toLowerCase()) sub = null;
    var info, items, alt = m.imageAlt(p);
    if (m.isCollection(p)) {
      info = collectionInfo(p, cat, sub);
      var pw = m.photosWithPrimary(info.v.rawImages, info.v.primary);
      alt = m.imageAlt(p, info.v.color.label);
      items = mediaItems(pw.photos, info.v.video, m.weaveSwatch(info.v.color.hex, info.v.color.label));
      info.start = pw.start;
    } else {
      info = simpleInfo(p, cat, sub);
      var ps = m.photosWithPrimary(p.images, p.primary);
      items = mediaItems(ps.photos.length ? ps.photos : (p.image ? [p.image] : []), p.video, m.weaveSwatch(p.swatch, p.name));
      info.start = ps.start;
    }
    return {
      cat: cat,
      pdp: '<div class="pdp"><div class="gallerywrap">' + galleryHTML(items, info.start, alt, info.tag) + '</div><div class="info" id="pdpInfo">' + info.html + '</div></div>',
      tabs: tabsHTML(info.specs, p.features, p.care, info.inStock, p)
    };
  }

  function rerender() {
    var p = current(); if (!p) return;
    var r = render(p);
    var holder = document.getElementById('pdpTop');
    var active = document.activeElement;
    var focusSel = active && active.dataset && active.dataset.act ? '[data-act="' + active.dataset.act + '"][data-id="' + (active.dataset.id || '') + '"]' : null;
    holder.innerHTML = r.pdp;
    var tabs = document.getElementById('pdpTabs');
    if (tabs) tabs.innerHTML = r.tabs;
    if (focusSel) { var f = holder.querySelector(focusSel); if (f) f.focus(); }
    HW.gallery.fit(); HW.shapeGallery();
    fitSwatches();
    HW.snip && HW.snip.refresh();
    stickyBuy();
    socialProof(p.id, true);   // from cache: a colour change is not a reason to re-ask
    // The stock line is rebuilt above, so the clocks hanging off it have to be picked up again.
    if (HW.saleClock) HW.saleClock.start();
    if (HW.cutoffClock) HW.cutoffClock.start();
    if (HW.reviews && HW.reviews.paintTop) HW.reviews.paintTop();
  }

  /* On a phone the buy box scrolls off the top long before someone has finished reading,
     and they should not have to scroll back up to buy. A copy of the price and the button
     follows them once the real one leaves the screen. The button is not a second button:
     it presses the real one, so the two can never disagree about size, colour or stock. */
  var stickyEl = null, stickyWatch = null;
  /* Taking the bar down is its own job because the router has to do it too: the bar is
     appended to the body, not to the view the router replaces, so it outlived the product
     that made it and went on advertising a price for something nobody was looking at. */
  function clearSticky() {
    if (stickyWatch) { stickyWatch.disconnect(); stickyWatch = null; }
    if (stickyEl) { stickyEl.remove(); stickyEl = null; }
    document.body.classList.remove('has-stickybuy');
  }
  HW.stickyBuy = { clear: clearSticky, refresh: stickyBuy };
  function stickyBuy() {
    clearSticky();
    var real = document.getElementById("buyBtn");
    if (!real) return;
    document.body.classList.add('has-stickybuy');

    var priceEl = document.querySelector(".price .now") || document.querySelector(".price");
    var bar = document.createElement("div");
    bar.className = "stickybuy";
    bar.hidden = true;
    bar.innerHTML = '<span class="sb-price"></span><button class="btn loom sb-go" type="button"></button>';
    document.body.appendChild(bar);
    stickyEl = bar;

    function sync() {
      var go = bar.querySelector(".sb-go");
      go.textContent = real.textContent;
      go.disabled = real.disabled;
      bar.querySelector(".sb-price").textContent = priceEl ? priceEl.textContent.trim() : "";
    }
    sync();
    bar.querySelector(".sb-go").addEventListener("click", function () {
      var live = document.getElementById("buyBtn");
      if (live) live.click();
    });

    /* Shown only while the real button is off the screen. */
    stickyWatch = new IntersectionObserver(function (entries) {
      /* A re-render leaves the previous observer alive for one more callback. It is
         reporting on a button that no longer exists, so it must not touch the bar the
         new render has already put up. */
      if (stickyEl !== bar) return;
      entries.forEach(function (e) {
        /* The bar lives exactly as long as the button it stands in for. When that button
           leaves the document — the shopper has gone to another page — the bar goes with
           it, instead of staying to advertise a price for something nobody is looking at. */
        if (!e.target.isConnected) { clearSticky(); return; }
        bar.hidden = e.isIntersecting;
        if (!e.isIntersecting) sync();
      });
    }, { rootMargin: "0px 0px -20px 0px" });
    stickyWatch.observe(real);
  }

  /* Colors stay two rows deep. When there are more than fit, the strip slides sideways instead of
     pushing the price and Add to cart further down the page. */
  function swatchStep() {
    var row = document.getElementById('swatchRow');
    if (!row || !row.firstElementChild) return 0;
    var w = row.firstElementChild.getBoundingClientRect().width;
    var gap = parseFloat(getComputedStyle(row).columnGap) || 12;
    return Math.max(1, Math.floor(row.clientWidth / (w + gap)) - 1) * (w + gap);
  }
  function swatchArrows() {
    var wrap = document.getElementById('swatchWrap'), row = document.getElementById('swatchRow');
    if (!wrap || !row) return;
    var slide = wrap.classList.contains('slide');
    var prev = wrap.querySelector('.sw-nav.prev'), next = wrap.querySelector('.sw-nav.next');
    prev.hidden = !slide || row.scrollLeft < 8;
    next.hidden = !slide || row.scrollLeft + row.clientWidth >= row.scrollWidth - 8;
  }
  function fitSwatches(again) {
    var wrap = document.getElementById('swatchWrap'), row = document.getElementById('swatchRow');
    if (!wrap || !row || !row.firstElementChild) return;
    // Measure again on the next frame: the first run can land before the column has its final width.
    if (!again) requestAnimationFrame(function () { fitSwatches(true); });
    wrap.classList.remove('slide');
    var w = row.firstElementChild.getBoundingClientRect().width;
    var gap = parseFloat(getComputedStyle(row).columnGap) || 12;
    var perRow = Math.max(1, Math.floor((row.clientWidth + gap) / (w + gap)));
    // More than one row's worth: lay them out two deep and keep the slide only if they really overflow.
    if (row.children.length > perRow) {
      wrap.classList.add('slide');
      if (row.scrollWidth <= row.clientWidth + 8) wrap.classList.remove('slide');
    }
    row.onscroll = swatchArrows;
    swatchArrows();
  }
  HW.fitSwatches = fitSwatches;

  /* Hovering a swatch names the colour next to the "Color" label, where nothing can clip it. */
  function swatchName(e, leaving) {
    var lab = document.getElementById('swatchName');
    if (!lab) return;
    var btn = e.target.closest && e.target.closest('.swatch-btn');
    lab.textContent = !leaving && btn ? btn.getAttribute('data-tip') : lab.getAttribute('data-sel');
  }
  document.addEventListener('mouseover', function (e) { swatchName(e, false); });
  document.addEventListener('mouseout', function (e) { if (!e.relatedTarget || !e.relatedTarget.closest || !e.relatedTarget.closest('.swatch-btn')) swatchName(e, true); });
  document.addEventListener('focusin', function (e) { swatchName(e, false); });
  document.addEventListener('focusout', function (e) { swatchName(e, true); });

  HW.pdp = {
    currentId: function () { var p = current(); return p ? p.id : ''; },
    swScroll: function (d) {
      var row = document.getElementById('swatchRow');
      if (row) row.scrollBy({ left: d * swatchStep(), behavior: 'smooth' });
    },
    zoom: function () { if (gal) HW.lightbox.open(gal.items, gal.idx, gal.alt); },
    shipEstimate: async function () {
      var box = document.getElementById('shipEstOut'), input = document.getElementById('shipZip');
      if (!box || !input) return;
      var zip = String(input.value || '').trim();
      if (!/^\d{5}(-\d{4})?$/.test(zip)) { box.className = 'shipest-out bad'; box.textContent = 'Enter a 5-digit ZIP code.'; return; }
      try { localStorage.setItem('hw:zip', zip); } catch (e) {}
      var p = current(); if (!p) return;
      var sku = m.isCollection(p) ? m.resolveVariant(p, sel.colorId, sel.sizeId).sku : m.simpleSku(p);
      box.className = 'shipest-out'; box.textContent = 'Checking…';
      try {
        var r = await HW.api.server('/shipping/estimate', { zip: zip, items: [{ id: sku, quantity: sel.qty || 1 }] });
        if (!r || r.error) throw new Error((r && r.error) || 'No delivery options');
        var fmt = function (iso) {
          var d = new Date(iso + 'T12:00:00Z');
          return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
        };
        var span = function (a) { return fmt(a.from) === fmt(a.to) ? fmt(a.from) : fmt(a.from) + '–' + fmt(a.to); };
        var txt = 'Standard ' + (r.standard.cost <= 0 ? 'free' : u.money(r.standard.cost)) +
          ', arrives about ' + span(r.arrives);
        if (r.express && r.arrivesExpress) txt += ' · Express ' + u.money(r.express.cost) + ', about ' + span(r.arrivesExpress);
        else if (r.express) txt += ' · Express ' + u.money(r.express.cost);
        if (r.freeOver) txt += ' · free over ' + u.money(r.freeOver);
        box.className = 'shipest-out ok';
        box.textContent = txt;
      } catch (e) {
        box.className = 'shipest-out bad';
        box.textContent = e.message || 'We couldn’t check that ZIP code just now.';
      }
    },
    color: function (id) {
      var p = current(); sel.colorId = id; sel.qty = 1;
      if (p && m.isCollection(p) && !m.resolveVariant(p, id, sel.sizeId).inStock) {
        var sizes = m.optSize(p).values;
        var s = sizes.find(function (x) { return m.resolveVariant(p, id, x.id).inStock; }) ||
          (m.isOffered(p, id, sel.sizeId) ? null : sizes.find(function (x) { return m.isOffered(p, id, x.id); }));
        if (s) sel.sizeId = s.id;
      }
      rerender(); writeVariant();
    },
    size: function (id) { sel.sizeId = id; sel.qty = 1; rerender(); writeVariant(); },
    qty: function (d) {
      var max = sel.max || 99;
      sel.qty = Math.max(1, Math.min(max, sel.qty + d));
      var el = document.getElementById('pdpQty'); if (el) el.textContent = sel.qty;
      var bs = u.qsa('#pdpInfo [data-act="qty"]'), lost = false;
      bs.forEach(function (b) {
        var off = b.dataset.d === '-1' ? sel.qty <= 1 : sel.qty >= max;
        if (off && b === document.activeElement) lost = true;
        b.disabled = off;
      });
      if (lost) { var other = bs.find(function (b) { return !b.disabled; }); if (other) other.focus(); }
      var b = document.getElementById('buyBtn'); if (b && b.classList.contains('snipcart-add-item')) b.setAttribute('data-item-quantity', sel.qty);
    },
    getQty: function () { return sel.qty; },
    tab: function (id, focus) {
      u.qsa('.pdt-btn').forEach(function (b) {
        var on = b.dataset.tab === id;
        b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
        if (on && focus) b.focus();
      });
      u.qsa('.pdt-panel').forEach(function (pn) { pn.classList.toggle('active', pn.id === 'pdt-' + id); });
    },
    tabKey: function (e) {
      var tabs = u.qsa('.pdt-btn'); var i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      var n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
      if (n == null) return;
      e.preventDefault();
      HW.pdp.tab(tabs[(n + tabs.length) % tabs.length].dataset.tab, true);
    },
    moreDesc: function () {
      HW.pdp.tab('description', true);
      var t = document.getElementById('pdpTabs');
      if (t) t.scrollIntoView({ behavior: u.reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    },
    notify: async function (form) {
      var input = form.querySelector('input[type=email]');
      var msg = form.querySelector('.form-msg');
      var btn = form.querySelector('button');
      var p = current();
      if (!u.isEmail(input.value)) {
        input.setAttribute('aria-invalid', 'true'); msg.hidden = false; msg.className = 'form-msg err';
        msg.textContent = 'Please enter a valid email address.'; input.focus(); return;
      }
      input.removeAttribute('aria-invalid'); btn.disabled = true;
      try {
        await HW.api.server('/public/stock-alert', { email: input.value.trim(), product_id: form.dataset.pid, sku: form.dataset.sku || '', product_name: p ? p.name : '' });
        msg.hidden = false; msg.className = 'form-msg ok';
        msg.textContent = 'Thanks — we’ll email you when it’s back in stock.';
        input.value = '';
      } catch (e) {
        msg.hidden = false; msg.className = 'form-msg err'; msg.textContent = e.message;
      } finally { btn.disabled = false; }
    }
  };

  /* The store carries a light copy of each product (one photo per colour). On the product page,
     fetch the full product once and redraw in place. */
  var full = {};
  function useFull(p, r) {
    var i = HW.DB.products.findIndex(function (x) { return x.id === p.id; });
    if (i < 0) return false;
    HW.DB.products[i] = r.product;
    HW.DB.thumbs = Object.assign({}, HW.DB.thumbs || {}, r.thumbs || {});
    return true;
  }
  async function loadFull(p) {
    // Kept per loaded store: new store data (after a change in the admin) fetches again.
    var hit = full[p.id], r = hit && hit.db === HW.DB ? hit.r : null;
    if (!r) {
      try { r = await HW.api.product(p.slug); } catch (e) { r = null; }
      if (!r || !r.product || r.product.id !== p.id) return;
      full[p.id] = { r: r, db: HW.DB };
    }
    var now = current();
    if (!useFull(p, r) || !now || now.id !== p.id) return;
    rerender();
  }

  HW.views = HW.views || {};
  /* What other people actually did with this product, with nobody named.
     The database decides what may be said — it withholds the recent line when the group is
     small enough that a person could be recognised, and withholds the count when it is too
     small to mean anything. A null here means "say nothing", never "say zero". */
  var spCache = { id: null, lines: null };
  var spTimer = null;

  /* The database stores a two-letter code, which is what a form needs and not what a
     sentence wants: "Someone in NJ" reads like a database row. The checkout already keeps
     the full list, so borrow it; an unknown code is printed as it came. */
  function stateName(code) {
    var list = (HW.checkout && HW.checkout.states && HW.checkout.states()) || [];
    var up = String(code || '').toUpperCase();
    for (var i = 0; i < list.length; i++) if (list[i][0] === up) return list[i][1];
    return code;
  }

  /* Inline SVG rather than an emoji: an emoji renders as a different picture on every
     platform and sits on the text baseline wherever it likes. */
  var FLAME = '<svg class="sp-ico" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="currentColor">' +
    '<path d="M12 2s1.2 3-1.4 5.6C8 10.2 6 12 6 14.8A6 6 0 0 0 18 15c0-2-.8-3.4-1.8-4.6-.5 1-1.2 1.6-2 1.9.7-2.3.3-5.2-2.2-7.1C12.6 4.3 12.4 3 12 2Z"/></svg>';
  var EYE = '<svg class="lv-ico" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7">' +
    '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.6"/></svg>';

  /* ---------------------------------------------------------------- *
   * who else is on this page
   * ---------------------------------------------------------------- */
  /* Counts visits, not people — a visit is all the site knows, and two tabs are two
     visits. It only speaks at two or more: at one the only visit on the page is the
     person reading it, and telling someone they are here is not social proof. */
  var lvTimer = null;

  function liveViewers(productId) {
    if (lvTimer) { clearInterval(lvTimer); lvTimer = null; }
    var paint = function () {
      var mount = document.getElementById('liveView');
      if (!mount) { if (lvTimer) { clearInterval(lvTimer); lvTimer = null; } return; }
      if (!HW.api || !HW.api.rpc) return;
      HW.api.rpc('product_live_viewers', { p_product_id: productId }).then(function (n) {
        var box = document.getElementById('liveView');
        if (!box) return;
        var c = Number(n) || 0;
        if (c < 2) { box.hidden = true; box.innerHTML = ''; return; }
        box.innerHTML = EYE + '<span>' + u.plural(c, 'person is', 'people are') + ' viewing this right now</span>';
        box.hidden = false;
      }).catch(function () { /* a failed count says nothing at all */ });
    };
    // Three counts, not one. The page sends its own view event about a second after load,
    // so a count taken immediately misses this very visit and often reads 1 when it is
    // really 2 — and then says nothing for the next forty-five seconds.
    paint();
    setTimeout(paint, 4000);
    // Slow after that. This is a mood, not a dashboard, and every tick is a round trip.
    lvTimer = setInterval(paint, 45000);
  }

  function socialProof(productId, cachedOnly) {
    var mount = document.getElementById('socialProof');
    if (!mount) return;
    if (spCache.id === productId) { paintSocialProof(mount, spCache.lines); return; }
    if (cachedOnly || !HW.api || !HW.api.rpc) return;
    HW.api.rpc('product_social_proof', { p_product_id: productId }).then(function (d) {
      var lines = [];
      if (d) {
        var named = !!(d.recent_state && d.recent_when);
        // One sale and a state line are the same sale. Alternating '1 person bought this'
        // with 'someone in New Jersey bought this' reads as two people, so the weaker of
        // the two true lines steps aside.
        if (d.bought_week && !(named && d.bought_week === 1)) {
          lines.push(u.plural(d.bought_week, 'person', 'people') + ' bought this in the last week');
        }
        if (named) lines.push('Someone in ' + esc(stateName(d.recent_state)) + ' bought this ' + esc(d.recent_when));
      }
      spCache = { id: productId, lines: lines };
      paintSocialProof(document.getElementById('socialProof'), lines);
    }).catch(function () { /* a quiet product says nothing, and so does a failed call */ });
  }

  function paintSocialProof(mount, lines) {
    if (spTimer) { clearInterval(spTimer); spTimer = null; }
    if (!mount || !lines || !lines.length) return;
    mount.innerHTML = FLAME + '<span class="sp-line"></span>';
    var slot = mount.querySelector('.sp-line');
    var i = 0;
    var show = function () { slot.innerHTML = lines[i % lines.length]; i++; };
    show();
    mount.hidden = false;
    // Two true things, shown in turn rather than stacked, so the page stays calm.
    if (lines.length > 1) {
      spTimer = setInterval(function () {
        if (!document.body.contains(slot)) { clearInterval(spTimer); spTimer = null; return; }
        slot.style.opacity = '0';
        setTimeout(function () { show(); slot.style.opacity = '1'; }, 260);
      }, 5000);
    }
  }

  HW.views.product = function (params) {
    var p = m.productBySlug(params.slug);
    if (!p || p.hidden) return HW.views.notfound();
    if (p.slug !== params.slug) history.replaceState({}, '', HW.link('/product/' + p.slug));

    if (sel.pid !== p.id) {
      sel = { pid: p.id, colorId: null, sizeId: null, qty: 1 };
      if (m.isCollection(p)) {
        var cOpt = m.optColor(p), sOpt = m.optSize(p);
        // First color with stock, then its first size with stock.
        var color = cOpt.values.find(function (c) { return sOpt.values.some(function (s) { return m.resolveVariant(p, c.id, s.id).inStock; }); }) || m.offeredColors(p)[0] || cOpt.values[0];
        var size = sOpt.values.find(function (s) { return m.resolveVariant(p, color.id, s.id).inStock; }) || sOpt.values.find(function (s) { return m.isOffered(p, color.id, s.id); }) || sOpt.values[0];
        // A shared link can ask for a colour and size (?color=coral&size=21-x-54).
        var pick = function (vals, want) { want = String(want || '').toLowerCase(); return want ? vals.find(function (x) { return u.slugify(x.label) === want || String(x.id) === want; }) : null; };
        var wc = pick(cOpt.values, params.color), ws = pick(sOpt.values, params.size);
        if (wc) { color = wc; size = sOpt.values.find(function (s) { return m.resolveVariant(p, color.id, s.id).inStock; }) || sOpt.values.find(function (s) { return m.isOffered(p, color.id, s.id); }) || sOpt.values[0]; }
        if (ws && m.isOffered(p, color.id, ws.id)) size = ws;
        sel.colorId = color.id; sel.sizeId = size.id;
      }
    }
    var r = render(p);
    var cat = r.cat;
    var plain = HW.htmlToText(p.description).replace(/\s*[•▪●◦]\s*/g, ' ').replace(/\s+/g, ' ').trim();
    return {
      html: '<div class="wrap">' +
        '<nav class="crumb" aria-label="Breadcrumb"><a href="' + HW.link('/') + '">Home</a> &nbsp;/&nbsp; ' +
        (cat ? '<a href="' + HW.link('/category/' + cat.slug) + '">' + esc(cat.name) + '</a> &nbsp;/&nbsp; ' : '') +
        '<span aria-current="page">' + esc(HW.seo.clip(p.name, 70)) + '</span></nav>' +
        '<div id="pdpTop">' + r.pdp + '</div>' +
        '<div id="pdpTabs">' + r.tabs + '</div>' +
        '<section class="section tight" id="rvMount"></section>' +
        related(p, cat) + HW.recent.section(p.id) + '<div style="height:40px"></div></div>',
      seo: {
        title: p.seoTitle || p.name,
        description: p.seoDescription || plain || (p.name + ' from ' + HW.DB.brand.name + '.'),
        path: '/product/' + p.slug,
        type: 'product',
        jsonld: [HW.ld.product(p), HW.ld.breadcrumb([['Home', '/']].concat(cat ? [[cat.name, '/category/' + cat.slug]] : []).concat([[p.name, '/product/' + p.slug]]))],
        image: m.primaryImage(p)
      },
      after: function () { HW.gallery.fit(); HW.shapeGallery(); fitSwatches(); HW.recent.add(p.id); if (p.summary) loadFull(p);
        if (HW.reviews) HW.reviews.section(p.id, 'rvMount');
        socialProof(p.id); liveViewers(p.id); HW.buzz.start(); }
    };
  };
})(window.HW = window.HW || {});
