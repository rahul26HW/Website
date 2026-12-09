/* Home Weavers — per-page title, description, canonical and social tags. */
(function (HW) {
  'use strict';

  function meta(attr, key, value) {
    var el = document.head.querySelector('meta[' + attr + '="' + key + '"]');
    if (!value) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el); }
    el.setAttribute('content', value);
  }
  function linkRel(rel, href) {
    var el = document.head.querySelector('link[rel="' + rel + '"]');
    if (!href) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('link'); el.rel = rel; document.head.appendChild(el); }
    el.href = href;
  }
  function clip(s, n) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s;
  }

  HW.seo = {
    clip: clip,
    set: function (o) {
      o = o || {};
      var brand = (HW.DB && HW.DB.brand && HW.DB.brand.name) || 'Home Weavers';
      var tagline = (HW.DB && HW.DB.brand && HW.DB.brand.tagline) || 'Woven for the way you live';
      var title = o.title ? clip(o.title, 60) + ' | ' + brand : brand + ' — ' + tagline;
      var desc = clip(o.description || (brand + ' — bath rugs, towels and home textiles. ' + tagline + '.'), 160);
      document.title = title;
      meta('name', 'description', desc);
      // A staging copy must never be indexed, whatever the page itself asks for.
      var stage = !!(window.HW_CONFIG || {}).staging;
      meta('name', 'robots', stage || o.noindex ? (stage ? 'noindex, nofollow' : 'noindex, follow') : 'index, follow');
      var canonical = o.noindex ? '' : HW.absUrl(o.path != null ? o.path : location.pathname.slice(HW.router.base.length - 1));
      linkRel('canonical', canonical);
      meta('property', 'og:site_name', brand);
      meta('property', 'og:type', o.type || 'website');
      meta('property', 'og:title', title);
      meta('property', 'og:description', desc);
      meta('property', 'og:url', canonical || location.href);
      var img = o.image && !/^data:/.test(o.image) ? HW.asset(o.image) : '';
      meta('property', 'og:image', img);
      meta('name', 'twitter:card', img ? 'summary_large_image' : 'summary');
      meta('name', 'twitter:title', title);
      meta('name', 'twitter:description', desc);
      meta('name', 'twitter:image', img);

      // Structured data for search engines (Product, BreadcrumbList, WebSite, Organization).
      var old = document.getElementById('hwJsonLd');
      if (old) old.remove();
      if (o.jsonld && !o.noindex) {
        var s = document.createElement('script');
        s.type = 'application/ld+json';
        s.id = 'hwJsonLd';
        s.textContent = JSON.stringify(Array.isArray(o.jsonld) ? o.jsonld : [o.jsonld]).replace(/</g, '\\u003c');
        document.head.appendChild(s);
      }
    },

    /* Adds the rating fields to the Product node already on the page.

       The page is drawn before the reviews have been asked for — they are one more round
       trip, and nothing should wait on them — so the tag goes out without a rating and is
       topped up when they land. A crawler that runs the page's scripts reads the tag as it
       finally stands, which is this version.

       Called with null when there is nothing of our own to show, and then it leaves the
       tag exactly as it was. */
    addProductRating: function (bits) {
      if (!bits) return false;
      var el = document.getElementById('hwJsonLd');
      if (!el) return false;
      var nodes;
      try { nodes = JSON.parse(el.textContent); } catch (e) { return false; }
      if (!Array.isArray(nodes)) nodes = [nodes];
      var hit = false;
      nodes.forEach(function (n) {
        if (!n || n['@type'] !== 'Product') return;
        if (bits.aggregateRating) n.aggregateRating = bits.aggregateRating;
        if (bits.review && bits.review.length) n.review = bits.review;
        hit = true;
      });
      if (hit) el.textContent = JSON.stringify(nodes).replace(/</g, '\\u003c');
      return hit;
    }
  };
})(window.HW = window.HW || {});
