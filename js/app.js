(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

  var STANCE_LABELS = {
    monarch: '君主',
    ally: '盟友',
    protege: '桃李',
    rival: '政敌'
  };

  var STANCE_FILTERS = [
    { key: 'all', label: '全部' },
    { key: 'monarch', label: '君主' },
    { key: 'ally', label: '盟友' },
    { key: 'protege', label: '桃李' },
    { key: 'rival', label: '政敌' }
  ];

  var prefersReducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  var state = {
    data: null,
    eras: [],
    routeStops: [],
    cases: [],
    figures: [],
    artifacts: [],
    appraisals: [],

    activeEraIndex: 0,
    activeStopIndex: 0,
    mapPlaying: false,
    mapPlayTimer: null,
    mapSegmentEls: [],
    mapNodeEls: [],

    activeCaseCategory: 'all',
    activeCaseId: null,

    activeArtifactIndex: 0,
    autoRotate: !prefersReducedMotion,

    activeFigureStance: 'all',
    activeFigureId: null,

    motionEnabled: !prefersReducedMotion,
    scrollProgress: 0,
    scenesInitialized: false,
    sceneMode: 'canvas2d'
  };

  /* ------------------------------------------------------------------------
     Utility Helpers
     ------------------------------------------------------------------------ */

  function byId(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toChineseNumeral(num) {
    var n = Number(num);
    if (!isFinite(n) || n < 0) return String(num);
    if (n <= 10) return CN_DIGITS[n];
    if (n < 20) return '十' + CN_DIGITS[n - 10];
    var tens = Math.floor(n / 10);
    var ones = n % 10;
    return (CN_DIGITS[tens] || String(tens)) + '十' + (ones ? CN_DIGITS[ones] : '');
  }

  function formatQuote(quote) {
    if (!quote) return { text: '', source: '' };
    if (typeof quote === 'string') {
      var trimmed = quote.trim();
      var match = trimmed.match(/^(.*?)\s*——\s*(《.+)$/);
      if (match) {
        return {
          text: match[1].trim(),
          source: match[2].trim()
        };
      }
      return { text: trimmed, source: '' };
    }
    return {
      text: quote.text || '',
      source: quote.source || ''
    };
  }

  function getEraDomId(era, idx) {
    var raw = (era && era.id) ? String(era.id) : ('era-' + (idx + 1));
    return raw.indexOf('era-') === 0 ? raw : ('era-' + raw);
  }

  function createSvgEl(tag, attrs) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        el.setAttribute(keys[i], String(attrs[keys[i]]));
      }
    }
    return el;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function safeArray(arr) {
    return Array.isArray(arr) ? arr : [];
  }

  /* ------------------------------------------------------------------------
     Hero & Colophon Population
     ------------------------------------------------------------------------ */

  function renderMeta() {
    var meta = (state.data && state.data.meta) || {};
    var metaParts = [];
    if (meta.lifespan) metaParts.push(meta.lifespan);
    if (meta.dynasty) metaParts.push(meta.dynasty);
    if (meta.birthplace) metaParts.push(meta.birthplace);
    if (meta.courtesyName) metaParts.push(meta.courtesyName);

    var metaLineEl = byId('hero-meta-line');
    if (metaLineEl && metaParts.length) {
      metaLineEl.textContent = metaParts.join(' · ');
    }

    var titleEl = byId('hero-title');
    if (titleEl && meta.title) {
      titleEl.textContent = meta.title;
    }

    var subEl = byId('hero-subtitle');
    if (subEl && meta.subtitle) {
      subEl.textContent = meta.subtitle;
    }

    var hq = formatQuote(meta.heroQuote);
    var hqTextEl = byId('hero-quote-text');
    var hqSourceEl = byId('hero-quote-source');
    if (hqTextEl && hq.text) {
      hqTextEl.textContent = hq.text;
    }
    if (hqSourceEl && hq.source) {
      hqSourceEl.textContent = hq.source.indexOf('——') === 0 ? hq.source : '—— ' + hq.source;
    }

    var verticalEl = byId('hero-vertical-colophon');
    if (verticalEl) {
      var colophonParts = [];
      if (meta.birthplace) colophonParts.push(meta.birthplace);
      if (meta.courtesyName) colophonParts.push(meta.courtesyName);
      if (meta.posthumousTitle) colophonParts.push(meta.posthumousTitle);
      if (colophonParts.length) {
        verticalEl.textContent = colophonParts.join(' · ');
      }
    }

    var footerTitle = byId('footer-title');
    if (footerTitle && meta.posthumousTitle) {
      footerTitle.textContent = meta.posthumousTitle;
    }

    var footerEpitaph = byId('footer-epitaph');
    if (footerEpitaph && meta.epitaph) {
      footerEpitaph.textContent = meta.epitaph;
    }

    var footerMeta = byId('footer-meta');
    if (footerMeta && meta.lifespan) {
      footerMeta.textContent =
        (meta.dynasty ? meta.dynasty + ' · ' : '') +
        meta.lifespan +
        ' · 史料参据《旧唐书》《新唐书》《资治通鉴》';
    }
  }

  function bindHeroInteractions() {
    var hero = byId('hero');
    var rippleLayer = byId('hero-ripple-layer');
    if (!hero) return;

    hero.addEventListener('click', function (event) {
      if (event.target && event.target.closest('a, button, input, .hero-actions')) {
        return;
      }

      var nx = (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      var ny = -((event.clientY / Math.max(window.innerHeight, 1)) * 2 - 1);

      if (window.DiRenjieScene && typeof window.DiRenjieScene.triggerRipple === 'function') {
        try {
          window.DiRenjieScene.triggerRipple(clamp(nx, -1, 1), clamp(ny, -1, 1));
        } catch (err) {
          if (window.console && console.warn) console.warn(err);
        }
      }

      if (rippleLayer && state.motionEnabled) {
        var rect = hero.getBoundingClientRect();
        var ring = document.createElement('span');
        ring.className = 'hero-ink-ripple';
        ring.style.left = (event.clientX - rect.left) + 'px';
        ring.style.top = (event.clientY - rect.top) + 'px';
        rippleLayer.appendChild(ring);
        setTimeout(function () {
          if (ring.parentNode) ring.parentNode.removeChild(ring);
        }, 1250);
      }
    });
  }

  /* ------------------------------------------------------------------------
     Section 1: 生平六幕 (Scroll-Synced Biography Timeline + Side Rail)
     ------------------------------------------------------------------------ */

  function renderTimeline() {
    var tabsEl = byId('era-tabs');
    var listEl = byId('era-list');
    var railEl = byId('chapter-rail-list');
    if (!tabsEl || !listEl) return;

    var tabsHtml = [];
    var listHtml = [];
    var railHtml = [];

    for (var i = 0; i < state.eras.length; i++) {
      var era = state.eras[i] || {};
      var eraId = era.id || ('era-' + (i + 1));
      var eraDomId = getEraDomId(era, i);
      var indexLabel = era.indexLabel || ('第' + toChineseNumeral(i + 1) + '幕');
      var title = era.title || '';
      var isFirst = i === 0;

      tabsHtml.push(
        '<button type="button" class="era-tab' + (isFirst ? ' is-active' : '') + '"' +
          ' role="tab" aria-selected="' + (isFirst ? 'true' : 'false') + '"' +
          ' data-era-index="' + i + '" data-era-id="' + escapeHtml(eraId) + '">' +
          '<span class="era-tab-index">' + escapeHtml(indexLabel) + '</span>' +
          '<span class="era-tab-title">' + escapeHtml(title) + '</span>' +
        '</button>'
      );

      railHtml.push(
        '<li class="chapter-rail-item">' +
          '<button type="button" class="chapter-rail-btn' + (isFirst ? ' is-active' : '') + '"' +
            ' data-era-index="' + i + '" aria-label="跳转至' + escapeHtml(indexLabel + ' ' + title) + '">' +
            '<span class="chapter-rail-label">' + escapeHtml(indexLabel + ' · ' + title) + '</span>' +
            '<span class="chapter-rail-mark" aria-hidden="true"></span>' +
          '</button>' +
        '</li>'
      );

      var paragraphs = safeArray(era.paragraphs);
      var paraHtml = paragraphs.map(function (p) {
        return '<p>' + escapeHtml(p) + '</p>';
      }).join('');

      var quote = formatQuote(era.quote);
      var quoteHtml = '';
      if (quote.text) {
        quoteHtml =
          '<blockquote class="era-quote">' +
            '<p class="era-quote-text">「' + escapeHtml(quote.text.replace(/^「|」$/g, '')) + '」</p>' +
            (quote.source
              ? '<footer class="era-quote-source">—— ' + escapeHtml(quote.source.replace(/^——\s*/, '')) + '</footer>'
              : '') +
          '</blockquote>';
      }

      var highlightHtml = '';
      if (era.keyHighlight) {
        highlightHtml =
          '<div class="era-highlight">' +
            '<span class="era-highlight-label">史迹提要</span>' +
            '<p class="era-highlight-text">' + escapeHtml(era.keyHighlight) + '</p>' +
          '</div>';
      }

      var watermark = (era.sceneTheme && era.sceneTheme.symbolChar) ? era.sceneTheme.symbolChar : '';

      listHtml.push(
        '<article class="era-chapter tang-frame reveal-item' + (isFirst ? ' is-active' : '') + '"' +
          ' id="' + escapeHtml(eraDomId) + '" data-era-index="' + i + '" data-era-id="' + escapeHtml(eraId) + '">' +
          (watermark ? '<span class="era-watermark" aria-hidden="true">' + escapeHtml(watermark) + '</span>' : '') +
          '<div class="era-spine">' +
            '<p class="era-period">' + escapeHtml(era.period || '') + '</p>' +
            (era.ageRange ? '<p class="era-age">' + escapeHtml(era.ageRange) + '</p>' : '') +
            '<dl class="era-meta-row">' +
              (era.location ? '<dt>行迹所涉</dt><dd>' + escapeHtml(era.location) + '</dd>' : '') +
              (era.officialTitle ? '<dt>历任官职</dt><dd>' + escapeHtml(era.officialTitle) + '</dd>' : '') +
            '</dl>' +
          '</div>' +
          '<div class="era-body">' +
            '<div class="era-kicker-row">' +
              '<span class="era-index">' + escapeHtml(indexLabel) + '</span>' +
              (era.subtitle ? '<span class="era-subtitle">' + escapeHtml(era.subtitle) + '</span>' : '') +
            '</div>' +
            '<h3 class="era-title">' + escapeHtml(title) + '</h3>' +
            (era.summary ? '<p class="era-summary">' + escapeHtml(era.summary) + '</p>' : '') +
            (paraHtml ? '<div class="era-paragraphs">' + paraHtml + '</div>' : '') +
            highlightHtml +
            quoteHtml +
          '</div>' +
        '</article>'
      );
    }

    tabsEl.innerHTML = tabsHtml.join('');
    listEl.innerHTML = listHtml.join('');
    if (railEl) {
      railEl.innerHTML = railHtml.join('');
    }

    tabsEl.addEventListener('click', function (event) {
      var btn = event.target.closest('.era-tab');
      if (!btn) return;
      var idx = Number(btn.getAttribute('data-era-index'));
      if (!isNaN(idx)) {
        scrollToEraIndex(idx);
      }
    });

    if (railEl) {
      railEl.addEventListener('click', function (event) {
        var btn = event.target.closest('.chapter-rail-btn');
        if (!btn) return;
        var idx = Number(btn.getAttribute('data-era-index'));
        if (!isNaN(idx)) {
          scrollToEraIndex(idx);
        }
      });
    }

    if (state.eras.length) {
      activateEra(0, true);
    }
  }

  function scrollToEraIndex(idx) {
    if (idx < 0 || idx >= state.eras.length) return;
    activateEra(idx, true);
    var era = state.eras[idx];
    var target = byId(getEraDomId(era, idx));
    if (target) {
      target.scrollIntoView({
        behavior: state.motionEnabled ? 'smooth' : 'auto',
        block: 'start'
      });
    }
  }

  function scrollToEraById(eraId) {
    if (!eraId) return;
    for (var i = 0; i < state.eras.length; i++) {
      if (state.eras[i] && state.eras[i].id === eraId) {
        scrollToEraIndex(i);
        return;
      }
    }
  }

  function activateEra(idx, force) {
    if (idx < 0 || idx >= state.eras.length) return;
    if (!force && idx === state.activeEraIndex) return;

    state.activeEraIndex = idx;
    var era = state.eras[idx];

    var tabs = document.querySelectorAll('#era-tabs .era-tab');
    for (var i = 0; i < tabs.length; i++) {
      var active = i === idx;
      tabs[i].classList.toggle('is-active', active);
      tabs[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }

    var railBtns = document.querySelectorAll('#chapter-rail-list .chapter-rail-btn');
    for (var j = 0; j < railBtns.length; j++) {
      railBtns[j].classList.toggle('is-active', j === idx);
    }

    var cards = document.querySelectorAll('#era-list .era-chapter');
    for (var k = 0; k < cards.length; k++) {
      cards[k].classList.toggle('is-active', k === idx);
    }

    var moodEl = byId('era-mood-label');
    if (moodEl && era) {
      var moodText = (era.sceneTheme && era.sceneTheme.mood) ? era.sceneTheme.mood : era.title;
      moodEl.textContent = moodText || '';
    }

    if (era && era.sceneTheme) {
      if (era.sceneTheme.accentHex) {
        document.documentElement.style.setProperty('--era-accent', era.sceneTheme.accentHex);
      }
      if (state.scenesInitialized && window.DiRenjieScene && typeof window.DiRenjieScene.setEraTheme === 'function') {
        try {
          window.DiRenjieScene.setEraTheme(era.sceneTheme);
        } catch (err) {
          if (window.console && console.warn) console.warn(err);
        }
      }
    }
  }

  function setupTimelineObserver() {
    if (!('IntersectionObserver' in window)) return;
    var cards = document.querySelectorAll('#era-list .era-chapter');
    if (!cards.length) return;

    var observer = new IntersectionObserver(
      function (entries) {
        var bestIdx = -1;
        var bestRatio = 0;
        for (var i = 0; i < entries.length; i++) {
          var entry = entries[i];
          if (entry.isIntersecting && entry.intersectionRatio >= bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestIdx = Number(entry.target.getAttribute('data-era-index'));
          }
        }
        if (bestIdx >= 0) {
          activateEra(bestIdx, false);
        }
      },
      {
        rootMargin: '-28% 0px -44% 0px',
        threshold: [0.05, 0.2, 0.45]
      }
    );

    for (var i = 0; i < cards.length; i++) {
      observer.observe(cards[i]);
    }
  }

  /* ------------------------------------------------------------------------
     Section 2: 仕途舆图 (Interactive Tang Career Journey SVG Map)
     ------------------------------------------------------------------------ */

  function computeQuadraticPath(a, b) {
    var mx = (a.x + b.x) * 0.5;
    var my = (a.y + b.y) * 0.5;
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var dist = Math.sqrt(dx * dx + dy * dy) || 1;
    var offset = Math.min(28, dist * 0.16);
    var nx = -dy / dist;
    var ny = dx / dist;
    var cx = mx + nx * offset;
    var cy = my + ny * offset;
    return 'M ' + a.x + ' ' + a.y + ' Q ' + cx.toFixed(1) + ' ' + cy.toFixed(1) + ' ' + b.x + ' ' + b.y;
  }

  function computeLabelOffset(stop, stops, index) {
    var bestDx = 0;
    var bestDy = -17;
    var nearestDist = Infinity;
    var nearX = 0;
    var nearY = 0;

    for (var i = 0; i < stops.length; i++) {
      if (i === index) continue;
      var other = stops[i];
      var dx = other.x - stop.x;
      var dy = other.y - stop.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < nearestDist) {
        nearestDist = d;
        nearX = dx;
        nearY = dy;
      }
    }

    if (nearestDist < 95 && nearestDist > 0.1) {
      if (Math.abs(nearY) < 35) {
        bestDy = nearY >= 0 ? -18 : 24;
      } else {
        bestDy = nearY > 0 ? -18 : 25;
      }
      if (Math.abs(nearX) < 55) {
        bestDx = nearX >= 0 ? -14 : 14;
      }
    }

    if (stop.y < 168) bestDy = 24;
    if (stop.y > 495) bestDy = -18;
    if (stop.x > 815) bestDx = Math.min(bestDx, -12);
    if (stop.x < 190) bestDx = Math.max(bestDx, 12);

    return { dx: bestDx, dy: bestDy };
  }

  function renderMap() {
    var routeLayer = byId('map-route-layer');
    var nodesLayer = byId('map-nodes-layer');
    if (!routeLayer || !nodesLayer || !state.routeStops.length) return;

    routeLayer.innerHTML = '';
    nodesLayer.innerHTML = '';
    state.mapSegmentEls = [];
    state.mapNodeEls = [];

    var stops = state.routeStops;

    // Full trajectory ghost path + per-segment animatable gold path
    for (var i = 1; i < stops.length; i++) {
      var segD = computeQuadraticPath(stops[i - 1], stops[i]);
      var ghostPath = createSvgEl('path', {
        d: segD,
        class: 'map-route-ghost'
      });
      routeLayer.appendChild(ghostPath);

      var activePath = createSvgEl('path', {
        d: segD,
        class: 'map-route-active',
        'data-seg-index': i
      });
      routeLayer.appendChild(activePath);

      var segLen = 240;
      if (typeof activePath.getTotalLength === 'function') {
        try {
          segLen = Math.ceil(activePath.getTotalLength()) || 240;
        } catch (e) {
          segLen = 240;
        }
      }
      activePath.style.strokeDasharray = String(segLen);
      activePath.style.strokeDashoffset = String(segLen);
      activePath.setAttribute('data-seg-len', String(segLen));
      state.mapSegmentEls.push(activePath);
    }

    // Interactive city stop nodes
    for (var j = 0; j < stops.length; j++) {
      var stop = stops[j];
      var g = createSvgEl('g', {
        class: 'map-node',
        transform: 'translate(' + stop.x + ', ' + stop.y + ')',
        tabindex: '0',
        role: 'button',
        'aria-label': '第' + toChineseNumeral(j + 1) + '站 ' + (stop.name || '') + ' ' + (stop.year || ''),
        'data-stop-index': j
      });

      var ring = createSvgEl('circle', {
        cx: 0,
        cy: 0,
        r: 11,
        class: 'map-node-ring'
      });
      var core = createSvgEl('circle', {
        cx: 0,
        cy: 0,
        r: 6.5,
        class: 'map-node-core'
      });
      var orderText = createSvgEl('text', {
        x: 0,
        y: 3.2,
        class: 'map-node-order'
      });
      orderText.textContent = String(stop.order || (j + 1));

      var offset = computeLabelOffset(stop, stops, j);
      var label = createSvgEl('text', {
        x: offset.dx,
        y: offset.dy,
        'text-anchor': 'middle',
        class: 'map-node-label'
      });
      label.textContent = stop.name || '';

      g.appendChild(ring);
      g.appendChild(core);
      g.appendChild(orderText);
      g.appendChild(label);
      nodesLayer.appendChild(g);
      state.mapNodeEls.push(g);
    }

    nodesLayer.addEventListener('click', function (event) {
      var node = event.target.closest('.map-node');
      if (!node) return;
      stopMapPlayback();
      selectRouteStop(Number(node.getAttribute('data-stop-index')));
    });

    nodesLayer.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      var node = event.target.closest('.map-node');
      if (!node) return;
      event.preventDefault();
      stopMapPlayback();
      selectRouteStop(Number(node.getAttribute('data-stop-index')));
    });

    var prevBtn = byId('map-prev-btn');
    var nextBtn = byId('map-next-btn');
    var playBtn = byId('map-play-btn');

    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        stopMapPlayback();
        selectRouteStop(Math.max(0, state.activeStopIndex - 1));
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        stopMapPlayback();
        selectRouteStop(Math.min(state.routeStops.length - 1, state.activeStopIndex + 1));
      });
    }

    if (playBtn) {
      playBtn.addEventListener('click', function () {
        if (state.mapPlaying) {
          stopMapPlayback();
        } else {
          startMapPlayback();
        }
      });
    }

    selectRouteStop(0);
  }

  function selectRouteStop(idx) {
    var total = state.routeStops.length;
    if (!total) return;
    idx = clamp(idx, 0, total - 1);
    state.activeStopIndex = idx;

    // Highlight traversed route segments up to idx
    for (var i = 0; i < state.mapSegmentEls.length; i++) {
      var seg = state.mapSegmentEls[i];
      var segLen = seg.getAttribute('data-seg-len') || '240';
      var isReached = (i + 1) <= idx;
      seg.style.strokeDashoffset = isReached ? '0' : segLen;
    }

    // Highlight visited & active map nodes
    for (var j = 0; j < state.mapNodeEls.length; j++) {
      var nodeEl = state.mapNodeEls[j];
      nodeEl.classList.toggle('is-visited', j <= idx);
      nodeEl.classList.toggle('is-active', j === idx);
    }

    var prevBtn = byId('map-prev-btn');
    var nextBtn = byId('map-next-btn');
    if (prevBtn) prevBtn.disabled = idx === 0;
    if (nextBtn) nextBtn.disabled = idx === total - 1;

    var progressEl = byId('map-progress-text');
    if (progressEl) {
      progressEl.textContent = '第' + toChineseNumeral(idx + 1) + '站 / 共' + toChineseNumeral(total) + '站';
    }

    renderMapDossier(state.routeStops[idx], idx);
  }

  function renderMapDossier(stop, idx) {
    var dossier = byId('map-dossier');
    if (!dossier || !stop) return;

    var orderNum = stop.order || (idx + 1);
    var eraTitle = '';
    for (var i = 0; i < state.eras.length; i++) {
      if (state.eras[i] && state.eras[i].id === stop.eraId) {
        eraTitle = (state.eras[i].indexLabel ? state.eras[i].indexLabel + ' · ' : '') + (state.eras[i].title || '');
        break;
      }
    }

    dossier.innerHTML =
      '<div>' +
        '<div class="dossier-head">' +
          '<span class="dossier-order">行迹第' + escapeHtml(toChineseNumeral(orderNum)) + '站</span>' +
          '<h3 class="dossier-title">' + escapeHtml(stop.name || '') + '</h3>' +
          (stop.modernName ? '<p class="dossier-modern">今地：' + escapeHtml(stop.modernName) + '</p>' : '') +
        '</div>' +
        '<dl class="dossier-meta-grid">' +
          '<div class="dossier-meta-item"><dt>年代</dt><dd>' + escapeHtml(stop.year || '待考') + '</dd></div>' +
          '<div class="dossier-meta-item"><dt>任官与事迹</dt><dd>' + escapeHtml(stop.role || '') + '</dd></div>' +
        '</dl>' +
      '</div>' +
      '<p class="dossier-desc">' + escapeHtml(stop.description || '') + '</p>' +
      (stop.eraId
        ? '<button type="button" class="ctrl-btn dossier-action" id="map-jump-era-btn" data-era-id="' + escapeHtml(stop.eraId) + '">' +
            '<span>读对应生平' + (eraTitle ? '：' + escapeHtml(eraTitle) : '') + '</span>' +
            '<svg class="icon-inline" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">' +
              '<path d="M3.5 8H12.5M12.5 8L8.5 4M12.5 8L8.5 12" fill="none" stroke="currentColor" stroke-width="1.35"/>' +
            '</svg>' +
          '</button>'
        : '');

    var jumpBtn = byId('map-jump-era-btn');
    if (jumpBtn) {
      jumpBtn.addEventListener('click', function () {
        stopMapPlayback();
        scrollToEraById(jumpBtn.getAttribute('data-era-id'));
      });
    }
  }

  function startMapPlayback() {
    if (!state.routeStops.length) return;
    stopMapPlayback();
    state.mapPlaying = true;
    updateMapPlayButton();

    if (state.activeStopIndex >= state.routeStops.length - 1) {
      selectRouteStop(0);
    }

    state.mapPlayTimer = setInterval(function () {
      if (state.activeStopIndex >= state.routeStops.length - 1) {
        stopMapPlayback();
        return;
      }
      selectRouteStop(state.activeStopIndex + 1);
    }, 1850);
  }

  function stopMapPlayback() {
    state.mapPlaying = false;
    if (state.mapPlayTimer) {
      clearInterval(state.mapPlayTimer);
      state.mapPlayTimer = null;
    }
    updateMapPlayButton();
  }

  function updateMapPlayButton() {
    var playBtn = byId('map-play-btn');
    var playLabel = byId('map-play-label');
    if (!playBtn) return;
    playBtn.classList.toggle('is-playing', state.mapPlaying);
    playBtn.setAttribute('aria-pressed', state.mapPlaying ? 'true' : 'false');
    if (playLabel) {
      playLabel.textContent = state.mapPlaying ? '暂停行迹' : '重走仕途';
    }
  }

  /* ------------------------------------------------------------------------
     Section 3: 断狱与风骨 (Famous Anecdotes & Judgments)
     ------------------------------------------------------------------------ */

  function renderCasesSection() {
    var filtersEl = byId('case-filters');
    if (!filtersEl || !state.cases.length) return;

    var categories = [];
    var seen = {};
    for (var i = 0; i < state.cases.length; i++) {
      var cat = state.cases[i] && state.cases[i].category;
      if (cat && !seen[cat]) {
        seen[cat] = true;
        categories.push(cat);
      }
    }

    var html = [
      '<button type="button" class="filter-btn is-active" role="tab" aria-selected="true" data-category="all">全部</button>'
    ];
    for (var j = 0; j < categories.length; j++) {
      html.push(
        '<button type="button" class="filter-btn" role="tab" aria-selected="false" data-category="' +
          escapeHtml(categories[j]) + '">' + escapeHtml(categories[j]) + '</button>'
      );
    }
    filtersEl.innerHTML = html.join('');

    filtersEl.addEventListener('click', function (event) {
      var btn = event.target.closest('.filter-btn');
      if (!btn) return;
      state.activeCaseCategory = btn.getAttribute('data-category') || 'all';
      var btns = filtersEl.querySelectorAll('.filter-btn');
      for (var k = 0; k < btns.length; k++) {
        var active = btns[k] === btn;
        btns[k].classList.toggle('is-active', active);
        btns[k].setAttribute('aria-selected', active ? 'true' : 'false');
      }
      renderCaseList();
    });

    state.activeCaseId = state.cases[0].id || null;
    renderCaseList();
  }

  function renderCaseList() {
    var listEl = byId('case-list');
    if (!listEl) return;

    var filtered = state.cases.filter(function (item) {
      if (state.activeCaseCategory === 'all') return true;
      return item && item.category === state.activeCaseCategory;
    });

    if (!filtered.length) {
      listEl.innerHTML = '';
      return;
    }

    var hasActive = filtered.some(function (c) {
      return c.id === state.activeCaseId;
    });
    if (!hasActive) {
      state.activeCaseId = filtered[0].id;
    }

    var html = filtered.map(function (item) {
      var active = item.id === state.activeCaseId;
      return (
        '<button type="button" class="case-item' + (active ? ' is-active' : '') + '"' +
          ' role="option" aria-selected="' + (active ? 'true' : 'false') + '"' +
          ' data-case-id="' + escapeHtml(item.id) + '">' +
          '<div class="case-item-top">' +
            '<span class="case-item-year">' + escapeHtml(item.year || '') + '</span>' +
            (item.tag ? '<span class="case-item-tag">' + escapeHtml(item.tag) + '</span>' : '') +
          '</div>' +
          '<h3 class="case-item-title">' + escapeHtml(item.title || '') + '</h3>' +
          '<p class="case-item-place">' + escapeHtml([item.place, item.category].filter(Boolean).join(' · ')) + '</p>' +
        '</button>'
      );
    }).join('');

    listEl.innerHTML = html;

    listEl.onclick = function (event) {
      var btn = event.target.closest('.case-item');
      if (!btn) return;
      selectCaseById(btn.getAttribute('data-case-id'));
    };

    renderCaseDossier(findCaseById(state.activeCaseId) || filtered[0]);
  }

  function findCaseById(caseId) {
    for (var i = 0; i < state.cases.length; i++) {
      if (state.cases[i] && state.cases[i].id === caseId) return state.cases[i];
    }
    return null;
  }

  function selectCaseById(caseId) {
    var found = findCaseById(caseId);
    if (!found) return;
    state.activeCaseId = found.id;

    var items = document.querySelectorAll('#case-list .case-item');
    for (var i = 0; i < items.length; i++) {
      var active = items[i].getAttribute('data-case-id') === found.id;
      items[i].classList.toggle('is-active', active);
      items[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }

    renderCaseDossier(found);
  }

  function renderCaseDossier(item) {
    var dossier = byId('case-dossier');
    if (!dossier || !item) return;

    var quote = formatQuote(item.quote);
    var metaLine = [item.year, item.place, item.category].filter(Boolean).join(' · ');

    dossier.innerHTML =
      '<div class="case-dossier-head">' +
        '<div>' +
          '<p class="case-dossier-meta">' + escapeHtml(metaLine) + '</p>' +
          '<h3 class="case-dossier-title">' + escapeHtml(item.title || '') + '</h3>' +
        '</div>' +
        '<span class="case-dossier-seal" aria-hidden="true">' + escapeHtml(item.tag || '明镜') + '</span>' +
      '</div>' +
      (item.summary ? '<p class="case-dossier-summary">' + escapeHtml(item.summary) + '</p>' : '') +
      '<div class="case-dossier-sections">' +
        (item.background
          ? '<div class="case-section-block"><h4 class="case-section-heading">案情缘起</h4><p class="case-section-body">' +
              escapeHtml(item.background) + '</p></div>'
          : '') +
        (item.turningPoint
          ? '<div class="case-section-block"><h4 class="case-section-heading">关键转折</h4><p class="case-section-body">' +
              escapeHtml(item.turningPoint) + '</p></div>'
          : '') +
        (item.outcome
          ? '<div class="case-section-block"><h4 class="case-section-heading">决断与结果</h4><p class="case-section-body">' +
              escapeHtml(item.outcome) + '</p></div>'
          : '') +
      '</div>' +
      (quote.text
        ? '<blockquote class="case-dossier-quote">' +
            '<p class="case-dossier-quote-text">' + escapeHtml(quote.text) + '</p>' +
            (quote.source ? '<footer class="era-quote-source">—— ' + escapeHtml(quote.source.replace(/^——\s*/, '')) + '</footer>' : '') +
          '</blockquote>'
        : '');
  }

  /* ------------------------------------------------------------------------
     Section 4: 大唐器物 · 三维赏鉴 (Interactive 3D Relic Showcase)
     ------------------------------------------------------------------------ */

  function renderArtifactsSection() {
    var tabsEl = byId('artifact-tabs');
    if (!tabsEl || !state.artifacts.length) return;

    var html = state.artifacts.map(function (art, idx) {
      var active = idx === state.activeArtifactIndex;
      return (
        '<button type="button" class="artifact-tab' + (active ? ' is-active' : '') + '"' +
          ' role="tab" aria-selected="' + (active ? 'true' : 'false') + '"' +
          ' data-artifact-index="' + idx + '">' +
          '<span class="artifact-tab-name">' + escapeHtml(art.name || '') + '</span>' +
          '<span class="artifact-tab-sub">' + escapeHtml(art.subtitle || '') + '</span>' +
        '</button>'
      );
    }).join('');

    tabsEl.innerHTML = html;

    tabsEl.addEventListener('click', function (event) {
      var btn = event.target.closest('.artifact-tab');
      if (!btn) return;
      var idx = Number(btn.getAttribute('data-artifact-index'));
      if (!isNaN(idx)) {
        selectArtifact(idx);
      }
    });

    var rotateBtn = byId('artifact-rotate-btn');
    var resetBtn = byId('artifact-reset-btn');
    updateArtifactRotateButton();

    if (rotateBtn) {
      rotateBtn.addEventListener('click', function () {
        state.autoRotate = !state.autoRotate;
        updateArtifactRotateButton();
        if (window.DiRenjieArtifactStage && typeof window.DiRenjieArtifactStage.setAutoRotate === 'function') {
          try {
            window.DiRenjieArtifactStage.setAutoRotate(state.autoRotate);
          } catch (err) {
            if (window.console && console.warn) console.warn(err);
          }
        }
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        if (window.DiRenjieArtifactStage && typeof window.DiRenjieArtifactStage.resetView === 'function') {
          try {
            window.DiRenjieArtifactStage.resetView();
          } catch (err) {
            if (window.console && console.warn) console.warn(err);
          }
        }
      });
    }

    renderArtifactDetail(state.artifacts[0]);
  }

  function updateArtifactRotateButton() {
    var btn = byId('artifact-rotate-btn');
    var label = byId('artifact-rotate-label');
    if (btn) btn.setAttribute('aria-pressed', state.autoRotate ? 'true' : 'false');
    if (label) label.textContent = state.autoRotate ? '自动缓转：开' : '自动缓转：关';
  }

  function selectArtifact(idx) {
    if (idx < 0 || idx >= state.artifacts.length) return;
    state.activeArtifactIndex = idx;
    var artifact = state.artifacts[idx];

    var tabs = document.querySelectorAll('#artifact-tabs .artifact-tab');
    for (var i = 0; i < tabs.length; i++) {
      var active = i === idx;
      tabs[i].classList.toggle('is-active', active);
      tabs[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }

    renderArtifactDetail(artifact);

    if (
      state.scenesInitialized &&
      artifact &&
      artifact.modelType &&
      window.DiRenjieArtifactStage &&
      typeof window.DiRenjieArtifactStage.setArtifact === 'function'
    ) {
      try {
        window.DiRenjieArtifactStage.setArtifact(artifact.modelType);
      } catch (err) {
        if (window.console && console.warn) console.warn(err);
      }
    }
  }

  function renderArtifactDetail(art) {
    var detailEl = byId('artifact-detail');
    if (!detailEl || !art) return;

    detailEl.innerHTML =
      '<div class="artifact-detail-head">' +
        '<h3 class="artifact-detail-title">' + escapeHtml(art.name || '') + '</h3>' +
        (art.subtitle ? '<p class="artifact-detail-sub">' + escapeHtml(art.subtitle) + '</p>' : '') +
      '</div>' +
      '<dl class="artifact-meta-list">' +
        '<div class="artifact-meta-pair"><dt>时代</dt><dd>' + escapeHtml(art.era || '盛唐') + '</dd></div>' +
        '<div class="artifact-meta-pair"><dt>材质</dt><dd>' + escapeHtml(art.material || '') + '</dd></div>' +
        '<div class="artifact-meta-pair"><dt>形制尺寸</dt><dd>' + escapeHtml(art.dimensions || '') + '</dd></div>' +
        '<div class="artifact-meta-pair"><dt>象征意涵</dt><dd>' + escapeHtml(art.symbolism || '') + '</dd></div>' +
      '</dl>' +
      (art.description ? '<p class="artifact-description">' + escapeHtml(art.description) + '</p>' : '') +
      (art.inscription
        ? '<div class="artifact-inscription">' +
            '<span class="artifact-inscription-label">铭文题记</span>' +
            '<p class="artifact-inscription-text">' + escapeHtml(art.inscription) + '</p>' +
          '</div>'
        : '');
  }

  /* ------------------------------------------------------------------------
     Section 5: 庙堂风云 · 人物谱 (Court Relationships)
     ------------------------------------------------------------------------ */

  function renderFiguresSection() {
    var filtersEl = byId('figure-filters');
    if (!filtersEl || !state.figures.length) return;

    filtersEl.innerHTML = STANCE_FILTERS.map(function (f, idx) {
      var active = idx === 0;
      return (
        '<button type="button" class="filter-btn' + (active ? ' is-active' : '') + '"' +
          ' role="tab" aria-selected="' + (active ? 'true' : 'false') + '"' +
          ' data-stance="' + escapeHtml(f.key) + '">' + escapeHtml(f.label) + '</button>'
      );
    }).join('');

    filtersEl.addEventListener('click', function (event) {
      var btn = event.target.closest('.filter-btn');
      if (!btn) return;
      state.activeFigureStance = btn.getAttribute('data-stance') || 'all';
      var btns = filtersEl.querySelectorAll('.filter-btn');
      for (var i = 0; i < btns.length; i++) {
        var active = btns[i] === btn;
        btns[i].classList.toggle('is-active', active);
        btns[i].setAttribute('aria-selected', active ? 'true' : 'false');
      }
      applyFigureFilter();
    });

    state.activeFigureId = state.figures[0].id;
    renderFiguresOrbit();
    applyFigureFilter();
  }

  function renderFiguresOrbit() {
    var edgesGroup = byId('figures-orbit-edges');
    var nodesGroup = byId('figures-orbit-nodes');
    var quickStrip = byId('figure-quick-strip');
    if (!edgesGroup || !nodesGroup) return;

    edgesGroup.innerHTML = '';
    nodesGroup.innerHTML = '';

    var cx = 280;
    var cy = 260;
    var radius = 186;
    var total = state.figures.length;
    var quickHtml = [];

    for (var i = 0; i < total; i++) {
      var fig = state.figures[i];
      var angle = -Math.PI / 2 + (i * (Math.PI * 2)) / total;
      var x = cx + Math.cos(angle) * radius;
      var y = cy + Math.sin(angle) * radius;
      var stance = fig.stance || 'ally';

      var line = createSvgEl('line', {
        x1: cx,
        y1: cy,
        x2: x.toFixed(1),
        y2: y.toFixed(1),
        class: 'orbit-edge edge-' + stance,
        'data-figure-id': fig.id,
        'data-stance': stance
      });
      edgesGroup.appendChild(line);

      var g = createSvgEl('g', {
        class: 'orbit-node node-' + stance,
        transform: 'translate(' + x.toFixed(1) + ', ' + y.toFixed(1) + ')',
        tabindex: '0',
        role: 'button',
        'aria-label': (fig.name || '') + '，' + (STANCE_LABELS[stance] || '') + '，' + (fig.relation || ''),
        'data-figure-id': fig.id,
        'data-stance': stance
      });

      var circle = createSvgEl('circle', {
        cx: 0,
        cy: 0,
        r: 43,
        class: 'orbit-node-circle'
      });

      var figName = fig.name || '';
      var nameEl = createSvgEl('text', {
        x: 0,
        y: -2,
        class: figName.length >= 4 ? 'orbit-node-name orbit-node-name-long' : 'orbit-node-name'
      });
      nameEl.textContent = figName;

      var roleEl = createSvgEl('text', {
        x: 0,
        y: 16,
        class: 'orbit-node-role'
      });
      roleEl.textContent = STANCE_LABELS[stance] || '';

      g.appendChild(circle);
      g.appendChild(nameEl);
      g.appendChild(roleEl);
      nodesGroup.appendChild(g);

      quickHtml.push(
        '<button type="button" class="quick-figure-btn" data-figure-id="' + escapeHtml(fig.id) + '"' +
          ' data-stance="' + escapeHtml(stance) + '">' + escapeHtml(fig.name || '') + '</button>'
      );
    }

    if (quickStrip) {
      quickStrip.innerHTML = quickHtml.join('');
      quickStrip.onclick = function (event) {
        var btn = event.target.closest('.quick-figure-btn');
        if (!btn) return;
        selectFigureById(btn.getAttribute('data-figure-id'));
      };
    }

    nodesGroup.onclick = function (event) {
      var node = event.target.closest('.orbit-node');
      if (!node) return;
      selectFigureById(node.getAttribute('data-figure-id'));
    };

    nodesGroup.onkeydown = function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      var node = event.target.closest('.orbit-node');
      if (!node) return;
      event.preventDefault();
      selectFigureById(node.getAttribute('data-figure-id'));
    };
  }

  function applyFigureFilter() {
    var stance = state.activeFigureStance;
    var matching = state.figures.filter(function (f) {
      return stance === 'all' || f.stance === stance;
    });

    if (matching.length) {
      var currentMatches = matching.some(function (f) {
        return f.id === state.activeFigureId;
      });
      if (!currentMatches) {
        state.activeFigureId = matching[0].id;
      }
    }

    var edges = document.querySelectorAll('#figures-orbit-edges .orbit-edge');
    for (var i = 0; i < edges.length; i++) {
      var edgeStance = edges[i].getAttribute('data-stance');
      edges[i].classList.toggle('is-dimmed', stance !== 'all' && edgeStance !== stance);
    }

    var nodes = document.querySelectorAll('#figures-orbit-nodes .orbit-node');
    for (var j = 0; j < nodes.length; j++) {
      var nodeStance = nodes[j].getAttribute('data-stance');
      nodes[j].classList.toggle('is-dimmed', stance !== 'all' && nodeStance !== stance);
    }

    var quickBtns = document.querySelectorAll('#figure-quick-strip .quick-figure-btn');
    for (var k = 0; k < quickBtns.length; k++) {
      var btnStance = quickBtns[k].getAttribute('data-stance');
      quickBtns[k].hidden = stance !== 'all' && btnStance !== stance;
    }

    selectFigureById(state.activeFigureId);
  }

  function findFigureById(figId) {
    for (var i = 0; i < state.figures.length; i++) {
      if (state.figures[i] && state.figures[i].id === figId) return state.figures[i];
    }
    return null;
  }

  function selectFigureById(figId) {
    var fig = findFigureById(figId) || state.figures[0];
    if (!fig) return;
    state.activeFigureId = fig.id;

    var edges = document.querySelectorAll('#figures-orbit-edges .orbit-edge');
    for (var i = 0; i < edges.length; i++) {
      edges[i].classList.toggle('is-active', edges[i].getAttribute('data-figure-id') === fig.id);
    }

    var nodes = document.querySelectorAll('#figures-orbit-nodes .orbit-node');
    for (var j = 0; j < nodes.length; j++) {
      nodes[j].classList.toggle('is-active', nodes[j].getAttribute('data-figure-id') === fig.id);
    }

    var quickBtns = document.querySelectorAll('#figure-quick-strip .quick-figure-btn');
    for (var k = 0; k < quickBtns.length; k++) {
      quickBtns[k].classList.toggle('is-active', quickBtns[k].getAttribute('data-figure-id') === fig.id);
    }

    renderFigureDetail(fig);
  }

  function renderFigureDetail(fig) {
    var detailEl = byId('figure-detail');
    if (!detailEl || !fig) return;

    var stance = fig.stance || 'ally';
    var stanceLabel = STANCE_LABELS[stance] || '朝臣';
    var quote = formatQuote(fig.quote);

    detailEl.innerHTML =
      '<div class="figure-detail-head">' +
        '<div class="figure-head-top">' +
          '<h3 class="figure-detail-name">' + escapeHtml(fig.name || '') + '</h3>' +
          '<span class="figure-stance-tag stance-' + escapeHtml(stance) + '">' + escapeHtml(stanceLabel) + '</span>' +
        '</div>' +
        (fig.years ? '<p class="figure-detail-years">' + escapeHtml(fig.years) + '</p>' : '') +
        '<p class="figure-detail-title">' + escapeHtml([fig.title, fig.role].filter(Boolean).join(' · ')) + '</p>' +
      '</div>' +
      (fig.relation ? '<p class="figure-relation-line">与梁公关系：' + escapeHtml(fig.relation) + '</p>' : '') +
      (fig.bio
        ? '<div class="figure-block"><h4 class="figure-block-label">人物小传</h4><p class="figure-block-text">' +
            escapeHtml(fig.bio) + '</p></div>'
        : '') +
      (fig.bondWithDi
        ? '<div class="figure-block"><h4 class="figure-block-label">与狄公渊源</h4><p class="figure-block-text">' +
            escapeHtml(fig.bondWithDi) + '</p></div>'
        : '') +
      (quote.text
        ? '<blockquote class="figure-quote">' +
            '<p class="figure-quote-text">' + escapeHtml(quote.text) + '</p>' +
            (quote.source ? '<footer class="era-quote-source">—— ' + escapeHtml(quote.source.replace(/^——\s*/, '')) + '</footer>' : '') +
          '</blockquote>'
        : '');
  }

  /* ------------------------------------------------------------------------
     Section 6: 千秋评说 (Historical Appraisals)
     ------------------------------------------------------------------------ */

  function renderAppraisals() {
    var gridEl = byId('appraisal-grid');
    if (!gridEl || !state.appraisals.length) return;

    gridEl.innerHTML = state.appraisals.map(function (item) {
      var authorLabel = [item.dynasty, item.author].filter(Boolean).join(' · ');
      return (
        '<article class="appraisal-card tang-frame reveal-item">' +
          '<div class="appraisal-head">' +
            '<h3 class="appraisal-author">' + escapeHtml(authorLabel) + '</h3>' +
            (item.work ? '<span class="appraisal-work">' + escapeHtml(item.work) + '</span>' : '') +
          '</div>' +
          '<blockquote class="appraisal-original">' + escapeHtml(item.original || '') + '</blockquote>' +
          '<span class="appraisal-divider" aria-hidden="true"></span>' +
          (item.modernNote ? '<p class="appraisal-note">' + escapeHtml(item.modernNote) + '</p>' : '') +
        '</article>'
      );
    }).join('');
  }

  /* ------------------------------------------------------------------------
     Navigation, Scroll Progress Sync & Reveal Animations
     ------------------------------------------------------------------------ */

  function bindNavigationAndControls() {
    var header = byId('site-header');
    var nav = byId('site-nav');
    var mobileBtn = byId('mobile-nav-toggle');
    var motionBtn = byId('motion-toggle');

    if (mobileBtn && nav) {
      mobileBtn.addEventListener('click', function () {
        var open = nav.classList.toggle('is-open');
        mobileBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });

      nav.addEventListener('click', function (event) {
        if (event.target.closest('.nav-link')) {
          nav.classList.remove('is-open');
          mobileBtn.setAttribute('aria-expanded', 'false');
        }
      });

      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && nav.classList.contains('is-open')) {
          nav.classList.remove('is-open');
          mobileBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }

    if (motionBtn) {
      updateMotionUi();
      motionBtn.addEventListener('click', function () {
        state.motionEnabled = !state.motionEnabled;
        updateMotionUi();
        if (window.DiRenjieScene && typeof window.DiRenjieScene.setMotionEnabled === 'function') {
          try {
            window.DiRenjieScene.setMotionEnabled(state.motionEnabled);
          } catch (err) {
            if (window.console && console.warn) console.warn(err);
          }
        }
      });
    }

    // Active top-nav link observer
    var sectionIds = ['timeline', 'map', 'cases', 'artifacts', 'figures', 'appraisals'];
    var navLinks = document.querySelectorAll('#site-nav .nav-link');
    if ('IntersectionObserver' in window && navLinks.length) {
      var navObserver = new IntersectionObserver(
        function (entries) {
          for (var i = 0; i < entries.length; i++) {
            if (!entries[i].isIntersecting) continue;
            var id = entries[i].target.id;
            for (var j = 0; j < navLinks.length; j++) {
              navLinks[j].classList.toggle('is-active', navLinks[j].getAttribute('data-section') === id);
            }
          }
        },
        { rootMargin: '-38% 0px -52% 0px', threshold: 0.01 }
      );

      for (var s = 0; s < sectionIds.length; s++) {
        var sec = byId(sectionIds[s]);
        if (sec) navObserver.observe(sec);
      }
    }

    // rAF-throttled scroll sync for header state & 3D background camera dolly
    var scrollTicking = false;
    function onScrollFrame() {
      scrollTicking = false;
      var scrollY = window.scrollY || window.pageYOffset || 0;
      if (header) {
        header.classList.toggle('is-scrolled', scrollY > 28);
      }
      var maxScroll = Math.max(
        (document.documentElement.scrollHeight || 0) - window.innerHeight,
        1
      );
      var progress = clamp(scrollY / maxScroll, 0, 1);
      state.scrollProgress = progress;

      if (state.scenesInitialized && window.DiRenjieScene && typeof window.DiRenjieScene.setScrollProgress === 'function') {
        try {
          window.DiRenjieScene.setScrollProgress(progress);
        } catch (err) {
          if (window.console && console.warn) console.warn(err);
        }
      }
    }

    window.addEventListener(
      'scroll',
      function () {
        if (!scrollTicking) {
          scrollTicking = true;
          window.requestAnimationFrame(onScrollFrame);
        }
      },
      { passive: true }
    );

    onScrollFrame();
  }

  function updateMotionUi() {
    var btn = byId('motion-toggle');
    var label = byId('motion-toggle-label');
    document.documentElement.classList.toggle('motion-paused', !state.motionEnabled);
    if (btn) btn.setAttribute('aria-pressed', state.motionEnabled ? 'true' : 'false');
    if (label) label.textContent = state.motionEnabled ? '动效：开' : '动效：关';
  }

  function setupRevealObserver() {
    var items = document.querySelectorAll('.reveal-item');
    if (!items.length) return;

    if (!('IntersectionObserver' in window) || !state.motionEnabled) {
      for (var i = 0; i < items.length; i++) {
        items[i].classList.add('is-visible');
      }
      return;
    }

    var revealObserver = new IntersectionObserver(
      function (entries) {
        for (var j = 0; j < entries.length; j++) {
          if (entries[j].isIntersecting) {
            entries[j].target.classList.add('is-visible');
            revealObserver.unobserve(entries[j].target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
    );

    for (var k = 0; k < items.length; k++) {
      revealObserver.observe(items[k]);
    }
  }

  /* ------------------------------------------------------------------------
     3D Background & Artifact Stage Initialization
     ------------------------------------------------------------------------ */

  function init3DScenes() {
    if (state.scenesInitialized) return;
    state.scenesInitialized = true;

    var bgCanvas = byId('bg-canvas');
    var modeTag = byId('render-mode-tag');

    if (bgCanvas && window.DiRenjieScene && typeof window.DiRenjieScene.init === 'function') {
      try {
        var currentEra = state.eras[state.activeEraIndex];
        var result = window.DiRenjieScene.init(bgCanvas, {
          motionEnabled: state.motionEnabled,
          initialTheme: currentEra && currentEra.sceneTheme ? currentEra.sceneTheme : undefined
        });
        var mode = (result && result.mode) ? result.mode : (window.THREE ? 'webgl' : 'canvas2d');
        state.sceneMode = mode;
        if (modeTag) {
          modeTag.textContent = mode === 'webgl' ? '3D 墨境' : '水墨绘卷';
        }
        if (typeof window.DiRenjieScene.setMotionEnabled === 'function') {
          window.DiRenjieScene.setMotionEnabled(state.motionEnabled);
        }
        if (typeof window.DiRenjieScene.setScrollProgress === 'function') {
          window.DiRenjieScene.setScrollProgress(state.scrollProgress);
        }
        if (currentEra && currentEra.sceneTheme && typeof window.DiRenjieScene.setEraTheme === 'function') {
          window.DiRenjieScene.setEraTheme(currentEra.sceneTheme);
        }
      } catch (err) {
        if (window.console && console.warn) console.warn('DiRenjieScene init failed:', err);
        if (modeTag) modeTag.textContent = '静卷模式';
      }
    } else if (modeTag) {
      modeTag.textContent = '静卷模式';
    }

    var artifactCanvas = byId('artifact-canvas');
    var artifactHint = byId('artifact-mode-hint');
    var activeArt = state.artifacts[state.activeArtifactIndex];
    var initialType = (activeArt && activeArt.modelType) ? activeArt.modelType : 'huTablet';

    if (artifactCanvas && window.DiRenjieArtifactStage && typeof window.DiRenjieArtifactStage.init === 'function') {
      try {
        var stageRes = window.DiRenjieArtifactStage.init(artifactCanvas, initialType);
        var stageMode = (stageRes && stageRes.mode) ? stageRes.mode : state.sceneMode;
        if (artifactHint) {
          artifactHint.textContent = stageMode === 'webgl' ? '三维器物阁' : '工笔器物绘';
        }
        if (typeof window.DiRenjieArtifactStage.setAutoRotate === 'function') {
          window.DiRenjieArtifactStage.setAutoRotate(state.autoRotate);
        }
      } catch (err) {
        if (window.console && console.warn) console.warn('DiRenjieArtifactStage init failed:', err);
      }
    }
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */

  function bootstrap() {
    document.documentElement.classList.add('js-enhanced');

    var data = window.DI_RENJIE_DATA || {};
    state.data = data;
    state.eras = safeArray(data.eras);
    state.routeStops = safeArray(data.routeStops).slice().sort(function (a, b) {
      return (Number(a.order) || 0) - (Number(b.order) || 0);
    });
    state.cases = safeArray(data.cases);
    state.figures = safeArray(data.figures);
    state.artifacts = safeArray(data.artifacts);
    state.appraisals = safeArray(data.appraisals);

    renderMeta();
    bindHeroInteractions();
    renderTimeline();
    setupTimelineObserver();
    renderMap();
    renderCasesSection();
    renderArtifactsSection();
    renderFiguresSection();
    renderAppraisals();
    bindNavigationAndControls();
    setupRevealObserver();

    if (typeof window.__onThreeReady === 'function') {
      window.__onThreeReady(function () {
        init3DScenes();
      });
    } else {
      init3DScenes();
    }

    window.addEventListener('beforeunload', function () {
      stopMapPlayback();
      if (window.DiRenjieScene && typeof window.DiRenjieScene.destroy === 'function') {
        try {
          window.DiRenjieScene.destroy();
        } catch (e) {
          // ignore teardown errors
        }
      }
      if (window.DiRenjieArtifactStage && typeof window.DiRenjieArtifactStage.destroy === 'function') {
        try {
          window.DiRenjieArtifactStage.destroy();
        } catch (e) {
          // ignore teardown errors
        }
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
