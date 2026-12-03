/**
 * scene3d.js — Interactive Tang Dynasty Ink-Wash 3D World & Relic Stage
 * For 《狄仁杰的一生》 (630–700)
 *
 * Classic browser script (file:// & http:// compatible, zero ES modules).
 * Compatible with Three.js r128 and 0.147.0 (window.THREE) with automatic,
 * atmospheric 2D Canvas fallbacks whenever WebGL or THREE is unavailable.
 *
 * Exposes:
 *   - window.DiRenjieScene
 *   - window.DiRenjieArtifactStage
 */
(function (global) {
  'use strict';

  /* =========================================================================
   * 1. Shared Utilities & Defensive Helpers
   * ========================================================================= */

  function clamp(val, min, max) {
    if (typeof val !== 'number' || !isFinite(val)) return min;
    return val < min ? min : (val > max ? max : val);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(edge0, edge1, x) {
    var span = edge1 - edge0;
    if (span === 0) return x < edge0 ? 0 : 1;
    var t = clamp((x - edge0) / span, 0, 1);
    return t * t * (3 - 2 * t);
  }

  function dampFactor(speed, dt) {
    return 1 - Math.exp(-speed * Math.max(0, dt));
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function parseHexColor(value, fallback) {
    if (typeof value === 'number' && isFinite(value)) {
      return (Math.floor(value) & 0xffffff);
    }
    if (typeof value === 'string') {
      var str = value.trim();
      if (str.charAt(0) === '#') {
        str = str.slice(1);
      } else if (str.slice(0, 2).toLowerCase() === '0x') {
        str = str.slice(2);
      }
      if (str.length === 3) {
        str = str.charAt(0) + str.charAt(0) +
              str.charAt(1) + str.charAt(1) +
              str.charAt(2) + str.charAt(2);
      }
      if (/^[0-9a-fA-F]{6}$/.test(str)) {
        return parseInt(str, 16);
      }
    }
    return fallback;
  }

  function hexToRgb(hex) {
    var h = parseHexColor(hex, 0x0d0f13);
    return {
      r: (h >> 16) & 255,
      g: (h >> 8) & 255,
      b: h & 255
    };
  }

  function hexToRgba(hex, alpha) {
    var c = hexToRgb(hex);
    var a = typeof alpha === 'number' ? clamp(alpha, 0, 1) : 1;
    return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a.toFixed(4) + ')';
  }

  function lerpHex(hexA, hexB, t) {
    var a = hexToRgb(hexA);
    var b = hexToRgb(hexB);
    var k = clamp(t, 0, 1);
    var r = Math.round(lerp(a.r, b.r, k));
    var g = Math.round(lerp(a.g, b.g, k));
    var bl = Math.round(lerp(a.b, b.b, k));
    return (r << 16) | (g << 8) | bl;
  }

  function parseVec3(arr, fallback) {
    if (Array.isArray(arr) && arr.length >= 3) {
      var x = Number(arr[0]);
      var y = Number(arr[1]);
      var z = Number(arr[2]);
      if (isFinite(x) && isFinite(y) && isFinite(z)) {
        return [x, y, z];
      }
    }
    return [fallback[0], fallback[1], fallback[2]];
  }

  function resolveCanvas(canvasEl) {
    if (!canvasEl) return null;
    if (typeof canvasEl === 'string') {
      if (typeof document !== 'undefined' && document.querySelector) {
        return document.querySelector(canvasEl);
      }
      return null;
    }
    if (typeof canvasEl.getContext === 'function') {
      return canvasEl;
    }
    return null;
  }

  function prefersReducedMotion() {
    try {
      if (global.matchMedia) {
        return !!global.matchMedia('(prefers-reduced-motion: reduce)').matches;
      }
    } catch (_) {}
    return false;
  }

  function getThree() {
    var T = global.THREE;
    if (
      T &&
      typeof T.WebGLRenderer === 'function' &&
      typeof T.Scene === 'function' &&
      typeof T.PerspectiveCamera === 'function' &&
      typeof T.BufferGeometry === 'function'
    ) {
      return T;
    }
    return null;
  }

  function getDpr() {
    return Math.min((global.devicePixelRatio || 1), 2);
  }

  function getNow() {
    if (global.performance && typeof global.performance.now === 'function') {
      return global.performance.now();
    }
    return Date.now();
  }

  function createOffscreenCanvas(width, height) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    var c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }

  function markSRGBTexture(THREE, tex) {
    if (!tex || !THREE) return tex;
    if ('colorSpace' in tex && THREE.SRGBColorSpace) {
      tex.colorSpace = THREE.SRGBColorSpace;
    } else if ('encoding' in tex && THREE.sRGBEncoding) {
      tex.encoding = THREE.sRGBEncoding;
    }
    return tex;
  }

  function configureRenderer(THREE, renderer) {
    if (!renderer || !THREE) return;
    renderer.setPixelRatio(getDpr());
    renderer.setClearColor(0x000000, 0);
    if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    if ('ACESFilmicToneMapping' in THREE && 'toneMapping' in renderer) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
    }
  }

  function disposeMaterial(mat, disposedTextures) {
    if (!mat) return;
    var texKeys = [
      'map', 'bumpMap', 'normalMap', 'roughnessMap', 'metalnessMap',
      'alphaMap', 'emissiveMap', 'aoMap', 'envMap', 'lightMap'
    ];
    for (var i = 0; i < texKeys.length; i++) {
      var tex = mat[texKeys[i]];
      if (tex && typeof tex.dispose === 'function' && !disposedTextures.has(tex)) {
        disposedTextures.add(tex);
        tex.dispose();
      }
    }
    if (mat.uniforms) {
      var keys = Object.keys(mat.uniforms);
      for (var j = 0; j < keys.length; j++) {
        var u = mat.uniforms[keys[j]];
        if (u && u.value && u.value.isTexture && typeof u.value.dispose === 'function' && !disposedTextures.has(u.value)) {
          disposedTextures.add(u.value);
          u.value.dispose();
        }
      }
    }
    if (typeof mat.dispose === 'function') {
      mat.dispose();
    }
  }

  function disposeObject3D(root) {
    if (!root || typeof root.traverse !== 'function') return;
    var disposedGeoms = new Set();
    var disposedMats = new Set();
    var disposedTextures = new Set();

    root.traverse(function (obj) {
      if (obj.geometry && typeof obj.geometry.dispose === 'function' && !disposedGeoms.has(obj.geometry)) {
        disposedGeoms.add(obj.geometry);
        obj.geometry.dispose();
      }
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          for (var i = 0; i < obj.material.length; i++) {
            var m = obj.material[i];
            if (m && !disposedMats.has(m)) {
              disposedMats.add(m);
              disposeMaterial(m, disposedTextures);
            }
          }
        } else if (!disposedMats.has(obj.material)) {
          disposedMats.add(obj.material);
          disposeMaterial(obj.material, disposedTextures);
        }
      }
    });
  }

  /* =========================================================================
   * 2. Procedural Canvas Texture Generators (Zero External Image URLs)
   * ========================================================================= */

  var SERIF_FONT = '"Noto Serif SC", "Songti SC", "STSong", "KaiTi", "BiauKai", Georgia, serif';

  function createGlowTexture(THREE, innerRgba, midRgba, outerRgba) {
    var c = createOffscreenCanvas(128, 128);
    if (!c) return null;
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(64, 64, 1, 64, 64, 64);
    g.addColorStop(0.0, innerRgba || 'rgba(255, 238, 194, 1.0)');
    g.addColorStop(0.28, midRgba || 'rgba(226, 174, 88, 0.55)');
    g.addColorStop(0.65, outerRgba || 'rgba(184, 114, 42, 0.14)');
    g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    var tex = new THREE.CanvasTexture(c);
    markSRGBTexture(THREE, tex);
    tex.needsUpdate = true;
    return tex;
  }

  function createMistTexture(THREE) {
    var c = createOffscreenCanvas(256, 256);
    if (!c) return null;
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    var rand = mulberry32(630700);
    var puffs = [
      { x: 128, y: 128, r: 96, a: 0.28 },
      { x: 92, y: 120, r: 74, a: 0.22 },
      { x: 164, y: 132, r: 78, a: 0.22 },
      { x: 118, y: 102, r: 62, a: 0.18 },
      { x: 146, y: 148, r: 66, a: 0.16 }
    ];
    for (var i = 0; i < 8; i++) {
      puffs.push({
        x: 78 + rand() * 100,
        y: 94 + rand() * 68,
        r: 42 + rand() * 48,
        a: 0.1 + rand() * 0.12
      });
    }
    for (var j = 0; j < puffs.length; j++) {
      var p = puffs[j];
      var g = ctx.createRadialGradient(p.x, p.y, p.r * 0.08, p.x, p.y, p.r);
      g.addColorStop(0.0, 'rgba(225, 222, 212, ' + p.a.toFixed(3) + ')');
      g.addColorStop(0.55, 'rgba(186, 190, 194, ' + (p.a * 0.42).toFixed(3) + ')');
      g.addColorStop(1.0, 'rgba(140, 148, 156, 0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    var tex = new THREE.CanvasTexture(c);
    markSRGBTexture(THREE, tex);
    tex.needsUpdate = true;
    return tex;
  }

  function createAstronomicalRingTexture(THREE) {
    var c = createOffscreenCanvas(512, 512);
    if (!c) return null;
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 512, 512);
    var cx = 256;
    var cy = 256;

    // Fine concentric antique gold rings
    ctx.strokeStyle = 'rgba(214, 178, 108, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 240, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(214, 178, 108, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, 206, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 184, 0, Math.PI * 2);
    ctx.stroke();

    // 72 fine celestial divisions (24 solar terms x 3)
    for (var i = 0; i < 72; i++) {
      var ang = (i / 72) * Math.PI * 2;
      var isMajor = (i % 6 === 0);
      var isMid = (i % 3 === 0);
      var r0 = isMajor ? 206 : (isMid ? 216 : 226);
      var r1 = 238;
      ctx.strokeStyle = isMajor ? 'rgba(235, 200, 128, 0.85)' : 'rgba(205, 170, 102, 0.42)';
      ctx.lineWidth = isMajor ? 2.2 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.stroke();
    }

    // Subtle Tang cloud-scroll arcs (云纹) between inner & middle rings
    ctx.strokeStyle = 'rgba(214, 178, 108, 0.48)';
    ctx.lineWidth = 1.6;
    for (var k = 0; k < 12; k++) {
      var a = (k / 12) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * 195, cy + Math.sin(a) * 195);
      ctx.rotate(a + Math.PI * 0.5);
      ctx.beginPath();
      ctx.moveTo(-18, 0);
      ctx.bezierCurveTo(-12, -9, -3, -9, 0, 0);
      ctx.bezierCurveTo(3, 9, 12, 9, 18, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-9, -3, 3.2, 0, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(9, 3, 3.2, Math.PI, Math.PI * 2.5);
      ctx.stroke();
      ctx.restore();
    }

    var tex = new THREE.CanvasTexture(c);
    markSRGBTexture(THREE, tex);
    tex.needsUpdate = true;
    return tex;
  }

  function drawSymbolMedallionCanvas(canvas, charText) {
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var w = canvas.width;
    var h = canvas.height;
    var cx = w * 0.5;
    var cy = h * 0.5;
    ctx.clearRect(0, 0, w, h);

    // Soft radial golden mist aura
    var aura = ctx.createRadialGradient(cx, cy, 8, cx, cy, w * 0.46);
    aura.addColorStop(0.0, 'rgba(218, 182, 112, 0.22)');
    aura.addColorStop(0.55, 'rgba(201, 166, 96, 0.08)');
    aura.addColorStop(1.0, 'rgba(201, 166, 96, 0.0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, w, h);

    // Hairline ring frame
    ctx.strokeStyle = 'rgba(214, 178, 108, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.36, 0, Math.PI * 2);
    ctx.stroke();

    // Archaic brush character
    var glyph = (typeof charText === 'string' && charText.trim()) ? charText.trim().charAt(0) : '明';
    ctx.save();
    ctx.font = '400 ' + Math.round(w * 0.44) + 'px ' + SERIF_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(218, 178, 104, 0.45)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = 'rgba(235, 206, 148, 0.72)';
    ctx.fillText(glyph, cx, cy + 4);
    ctx.restore();
  }

  function createAmbientLanternSilkTexture(THREE) {
    var c = createOffscreenCanvas(256, 256);
    if (!c) return null;
    var ctx = c.getContext('2d');
    var g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0.0, '#b56e2d');
    g.addColorStop(0.2, '#e4a750');
    g.addColorStop(0.52, '#f9d488');
    g.addColorStop(0.84, '#df9c46');
    g.addColorStop(1.0, '#9e5822');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle silk weave & 6 vertical wooden lattice struts
    ctx.strokeStyle = 'rgba(60, 28, 12, 0.55)';
    ctx.lineWidth = 4;
    for (var i = 0; i < 6; i++) {
      var x = (i / 6) * 256;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(130, 74, 28, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 18, 252, 220);

    // Subtle ink-wash mountain horizon painted inside the lantern silk
    ctx.fillStyle = 'rgba(72, 38, 16, 0.22)';
    ctx.beginPath();
    ctx.moveTo(0, 220);
    for (var px = 0; px <= 256; px += 8) {
      var py = 175 - Math.sin(px * 0.05) * 18 - Math.sin(px * 0.13) * 8;
      ctx.lineTo(px, py);
    }
    ctx.lineTo(256, 220);
    ctx.closePath();
    ctx.fill();

    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    markSRGBTexture(THREE, tex);
    tex.needsUpdate = true;
    return tex;
  }

  /* --- Artifact-Specific Procedural Textures --- */

  function createIvoryTabletTextures(THREE) {
    var w = 512;
    var h = 1024;
    var c = createOffscreenCanvas(w, h);
    var b = createOffscreenCanvas(w, h);
    if (!c || !b) return { map: null, bumpMap: null };

    var ctx = c.getContext('2d');
    var bctx = b.getContext('2d');
    var rand = mulberry32(630101);

    // Base warm aged ivory gradient
    var g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0.0, '#f3ebd8');
    g.addColorStop(0.35, '#ebe0c6');
    g.addColorStop(0.75, '#e2d3b3');
    g.addColorStop(1.0, '#d3c09a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, w, h);

    // Subtle longitudinal ivory dentin grain lines
    for (var i = 0; i < 160; i++) {
      var x = rand() * w;
      var alpha = 0.03 + rand() * 0.06;
      ctx.strokeStyle = rand() > 0.5
        ? 'rgba(162, 134, 92, ' + alpha.toFixed(3) + ')'
        : 'rgba(255, 250, 238, ' + (alpha * 0.9).toFixed(3) + ')';
      ctx.lineWidth = 0.8 + rand() * 1.6;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(
        x + (rand() - 0.5) * 18, h * 0.33,
        x + (rand() - 0.5) * 18, h * 0.66,
        x + (rand() - 0.5) * 10, h
      );
      ctx.stroke();

      bctx.strokeStyle = 'rgba(155, 155, 155, 0.14)';
      bctx.lineWidth = 1;
      bctx.beginPath();
      bctx.moveTo(x, 0);
      bctx.lineTo(x, h);
      bctx.stroke();
    }

    // Subtle edge antique patina
    var pat = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.2, w * 0.5, h * 0.5, h * 0.56);
    pat.addColorStop(0.0, 'rgba(255, 250, 236, 0.0)');
    pat.addColorStop(0.8, 'rgba(168, 134, 86, 0.14)');
    pat.addColorStop(1.0, 'rgba(116, 86, 48, 0.34)');
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w, h);

    // Carved gold-inlaid double border & corner cloud motifs (如意云纹)
    var padX = 56;
    var padY = 66;
    ctx.strokeStyle = '#b99247';
    ctx.lineWidth = 4;
    ctx.strokeRect(padX, padY, w - padX * 2, h - padY * 2);
    ctx.strokeStyle = 'rgba(185, 146, 71, 0.6)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(padX + 12, padY + 12, w - (padX + 12) * 2, h - (padY + 12) * 2);

    bctx.strokeStyle = '#383838';
    bctx.lineWidth = 5;
    bctx.strokeRect(padX, padY, w - padX * 2, h - padY * 2);

    // Corner fret accents
    var corners = [
      [padX + 12, padY + 12, 1, 1],
      [w - padX - 12, padY + 12, -1, 1],
      [padX + 12, h - padY - 12, 1, -1],
      [w - padX - 12, h - padY - 12, -1, -1]
    ];
    for (var k = 0; k < corners.length; k++) {
      var co = corners[k];
      ctx.save();
      ctx.translate(co[0], co[1]);
      ctx.scale(co[2], co[3]);
      ctx.strokeStyle = '#b99247';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(0, 34);
      ctx.lineTo(18, 34);
      ctx.lineTo(18, 18);
      ctx.lineTo(34, 18);
      ctx.lineTo(34, 0);
      ctx.stroke();
      ctx.restore();
    }

    // Engraved Tang cloud medallion at top
    ctx.save();
    ctx.translate(w * 0.5, 142);
    ctx.strokeStyle = '#b99247';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-64, 0);
    ctx.bezierCurveTo(-48, -22, -18, -22, 0, -4);
    ctx.bezierCurveTo(18, -22, 48, -22, 64, 0);
    ctx.bezierCurveTo(44, 16, 16, 12, 0, 2);
    ctx.bezierCurveTo(-16, 12, -44, 16, -64, 0);
    ctx.stroke();
    ctx.restore();

    // Gold-inlaid vertical inscription: 直道事君 (center) + small side note 斗南一人
    var mainChars = ['直', '道', '事', '君'];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';

    ctx.font = '600 92px ' + SERIF_FONT;
    bctx.font = '600 92px ' + SERIF_FONT;
    for (var m = 0; m < mainChars.length; m++) {
      var cy = 278 + m * 136;
      // Subtle engraved shadow
      ctx.fillStyle = 'rgba(105, 76, 36, 0.45)';
      ctx.fillText(mainChars[m], w * 0.5 + 2, cy + 2);
      // Inlaid antique gold
      ctx.fillStyle = '#b98f3f';
      ctx.fillText(mainChars[m], w * 0.5, cy);
      // Recessed bump
      bctx.fillStyle = '#2d2d2d';
      bctx.fillText(mainChars[m], w * 0.5, cy);
    }

    // Small vertical signature on lower left
    var sigChars = ['斗', '南', '一', '人'];
    ctx.font = '500 32px ' + SERIF_FONT;
    ctx.fillStyle = 'rgba(148, 108, 48, 0.85)';
    for (var s = 0; s < sigChars.length; s++) {
      ctx.fillText(sigChars[s], 144, 650 + s * 42);
    }

    // Carved cinnabar vermilion seal 「怀英」
    ctx.strokeStyle = '#b83b2a';
    ctx.lineWidth = 3;
    ctx.strokeRect(122, 828, 44, 44);
    ctx.fillStyle = '#b83b2a';
    ctx.font = '700 18px ' + SERIF_FONT;
    ctx.fillText('怀', 144, 842);
    ctx.fillText('英', 144, 860);

    var map = new THREE.CanvasTexture(c);
    markSRGBTexture(THREE, map);
    map.needsUpdate = true;

    var bumpMap = new THREE.CanvasTexture(b);
    bumpMap.needsUpdate = true;

    return { map: map, bumpMap: bumpMap };
  }

  function createJudicialScrollTexture(THREE) {
    var w = 1024;
    var h = 512;
    var c = createOffscreenCanvas(w, h);
    if (!c) return null;
    var ctx = c.getContext('2d');
    var rand = mulberry32(676888);

    // Top & bottom brocade silk mounting borders (绫边)
    ctx.fillStyle = '#3b3329';
    ctx.fillRect(0, 0, w, h);

    // Subtle brocade gold lattice on mounting borders
    ctx.strokeStyle = 'rgba(201, 166, 96, 0.24)';
    ctx.lineWidth = 1;
    for (var bx = 0; bx < w; bx += 24) {
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx + 24, 48);
      ctx.moveTo(bx + 24, 0);
      ctx.lineTo(bx, 48);
      ctx.moveTo(bx, h - 48);
      ctx.lineTo(bx + 24, h);
      ctx.moveTo(bx + 24, h - 48);
      ctx.lineTo(bx, h);
      ctx.stroke();
    }

    // Inner aged Xuan paper scroll body
    var padY = 48;
    var paperH = h - padY * 2;
    var pg = ctx.createLinearGradient(0, padY, w, h - padY);
    pg.addColorStop(0.0, '#e8dcc2');
    pg.addColorStop(0.5, '#efe5cf');
    pg.addColorStop(1.0, '#e3d5b7');
    ctx.fillStyle = pg;
    ctx.fillRect(0, padY, w, paperH);

    // Gold hairline separator between brocade & Xuan paper
    ctx.fillStyle = '#c29b52';
    ctx.fillRect(0, padY - 3, w, 3);
    ctx.fillRect(0, h - padY, w, 3);

    // Subtle Xuan paper fibers & aged foxing spots
    for (var f = 0; f < 320; f++) {
      var fx = rand() * w;
      var fy = padY + rand() * paperH;
      ctx.fillStyle = rand() > 0.5
        ? 'rgba(138, 108, 68, ' + (0.04 + rand() * 0.08).toFixed(3) + ')'
        : 'rgba(255, 250, 238, ' + (0.05 + rand() * 0.08).toFixed(3) + ')';
      ctx.fillRect(fx, fy, 1 + rand() * 5, 1 + rand() * 2);
    }

    // Vermilion Tang ruled vertical columns (朱丝栏)
    var frameTop = padY + 26;
    var frameBot = h - padY - 26;
    var frameLeft = 64;
    var frameRight = w - 64;
    ctx.strokeStyle = 'rgba(184, 59, 42, 0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(frameLeft, frameTop, frameRight - frameLeft, frameBot - frameTop);
    ctx.lineWidth = 1;
    ctx.strokeRect(frameLeft + 6, frameTop + 6, frameRight - frameLeft - 12, frameBot - frameTop - 12);

    var cols = 12;
    var colW = (frameRight - frameLeft - 12) / cols;
    for (var col = 1; col < cols; col++) {
      var lx = frameLeft + 6 + col * colW;
      ctx.strokeStyle = 'rgba(184, 59, 42, 0.24)';
      ctx.beginPath();
      ctx.moveTo(lx, frameTop + 6);
      ctx.lineTo(lx, frameBot - 6);
      ctx.stroke();
    }

    // Traditional right-to-left vertical calligraphy lines
    var columnsText = [
      { col: 11, size: 36, bold: true, text: '大理寺判牍' },
      { col: 9,  size: 26, bold: false, text: '仪凤元年仲秋录' },
      { col: 8,  size: 28, bold: false, text: '持法平恕不阿权贵' },
      { col: 7,  size: 28, bold: false, text: '岁断滞狱万七千人' },
      { col: 6,  size: 28, bold: false, text: '咸服其公无一冤诉' },
      { col: 4,  size: 26, bold: false, text: '法者天下之公器也' },
      { col: 3,  size: 26, bold: false, text: '岂可轻纵枉直之端' },
      { col: 1,  size: 26, bold: false, text: '大理丞狄仁杰署' }
    ];

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (var ct = 0; ct < columnsText.length; ct++) {
      var item = columnsText[ct];
      var colCenterX = frameLeft + 6 + (item.col + 0.5) * colW;
      ctx.font = (item.bold ? '700 ' : '500 ') + item.size + 'px ' + SERIF_FONT;
      ctx.fillStyle = item.bold ? '#1c1815' : '#2a241e';
      var chars = item.text.split('');
      var startY = frameTop + 44 + (item.col === 1 ? 42 : 0);
      var stepY = Math.min(40, (frameBot - frameTop - 68) / Math.max(chars.length, 1));
      for (var ch = 0; ch < chars.length; ch++) {
        var jitterX = (rand() - 0.5) * 1.4;
        ctx.fillText(chars[ch], colCenterX + jitterX, startY + ch * stepY);
      }
    }

    // Authentic carved vermilion imperial judicial seal 「大理寺印」
    var sealX = frameLeft + 6 + 2.0 * colW;
    var sealY = frameBot - 118;
    ctx.save();
    ctx.translate(sealX, sealY);
    ctx.rotate(-0.04);
    ctx.fillStyle = 'rgba(184, 59, 42, 0.88)';
    ctx.fillRect(-38, -38, 76, 76);
    ctx.strokeStyle = '#efe5cf';
    ctx.lineWidth = 3;
    ctx.strokeRect(-32, -32, 64, 64);
    ctx.fillStyle = '#efe5cf';
    ctx.font = '700 26px ' + SERIF_FONT;
    ctx.fillText('大', 14, -13);
    ctx.fillText('理', 14, 15);
    ctx.fillText('寺', -14, -13);
    ctx.fillText('印', -14, 15);
    ctx.restore();

    // Small personal seal 「怀英」 below signature
    var pSealX = frameLeft + 6 + 0.5 * colW;
    var pSealY = frameBot - 64;
    ctx.strokeStyle = 'rgba(184, 59, 42, 0.86)';
    ctx.lineWidth = 2.6;
    ctx.strokeRect(pSealX - 18, pSealY - 24, 36, 48);
    ctx.fillStyle = 'rgba(184, 59, 42, 0.88)';
    ctx.font = '700 17px ' + SERIF_FONT;
    ctx.fillText('怀', pSealX, pSealY - 9);
    ctx.fillText('英', pSealX, pSealY + 11);

    var tex = new THREE.CanvasTexture(c);
    markSRGBTexture(THREE, tex);
    tex.needsUpdate = true;
    return tex;
  }

  function createScrollSpiralTexture(THREE) {
    var c = createOffscreenCanvas(256, 256);
    if (!c) return null;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#e5d8bc';
    ctx.fillRect(0, 0, 256, 256);
    var cx = 128;
    var cy = 128;
    ctx.strokeStyle = 'rgba(98, 76, 50, 0.52)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (var a = 0; a < Math.PI * 20; a += 0.12) {
      var r = 18 + (a / (Math.PI * 20)) * 104;
      var x = cx + Math.cos(a) * r;
      var y = cy + Math.sin(a) * r;
      if (a === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // Dark wood center core
    ctx.fillStyle = '#361f16';
    ctx.beginPath();
    ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    ctx.fill();

    var tex = new THREE.CanvasTexture(c);
    markSRGBTexture(THREE, tex);
    tex.needsUpdate = true;
    return tex;
  }

  function createJadeTexture(THREE) {
    var c = createOffscreenCanvas(512, 512);
    if (!c) return null;
    var ctx = c.getContext('2d');
    var rand = mulberry32(697700);

    // Mutton-fat celadon jade base
    var g = ctx.createLinearGradient(0, 0, 512, 512);
    g.addColorStop(0.0, '#dce2d5');
    g.addColorStop(0.45, '#c6d1c2');
    g.addColorStop(1.0, '#aebda9');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle organic jade cloud mottling
    for (var i = 0; i < 42; i++) {
      var x = rand() * 512;
      var y = rand() * 512;
      var r = 35 + rand() * 95;
      var rg = ctx.createRadialGradient(x, y, 4, x, y, r);
      if (rand() > 0.45) {
        rg.addColorStop(0, 'rgba(246, 248, 238, 0.22)');
        rg.addColorStop(1, 'rgba(246, 248, 238, 0)');
      } else {
        rg.addColorStop(0, 'rgba(116, 138, 122, 0.2)');
        rg.addColorStop(1, 'rgba(116, 138, 122, 0)');
      }
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine mineral veins
    ctx.strokeStyle = 'rgba(245, 246, 235, 0.22)';
    ctx.lineWidth = 1.4;
    for (var v = 0; v < 14; v++) {
      var sx = rand() * 512;
      var sy = rand() * 512;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + (rand() - 0.5) * 180, sy + (rand() - 0.5) * 180, sx + (rand() - 0.5) * 240, sy + (rand() - 0.5) * 240);
      ctx.stroke();
    }

    var tex = new THREE.CanvasTexture(c);
    markSRGBTexture(THREE, tex);
    tex.needsUpdate = true;
    return tex;
  }

  function createSealBottomTextures(THREE) {
    var s = 512;
    var c = createOffscreenCanvas(s, s);
    var b = createOffscreenCanvas(s, s);
    if (!c || !b) return { map: null, bumpMap: null };
    var ctx = c.getContext('2d');
    var bctx = b.getContext('2d');
    var rand = mulberry32(700999);

    // Carved jade recessed ground with residual vermilion cinnabar pigment
    ctx.fillStyle = '#cfcfbe';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = 'rgba(184, 59, 42, 0.16)';
    ctx.fillRect(0, 0, s, s);

    bctx.fillStyle = '#2c2c2c';
    bctx.fillRect(0, 0, s, s);

    // Outer raised seal rim in cinnabar vermilion
    var drawSealInk = function (targetCtx, color) {
      targetCtx.strokeStyle = color;
      targetCtx.fillStyle = color;
      targetCtx.lineWidth = 22;
      targetCtx.strokeRect(36, 36, s - 72, s - 72);

      // Inner cruciform archaic grid dividers
      targetCtx.lineWidth = 10;
      targetCtx.beginPath();
      targetCtx.moveTo(s * 0.5, 46);
      targetCtx.lineTo(s * 0.5, s - 46);
      targetCtx.moveTo(46, s * 0.5);
      targetCtx.lineTo(s - 46, s * 0.5);
      targetCtx.stroke();

      // Archaic seal-script layout 「梁国公印」(mirrored like an authentic physical stamp face, or clearly readable with classical square symmetry)
      targetCtx.font = '700 132px ' + SERIF_FONT;
      targetCtx.textAlign = 'center';
      targetCtx.textBaseline = 'middle';
      // Traditional 2x2 imperial seal ordering: top-right 梁, bottom-right 国, top-left 公, bottom-left 印
      targetCtx.fillText('梁', s * 0.72, s * 0.28);
      targetCtx.fillText('国', s * 0.72, s * 0.73);
      targetCtx.fillText('公', s * 0.28, s * 0.28);
      targetCtx.fillText('印', s * 0.28, s * 0.73);
    };

    drawSealInk(ctx, '#b83b2a');
    drawSealInk(bctx, '#f2f2f2');

    // Subtle organic cinnabar paste texture speckles
    for (var i = 0; i < 240; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(140, 32, 20, 0.22)' : 'rgba(235, 224, 204, 0.16)';
      ctx.fillRect(36 + rand() * (s - 72), 36 + rand() * (s - 72), 2 + rand() * 5, 2 + rand() * 4);
    }

    var map = new THREE.CanvasTexture(c);
    markSRGBTexture(THREE, map);
    map.needsUpdate = true;

    var bumpMap = new THREE.CanvasTexture(b);
    bumpMap.needsUpdate = true;

    return { map: map, bumpMap: bumpMap };
  }

  function createPalaceLanternSilkTexture(THREE) {
    var w = 1024;
    var h = 512;
    var c = createOffscreenCanvas(w, h);
    if (!c) return null;
    var ctx = c.getContext('2d');
    var panels = 8;
    var pw = w / panels;
    var virtues = ['明', '正', '清', '廉', '仁', '忠', '慧', '公'];

    // Warm golden glowing translucent Tang silk base
    var bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#c87e34');
    bg.addColorStop(0.18, '#edb861');
    bg.addColorStop(0.5, '#fce19c');
    bg.addColorStop(0.82, '#e8ad54');
    bg.addColorStop(1.0, '#b96e2a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Silk micro-grain
    ctx.strokeStyle = 'rgba(148, 86, 30, 0.08)';
    ctx.lineWidth = 1;
    for (var y = 0; y < h; y += 6) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Paint each of the 8 octagonal lantern facets
    for (var i = 0; i < panels; i++) {
      var x0 = i * pw;
      var cx = x0 + pw * 0.5;

      // Dark rosewood lattice frame edge
      ctx.strokeStyle = '#331a0f';
      ctx.lineWidth = 8;
      ctx.strokeRect(x0 + 4, 14, pw - 8, h - 28);

      // Inner vermilion & gold Tang ornamental border
      ctx.strokeStyle = 'rgba(184, 59, 42, 0.65)';
      ctx.lineWidth = 2.4;
      ctx.strokeRect(x0 + 14, 28, pw - 28, h - 56);

      // Top & bottom cloud fret arches
      ctx.strokeStyle = 'rgba(118, 54, 18, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, 54, 24, 0, Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, h - 54, 24, Math.PI, Math.PI * 2);
      ctx.stroke();

      // Delicate painted ink bamboo/plum twig silhouette in lower half
      ctx.save();
      ctx.strokeStyle = 'rgba(58, 30, 14, 0.42)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(x0 + 22, h - 72);
      ctx.quadraticCurveTo(cx, h - 148, x0 + pw - 24, h - 184);
      ctx.stroke();
      // Plum blossom crimson dots
      ctx.fillStyle = 'rgba(184, 59, 42, 0.68)';
      var blossoms = [
        [x0 + 42, h - 110],
        [cx + 6, h - 142],
        [x0 + pw - 36, h - 170],
        [cx - 14, h - 126]
      ];
      for (var bl = 0; bl < blossoms.length; bl++) {
        ctx.beginPath();
        ctx.arc(blossoms[bl][0], blossoms[bl][1], 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Calligraphic virtue character in center-upper silk panel
      ctx.fillStyle = 'rgba(42, 20, 10, 0.88)';
      ctx.font = '600 62px ' + SERIF_FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(virtues[i % virtues.length], cx, 196);

      // Tiny vermilion seal stamp beneath character
      ctx.fillStyle = 'rgba(184, 59, 42, 0.8)';
      ctx.fillRect(cx - 8, 250, 16, 16);
    }

    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    markSRGBTexture(THREE, tex);
    tex.needsUpdate = true;
    return tex;
  }

  function createPedestalTopTexture(THREE) {
    var s = 512;
    var c = createOffscreenCanvas(s, s);
    if (!c) return null;
    var ctx = c.getContext('2d');
    var cx = s * 0.5;
    var cy = s * 0.5;

    var bg = ctx.createRadialGradient(cx, cy, 12, cx, cy, s * 0.5);
    bg.addColorStop(0.0, '#1e2128');
    bg.addColorStop(0.65, '#13161b');
    bg.addColorStop(1.0, '#0b0d11');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, s, s);

    // Concentric antique gold inlays
    var rings = [228, 212, 168, 124, 72];
    for (var i = 0; i < rings.length; i++) {
      ctx.strokeStyle = i < 2 ? 'rgba(201, 166, 96, 0.6)' : 'rgba(201, 166, 96, 0.28)';
      ctx.lineWidth = i === 0 ? 3 : 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, rings[i], 0, Math.PI * 2);
      ctx.stroke();
    }

    // Octagonal radial hairline spokes
    ctx.strokeStyle = 'rgba(201, 166, 96, 0.24)';
    ctx.lineWidth = 1.4;
    for (var k = 0; k < 8; k++) {
      var a = (k / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 72, cy + Math.sin(a) * 72);
      ctx.lineTo(cx + Math.cos(a) * 212, cy + Math.sin(a) * 212);
      ctx.stroke();
    }

    var tex = new THREE.CanvasTexture(c);
    markSRGBTexture(THREE, tex);
    tex.needsUpdate = true;
    return tex;
  }

  /* =========================================================================
   * 3. Controller 1: window.DiRenjieScene
   *    Full-viewport interactive Tang Ink-Wash & Lantern 3D world
   * ========================================================================= */

  var DEFAULT_THEME = {
    mood: 'imperial-ink',
    bgHex: 0x0d0f13,
    primaryHex: 0xc9a660,
    accentHex: 0xb83b2a,
    fogHex: 0x131820,
    fogDensity: 0.014,
    cameraPos: [0, 2.6, 22],
    cameraTarget: [0, 1.3, -16],
    lanternCount: 12,
    particleSpeed: 0.55,
    mountainTint: 0x26353b,
    symbolChar: '明'
  };

  function normalizeTheme(raw, prev) {
    var base = prev || DEFAULT_THEME;
    var src = (raw && typeof raw === 'object') ? raw : {};
    var camPos = parseVec3(src.cameraPos, base.cameraPos);
    var camTgt = parseVec3(src.cameraTarget, base.cameraTarget);
    // Keep camera smoothly framed within scenic corridor regardless of arbitrary data.js values
    camPos = [
      clamp(camPos[0], -16, 16),
      clamp(camPos[1], -2.5, 16),
      clamp(camPos[2], 11, 42)
    ];
    camTgt = [
      clamp(camTgt[0], -10, 10),
      clamp(camTgt[1], -4, 10),
      clamp(camTgt[2], -36, 2)
    ];

    var sym = (typeof src.symbolChar === 'string' && src.symbolChar.trim().length > 0)
      ? src.symbolChar.trim().charAt(0)
      : base.symbolChar;

    return {
      mood: typeof src.mood === 'string' ? src.mood : base.mood,
      bgHex: parseHexColor(src.bgHex, base.bgHex),
      primaryHex: parseHexColor(src.primaryHex, base.primaryHex),
      accentHex: parseHexColor(src.accentHex, base.accentHex),
      fogHex: parseHexColor(src.fogHex, base.fogHex),
      fogDensity: clamp(
        typeof src.fogDensity === 'number' ? src.fogDensity : base.fogDensity,
        0.004,
        0.036
      ),
      cameraPos: camPos,
      cameraTarget: camTgt,
      lanternCount: clamp(
        typeof src.lanternCount === 'number' ? src.lanternCount : base.lanternCount,
        4,
        18
      ),
      particleSpeed: clamp(
        typeof src.particleSpeed === 'number' ? src.particleSpeed : base.particleSpeed,
        0.1,
        2.0
      ),
      mountainTint: parseHexColor(src.mountainTint, base.mountainTint),
      symbolChar: sym
    };
  }

  function cloneTheme(t) {
    return {
      mood: t.mood,
      bgHex: t.bgHex,
      primaryHex: t.primaryHex,
      accentHex: t.accentHex,
      fogHex: t.fogHex,
      fogDensity: t.fogDensity,
      cameraPos: [t.cameraPos[0], t.cameraPos[1], t.cameraPos[2]],
      cameraTarget: [t.cameraTarget[0], t.cameraTarget[1], t.cameraTarget[2]],
      lanternCount: t.lanternCount,
      particleSpeed: t.particleSpeed,
      mountainTint: t.mountainTint,
      symbolChar: t.symbolChar
    };
  }

  // Shared multi-harmonic Tang shanshui ridge height function
  function mountainRidgeHeight(nx, seed, amplitude) {
    var s1 = Math.sin(nx * 2.1 + seed * 1.7);
    var s2 = Math.sin(nx * 4.7 - seed * 2.3);
    var s3 = Math.sin(nx * 9.3 + seed * 0.9);
    var s4 = Math.sin(nx * 17.5 + seed * 3.1);
    var ridge1 = 1.0 - Math.abs(s1);
    var ridge2 = 1.0 - Math.abs(s2);
    var peak = Math.pow(clamp(ridge1 * 0.62 + ridge2 * 0.38, 0, 1), 1.55);
    var detail = s3 * 0.14 + s4 * 0.05;
    // Slight central valley framing so peaks rise dramatically on flanks & distant center
    var valley = 0.72 + 0.32 * Math.abs(Math.sin(nx * 1.15 + seed));
    return Math.max(0.05, (peak * valley + detail * 0.5 + 0.14)) * amplitude;
  }

  /* --- WebGL Engine for DiRenjieScene --- */
  function createBgWebGLEngine(THREE, canvas, sharedState) {
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance'
      });
      if (!renderer || !renderer.getContext || !renderer.getContext()) {
        if (renderer && renderer.dispose) renderer.dispose();
        return null;
      }
    } catch (_) {
      return null;
    }

    configureRenderer(THREE, renderer);

    var scene = new THREE.Scene();
    var initTheme = sharedState.targetTheme;
    var fog = new THREE.FogExp2(initTheme.fogHex, initTheme.fogDensity);
    scene.fog = fog;

    var camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.5, 220);
    camera.position.set(initTheme.cameraPos[0], initTheme.cameraPos[1], initTheme.cameraPos[2]);
    camera.lookAt(initTheme.cameraTarget[0], initTheme.cameraTarget[1], initTheme.cameraTarget[2]);

    // Lighting
    var hemiLight = new THREE.HemisphereLight(0xd9c7a3, 0x10141c, 0.75);
    scene.add(hemiLight);

    var dirLight = new THREE.DirectionalLight(initTheme.primaryHex, 1.1);
    dirLight.position.set(16, 22, 12);
    scene.add(dirLight);

    var lanternPointLightA = new THREE.PointLight(0xffb75c, 2.0, 36, 1.4);
    lanternPointLightA.position.set(-10, 2, -6);
    scene.add(lanternPointLightA);

    var lanternPointLightB = new THREE.PointLight(0xffaa4c, 1.8, 36, 1.4);
    lanternPointLightB.position.set(11, 3.5, -10);
    scene.add(lanternPointLightB);

    // Smoothly interpolated live theme colors
    var curBgColor = new THREE.Color(initTheme.bgHex);
    var curPrimaryColor = new THREE.Color(initTheme.primaryHex);
    var curAccentColor = new THREE.Color(initTheme.accentHex);
    var curFogColor = new THREE.Color(initTheme.fogHex);
    var curMountainColor = new THREE.Color(initTheme.mountainTint);

    var tgtBgColor = new THREE.Color(initTheme.bgHex);
    var tgtPrimaryColor = new THREE.Color(initTheme.primaryHex);
    var tgtAccentColor = new THREE.Color(initTheme.accentHex);
    var tgtFogColor = new THREE.Color(initTheme.fogHex);
    var tgtMountainColor = new THREE.Color(initTheme.mountainTint);

    var curFogDensity = initTheme.fogDensity;
    var curLanternCount = initTheme.lanternCount;
    var curParticleSpeed = initTheme.particleSpeed;
    var curCamPos = new THREE.Vector3(initTheme.cameraPos[0], initTheme.cameraPos[1], initTheme.cameraPos[2]);
    var curCamTgt = new THREE.Vector3(initTheme.cameraTarget[0], initTheme.cameraTarget[1], initTheme.cameraTarget[2]);

    // 1. Subtle Atmospheric Sky Horizon Glow Plane (preserves alpha transparency)
    var skyGeo = new THREE.PlaneGeometry(260, 120, 1, 1);
    var skyUniforms = {
      uBgColor: { value: curBgColor.clone() },
      uFogColor: { value: curFogColor.clone() },
      uPrimaryColor: { value: curPrimaryColor.clone() },
      uTime: { value: 0 }
    };
    var skyMat = new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: [
        'varying vec2 vUv;',
        'void main() {',
        '  vUv = uv;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uBgColor;',
        'uniform vec3 uFogColor;',
        'uniform vec3 uPrimaryColor;',
        'uniform float uTime;',
        'varying vec2 vUv;',
        'void main() {',
        '  float horizon = exp(-pow((vUv.y - 0.34) * 3.4, 2.0));',
        '  vec2 moonPos = vec2(0.68, 0.62);',
        '  float moonDist = length((vUv - moonPos) * vec2(1.65, 1.0));',
        '  float moonHalo = exp(-moonDist * 3.6) * 0.42;',
        '  vec3 col = mix(uBgColor, uFogColor, 0.55);',
        '  col = mix(col, uPrimaryColor, moonHalo * 0.48 + horizon * 0.14);',
        '  float edgeFade = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);',
        '  float alpha = clamp((horizon * 0.46 + moonHalo * 0.55) * edgeFade, 0.0, 0.72);',
        '  gl_FragColor = vec4(col, alpha);',
        '}'
      ].join('\n')
    });
    var skyMesh = new THREE.Mesh(skyGeo, skyMat);
    skyMesh.position.set(0, 6, -108);
    scene.add(skyMesh);

    // 2. Layered Tang Ink-Wash Mountain Ranges (5 depth ribbons)
    var mountainGroup = new THREE.Group();
    scene.add(mountainGroup);

    var mountainConfigs = [
      { z: -20, y: -9.8, width: 105, height: 15.5, amp: 8.4, seed: 1.15, depthMix: 0.16, rimStrength: 0.42, opacity: 0.92, parallax: 1.0 },
      { z: -34, y: -9.0, width: 135, height: 19.5, amp: 11.4, seed: 2.85, depthMix: 0.34, rimStrength: 0.36, opacity: 0.84, parallax: 0.75 },
      { z: -50, y: -8.0, width: 168, height: 24.0, amp: 14.5, seed: 4.6,  depthMix: 0.52, rimStrength: 0.30, opacity: 0.74, parallax: 0.52 },
      { z: -68, y: -6.8, width: 205, height: 29.0, amp: 17.8, seed: 6.3,  depthMix: 0.70, rimStrength: 0.24, opacity: 0.62, parallax: 0.34 },
      { z: -88, y: -5.4, width: 245, height: 34.5, amp: 21.0, seed: 8.7,  depthMix: 0.86, rimStrength: 0.18, opacity: 0.48, parallax: 0.20 }
    ];

    var mountainLayers = [];
    var mountainVert = [
      'varying vec2 vUv;',
      'varying float vCrest;',
      'varying float vDepth;',
      'void main() {',
      '  vUv = uv;',
      '  vCrest = uv.y;',
      '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
      '  vDepth = -mvPos.z;',
      '  gl_Position = projectionMatrix * mvPos;',
      '}'
    ].join('\n');

    var mountainFrag = [
      'uniform vec3 uMountainColor;',
      'uniform vec3 uBgColor;',
      'uniform vec3 uFogColor;',
      'uniform vec3 uPrimaryColor;',
      'uniform float uFogDensity;',
      'uniform float uDepthMix;',
      'uniform float uRimStrength;',
      'uniform float uOpacity;',
      'uniform float uTime;',
      'varying vec2 vUv;',
      'varying float vCrest;',
      'varying float vDepth;',
      'void main() {',
      '  // Subtle Xuan-paper ink-wash horizontal brush grain',
      '  float brush = sin(vUv.x * 48.0 + sin(vUv.y * 14.0) * 1.4) * 0.035 + sin(vUv.x * 115.0 + vUv.y * 28.0) * 0.018;',
      '  float crestGrad = smoothstep(0.18, 0.96, vCrest);',
      '  vec3 deepInk = mix(uBgColor * 0.65, uMountainColor * 0.58, 0.5);',
      '  vec3 ridgeInk = mix(uMountainColor, uFogColor, uDepthMix * 0.62);',
      '  vec3 col = mix(deepInk, ridgeInk, crestGrad) + brush;',
      '  // Delicate golden moonlight/dawn rim along mountain ridge crests',
      '  float rim = smoothstep(0.86, 1.0, vCrest);',
      '  col += uPrimaryColor * rim * uRimStrength * 0.58;',
      '  // Distance exponential-squared fog blend',
      '  float f = uFogDensity * vDepth;',
      '  float fogFactor = 1.0 - exp(-f * f);',
      '  col = mix(col, uFogColor, clamp(fogFactor * 0.86, 0.0, 0.92));',
      '  // Soft lower-valley mist dissolution (留白水墨)',
      '  float mistFade = smoothstep(0.0, 0.34 + 0.05 * sin(vUv.x * 12.0 + uTime * 0.14), vUv.y);',
      '  float sideFade = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x);',
      '  float alpha = mistFade * sideFade * uOpacity * (1.0 - clamp(fogFactor * 0.45, 0.0, 0.6));',
      '  if (alpha < 0.005) discard;',
      '  gl_FragColor = vec4(col, alpha);',
      '}'
    ].join('\n');

    for (var mi = 0; mi < mountainConfigs.length; mi++) {
      var mc = mountainConfigs[mi];
      var segX = 110;
      var segY = 10;
      var geom = new THREE.PlaneGeometry(mc.width, mc.height, segX, segY);
      var posAttr = geom.attributes.position;
      for (var vi = 0; vi < posAttr.count; vi++) {
        var px = posAttr.getX(vi);
        var py = posAttr.getY(vi);
        var u = (px / mc.width) + 0.5;
        var v = (py / mc.height) + 0.5;
        var ridgeH = mountainRidgeHeight((u - 0.5) * 3.8, mc.seed, mc.amp);
        // Bottom edge sits flat in valley mist; upper rows follow mountain crestline
        var newY = -mc.height * 0.5 + v * (mc.height * 0.35 + ridgeH);
        var zRipple = Math.sin(u * 19.0 + mc.seed) * 1.6 * v;
        posAttr.setY(vi, newY);
        posAttr.setZ(vi, zRipple);
      }
      posAttr.needsUpdate = true;
      geom.computeVertexNormals();

      var mat = new THREE.ShaderMaterial({
        uniforms: {
          uMountainColor: { value: curMountainColor.clone() },
          uBgColor: { value: curBgColor.clone() },
          uFogColor: { value: curFogColor.clone() },
          uPrimaryColor: { value: curPrimaryColor.clone() },
          uFogDensity: { value: curFogDensity },
          uDepthMix: { value: mc.depthMix },
          uRimStrength: { value: mc.rimStrength },
          uOpacity: { value: mc.opacity },
          uTime: { value: 0 }
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: mountainVert,
        fragmentShader: mountainFrag
      });

      var mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(0, mc.y, mc.z);
      mesh.renderOrder = mi + 1;
      mountainGroup.add(mesh);
      mountainLayers.push({ mesh: mesh, mat: mat, cfg: mc });
    }

    // 3. Subtle Rotating Gilded Tang Astronomical / Auspicious Ring (浑天云纹金环)
    var astroGroup = new THREE.Group();
    astroGroup.position.set(9.2, 6.2, -27);
    scene.add(astroGroup);

    var goldRingMat = new THREE.MeshStandardMaterial({
      color: 0xc9a660,
      emissive: 0x5c4218,
      emissiveIntensity: 0.45,
      metalness: 0.82,
      roughness: 0.3,
      transparent: true,
      opacity: 0.72
    });

    var outerRing = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.045, 10, 96), goldRingMat);
    astroGroup.add(outerRing);

    var innerMeridianRing = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.03, 10, 84), goldRingMat);
    innerMeridianRing.rotation.x = 0.55;
    innerMeridianRing.rotation.y = 0.35;
    astroGroup.add(innerMeridianRing);

    var thirdRing = new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.024, 8, 72), goldRingMat);
    thirdRing.rotation.x = -0.7;
    thirdRing.rotation.y = 0.4;
    astroGroup.add(thirdRing);

    // 24 subtle golden degree ticks on outer ring
    var tickGeo = new THREE.BoxGeometry(0.05, 0.38, 0.04);
    for (var ti = 0; ti < 24; ti++) {
      var tAng = (ti / 24) * Math.PI * 2;
      var tick = new THREE.Mesh(tickGeo, goldRingMat);
      tick.position.set(Math.cos(tAng) * 6.8, Math.sin(tAng) * 6.8, 0);
      tick.rotation.z = tAng - Math.PI * 0.5;
      outerRing.add(tick);
    }

    // Cloud-scroll etched flat halo disc
    var motifTex = createAstronomicalRingTexture(THREE);
    var motifMat = new THREE.MeshBasicMaterial({
      map: motifTex,
      color: 0xe6c47f,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    var motifDisc = new THREE.Mesh(new THREE.PlaneGeometry(13.2, 13.2), motifMat);
    astroGroup.add(motifDisc);

    // Center archaic calligraphy symbol medallion (updates smoothly with eraTheme.symbolChar)
    var symCanvas = createOffscreenCanvas(256, 256);
    drawSymbolMedallionCanvas(symCanvas, initTheme.symbolChar);
    var symTex = symCanvas ? new THREE.CanvasTexture(symCanvas) : null;
    if (symTex) markSRGBTexture(THREE, symTex);
    var symMat = new THREE.MeshBasicMaterial({
      map: symTex,
      color: 0xf2d99d,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    var symPlane = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 5.6), symMat);
    astroGroup.add(symPlane);

    var activeSymbolChar = initTheme.symbolChar;
    var pendingSymbolChar = initTheme.symbolChar;
    var symbolFade = 1.0;

    // 4. Atmospheric Ink Mist Sprites (水墨流云)
    var mistGroup = new THREE.Group();
    scene.add(mistGroup);
    var mistTex = createMistTexture(THREE);
    var mistRand = mulberry32(630420);
    var mistSprites = [];
    for (var ms = 0; ms < 16; ms++) {
      var mMat = new THREE.SpriteMaterial({
        map: mistTex,
        color: curFogColor.clone(),
        transparent: true,
        opacity: 0.14 + mistRand() * 0.14,
        depthWrite: false
      });
      var sp = new THREE.Sprite(mMat);
      var mDepth = -14 - mistRand() * 58;
      var mScale = 22 + mistRand() * 34;
      sp.scale.set(mScale * 1.9, mScale * 0.72, 1);
      sp.position.set(
        (mistRand() - 0.5) * 86,
        -6.8 + mistRand() * 7.5,
        mDepth
      );
      mistGroup.add(sp);
      mistSprites.push({
        sprite: sp,
        mat: mMat,
        baseX: sp.position.x,
        baseY: sp.position.y,
        baseOpacity: mMat.opacity,
        speed: (0.28 + mistRand() * 0.42) * (mistRand() > 0.5 ? 1 : -1),
        phase: mistRand() * Math.PI * 2
      });
    }

    // 5. Floating Tang Palace Lanterns (18 pooled lanterns; smooth count interpolation)
    var lanternGroup = new THREE.Group();
    scene.add(lanternGroup);

    var lanternSilkTex = createAmbientLanternSilkTexture(THREE);
    var glowTex = createGlowTexture(THREE);

    var sharedLanternBodyGeo = new THREE.CylinderGeometry(0.46, 0.35, 0.92, 6, 1, false);
    var sharedLanternCapGeo = new THREE.ConeGeometry(0.62, 0.28, 6);
    var sharedLanternBaseGeo = new THREE.CylinderGeometry(0.40, 0.28, 0.16, 6);
    var sharedLanternRimGeo = new THREE.TorusGeometry(0.45, 0.032, 6, 18);
    sharedLanternRimGeo.rotateX(Math.PI * 0.5);
    var sharedTasselCordGeo = new THREE.CylinderGeometry(0.018, 0.036, 0.58, 5);
    var sharedTasselBeadGeo = new THREE.SphereGeometry(0.065, 8, 6);

    // Curated positions framing left, right, and deep vistas without crowding center copy
    var lanternRand = mulberry32(686700);
    var lanternSlots = [
      [-12.5,  5.6,   4.5],
      [ 12.8,  6.8,   2.5],
      [ -9.4,  1.6,  -3.5],
      [ 10.2,  2.2,  -5.0],
      [-16.2,  8.6,  -8.0],
      [ 16.8,  4.2,  -9.5],
      [ -5.8,  9.2, -12.5],
      [  6.2,  0.4, -14.0],
      [-14.0, -0.8, -16.0],
      [ 14.8,  9.6, -17.5],
      [ -1.8,  8.2, -20.5],
      [ 19.2,  2.4, -19.0],
      [-19.8,  5.2, -21.5],
      [  4.4, 10.6, -24.0],
      [-10.4, 10.2, -26.0],
      [ 11.8, -1.2, -23.5],
      [-17.0,  1.2, -28.5],
      [ 17.5,  8.0, -29.0]
    ];

    var lanterns = [];
    for (var li = 0; li < lanternSlots.length; li++) {
      var lGroup = new THREE.Group();
      var slot = lanternSlots[li];
      var lScale = 0.72 + lanternRand() * 0.44;
      lGroup.scale.setScalar(lScale);

      var bodyMat = new THREE.MeshStandardMaterial({
        map: lanternSilkTex,
        color: 0xffd280,
        emissive: 0xe69535,
        emissiveIntensity: 0.95,
        roughness: 0.65,
        metalness: 0.08,
        transparent: true,
        opacity: 0.94
      });
      var capMat = new THREE.MeshStandardMaterial({
        color: 0x261610,
        roughness: 0.7,
        metalness: 0.25,
        transparent: true,
        opacity: 0.96
      });
      var rimMat = new THREE.MeshStandardMaterial({
        color: 0xd4aa5a,
        emissive: 0x523612,
        emissiveIntensity: 0.4,
        metalness: 0.8,
        roughness: 0.32,
        transparent: true,
        opacity: 0.96
      });
      var body = new THREE.Mesh(sharedLanternBodyGeo, bodyMat);
      lGroup.add(body);

      var topCap = new THREE.Mesh(sharedLanternCapGeo, capMat);
      topCap.position.y = 0.56;
      lGroup.add(topCap);

      var botBase = new THREE.Mesh(sharedLanternBaseGeo, capMat);
      botBase.position.y = -0.51;
      lGroup.add(botBase);

      var topRim = new THREE.Mesh(sharedLanternRimGeo, rimMat);
      topRim.position.y = 0.44;
      lGroup.add(topRim);

      var botRim = new THREE.Mesh(sharedLanternRimGeo, rimMat);
      botRim.scale.setScalar(0.8);
      botRim.position.y = -0.44;
      lGroup.add(botRim);

      // Hanging tassel pivot
      var tasselPivot = new THREE.Group();
      tasselPivot.position.y = -0.58;
      var tasselMat = new THREE.MeshStandardMaterial({
        color: 0xb83b2a,
        emissive: 0x4a120a,
        emissiveIntensity: 0.35,
        roughness: 0.8,
        transparent: true,
        opacity: 0.95
      });
      var bead = new THREE.Mesh(sharedTasselBeadGeo, rimMat);
      bead.position.y = -0.05;
      tasselPivot.add(bead);
      var cord = new THREE.Mesh(sharedTasselCordGeo, tasselMat);
      cord.position.y = -0.34;
      tasselPivot.add(cord);
      lGroup.add(tasselPivot);

      // Warm additive candle halo sprite
      var haloMat = new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xffbe63,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      var halo = new THREE.Sprite(haloMat);
      halo.scale.set(3.4, 3.4, 1);
      lGroup.add(halo);

      lGroup.position.set(slot[0], slot[1], slot[2]);
      lanternGroup.add(lGroup);

      lanterns.push({
        index: li,
        group: lGroup,
        tassel: tasselPivot,
        bodyMat: bodyMat,
        capMat: capMat,
        rimMat: rimMat,
        tasselMat: tasselMat,
        halo: halo,
        haloMat: haloMat,
        baseX: slot[0],
        baseY: slot[1],
        baseZ: slot[2],
        baseScale: lScale,
        phase: lanternRand() * Math.PI * 2,
        bobSpeed: 0.45 + lanternRand() * 0.4,
        bobAmp: 0.45 + lanternRand() * 0.55,
        driftSpeed: 0.16 + lanternRand() * 0.22,
        swayX: 0,
        swayY: 0,
        impulseX: 0,
        impulseY: 0
      });
    }

    // 6. Drifting Golden Calligraphy-Dust Embers (240 particles)
    var emberCount = 240;
    var emberRand = mulberry32(630999);
    var emberPositions = new Float32Array(emberCount * 3);
    var emberSeeds = new Float32Array(emberCount * 3); // [phase, size, isAccent]

    for (var ei = 0; ei < emberCount; ei++) {
      emberPositions[ei * 3]     = (emberRand() - 0.5) * 58;
      emberPositions[ei * 3 + 1] = (emberRand() - 0.5) * 28;
      emberPositions[ei * 3 + 2] = -3 - emberRand() * 52;

      emberSeeds[ei * 3]     = emberRand() * Math.PI * 2;
      emberSeeds[ei * 3 + 1] = 2.4 + emberRand() * 5.2;
      emberSeeds[ei * 3 + 2] = emberRand() > 0.84 ? 1.0 : 0.0;
    }

    var emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPositions, 3));
    emberGeo.setAttribute('aSeed', new THREE.BufferAttribute(emberSeeds, 3));

    var emberUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: getDpr() },
      uPrimaryColor: { value: curPrimaryColor.clone() },
      uAccentColor: { value: curAccentColor.clone() }
    };

    var emberMat = new THREE.ShaderMaterial({
      uniforms: emberUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: [
        'attribute vec3 aSeed;',
        'uniform float uTime;',
        'uniform float uPixelRatio;',
        'varying float vTwinkle;',
        'varying float vAccent;',
        'void main() {',
        '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
        '  float dist = max(2.0, -mvPos.z);',
        '  vTwinkle = 0.55 + 0.45 * sin(uTime * 1.9 + aSeed.x);',
        '  vAccent = aSeed.z;',
        '  gl_PointSize = clamp((aSeed.y * uPixelRatio * 24.0) / dist, 1.8, 22.0);',
        '  gl_Position = projectionMatrix * mvPos;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uPrimaryColor;',
        'uniform vec3 uAccentColor;',
        'varying float vTwinkle;',
        'varying float vAccent;',
        'void main() {',
        '  float d = length(gl_PointCoord - vec2(0.5));',
        '  if (d > 0.5) discard;',
        '  float core = smoothstep(0.5, 0.04, d);',
        '  vec3 col = mix(uPrimaryColor, uAccentColor, vAccent * 0.72);',
        '  col = mix(col, vec3(1.0, 0.94, 0.82), core * 0.45);',
        '  gl_FragColor = vec4(col, core * core * vTwinkle * 0.78);',
        '}'
      ].join('\n')
    });
    var emberPoints = new THREE.Points(emberGeo, emberMat);
    scene.add(emberPoints);

    // 7. Interactive Click Ripple Rings + Gilded Ink Ember Bursts Pool
    var rippleGroup = new THREE.Group();
    scene.add(rippleGroup);

    var ripplePool = [];
    var sharedRippleGeo = new THREE.RingGeometry(0.84, 1.0, 48);
    var sharedInnerRippleGeo = new THREE.RingGeometry(0.56, 0.62, 48);

    for (var ri = 0; ri < 4; ri++) {
      var rGrp = new THREE.Group();
      rGrp.visible = false;
      var rMatOuter = new THREE.MeshBasicMaterial({
        color: 0xdab66b,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      var rMatInner = new THREE.MeshBasicMaterial({
        color: 0xf4dca4,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      rGrp.add(new THREE.Mesh(sharedRippleGeo, rMatOuter));
      rGrp.add(new THREE.Mesh(sharedInnerRippleGeo, rMatInner));
      rippleGroup.add(rGrp);
      ripplePool.push({
        group: rGrp,
        matOuter: rMatOuter,
        matInner: rMatInner,
        age: 10,
        duration: 1.75
      });
    }
    var nextRippleIdx = 0;

    // Ripple burst sparks (48 pooled points)
    var burstCount = 48;
    var burstPos = new Float32Array(burstCount * 3);
    var burstVel = new Float32Array(burstCount * 3);
    var burstLife = new Float32Array(burstCount);
    var burstGeo = new THREE.BufferGeometry();
    burstGeo.setAttribute('position', new THREE.BufferAttribute(burstPos, 3));
    burstGeo.setAttribute('aLife', new THREE.BufferAttribute(burstLife, 1));
    var burstUniforms = {
      uPixelRatio: { value: getDpr() },
      uPrimaryColor: { value: curPrimaryColor.clone() },
      uAccentColor: { value: curAccentColor.clone() }
    };
    var burstMat = new THREE.ShaderMaterial({
      uniforms: burstUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: [
        'attribute float aLife;',
        'uniform float uPixelRatio;',
        'varying float vLife;',
        'void main() {',
        '  vLife = aLife;',
        '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
        '  float dist = max(2.0, -mvPos.z);',
        '  gl_PointSize = clamp((aLife * 11.0 * uPixelRatio * 20.0) / dist, 0.0, 26.0);',
        '  gl_Position = projectionMatrix * mvPos;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uPrimaryColor;',
        'uniform vec3 uAccentColor;',
        'varying float vLife;',
        'void main() {',
        '  if (vLife <= 0.01) discard;',
        '  float d = length(gl_PointCoord - vec2(0.5));',
        '  if (d > 0.5) discard;',
        '  float g = smoothstep(0.5, 0.05, d);',
        '  vec3 col = mix(uAccentColor, uPrimaryColor, vLife);',
        '  gl_FragColor = vec4(col * 1.25, g * g * vLife);',
        '}'
      ].join('\n')
    });
    var burstPoints = new THREE.Points(burstGeo, burstMat);
    scene.add(burstPoints);
    var nextBurstSlot = 0;

    function spawnRipple(normX, normY) {
      var nx = clamp(normX, -1, 1);
      var ny = clamp(normY, -1, 1);

      // Project normalized screen coordinate onto a depth plane ~20 units ahead of camera
      var vec = new THREE.Vector3(nx, ny, 0.5);
      vec.unproject(camera);
      var dir = vec.sub(camera.position).normalize();
      var worldPoint = camera.position.clone().add(dir.multiplyScalar(20));

      var rp = ripplePool[nextRippleIdx];
      nextRippleIdx = (nextRippleIdx + 1) % ripplePool.length;
      rp.group.position.copy(worldPoint);
      rp.group.lookAt(camera.position);
      rp.group.scale.setScalar(0.2);
      rp.group.visible = true;
      rp.age = 0;

      // Spawn 16 golden ember sparks radiating softly from impact
      for (var s = 0; s < 16; s++) {
        var idx = nextBurstSlot;
        nextBurstSlot = (nextBurstSlot + 1) % burstCount;
        var ang = (s / 16) * Math.PI * 2 + Math.random() * 0.35;
        var spd = 1.6 + Math.random() * 2.8;
        burstPos[idx * 3]     = worldPoint.x;
        burstPos[idx * 3 + 1] = worldPoint.y;
        burstPos[idx * 3 + 2] = worldPoint.z;
        burstVel[idx * 3]     = Math.cos(ang) * spd;
        burstVel[idx * 3 + 1] = Math.sin(ang) * spd + 0.55;
        burstVel[idx * 3 + 2] = (Math.random() - 0.5) * 1.4;
        burstLife[idx]        = 0.85 + Math.random() * 0.25;
      }
      burstGeo.attributes.position.needsUpdate = true;
      burstGeo.attributes.aLife.needsUpdate = true;

      // Subtle breeze sway impulse to lanterns
      for (var k = 0; k < lanterns.length; k++) {
        var ln = lanterns[k];
        var dx = ln.group.position.x - worldPoint.x;
        var dy = ln.group.position.y - worldPoint.y;
        var distSq = dx * dx + dy * dy + 16;
        var push = 18 / distSq;
        ln.impulseX += clamp(dx * push * 0.28, -1.6, 1.6);
        ln.impulseY += clamp(dy * push * 0.18 + 0.25, -1.0, 1.2);
      }
    }

    function resize(width, height) {
      var w = Math.max(1, width);
      var h = Math.max(1, height);
      var dpr = getDpr();
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      emberUniforms.uPixelRatio.value = dpr;
      burstUniforms.uPixelRatio.value = dpr;
    }

    var simTime = 0;
    var smoothScroll = sharedState.scrollProgress;
    var smoothPtrX = 0;
    var smoothPtrY = 0;
    var lookTarget = new THREE.Vector3();

    function update(dt) {
      var motionScale = sharedState.motionEnabled ? 1.0 : 0.08;
      simTime += dt * motionScale;

      var theme = sharedState.targetTheme;
      tgtBgColor.setHex(theme.bgHex);
      tgtPrimaryColor.setHex(theme.primaryHex);
      tgtAccentColor.setHex(theme.accentHex);
      tgtFogColor.setHex(theme.fogHex);
      tgtMountainColor.setHex(theme.mountainTint);

      var themeLerp = dampFactor(2.4, dt);
      curBgColor.lerp(tgtBgColor, themeLerp);
      curPrimaryColor.lerp(tgtPrimaryColor, themeLerp);
      curAccentColor.lerp(tgtAccentColor, themeLerp);
      curFogColor.lerp(tgtFogColor, themeLerp);
      curMountainColor.lerp(tgtMountainColor, themeLerp);

      curFogDensity = lerp(curFogDensity, theme.fogDensity, themeLerp);
      curLanternCount = lerp(curLanternCount, theme.lanternCount, dampFactor(2.0, dt));
      curParticleSpeed = lerp(curParticleSpeed, theme.particleSpeed, themeLerp);

      fog.color.copy(curFogColor);
      fog.density = curFogDensity;
      dirLight.color.copy(curPrimaryColor);

      // Smoothly interpolate scroll & pointer parallax
      var ctrlLerp = dampFactor(sharedState.motionEnabled ? 4.2 : 2.6, dt);
      smoothScroll = lerp(smoothScroll, sharedState.scrollProgress, ctrlLerp);
      smoothPtrX = lerp(smoothPtrX, sharedState.pointerX, ctrlLerp);
      smoothPtrY = lerp(smoothPtrY, sharedState.pointerY, ctrlLerp);

      // Smooth era camera vantage + scroll elevation/dolly + pointer parallax
      var camLerp = dampFactor(1.9, dt);
      curCamPos.x = lerp(curCamPos.x, theme.cameraPos[0], camLerp);
      curCamPos.y = lerp(curCamPos.y, theme.cameraPos[1], camLerp);
      curCamPos.z = lerp(curCamPos.z, theme.cameraPos[2], camLerp);

      curCamTgt.x = lerp(curCamTgt.x, theme.cameraTarget[0], camLerp);
      curCamTgt.y = lerp(curCamTgt.y, theme.cameraTarget[1], camLerp);
      curCamTgt.z = lerp(curCamTgt.z, theme.cameraTarget[2], camLerp);

      var scrollAngle = (smoothScroll - 0.5) * 0.24;
      var scrollElev = (0.5 - smoothScroll) * 3.2;
      var scrollDolly = Math.sin(smoothScroll * Math.PI) * -3.4;

      camera.position.set(
        curCamPos.x + Math.sin(scrollAngle) * 5.2 + smoothPtrX * 1.85,
        curCamPos.y + scrollElev - smoothPtrY * 1.05 + Math.sin(simTime * 0.28) * 0.18,
        curCamPos.z + scrollDolly
      );
      lookTarget.set(
        curCamTgt.x + smoothPtrX * 0.65,
        curCamTgt.y + scrollElev * 0.35 - smoothPtrY * 0.45,
        curCamTgt.z
      );
      camera.lookAt(lookTarget);

      // Update atmospheric sky backdrop
      skyUniforms.uBgColor.value.copy(curBgColor);
      skyUniforms.uFogColor.value.copy(curFogColor);
      skyUniforms.uPrimaryColor.value.copy(curPrimaryColor);
      skyUniforms.uTime.value = simTime;

      // Update mountain layers
      for (var mi = 0; mi < mountainLayers.length; mi++) {
        var ml = mountainLayers[mi];
        ml.mat.uniforms.uMountainColor.value.copy(curMountainColor);
        ml.mat.uniforms.uBgColor.value.copy(curBgColor);
        ml.mat.uniforms.uFogColor.value.copy(curFogColor);
        ml.mat.uniforms.uPrimaryColor.value.copy(curPrimaryColor);
        ml.mat.uniforms.uFogDensity.value = curFogDensity;
        ml.mat.uniforms.uTime.value = simTime;

        ml.mesh.position.x = -smoothPtrX * 2.2 * ml.cfg.parallax + (smoothScroll - 0.5) * 4.5 * ml.cfg.parallax;
        ml.mesh.position.y = ml.cfg.y + (smoothScroll - 0.5) * 2.4 * ml.cfg.parallax;
      }

      // Update gilded Tang astronomical ring & cross-fading calligraphy symbol
      astroGroup.position.x = 9.2 - smoothPtrX * 1.2 - (smoothScroll - 0.5) * 2.6;
      astroGroup.position.y = 6.2 + smoothPtrY * 0.65 - (smoothScroll - 0.5) * 1.8;
      outerRing.rotation.z = simTime * 0.065;
      innerMeridianRing.rotation.z = -simTime * 0.09;
      innerMeridianRing.rotation.y = 0.35 + Math.sin(simTime * 0.18) * 0.25;
      thirdRing.rotation.x = -0.7 + Math.cos(simTime * 0.14) * 0.18;
      thirdRing.rotation.z = simTime * 0.11;
      motifDisc.rotation.z = -simTime * 0.04;
      goldRingMat.color.copy(curPrimaryColor);
      motifMat.color.copy(curPrimaryColor);

      if (theme.symbolChar !== pendingSymbolChar) {
        pendingSymbolChar = theme.symbolChar;
      }
      if (pendingSymbolChar !== activeSymbolChar) {
        symbolFade -= dt * 2.4;
        if (symbolFade <= 0) {
          symbolFade = 0;
          activeSymbolChar = pendingSymbolChar;
          drawSymbolMedallionCanvas(symCanvas, activeSymbolChar);
          if (symTex) symTex.needsUpdate = true;
        }
      } else if (symbolFade < 1) {
        symbolFade = Math.min(1, symbolFade + dt * 1.8);
      }
      symMat.opacity = 0.42 * symbolFade;
      symMat.color.copy(curPrimaryColor);

      // Update mist sprites
      for (var ms = 0; ms < mistSprites.length; ms++) {
        var m = mistSprites[ms];
        m.sprite.position.x += m.speed * dt * motionScale;
        if (m.sprite.position.x > 48) m.sprite.position.x = -48;
        if (m.sprite.position.x < -48) m.sprite.position.x = 48;
        m.sprite.position.y = m.baseY + Math.sin(simTime * 0.24 + m.phase) * 0.55;
        m.mat.color.copy(curFogColor).lerp(curMountainColor, 0.35);
        m.mat.opacity = m.baseOpacity * (0.82 + 0.18 * Math.sin(simTime * 0.32 + m.phase));
      }

      // Update floating Tang palace lanterns
      var ptrWorldX = smoothPtrX * 16;
      var ptrWorldY = smoothPtrY * 9;
      var swayDecay = Math.exp(-3.2 * dt);

      for (var li = 0; li < lanterns.length; li++) {
        var ln = lanterns[li];
        var vis = smoothstep(ln.index - 0.6, ln.index + 0.6, curLanternCount);
        ln.group.visible = vis > 0.01;
        if (!ln.group.visible) continue;

        ln.impulseX *= swayDecay;
        ln.impulseY *= swayDecay;

        // Gentle pointer avoidance sway
        var dx = ln.baseX - ptrWorldX;
        var dy = ln.baseY - ptrWorldY;
        var dist = Math.sqrt(dx * dx + dy * dy + 14);
        var push = sharedState.motionEnabled ? (3.2 / dist) : 0.4 / dist;
        var targetSwayX = (dx / dist) * push * 1.45 + ln.impulseX;
        var targetSwayY = (dy / dist) * push * 0.9 + ln.impulseY;
        var sDamp = dampFactor(3.6, dt);
        ln.swayX = lerp(ln.swayX, targetSwayX, sDamp);
        ln.swayY = lerp(ln.swayY, targetSwayY, sDamp);

        var bob = Math.sin(simTime * ln.bobSpeed + ln.phase) * ln.bobAmp;
        var drift = Math.cos(simTime * ln.driftSpeed + ln.phase) * 0.72;

        ln.group.position.set(
          ln.baseX + drift + ln.swayX,
          ln.baseY + bob + ln.swayY + (smoothScroll - 0.5) * 1.6,
          ln.baseZ
        );
        ln.group.rotation.y = simTime * 0.22 + ln.phase;
        ln.group.rotation.z = clamp(-ln.swayX * 0.12 + Math.sin(simTime * 0.7 + ln.phase) * 0.04, -0.32, 0.32);
        ln.tassel.rotation.z = -ln.group.rotation.z * 1.5 + Math.sin(simTime * 1.5 + ln.phase) * 0.09;

        var flicker = 0.88 + 0.12 * Math.sin(simTime * 3.8 + ln.phase * 2.1);
        ln.group.scale.setScalar(ln.baseScale * (0.25 + 0.75 * vis));
        ln.bodyMat.opacity = 0.94 * vis;
        ln.bodyMat.emissive.copy(curPrimaryColor).lerp(curAccentColor, 0.28);
        ln.bodyMat.emissiveIntensity = (0.78 + 0.34 * flicker) * vis;
        ln.capMat.opacity = 0.96 * vis;
        ln.rimMat.opacity = 0.96 * vis;
        ln.tasselMat.opacity = 0.92 * vis;
        ln.haloMat.color.copy(curPrimaryColor);
        ln.haloMat.opacity = 0.46 * flicker * vis;

        if (li === 0) {
          lanternPointLightA.position.copy(ln.group.position);
          lanternPointLightA.color.copy(curPrimaryColor);
          lanternPointLightA.intensity = 2.0 * flicker * vis;
        } else if (li === 1) {
          lanternPointLightB.position.copy(ln.group.position);
          lanternPointLightB.color.copy(curPrimaryColor).lerp(curAccentColor, 0.25);
          lanternPointLightB.intensity = 1.8 * flicker * vis;
        }
      }

      // Update drifting golden calligraphy-dust embers
      var ePos = emberGeo.attributes.position.array;
      var eSpd = curParticleSpeed * dt * motionScale;
      for (var ei = 0; ei < emberCount; ei++) {
        var eIdx = ei * 3;
        var phase = emberSeeds[eIdx];
        ePos[eIdx]     += Math.sin(simTime * 0.55 + phase) * 0.52 * eSpd;
        ePos[eIdx + 1] += (0.82 + 0.35 * Math.cos(phase)) * eSpd;
        if (ePos[eIdx + 1] > 15) {
          ePos[eIdx + 1] = -14;
          ePos[eIdx] = (Math.sin(phase * 17.3 + simTime) * 0.5) * 56;
        }
      }
      emberGeo.attributes.position.needsUpdate = true;
      emberUniforms.uTime.value = simTime;
      emberUniforms.uPrimaryColor.value.copy(curPrimaryColor);
      emberUniforms.uAccentColor.value.copy(curAccentColor);

      // Update active ripples & ember bursts
      for (var ri = 0; ri < ripplePool.length; ri++) {
        var rp = ripplePool[ri];
        if (rp.age < rp.duration) {
          rp.age += dt;
          var p = clamp(rp.age / rp.duration, 0, 1);
          var ease = 1 - Math.pow(1 - p, 3);
          rp.group.scale.setScalar(0.25 + ease * 6.8);
          rp.matOuter.color.copy(curPrimaryColor);
          rp.matInner.color.copy(curPrimaryColor).lerp(curAccentColor, 0.35);
          rp.matOuter.opacity = (1 - p) * (1 - p) * 0.72;
          rp.matInner.opacity = (1 - p) * 0.42;
          rp.group.lookAt(camera.position);
        } else if (rp.group.visible) {
          rp.group.visible = false;
        }
      }

      var burstDirty = false;
      for (var bi = 0; bi < burstCount; bi++) {
        if (burstLife[bi] > 0) {
          burstLife[bi] = Math.max(0, burstLife[bi] - dt * 0.72);
          var bIdx = bi * 3;
          burstPos[bIdx]     += burstVel[bIdx] * dt;
          burstPos[bIdx + 1] += burstVel[bIdx + 1] * dt;
          burstPos[bIdx + 2] += burstVel[bIdx + 2] * dt;
          burstVel[bIdx]     *= Math.exp(-1.5 * dt);
          burstVel[bIdx + 1]  = burstVel[bIdx + 1] * Math.exp(-1.5 * dt) + 0.35 * dt;
          burstVel[bIdx + 2] *= Math.exp(-1.5 * dt);
          burstDirty = true;
        }
      }
      if (burstDirty) {
        burstGeo.attributes.position.needsUpdate = true;
        burstGeo.attributes.aLife.needsUpdate = true;
      }
      burstUniforms.uPrimaryColor.value.copy(curPrimaryColor);
      burstUniforms.uAccentColor.value.copy(curAccentColor);

      renderer.render(scene, camera);
    }

    function destroy() {
      disposeObject3D(scene);
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }
    }

    return {
      mode: 'webgl',
      resize: resize,
      update: update,
      triggerRipple: spawnRipple,
      destroy: destroy
    };
  }

  /* --- Graceful 2D Canvas Fallback Engine for DiRenjieScene --- */
  function createBgCanvas2DEngine(canvas, sharedState) {
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;

    var width = 800;
    var height = 600;
    var simTime = 0;
    var smoothScroll = sharedState.scrollProgress;
    var smoothPtrX = 0;
    var smoothPtrY = 0;

    var curTheme = cloneTheme(sharedState.targetTheme);
    var curLanternCount = curTheme.lanternCount;
    var curParticleSpeed = curTheme.particleSpeed;

    var rand = mulberry32(630202);
    // Pre-generate 18 floating lanterns in normalized viewport coordinates
    var lanterns2D = [];
    for (var i = 0; i < 18; i++) {
      var side = (i % 2 === 0) ? -1 : 1;
      var nx = 0.5 + side * (0.16 + rand() * 0.32);
      lanterns2D.push({
        idx: i,
        nx: clamp(nx, 0.06, 0.94),
        ny: 0.16 + rand() * 0.62,
        scale: 0.62 + rand() * 0.62,
        phase: rand() * Math.PI * 2,
        speed: 0.5 + rand() * 0.5,
        swayX: 0,
        swayY: 0
      });
    }

    // Drifting golden embers
    var embers2D = [];
    for (var e = 0; e < 72; e++) {
      embers2D.push({
        x: rand(),
        y: rand(),
        r: 1.0 + rand() * 2.2,
        phase: rand() * Math.PI * 2,
        speed: 0.015 + rand() * 0.03,
        accent: rand() > 0.84
      });
    }

    // Mist ribbons
    var mists2D = [];
    for (var m = 0; m < 8; m++) {
      mists2D.push({
        x: rand(),
        y: 0.54 + rand() * 0.34,
        rx: 0.18 + rand() * 0.24,
        ry: 0.04 + rand() * 0.05,
        speed: (0.004 + rand() * 0.008) * (rand() > 0.5 ? 1 : -1),
        alpha: 0.06 + rand() * 0.08
      });
    }

    var ripples2D = [];

    function triggerRipple(normX, normY) {
      var px = (clamp(normX, -1, 1) * 0.5 + 0.5) * width;
      var py = (-clamp(normY, -1, 1) * 0.5 + 0.5) * height;
      var sparks = [];
      for (var s = 0; s < 14; s++) {
        var ang = (s / 14) * Math.PI * 2 + Math.random() * 0.4;
        var spd = 35 + Math.random() * 65;
        sparks.push({ x: px, y: py, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 12 });
      }
      ripples2D.push({ x: px, y: py, age: 0, duration: 1.6, sparks: sparks });
      if (ripples2D.length > 5) ripples2D.shift();
    }

    function resize(w, h) {
      width = Math.max(1, w);
      height = Math.max(1, h);
      var dpr = getDpr();
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    function update(dt) {
      var motionScale = sharedState.motionEnabled ? 1.0 : 0.08;
      simTime += dt * motionScale;

      var tLerp = dampFactor(2.4, dt);
      var tgt = sharedState.targetTheme;
      curTheme.bgHex = lerpHex(curTheme.bgHex, tgt.bgHex, tLerp);
      curTheme.primaryHex = lerpHex(curTheme.primaryHex, tgt.primaryHex, tLerp);
      curTheme.accentHex = lerpHex(curTheme.accentHex, tgt.accentHex, tLerp);
      curTheme.fogHex = lerpHex(curTheme.fogHex, tgt.fogHex, tLerp);
      curTheme.mountainTint = lerpHex(curTheme.mountainTint, tgt.mountainTint, tLerp);
      curTheme.symbolChar = tgt.symbolChar;
      curLanternCount = lerp(curLanternCount, tgt.lanternCount, dampFactor(2.0, dt));
      curParticleSpeed = lerp(curParticleSpeed, tgt.particleSpeed, tLerp);

      var ctrlLerp = dampFactor(4.0, dt);
      smoothScroll = lerp(smoothScroll, sharedState.scrollProgress, ctrlLerp);
      smoothPtrX = lerp(smoothPtrX, sharedState.pointerX, ctrlLerp);
      smoothPtrY = lerp(smoothPtrY, sharedState.pointerY, ctrlLerp);

      var dpr = getDpr();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // 1. Subtle atmospheric horizon & moon glow
      var moonX = width * 0.72 - smoothPtrX * 26;
      var moonY = height * 0.28 + smoothPtrY * 14 - (smoothScroll - 0.5) * 40;
      var glowR = Math.max(width, height) * 0.42;
      var skyGrad = ctx.createRadialGradient(moonX, moonY, 8, moonX, moonY, glowR);
      skyGrad.addColorStop(0.0, hexToRgba(curTheme.primaryHex, 0.22));
      skyGrad.addColorStop(0.45, hexToRgba(curTheme.fogHex, 0.26));
      skyGrad.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Rotating gilded Tang astronomical ring + symbolChar
      var ringR = Math.min(width, height) * 0.2;
      ctx.save();
      ctx.translate(moonX, moonY);
      ctx.strokeStyle = hexToRgba(curTheme.primaryHex, 0.34);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.rotate(simTime * 0.08);
      for (var tk = 0; tk < 24; tk++) {
        var ta = (tk / 24) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ta) * (ringR - 7), Math.sin(ta) * (ringR - 7));
        ctx.lineTo(Math.cos(ta) * (ringR + 3), Math.sin(ta) * (ringR + 3));
        ctx.stroke();
      }
      ctx.restore();

      ctx.strokeStyle = hexToRgba(curTheme.primaryHex, 0.2);
      ctx.save();
      ctx.rotate(-simTime * 0.06);
      ctx.scale(1, 0.72);
      ctx.beginPath();
      ctx.arc(0, 0, ringR * 0.84, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.font = '400 ' + Math.round(ringR * 0.56) + 'px ' + SERIF_FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = hexToRgba(curTheme.primaryHex, 0.24);
      ctx.fillText(curTheme.symbolChar || '明', 0, 2);
      ctx.restore();

      // 3. 5 Layered Tang Ink-Wash Mountain Ranges
      var layerCount = 5;
      for (var l = layerCount - 1; l >= 0; l--) {
        var depthFrac = l / (layerCount - 1);
        var baseY = height * (0.62 + (1 - depthFrac) * 0.24) + (smoothScroll - 0.5) * (60 * (1 - depthFrac * 0.6));
        var amp = height * (0.14 + depthFrac * 0.14);
        var seed = 1.15 + l * 1.85;
        var shiftX = smoothPtrX * (12 + (1 - depthFrac) * 34) + (smoothScroll - 0.5) * 44 * (1 - depthFrac * 0.65);

        ctx.beginPath();
        ctx.moveTo(0, height);
        var steps = 64;
        for (var sx = 0; sx <= steps; sx++) {
          var u = sx / steps;
          var rx = u * width;
          var hVal = mountainRidgeHeight((u - 0.5) * 3.6 + shiftX * 0.002, seed, amp);
          ctx.lineTo(rx, baseY - hVal);
        }
        ctx.lineTo(width, height);
        ctx.closePath();

        var mCol = lerpHex(curTheme.mountainTint, curTheme.fogHex, depthFrac * 0.55);
        var mGrad = ctx.createLinearGradient(0, baseY - amp, 0, height);
        mGrad.addColorStop(0.0, hexToRgba(mCol, 0.72 - depthFrac * 0.24));
        mGrad.addColorStop(0.65, hexToRgba(lerpHex(curTheme.bgHex, mCol, 0.45), 0.78 - depthFrac * 0.26));
        mGrad.addColorStop(1.0, hexToRgba(curTheme.fogHex, 0.05));
        ctx.fillStyle = mGrad;
        ctx.fill();

        // Delicate gilded crest rim
        ctx.strokeStyle = hexToRgba(curTheme.primaryHex, 0.18 - depthFrac * 0.08);
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      // 4. Drifting atmospheric mist ribbons
      for (var mi = 0; mi < mists2D.length; mi++) {
        var ms = mists2D[mi];
        ms.x += ms.speed * dt * motionScale;
        if (ms.x > 1.3) ms.x = -0.3;
        if (ms.x < -0.3) ms.x = 1.3;
        var mx = ms.x * width;
        var my = ms.y * height;
        var rad = ms.rx * width;
        ctx.save();
        ctx.translate(mx, my);
        ctx.scale(1, (ms.ry * height) / Math.max(1, rad));
        var mg = ctx.createRadialGradient(0, 0, 2, 0, 0, rad);
        mg.addColorStop(0.0, hexToRgba(curTheme.fogHex, ms.alpha * 1.4));
        mg.addColorStop(1.0, 'rgba(0,0,0,0)');
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 5. Floating Tang palace lanterns
      var ptrPx = (smoothPtrX * 0.5 + 0.5) * width;
      var ptrPy = (-smoothPtrY * 0.5 + 0.5) * height;
      for (var li = 0; li < lanterns2D.length; li++) {
        var ln = lanterns2D[li];
        var vis = smoothstep(ln.idx - 0.6, ln.idx + 0.6, curLanternCount);
        if (vis <= 0.01) continue;

        var lx = ln.nx * width + Math.cos(simTime * 0.3 + ln.phase) * 14;
        var ly = ln.ny * height + Math.sin(simTime * ln.speed + ln.phase) * 16 - (smoothScroll - 0.5) * 42;

        var ddx = lx - ptrPx;
        var ddy = ly - ptrPy;
        var dLen = Math.sqrt(ddx * ddx + ddy * ddy + 9000);
        ln.swayX = lerp(ln.swayX, (ddx / dLen) * 28, dampFactor(3.5, dt));
        ln.swayY = lerp(ln.swayY, (ddy / dLen) * 16, dampFactor(3.5, dt));
        lx += ln.swayX;
        ly += ln.swayY;

        var sc = ln.scale * (0.5 + 0.5 * vis);
        var flicker = 0.88 + 0.12 * Math.sin(simTime * 3.6 + ln.phase * 2);

        // Warm outer candle halo
        var hRad = 44 * sc;
        var lg = ctx.createRadialGradient(lx, ly, 2, lx, ly, hRad);
        lg.addColorStop(0.0, hexToRgba(curTheme.primaryHex, 0.45 * flicker * vis));
        lg.addColorStop(0.5, hexToRgba(curTheme.primaryHex, 0.14 * vis));
        lg.addColorStop(1.0, 'rgba(0,0,0,0)');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.arc(lx, ly, hRad, 0, Math.PI * 2);
        ctx.fill();

        // Hexagonal palace lantern silhouette
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(clamp(-ln.swayX * 0.008, -0.22, 0.22));
        ctx.globalAlpha = 0.9 * vis;
        var bw = 9 * sc;
        var bh = 13 * sc;
        ctx.fillStyle = hexToRgba(curTheme.primaryHex, 0.92);
        ctx.beginPath();
        ctx.moveTo(-bw, -bh * 0.7);
        ctx.lineTo(bw, -bh * 0.7);
        ctx.lineTo(bw * 0.8, bh * 0.7);
        ctx.lineTo(-bw * 0.8, bh * 0.7);
        ctx.closePath();
        ctx.fill();

        // Dark top canopy & bottom base
        ctx.fillStyle = '#23140e';
        ctx.fillRect(-bw * 1.15, -bh * 0.92, bw * 2.3, bh * 0.25);
        ctx.fillRect(-bw * 0.9, bh * 0.7, bw * 1.8, bh * 0.2);

        // Swaying vermilion tassel
        ctx.strokeStyle = hexToRgba(curTheme.accentHex, 0.9);
        ctx.lineWidth = 1.6 * sc;
        ctx.beginPath();
        ctx.moveTo(0, bh * 0.9);
        ctx.lineTo(Math.sin(simTime * 1.6 + ln.phase) * 3 * sc, bh * 1.75);
        ctx.stroke();
        ctx.restore();
      }

      // 6. Drifting golden calligraphy-dust embers
      for (var ei = 0; ei < embers2D.length; ei++) {
        var em = embers2D[ei];
        em.y -= em.speed * curParticleSpeed * dt * motionScale;
        em.x += Math.sin(simTime * 0.6 + em.phase) * 0.005 * curParticleSpeed * dt * motionScale;
        if (em.y < -0.02) {
          em.y = 1.02;
          em.x = (em.x + 0.37) % 1;
        }
        var tw = 0.45 + 0.55 * Math.sin(simTime * 2.0 + em.phase);
        ctx.fillStyle = hexToRgba(em.accent ? curTheme.accentHex : curTheme.primaryHex, 0.65 * tw);
        ctx.beginPath();
        ctx.arc(em.x * width, em.y * height, em.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 7. Interactive gilded ripple rings & sparks
      for (var ri = ripples2D.length - 1; ri >= 0; ri--) {
        var rp = ripples2D[ri];
        rp.age += dt;
        if (rp.age >= rp.duration) {
          ripples2D.splice(ri, 1);
          continue;
        }
        var p = rp.age / rp.duration;
        var ease = 1 - Math.pow(1 - p, 3);
        var rad = 12 + ease * 135;
        ctx.strokeStyle = hexToRgba(curTheme.primaryHex, (1 - p) * (1 - p) * 0.72);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rad, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = hexToRgba(curTheme.accentHex, (1 - p) * 0.45);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rad * 0.66, 0, Math.PI * 2);
        ctx.stroke();

        for (var si = 0; si < rp.sparks.length; si++) {
          var sp = rp.sparks[si];
          sp.x += sp.vx * dt;
          sp.y += sp.vy * dt;
          sp.vx *= Math.exp(-1.8 * dt);
          sp.vy = sp.vy * Math.exp(-1.8 * dt) - 10 * dt;
          ctx.fillStyle = hexToRgba(curTheme.primaryHex, (1 - p) * 0.85);
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 1.8 * (1 - p * 0.5), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    function destroy() {
      ctx = null;
      ripples2D.length = 0;
    }

    return {
      mode: 'canvas2d',
      resize: resize,
      update: update,
      triggerRipple: triggerRipple,
      destroy: destroy
    };
  }

  /* --- Public Facade: window.DiRenjieScene --- */
  var DiRenjieScene = (function () {
    var engine = null;
    var canvas = null;
    var rafId = null;
    var lastTime = 0;
    var isHidden = false;
    var resizeObserver = null;
    var listeners = [];

    var state = {
      scrollProgress: 0,
      motionEnabled: !prefersReducedMotion(),
      pointerX: 0,
      pointerY: 0,
      targetTheme: cloneTheme(DEFAULT_THEME)
    };

    function measureCanvas() {
      if (!canvas) return { w: 800, h: 600 };
      var w = canvas.clientWidth || (canvas.parentElement ? canvas.parentElement.clientWidth : 0) || global.innerWidth || 800;
      var h = canvas.clientHeight || (canvas.parentElement ? canvas.parentElement.clientHeight : 0) || global.innerHeight || 600;
      return { w: Math.max(1, w), h: Math.max(1, h) };
    }

    function handleResize() {
      if (!engine) return;
      var sz = measureCanvas();
      engine.resize(sz.w, sz.h);
    }

    function loop(now) {
      rafId = null;
      if (!engine || isHidden) return;
      var t = typeof now === 'number' ? now : getNow();
      var dt = lastTime ? Math.min(Math.max((t - lastTime) * 0.001, 0.001), 0.05) : 0.016;
      lastTime = t;
      engine.update(dt);
      if (engine && !isHidden && typeof global.requestAnimationFrame === 'function') {
        rafId = global.requestAnimationFrame(loop);
      }
    }

    function startLoop() {
      if (!engine || isHidden || rafId !== null) return;
      lastTime = getNow();
      if (typeof global.requestAnimationFrame === 'function') {
        rafId = global.requestAnimationFrame(loop);
      }
    }

    function stopLoop() {
      if (rafId !== null && typeof global.cancelAnimationFrame === 'function') {
        global.cancelAnimationFrame(rafId);
      }
      rafId = null;
    }

    function addListener(target, event, fn, opts) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(event, fn, opts);
      listeners.push({ target: target, event: event, fn: fn, opts: opts });
    }

    function clearListeners() {
      for (var i = 0; i < listeners.length; i++) {
        var l = listeners[i];
        if (l.target && typeof l.target.removeEventListener === 'function') {
          l.target.removeEventListener(l.event, l.fn, l.opts);
        }
      }
      listeners.length = 0;
    }

    function destroy() {
      stopLoop();
      clearListeners();
      if (resizeObserver) {
        try { resizeObserver.disconnect(); } catch (_) {}
        resizeObserver = null;
      }
      if (engine) {
        engine.destroy();
        engine = null;
      }
      canvas = null;
    }

    function init(canvasEl, options) {
      destroy();
      canvas = resolveCanvas(canvasEl);
      if (!canvas) {
        return { mode: 'canvas2d', destroy: destroy };
      }

      var opts = (options && typeof options === 'object') ? options : {};
      if (typeof opts.motionEnabled === 'boolean') {
        state.motionEnabled = opts.motionEnabled;
      } else if (typeof opts.reducedMotion === 'boolean') {
        state.motionEnabled = !opts.reducedMotion;
      }
      if (opts.initialTheme || opts.theme) {
        state.targetTheme = normalizeTheme(opts.initialTheme || opts.theme, state.targetTheme);
      }

      var THREE = getThree();
      if (THREE && !opts.forceCanvas2D) {
        engine = createBgWebGLEngine(THREE, canvas, state);
      }
      if (!engine) {
        engine = createBgCanvas2DEngine(canvas, state);
      }
      if (!engine) {
        return { mode: 'canvas2d', destroy: destroy };
      }

      handleResize();

      // Pointer parallax (mouse & touch)
      addListener(global, 'mousemove', function (e) {
        var vw = global.innerWidth || 1;
        var vh = global.innerHeight || 1;
        state.pointerX = clamp((e.clientX / vw) * 2 - 1, -1, 1);
        state.pointerY = clamp(-((e.clientY / vh) * 2 - 1), -1, 1);
      }, { passive: true });

      addListener(global, 'touchmove', function (e) {
        if (!e.touches || !e.touches.length) return;
        var touch = e.touches[0];
        var vw = global.innerWidth || 1;
        var vh = global.innerHeight || 1;
        state.pointerX = clamp((touch.clientX / vw) * 2 - 1, -1, 1);
        state.pointerY = clamp(-((touch.clientY / vh) * 2 - 1), -1, 1);
      }, { passive: true });

      addListener(global, 'resize', handleResize, { passive: true });

      if (typeof document !== 'undefined') {
        isHidden = !!document.hidden;
        addListener(document, 'visibilitychange', function () {
          isHidden = !!document.hidden;
          if (isHidden) {
            stopLoop();
          } else {
            lastTime = getNow();
            startLoop();
          }
        });
      }

      if (typeof global.ResizeObserver === 'function') {
        try {
          resizeObserver = new global.ResizeObserver(handleResize);
          resizeObserver.observe(canvas);
        } catch (_) {
          resizeObserver = null;
        }
      }

      // Render one immediate crisp frame
      engine.update(0.016);
      startLoop();

      return {
        mode: engine.mode,
        destroy: destroy
      };
    }

    function setScrollProgress(progress) {
      state.scrollProgress = clamp(Number(progress), 0, 1);
    }

    function setEraTheme(sceneTheme) {
      state.targetTheme = normalizeTheme(sceneTheme, state.targetTheme);
    }

    function setMotionEnabled(enabled) {
      state.motionEnabled = !!enabled;
    }

    function triggerRipple(normX, normY) {
      var nx = clamp(typeof normX === 'number' ? normX : 0, -1, 1);
      var ny = clamp(typeof normY === 'number' ? normY : 0, -1, 1);
      if (engine && typeof engine.triggerRipple === 'function') {
        engine.triggerRipple(nx, ny);
      }
    }

    return {
      init: init,
      setScrollProgress: setScrollProgress,
      setEraTheme: setEraTheme,
      setMotionEnabled: setMotionEnabled,
      triggerRipple: triggerRipple,
      destroy: destroy
    };
  })();

  /* =========================================================================
   * 4. Controller 2: window.DiRenjieArtifactStage
   *    Interactive 3D Studio Showcase for 4 Tang Relics
   * ========================================================================= */

  var VALID_ARTIFACTS = ['huTablet', 'scroll', 'seal', 'lantern'];

  function normalizeArtifactType(modelType) {
    if (typeof modelType === 'string' && VALID_ARTIFACTS.indexOf(modelType) !== -1) {
      return modelType;
    }
    return 'huTablet';
  }

  var ARTIFACT_VIEW_DEFAULTS = {
    huTablet: { yaw: -0.28, pitch: 0.10, dist: 5.9 },
    scroll:   { yaw:  0.14, pitch: 0.14, dist: 6.2 },
    seal:     { yaw:  0.48, pitch: 0.28, dist: 5.6 },
    lantern:  { yaw:  0.22, pitch: 0.08, dist: 6.3 }
  };

  /* --- Procedural 3D Tang Artifact Model Builders --- */

  function buildHuTabletModel(THREE) {
    var group = new THREE.Group();
    var textures = createIvoryTabletTextures(THREE);

    // Sculpted gently curved & tapering Tang ivory Hu tablet (象牙朝笏)
    var height = 3.25;
    var segX = 12;
    var segY = 36;
    var geom = new THREE.BoxGeometry(0.76, height, 0.11, segX, segY, 2);
    var pos = geom.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var t = (y / height) + 0.5; // 0 at bottom, 1 at top

      // Gentle taper: slightly broader gracefully near top, slender at grip base
      var widthScale = 0.78 + 0.28 * Math.sin(t * Math.PI * 0.75 + 0.12);
      // Softly rounded crown at very top & subtle round at bottom
      var endRound = 1.0;
      if (t > 0.90) {
        var rt = (t - 0.90) / 0.10;
        endRound = Math.sqrt(Math.max(0.12, 1.0 - rt * rt * 0.72));
      } else if (t < 0.06) {
        var bt = (0.06 - t) / 0.06;
        endRound = Math.sqrt(Math.max(0.45, 1.0 - bt * bt * 0.36));
      }
      var newX = x * widthScale * endRound;

      // Subtle convex arch across thickness & graceful ceremonial forward curve
      var edgeNorm = Math.min(1, Math.abs(x) / 0.38);
      var edgeBevel = 0.65 + 0.35 * Math.cos(edgeNorm * Math.PI * 0.5);
      var archZ = Math.sin(t * Math.PI) * 0.24 - 0.08;
      var newZ = z * edgeBevel + archZ;

      pos.setXYZ(i, newX, y, newZ);
    }
    pos.needsUpdate = true;
    geom.computeVertexNormals();

    var ivorySideMat = new THREE.MeshStandardMaterial({
      color: 0xe6d7b8,
      roughness: 0.36,
      metalness: 0.06
    });
    var ivoryFrontMat = new THREE.MeshStandardMaterial({
      map: textures.map,
      bumpMap: textures.bumpMap,
      bumpScale: 0.015,
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.12
    });
    var ivoryBackMat = new THREE.MeshStandardMaterial({
      color: 0xded0b2,
      roughness: 0.4,
      metalness: 0.06
    });

    // BoxGeometry material order: +x, -x, +y, -y, +z (front), -z (back)
    var tabletMesh = new THREE.Mesh(geom, [
      ivorySideMat, ivorySideMat, ivorySideMat, ivorySideMat, ivoryFrontMat, ivoryBackMat
    ]);
    tabletMesh.position.y = 0.28;
    group.add(tabletMesh);

    // Delicate gilded bronze court clasp collar near lower third
    var goldMat = new THREE.MeshStandardMaterial({
      color: 0xc9a660,
      emissive: 0x3b280b,
      emissiveIntensity: 0.25,
      metalness: 0.85,
      roughness: 0.26
    });
    var collar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 0.155), goldMat);
    collar.position.set(0, -0.78, 0.045);
    group.add(collar);

    // Subtle crimson silk cord & tiny gold tassel pendant draped at lower hilt
    var silkMat = new THREE.MeshStandardMaterial({
      color: 0xb83b2a,
      roughness: 0.72,
      metalness: 0.05
    });
    var knot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), goldMat);
    knot.position.set(0.35, -0.82, 0.04);
    group.add(knot);
    var cord = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.036, 0.56, 8), silkMat);
    cord.position.set(0.37, -1.12, 0.04);
    cord.rotation.z = 0.06;
    group.add(cord);

    group.rotation.z = -0.06;
    return { group: group, tick: null };
  }

  function buildJudicialScrollModel(THREE) {
    var group = new THREE.Group();
    var docTex = createJudicialScrollTexture(THREE);
    var spiralTex = createScrollSpiralTexture(THREE);
    var jadeTex = createJadeTexture(THREE);

    var scrollHeight = 1.72;
    var spanWidth = 2.62;

    // Partially unrolled Xuan-paper silk sheet with graceful natural S-curve wave
    var sheetGeo = new THREE.PlaneGeometry(spanWidth, scrollHeight, 44, 6);
    var sPos = sheetGeo.attributes.position;
    for (var i = 0; i < sPos.count; i++) {
      var x = sPos.getX(i);
      var u = x / (spanWidth * 0.5); // -1..1
      // Gently bulges forward in center and curls smoothly back into both side rolls
      var zCurve = Math.cos(u * Math.PI * 0.5) * 0.16 - 0.14 * Math.pow(Math.abs(u), 3.2) + Math.sin(u * Math.PI) * 0.05;
      sPos.setZ(i, zCurve);
    }
    sPos.needsUpdate = true;
    sheetGeo.computeVertexNormals();

    var frontMat = new THREE.MeshStandardMaterial({
      map: docTex,
      roughness: 0.74,
      metalness: 0.04,
      side: THREE.FrontSide
    });
    var backMat = new THREE.MeshStandardMaterial({
      color: 0x4b4032,
      roughness: 0.82,
      metalness: 0.05,
      side: THREE.BackSide
    });

    var sheetFront = new THREE.Mesh(sheetGeo, frontMat);
    var sheetBack = new THREE.Mesh(sheetGeo, backMat);
    group.add(sheetFront);
    group.add(sheetBack);

    // Shared materials for rollers
    var brocadeRollMat = new THREE.MeshStandardMaterial({
      color: 0x453a2d,
      roughness: 0.72,
      metalness: 0.08
    });
    var spiralEndMat = new THREE.MeshStandardMaterial({
      map: spiralTex,
      roughness: 0.78,
      metalness: 0.02
    });
    var rosewoodMat = new THREE.MeshStandardMaterial({
      color: 0x3b1d14,
      roughness: 0.42,
      metalness: 0.14
    });
    var jadeCapMat = new THREE.MeshStandardMaterial({
      map: jadeTex,
      color: 0xe2ebdf,
      roughness: 0.22,
      metalness: 0.08
    });
    var goldRingMat = new THREE.MeshStandardMaterial({
      color: 0xcfa962,
      metalness: 0.86,
      roughness: 0.26
    });

    // Turned jade end-cap lathe profile
    var jadeProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.082, 0.0),
      new THREE.Vector2(0.095, 0.06),
      new THREE.Vector2(0.088, 0.15),
      new THREE.Vector2(0.062, 0.22),
      new THREE.Vector2(0.0, 0.25)
    ];
    var jadeCapGeo = new THREE.LatheGeometry(jadeProfile, 20);
    var collarGeo = new THREE.TorusGeometry(0.088, 0.018, 8, 24);
    collarGeo.rotateX(Math.PI * 0.5);

    // Build left (thicker rolled volume) & right (slimmer rolled handle) rollers
    var rollers = [
      { x: -spanWidth * 0.5 - 0.09, radius: 0.19, z: -0.17 },
      { x:  spanWidth * 0.5 + 0.07, radius: 0.14, z: -0.15 }
    ];

    for (var r = 0; r < rollers.length; r++) {
      var rc = rollers[r];
      var rollGroup = new THREE.Group();
      rollGroup.position.set(rc.x, 0, rc.z);

      // Rolled scroll paper cylinder (sides = brocade, top & bottom = spiral paper rings!)
      var paperCyl = new THREE.Mesh(
        new THREE.CylinderGeometry(rc.radius, rc.radius, scrollHeight + 0.03, 28, 1, false),
        [brocadeRollMat, spiralEndMat, spiralEndMat]
      );
      rollGroup.add(paperCyl);

      // Gold decorative brocade wrap bands near top & bottom of roll
      var bandGeo = new THREE.CylinderGeometry(rc.radius + 0.005, rc.radius + 0.005, 0.04, 28, 1, true);
      var topBand = new THREE.Mesh(bandGeo, goldRingMat);
      topBand.position.y = scrollHeight * 0.42;
      rollGroup.add(topBand);
      var botBand = new THREE.Mesh(bandGeo, goldRingMat);
      botBand.position.y = -scrollHeight * 0.42;
      rollGroup.add(botBand);

      // Carved dark rosewood spindle extending out both ends
      var spindle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.076, 0.076, scrollHeight + 0.42, 20),
        rosewoodMat
      );
      rollGroup.add(spindle);

      // Jade turned finials + gold collars on top & bottom tips
      var topCap = new THREE.Mesh(jadeCapGeo, jadeCapMat);
      topCap.position.y = (scrollHeight + 0.40) * 0.5;
      rollGroup.add(topCap);

      var botCap = new THREE.Mesh(jadeCapGeo, jadeCapMat);
      botCap.rotation.x = Math.PI;
      botCap.position.y = -(scrollHeight + 0.40) * 0.5;
      rollGroup.add(botCap);

      var topCollar = new THREE.Mesh(collarGeo, goldRingMat);
      topCollar.position.y = (scrollHeight + 0.39) * 0.5;
      rollGroup.add(topCollar);

      var botCollar = new THREE.Mesh(collarGeo, goldRingMat);
      botCollar.position.y = -(scrollHeight + 0.39) * 0.5;
      rollGroup.add(botCollar);

      group.add(rollGroup);
    }

    // Crimson silk tie ribbon draped gently from the left scroll end
    var ribbonMat = new THREE.MeshStandardMaterial({ color: 0xb83b2a, roughness: 0.72 });
    var ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.62, 0.012), ribbonMat);
    ribbon.position.set(-spanWidth * 0.5 - 0.25, -0.52, -0.02);
    ribbon.rotation.z = 0.22;
    group.add(ribbon);

    group.position.y = 0.25;
    return { group: group, tick: null };
  }

  function buildImperialSealModel(THREE) {
    var group = new THREE.Group();
    var jadeTex = createJadeTexture(THREE);
    var sealCarving = createSealBottomTextures(THREE);

    var jadeMat = new THREE.MeshStandardMaterial({
      map: jadeTex,
      color: 0xd9e3d5,
      roughness: 0.22,
      metalness: 0.06
    });
    var sealFaceMat = new THREE.MeshStandardMaterial({
      map: sealCarving.map,
      bumpMap: sealCarving.bumpMap,
      bumpScale: 0.045,
      roughness: 0.46,
      metalness: 0.04
    });
    var goldMat = new THREE.MeshStandardMaterial({
      color: 0xd1a95c,
      emissive: 0x452d0d,
      emissiveIntensity: 0.28,
      metalness: 0.88,
      roughness: 0.24
    });
    var cordMat = new THREE.MeshStandardMaterial({
      color: 0xb83b2a,
      roughness: 0.72,
      metalness: 0.06
    });

    // Main square jade seal plinth (bottom face has carved 「梁国公印」 vermilion script!)
    var baseGeo = new THREE.BoxGeometry(1.56, 0.68, 1.56);
    var baseMesh = new THREE.Mesh(baseGeo, [
      jadeMat, jadeMat, jadeMat, sealFaceMat, jadeMat, jadeMat
    ]);
    baseMesh.position.y = -0.18;
    group.add(baseMesh);

    // Chamfered stepped upper jade platform
    var stepMesh = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.16, 1.36), jadeMat);
    stepMesh.position.y = 0.24;
    group.add(stepMesh);

    // Recessed antique-gold key-fret band hugging the jade plinth
    var goldBand = new THREE.Mesh(new THREE.BoxGeometry(1.60, 0.075, 1.60), goldMat);
    goldBand.position.y = -0.02;
    group.add(goldBand);

    var goldUpperRim = new THREE.Mesh(new THREE.BoxGeometry(1.40, 0.045, 1.40), goldMat);
    goldUpperRim.position.y = 0.18;
    group.add(goldUpperRim);

    // Sculpted auspicious beast / cloud-dragon arched finial (瑞兽云钮) on top
    var finialGroup = new THREE.Group();
    finialGroup.position.y = 0.32;

    // Pierced arched dragon-spine body
    var archGeo = new THREE.TorusGeometry(0.44, 0.145, 16, 36, Math.PI);
    var arch = new THREE.Mesh(archGeo, jadeMat);
    arch.position.y = 0.08;
    finialGroup.add(arch);

    // Gilded dorsal ridge crest along the auspicious arch
    var crestGeo = new THREE.TorusGeometry(0.56, 0.042, 10, 28, Math.PI * 0.78);
    var crest = new THREE.Mesh(crestGeo, goldMat);
    crest.rotation.z = Math.PI * 0.11;
    crest.position.y = 0.08;
    finialGroup.add(crest);

    // Front crouching auspicious beast head & haunches
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.20, 18, 14), jadeMat);
    head.scale.set(1.05, 0.9, 1.18);
    head.position.set(0.44, 0.26, 0);
    finialGroup.add(head);

    var snout = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.16), jadeMat);
    snout.position.set(0.58, 0.20, 0);
    finialGroup.add(snout);

    // Sculpted gold collar & pearl orb beneath chin
    var beastCollar = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.028, 10, 20), goldMat);
    beastCollar.rotation.y = Math.PI * 0.5;
    beastCollar.position.set(0.39, 0.24, 0);
    finialGroup.add(beastCollar);

    var pearl = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 12), goldMat);
    pearl.position.set(0.54, 0.07, 0);
    finialGroup.add(pearl);

    // Rear curling auspicious cloud tail
    var tail = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.068, 12, 20, Math.PI * 1.35), jadeMat);
    tail.position.set(-0.46, 0.22, 0);
    tail.rotation.z = 0.55;
    finialGroup.add(tail);

    // Four carved resting paws anchoring the finial onto the jade terrace
    var pawGeo = new THREE.SphereGeometry(0.11, 12, 10);
    var pawOffsets = [
      [ 0.42, 0.06,  0.16],
      [ 0.42, 0.06, -0.16],
      [-0.42, 0.06,  0.16],
      [-0.42, 0.06, -0.16]
    ];
    for (var p = 0; p < pawOffsets.length; p++) {
      var paw = new THREE.Mesh(pawGeo, jadeMat);
      paw.scale.set(1.2, 0.65, 0.9);
      paw.position.set(pawOffsets[p][0], pawOffsets[p][1], pawOffsets[p][2]);
      finialGroup.add(paw);
    }

    // Braided vermilion silk seal cord (印绶) threaded gracefully through the pierced finial arch
    var cordLoop = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.032, 10, 28), cordMat);
    cordLoop.rotation.y = Math.PI * 0.5;
    cordLoop.position.set(0, 0.24, 0.26);
    finialGroup.add(cordLoop);

    var tasselKnot = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), goldMat);
    tasselKnot.position.set(0, 0.02, 0.50);
    finialGroup.add(tasselKnot);

    var tasselDrop = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.068, 0.56, 10), cordMat);
    tasselDrop.position.set(0, -0.28, 0.62);
    tasselDrop.rotation.x = 0.38;
    finialGroup.add(tasselDrop);

    group.add(finialGroup);
    group.position.y = 0.22;
    return { group: group, tick: null };
  }

  function buildPalaceLanternModel(THREE) {
    var group = new THREE.Group();
    var silkTex = createPalaceLanternSilkTexture(THREE);
    var flameGlowTex = createGlowTexture(
      THREE,
      'rgba(255, 245, 210, 1.0)',
      'rgba(255, 184, 72, 0.65)',
      'rgba(214, 106, 24, 0.0)'
    );

    var woodMat = new THREE.MeshStandardMaterial({
      color: 0x2b150e,
      roughness: 0.44,
      metalness: 0.16
    });
    var goldMat = new THREE.MeshStandardMaterial({
      color: 0xd4ac5e,
      emissive: 0x523610,
      emissiveIntensity: 0.34,
      metalness: 0.86,
      roughness: 0.26
    });
    var silkMat = new THREE.MeshStandardMaterial({
      map: silkTex,
      color: 0xffe0a0,
      emissive: 0xe69530,
      emissiveIntensity: 0.85,
      roughness: 0.68,
      metalness: 0.04,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide
    });
    var tasselMat = new THREE.MeshStandardMaterial({
      color: 0xb83b2a,
      emissive: 0x3b0c06,
      emissiveIntensity: 0.25,
      roughness: 0.72
    });

    // Octagonal backlit calligraphy silk shade
    var bodyH = 1.56;
    var rTop = 0.92;
    var rBot = 0.76;
    var silkBody = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, bodyH, 8, 1, true),
      silkMat
    );
    silkBody.position.y = 0.32;
    group.add(silkBody);

    // 8 carved rosewood corner struts + upturned gilded eaves corners
    // Aligned precisely with CylinderGeometry(..., 8) corner vertices at theta = i * PI / 4
    var strutGeo = new THREE.CylinderGeometry(0.036, 0.032, bodyH + 0.12, 6);
    var eaveTipGeo = new THREE.ConeGeometry(0.055, 0.26, 6);
    var slopeAngle = Math.atan2(rTop - rBot, bodyH);

    for (var i = 0; i < 8; i++) {
      var theta = (i / 8) * Math.PI * 2;
      var midR = (rTop + rBot) * 0.5 + 0.015;
      var strut = new THREE.Mesh(strutGeo, woodMat);
      strut.position.set(Math.sin(theta) * midR, 0.32, Math.cos(theta) * midR);
      strut.rotation.order = 'YXZ';
      strut.rotation.y = theta;
      strut.rotation.x = slopeAngle;
      group.add(strut);

      // Upturned gilded Tang pagoda corner finials along upper canopy
      var tip = new THREE.Mesh(eaveTipGeo, goldMat);
      tip.position.set(Math.sin(theta) * 1.16, 1.15, Math.cos(theta) * 1.16);
      tip.rotation.order = 'YXZ';
      tip.rotation.y = theta;
      tip.rotation.x = 1.02;
      group.add(tip);
    }

    // Upper flared Tang octagonal pagoda canopy & lotus crown
    var roof = new THREE.Mesh(new THREE.ConeGeometry(1.18, 0.44, 8), woodMat);
    roof.position.y = 1.32;
    group.add(roof);

    var upperCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 0.22, 8), goldMat);
    upperCrown.position.y = 1.56;
    group.add(upperCrown);

    var topFinial = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), goldMat);
    topFinial.position.y = 1.72;
    group.add(topFinial);

    var hangRing = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.024, 8, 22), goldMat);
    hangRing.position.y = 1.88;
    group.add(hangRing);

    // Gilded octagonal rim collars aligned with the 8 corners
    var upperRim = new THREE.Mesh(new THREE.TorusGeometry(rTop + 0.02, 0.042, 8, 8), goldMat);
    upperRim.rotation.x = Math.PI * 0.5;
    upperRim.position.y = 1.10;
    group.add(upperRim);

    var lowerRim = new THREE.Mesh(new THREE.TorusGeometry(rBot + 0.02, 0.04, 8, 8), goldMat);
    lowerRim.rotation.x = Math.PI * 0.5;
    lowerRim.position.y = -0.46;
    group.add(lowerRim);

    // Lower carved rosewood lotus tray
    var lowerTray = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.54, 0.24, 8), woodMat);
    lowerTray.position.y = -0.58;
    group.add(lowerTray);

    // Inner candle pedestal & animated flickering flame
    var candleStick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.09, 0.42, 12),
      new THREE.MeshStandardMaterial({ color: 0xefe3c8, roughness: 0.5 })
    );
    candleStick.position.y = -0.18;
    group.add(candleStick);

    var flamePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.085, 0.07),
      new THREE.Vector2(0.09, 0.16),
      new THREE.Vector2(0.04, 0.30),
      new THREE.Vector2(0.0, 0.38)
    ];
    var flameMat = new THREE.MeshBasicMaterial({ color: 0xffeab0 });
    var flameMesh = new THREE.Mesh(new THREE.LatheGeometry(flamePts, 14), flameMat);
    flameMesh.position.y = 0.04;
    group.add(flameMesh);

    var flameHaloMat = new THREE.SpriteMaterial({
      map: flameGlowTex,
      color: 0xffc668,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    var flameHalo = new THREE.Sprite(flameHaloMat);
    flameHalo.position.y = 0.26;
    flameHalo.scale.set(1.5, 1.5, 1);
    group.add(flameHalo);

    var innerLight = new THREE.PointLight(0xffb552, 2.2, 8.5, 1.4);
    innerLight.position.y = 0.30;
    group.add(innerLight);

    // Swaying vermilion silk tassel hanging beneath the lantern
    var tasselPivot = new THREE.Group();
    tasselPivot.position.y = -0.70;
    var claspBead = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), goldMat);
    claspBead.position.y = -0.09;
    tasselPivot.add(claspBead);
    var tasselCore = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.095, 0.68, 12), tasselMat);
    tasselCore.position.y = -0.48;
    tasselPivot.add(tasselCore);
    group.add(tasselPivot);

    function tick(t, visibleWeight) {
      var flick = 0.88 + 0.12 * Math.sin(t * 7.2) + 0.06 * Math.sin(t * 13.7);
      flameMesh.scale.set(0.94 + flick * 0.08, 0.86 + flick * 0.22, 0.94 + flick * 0.08);
      flameHalo.scale.set(1.35 + flick * 0.25, 1.35 + flick * 0.25, 1);
      flameHaloMat.opacity = 0.72 * flick * visibleWeight;
      silkMat.emissiveIntensity = (0.72 + 0.26 * flick);
      innerLight.intensity = 2.1 * flick * visibleWeight;
      tasselPivot.rotation.z = Math.sin(t * 1.4) * 0.06;
      tasselPivot.rotation.x = Math.cos(t * 1.1) * 0.04;
    }

    return { group: group, tick: tick };
  }

  /* --- WebGL Engine for DiRenjieArtifactStage --- */
  function createArtifactWebGLEngine(THREE, canvas, stageState) {
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance'
      });
      if (!renderer || !renderer.getContext || !renderer.getContext()) {
        if (renderer && renderer.dispose) renderer.dispose();
        return null;
      }
    } catch (_) {
      return null;
    }

    configureRenderer(THREE, renderer);

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(36, 1.15, 0.2, 50);
    camera.position.set(0, 0.85, stageState.distance);
    camera.lookAt(0, 0.15, 0);

    // Museum Studio 3-Point Tang Lighting
    var hemi = new THREE.HemisphereLight(0xf3e4c6, 0x12161d, 0.82);
    scene.add(hemi);

    var keyLight = new THREE.DirectionalLight(0xffe1ad, 1.55);
    keyLight.position.set(4.5, 6.2, 5.4);
    scene.add(keyLight);

    var rimLight = new THREE.DirectionalLight(0x7ca6a0, 0.95);
    rimLight.position.set(-5.2, 3.4, -4.6);
    scene.add(rimLight);

    var warmBounce = new THREE.PointLight(0xd99b48, 1.25, 10, 1.5);
    warmBounce.position.set(0, -1.25, 1.4);
    scene.add(warmBounce);

    // Carved Dark Tang Jade & Lacquer Pedestal
    var pedestalGroup = new THREE.Group();
    pedestalGroup.position.y = -1.68;
    scene.add(pedestalGroup);

    var lacquerMat = new THREE.MeshStandardMaterial({
      color: 0x15181f,
      roughness: 0.34,
      metalness: 0.28
    });
    var pedestalJadeMat = new THREE.MeshStandardMaterial({
      color: 0x2a3b37,
      roughness: 0.28,
      metalness: 0.22
    });
    var pedestalGoldMat = new THREE.MeshStandardMaterial({
      color: 0xc9a660,
      emissive: 0x3b260b,
      emissiveIntensity: 0.3,
      metalness: 0.86,
      roughness: 0.28
    });
    var pedTopTex = createPedestalTopTexture(THREE);
    var pedTopMat = new THREE.MeshStandardMaterial({
      map: pedTopTex,
      roughness: 0.32,
      metalness: 0.35
    });

    var upperTier = new THREE.Mesh(
      new THREE.CylinderGeometry(1.42, 1.54, 0.24, 8),
      [lacquerMat, pedTopMat, lacquerMat]
    );
    upperTier.position.y = 0.08;
    pedestalGroup.add(upperTier);

    var midJadeBand = new THREE.Mesh(
      new THREE.CylinderGeometry(1.56, 1.66, 0.14, 8),
      pedestalJadeMat
    );
    midJadeBand.position.y = -0.10;
    pedestalGroup.add(midJadeBand);

    var lowerTier = new THREE.Mesh(
      new THREE.CylinderGeometry(1.74, 1.88, 0.26, 8),
      lacquerMat
    );
    lowerTier.position.y = -0.28;
    pedestalGroup.add(lowerTier);

    var pedGoldRing = new THREE.Mesh(new THREE.TorusGeometry(1.46, 0.025, 8, 8), pedestalGoldMat);
    pedGoldRing.rotation.x = Math.PI * 0.5;
    pedGoldRing.position.y = 0.205;
    pedestalGroup.add(pedGoldRing);

    // Subtle soft ambient pool of golden light on the pedestal surface
    var pedGlowTex = createGlowTexture(
      THREE,
      'rgba(220, 178, 96, 0.38)',
      'rgba(201, 152, 68, 0.12)',
      'rgba(0, 0, 0, 0.0)'
    );
    var pedGlowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 3.2),
      new THREE.MeshBasicMaterial({
        map: pedGlowTex,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    pedGlowMesh.rotation.x = -Math.PI * 0.5;
    pedGlowMesh.position.y = 0.21;
    pedestalGroup.add(pedGlowMesh);

    // Subtle rising studio golden dust motes
    var moteCount = 46;
    var moteRand = mulberry32(630888);
    var motePos = new Float32Array(moteCount * 3);
    var moteSeeds = new Float32Array(moteCount * 2);
    for (var m = 0; m < moteCount; m++) {
      var ang = moteRand() * Math.PI * 2;
      var rad = 0.65 + moteRand() * 1.95;
      motePos[m * 3]     = Math.cos(ang) * rad;
      motePos[m * 3 + 1] = -1.4 + moteRand() * 3.8;
      motePos[m * 3 + 2] = Math.sin(ang) * rad;
      moteSeeds[m * 2]     = moteRand() * Math.PI * 2;
      moteSeeds[m * 2 + 1] = 2.0 + moteRand() * 3.0;
    }
    var moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(moteSeeds, 2));
    var moteUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: getDpr() }
    };
    var moteMat = new THREE.ShaderMaterial({
      uniforms: moteUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: [
        'attribute vec2 aSeed;',
        'uniform float uTime;',
        'uniform float uPixelRatio;',
        'varying float vAlpha;',
        'void main() {',
        '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
        '  vAlpha = 0.45 + 0.55 * sin(uTime * 1.8 + aSeed.x);',
        '  gl_PointSize = clamp((aSeed.y * uPixelRatio * 8.0) / max(1.5, -mvPos.z), 1.5, 11.0);',
        '  gl_Position = projectionMatrix * mvPos;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying float vAlpha;',
        'void main() {',
        '  float d = length(gl_PointCoord - vec2(0.5));',
        '  if (d > 0.5) discard;',
        '  float g = smoothstep(0.5, 0.05, d);',
        '  gl_FragColor = vec4(0.86, 0.72, 0.44, g * g * vAlpha * 0.65);',
        '}'
      ].join('\n')
    });
    var motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    // Interactive Artifact Turntable Pivot
    var pivotGroup = new THREE.Group();
    pivotGroup.position.y = 0.16;
    scene.add(pivotGroup);

    // Pre-build all 4 Tang relics for instant, butter-smooth transitions
    var models = {
      huTablet: buildHuTabletModel(THREE),
      scroll:   buildJudicialScrollModel(THREE),
      seal:     buildImperialSealModel(THREE),
      lantern:  buildPalaceLanternModel(THREE)
    };

    var modelWeights = { huTablet: 0, scroll: 0, seal: 0, lantern: 0 };
    modelWeights[stageState.currentType] = 1;

    for (var k = 0; k < VALID_ARTIFACTS.length; k++) {
      var key = VALID_ARTIFACTS[k];
      var mObj = models[key];
      mObj.group.visible = (key === stageState.currentType);
      pivotGroup.add(mObj.group);
    }

    function resize(width, height) {
      var w = Math.max(1, width);
      var h = Math.max(1, height);
      var dpr = getDpr();
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      moteUniforms.uPixelRatio.value = dpr;
    }

    var simTime = 0;

    function update(dt) {
      simTime += dt;

      // Pedestal slow ambient rotation
      pedestalGroup.rotation.y = simTime * 0.08;

      // Smoothly cross-scale & levitate active artifact
      var levitation = Math.sin(simTime * 1.45) * 0.085;
      pivotGroup.position.y = 0.16 + levitation;
      pivotGroup.rotation.y = stageState.yaw;
      pivotGroup.rotation.x = stageState.pitch;

      for (var i = 0; i < VALID_ARTIFACTS.length; i++) {
        var key = VALID_ARTIFACTS[i];
        var isTarget = (key === stageState.currentType);
        var tgtW = isTarget ? 1 : 0;
        var spd = isTarget ? 5.2 : 8.5;
        modelWeights[key] = lerp(modelWeights[key], tgtW, dampFactor(spd, dt));
        var w = modelWeights[key];
        var mdl = models[key];

        if (w < 0.012) {
          mdl.group.visible = false;
        } else {
          mdl.group.visible = true;
          var ease = smoothstep(0.0, 1.0, w);
          var sc = 0.72 + 0.28 * ease;
          mdl.group.scale.setScalar(sc);
          mdl.group.rotation.y = (1 - ease) * 0.65;
          if (mdl.tick) {
            mdl.tick(simTime, ease);
          }
        }
      }

      // Smooth zoom camera distance
      camera.position.set(0, 0.78 + (stageState.distance - 5.9) * 0.12, stageState.distance);
      camera.lookAt(0, 0.12, 0);

      // Float golden dust motes upward slowly
      var mArr = moteGeo.attributes.position.array;
      for (var mi = 0; mi < moteCount; mi++) {
        mArr[mi * 3 + 1] += 0.18 * dt;
        if (mArr[mi * 3 + 1] > 2.4) {
          mArr[mi * 3 + 1] = -1.4;
        }
      }
      moteGeo.attributes.position.needsUpdate = true;
      moteUniforms.uTime.value = simTime;

      renderer.render(scene, camera);
    }

    function destroy() {
      disposeObject3D(scene);
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }
    }

    return {
      mode: 'webgl',
      resize: resize,
      update: update,
      destroy: destroy
    };
  }

  /* --- Graceful 2D Canvas Illustrated Fallback for DiRenjieArtifactStage --- */
  function createArtifactCanvas2DEngine(canvas, stageState) {
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;

    var width = 520;
    var height = 460;
    var simTime = 0;

    var rand = mulberry32(680202);
    var motes2D = [];
    for (var i = 0; i < 28; i++) {
      motes2D.push({
        x: 0.18 + rand() * 0.64,
        y: 0.12 + rand() * 0.76,
        r: 1.0 + rand() * 1.8,
        speed: 0.02 + rand() * 0.035,
        phase: rand() * Math.PI * 2
      });
    }

    function resize(w, h) {
      width = Math.max(1, w);
      height = Math.max(1, h);
      var dpr = getDpr();
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    function drawHuTablet2D(cx, cy, sc, yaw, pitch) {
      var cosY = Math.cos(yaw);
      var sinY = Math.sin(yaw);
      var w = 62 * sc * Math.max(0.28, Math.abs(cosY));
      var h = 216 * sc;
      var curve = sinY * 14 * sc;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.08 + pitch * 0.14);

      // Ivory body
      var g = ctx.createLinearGradient(-w * 0.5, -h * 0.5, w * 0.5, h * 0.5);
      g.addColorStop(0.0, '#f3ebd6');
      g.addColorStop(0.55, '#e5d6b7');
      g.addColorStop(1.0, '#cab48a');
      ctx.fillStyle = g;
      ctx.strokeStyle = '#b99247';
      ctx.lineWidth = 2;

      ctx.beginPath();
      ctx.moveTo(-w * 0.42, h * 0.5);
      ctx.quadraticCurveTo(-w * 0.56 + curve, 0, -w * 0.46, -h * 0.46);
      ctx.quadraticCurveTo(0, -h * 0.54, w * 0.46, -h * 0.46);
      ctx.quadraticCurveTo(w * 0.56 + curve, 0, w * 0.42, h * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Gold inner frame & inscription when front-facing
      if (cosY >= -0.15) {
        ctx.save();
        ctx.scale(Math.max(0.25, cosY), 1);
        ctx.strokeStyle = 'rgba(185, 146, 71, 0.68)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(-22 * sc, -82 * sc, 44 * sc, 162 * sc);

        ctx.fillStyle = '#a87d32';
        ctx.font = '600 ' + Math.round(20 * sc) + 'px ' + SERIF_FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        var chars = ['直', '道', '事', '君'];
        for (var i = 0; i < chars.length; i++) {
          ctx.fillText(chars[i], 0, (-48 + i * 32) * sc);
        }
        ctx.fillStyle = '#b83b2a';
        ctx.fillRect(-14 * sc, 56 * sc, 10 * sc, 10 * sc);
        ctx.restore();
      }

      // Gold collar & crimson tassel
      ctx.fillStyle = '#c9a660';
      ctx.fillRect(-w * 0.48, h * 0.24, w * 0.96, 7 * sc);
      ctx.strokeStyle = '#b83b2a';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(w * 0.44, h * 0.27);
      ctx.lineTo(w * 0.52, h * 0.54);
      ctx.stroke();

      ctx.restore();
    }

    function drawScroll2D(cx, cy, sc, yaw, pitch) {
      var cosY = Math.cos(yaw);
      var span = 186 * sc * Math.max(0.32, Math.abs(cosY));
      var h = 118 * sc;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(pitch * 0.08);

      // Xuan paper center sheet
      var pg = ctx.createLinearGradient(-span * 0.5, 0, span * 0.5, 0);
      pg.addColorStop(0.0, '#d8c8a6');
      pg.addColorStop(0.5, '#f0e6d0');
      pg.addColorStop(1.0, '#d8c8a6');
      ctx.fillStyle = pg;
      ctx.fillRect(-span * 0.5, -h * 0.5, span, h);

      // Brocade top & bottom bands
      ctx.fillStyle = '#3b3228';
      ctx.fillRect(-span * 0.5, -h * 0.5, span, 12 * sc);
      ctx.fillRect(-span * 0.5, h * 0.5 - 12 * sc, span, 12 * sc);

      // Vertical calligraphy & vermilion judicial seal
      if (cosY >= -0.15) {
        ctx.save();
        ctx.scale(Math.max(0.3, cosY), 1);
        ctx.strokeStyle = 'rgba(184, 59, 42, 0.35)';
        ctx.lineWidth = 1;
        ctx.strokeRect(-76 * sc, -42 * sc, 152 * sc, 84 * sc);

        ctx.fillStyle = '#241e19';
        ctx.font = '600 ' + Math.round(13 * sc) + 'px ' + SERIF_FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        var cols = ['大理寺判牍', '持法平恕', '岁断万七千', '狄仁杰署'];
        for (var c = 0; c < cols.length; c++) {
          var colX = (54 - c * 36) * sc;
          var text = cols[c];
          for (var j = 0; j < text.length; j++) {
            ctx.fillText(text.charAt(j), colX, (-28 + j * 15) * sc);
          }
        }
        ctx.fillStyle = 'rgba(184, 59, 42, 0.86)';
        ctx.fillRect(-66 * sc, 12 * sc, 20 * sc, 20 * sc);
        ctx.restore();
      }

      // Left & right carved redwood rollers with celadon jade caps
      var sides = [-span * 0.5, span * 0.5];
      for (var s = 0; s < sides.length; s++) {
        var rx = sides[s];
        ctx.fillStyle = '#473a2c';
        ctx.fillRect(rx - 10 * sc, -h * 0.52, 20 * sc, h * 1.04);
        ctx.fillStyle = '#3b1c12';
        ctx.fillRect(rx - 5 * sc, -h * 0.62, 10 * sc, h * 1.24);
        ctx.fillStyle = '#d3ded0';
        ctx.beginPath();
        ctx.arc(rx, -h * 0.63, 7 * sc, 0, Math.PI * 2);
        ctx.arc(rx, h * 0.63, 7 * sc, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#c9a660';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      ctx.restore();
    }

    function drawSeal2D(cx, cy, sc, yaw, pitch) {
      var shift = Math.sin(yaw) * 20 * sc;
      var tilt = Math.sin(pitch) * 18 * sc;

      ctx.save();
      ctx.translate(cx, cy + 8 * sc);

      // Jade square seal body (2.5D isometric projection)
      var bw = 98 * sc;
      var bh = 54 * sc;
      var jg = ctx.createLinearGradient(-bw * 0.5, -bh * 0.5, bw * 0.5, bh * 0.5);
      jg.addColorStop(0.0, '#e2ebde');
      jg.addColorStop(0.55, '#c2d0be');
      jg.addColorStop(1.0, '#96a893');
      ctx.fillStyle = jg;
      ctx.fillRect(-bw * 0.5, -8 * sc, bw, bh);

      // Top jade terrace
      ctx.fillStyle = '#e7efe3';
      ctx.beginPath();
      ctx.moveTo(-bw * 0.5, -8 * sc);
      ctx.lineTo(-bw * 0.36 + shift * 0.3, -28 * sc + tilt * 0.3);
      ctx.lineTo(bw * 0.36 + shift * 0.3, -28 * sc + tilt * 0.3);
      ctx.lineTo(bw * 0.5, -8 * sc);
      ctx.closePath();
      ctx.fill();

      // Gold key-fret trim band
      ctx.fillStyle = '#c9a660';
      ctx.fillRect(-bw * 0.51, 8 * sc, bw * 1.02, 7 * sc);

      // Auspicious arched finial handle
      ctx.strokeStyle = '#cdd9c8';
      ctx.lineWidth = 16 * sc;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(shift * 0.25, -24 * sc, 30 * sc, Math.PI, 0);
      ctx.stroke();

      ctx.strokeStyle = '#c9a660';
      ctx.lineWidth = 3 * sc;
      ctx.beginPath();
      ctx.arc(shift * 0.25, -24 * sc, 39 * sc, Math.PI * 1.12, -Math.PI * 0.12);
      ctx.stroke();

      // Vermilion seal-script stamp emblem badge floating softly beneath
      ctx.fillStyle = 'rgba(184, 59, 42, 0.9)';
      ctx.fillRect(-bw * 0.36, 52 * sc, bw * 0.72, 10 * sc);

      // Crimson seal cord tassel
      ctx.strokeStyle = '#b83b2a';
      ctx.lineWidth = 3.2 * sc;
      ctx.beginPath();
      ctx.moveTo(shift * 0.25, -30 * sc);
      ctx.quadraticCurveTo(bw * 0.56, -4 * sc, bw * 0.62, 46 * sc);
      ctx.stroke();

      ctx.restore();
    }

    function drawLantern2D(cx, cy, sc, yaw, pitch) {
      var flick = 0.88 + 0.12 * Math.sin(simTime * 6.4);
      ctx.save();
      ctx.translate(cx, cy - 4 * sc);
      ctx.rotate(Math.sin(simTime * 1.2) * 0.03 + pitch * 0.06);

      // Warm candle glow aura
      var hg = ctx.createRadialGradient(0, 0, 8, 0, 0, 138 * sc);
      hg.addColorStop(0.0, 'rgba(255, 206, 114, ' + (0.48 * flick).toFixed(3) + ')');
      hg.addColorStop(0.55, 'rgba(206, 134, 48, 0.16)');
      hg.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(0, 0, 138 * sc, 0, Math.PI * 2);
      ctx.fill();

      // Octagonal glowing silk shade
      var sg = ctx.createLinearGradient(0, -68 * sc, 0, 62 * sc);
      sg.addColorStop(0.0, '#d88d3a');
      sg.addColorStop(0.45, '#fde29b');
      sg.addColorStop(1.0, '#c8772e');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(-66 * sc, -62 * sc);
      ctx.lineTo(66 * sc, -62 * sc);
      ctx.lineTo(54 * sc, 56 * sc);
      ctx.lineTo(-54 * sc, 56 * sc);
      ctx.closePath();
      ctx.fill();

      // Rosewood lattice struts
      ctx.strokeStyle = '#2d160e';
      ctx.lineWidth = 4 * sc;
      ctx.stroke();
      var strutOffsets = [-0.45, 0.45];
      for (var i = 0; i < strutOffsets.length; i++) {
        ctx.beginPath();
        ctx.moveTo(66 * strutOffsets[i] * sc, -62 * sc);
        ctx.lineTo(54 * strutOffsets[i] * sc, 56 * sc);
        ctx.stroke();
      }

      // Rotating virtue calligraphy on front silk panel
      var virtues = ['明', '正', '清', '廉', '仁', '忠', '慧', '公'];
      var vIdx = Math.abs(Math.round((yaw / (Math.PI * 2)) * 8)) % 8;
      ctx.fillStyle = 'rgba(42, 20, 10, 0.86)';
      ctx.font = '600 ' + Math.round(34 * sc) + 'px ' + SERIF_FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(virtues[vIdx], 0, -4 * sc);

      // Upturned pagoda canopy roof
      ctx.fillStyle = '#2a150e';
      ctx.beginPath();
      ctx.moveTo(-82 * sc, -62 * sc);
      ctx.quadraticCurveTo(-36 * sc, -74 * sc, 0, -96 * sc);
      ctx.quadraticCurveTo(36 * sc, -74 * sc, 82 * sc, -62 * sc);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#c9a660';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Lower carved tray & hanging vermilion tassel
      ctx.fillStyle = '#2a150e';
      ctx.beginPath();
      ctx.moveTo(-60 * sc, 56 * sc);
      ctx.lineTo(60 * sc, 56 * sc);
      ctx.lineTo(40 * sc, 74 * sc);
      ctx.lineTo(-40 * sc, 74 * sc);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#c9a660';
      ctx.beginPath();
      ctx.arc(0, 82 * sc, 6 * sc, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#b83b2a';
      ctx.lineWidth = 6 * sc;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 88 * sc);
      ctx.lineTo(Math.sin(simTime * 1.5) * 6 * sc, 134 * sc);
      ctx.stroke();

      ctx.restore();
    }

    function update(dt) {
      simTime += dt;
      var dpr = getDpr();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      var cx = width * 0.5;
      var cy = height * 0.46;
      var baseScale = (Math.min(width, height) / 420) * (6.0 / stageState.distance);

      // Warm studio radial spotlight backdrop
      var spot = ctx.createRadialGradient(cx, cy, 12, cx, cy, Math.min(width, height) * 0.5);
      spot.addColorStop(0.0, 'rgba(201, 166, 96, 0.16)');
      spot.addColorStop(0.55, 'rgba(92, 124, 118, 0.06)');
      spot.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = spot;
      ctx.fillRect(0, 0, width, height);

      // Dark carved Tang pedestal
      var pedY = height * 0.80;
      var pedRx = 112 * baseScale;
      var pedRy = 22 * baseScale;
      ctx.save();
      ctx.fillStyle = '#151920';
      ctx.beginPath();
      ctx.ellipse(cx, pedY + 14 * baseScale, pedRx * 1.08, pedRy * 1.05, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1d222b';
      ctx.beginPath();
      ctx.ellipse(cx, pedY, pedRx, pedRy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(201, 166, 96, 0.52)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      // Levitation offset
      var bob = Math.sin(simTime * 1.45) * 7 * baseScale;
      var type = stageState.currentType;
      if (type === 'huTablet') {
        drawHuTablet2D(cx, cy + bob, baseScale, stageState.yaw, stageState.pitch);
      } else if (type === 'scroll') {
        drawScroll2D(cx, cy + bob, baseScale, stageState.yaw, stageState.pitch);
      } else if (type === 'seal') {
        drawSeal2D(cx, cy + bob, baseScale, stageState.yaw, stageState.pitch);
      } else {
        drawLantern2D(cx, cy + bob, baseScale, stageState.yaw, stageState.pitch);
      }

      // Rising golden dust motes
      for (var i = 0; i < motes2D.length; i++) {
        var mt = motes2D[i];
        mt.y -= mt.speed * dt;
        if (mt.y < 0.1) mt.y = 0.88;
        var a = 0.25 + 0.45 * Math.sin(simTime * 1.8 + mt.phase);
        ctx.fillStyle = 'rgba(218, 182, 112, ' + a.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(mt.x * width, mt.y * height, mt.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function destroy() {
      ctx = null;
    }

    return {
      mode: 'canvas2d',
      resize: resize,
      update: update,
      destroy: destroy
    };
  }

  /* --- Public Facade: window.DiRenjieArtifactStage --- */
  var DiRenjieArtifactStage = (function () {
    var engine = null;
    var canvas = null;
    var rafId = null;
    var lastTime = 0;
    var isHidden = false;
    var resizeObserver = null;
    var listeners = [];

    var MIN_DIST = 4.2;
    var MAX_DIST = 8.8;
    var MIN_PITCH = -1.12;
    var MAX_PITCH = 1.12;

    var state = {
      currentType: 'huTablet',
      autoRotate: !prefersReducedMotion(),
      yaw: ARTIFACT_VIEW_DEFAULTS.huTablet.yaw,
      pitch: ARTIFACT_VIEW_DEFAULTS.huTablet.pitch,
      targetYaw: null,
      targetPitch: null,
      velYaw: 0,
      velPitch: 0,
      distance: ARTIFACT_VIEW_DEFAULTS.huTablet.dist,
      targetDistance: ARTIFACT_VIEW_DEFAULTS.huTablet.dist,
      isDragging: false,
      lastDragX: 0,
      lastDragY: 0,
      activePointerId: null,
      pinchDist: 0,
      idleAfterDrag: 2.0
    };

    function measureCanvas() {
      if (!canvas) return { w: 520, h: 460 };
      var w = canvas.clientWidth || (canvas.parentElement ? canvas.parentElement.clientWidth : 0) || 520;
      var h = canvas.clientHeight || (canvas.parentElement ? canvas.parentElement.clientHeight : 0) || 460;
      return { w: Math.max(1, w), h: Math.max(1, h) };
    }

    function handleResize() {
      if (!engine) return;
      var sz = measureCanvas();
      engine.resize(sz.w, sz.h);
    }

    function stepPhysics(dt) {
      if (!state.isDragging) {
        // Apply rotational inertia
        state.yaw += state.velYaw * dt;
        state.pitch = clamp(state.pitch + state.velPitch * dt, MIN_PITCH, MAX_PITCH);

        var decay = Math.exp(-5.4 * dt);
        state.velYaw *= decay;
        state.velPitch *= decay;

        // Smooth reset / artifact switch target alignment
        if (state.targetYaw !== null) {
          var rLerp = dampFactor(5.5, dt);
          state.yaw = lerp(state.yaw, state.targetYaw, rLerp);
          if (Math.abs(state.yaw - state.targetYaw) < 0.004) {
            state.yaw = state.targetYaw;
            state.targetYaw = null;
          }
        }
        if (state.targetPitch !== null) {
          var pLerp = dampFactor(5.5, dt);
          state.pitch = lerp(state.pitch, state.targetPitch, pLerp);
          if (Math.abs(state.pitch - state.targetPitch) < 0.004) {
            state.pitch = state.targetPitch;
            state.targetPitch = null;
          }
        }

        // Gentle studio auto-rotate when idle
        state.idleAfterDrag = Math.min(3.0, state.idleAfterDrag + dt);
        if (state.autoRotate && state.targetYaw === null && state.idleAfterDrag > 0.65) {
          var ramp = smoothstep(0.65, 1.85, state.idleAfterDrag);
          state.yaw += 0.34 * ramp * dt;
        }
      }

      state.distance = lerp(state.distance, state.targetDistance, dampFactor(7.2, dt));
    }

    function loop(now) {
      rafId = null;
      if (!engine || isHidden) return;
      var t = typeof now === 'number' ? now : getNow();
      var dt = lastTime ? Math.min(Math.max((t - lastTime) * 0.001, 0.001), 0.05) : 0.016;
      lastTime = t;
      stepPhysics(dt);
      engine.update(dt);
      if (engine && !isHidden && typeof global.requestAnimationFrame === 'function') {
        rafId = global.requestAnimationFrame(loop);
      }
    }

    function startLoop() {
      if (!engine || isHidden || rafId !== null) return;
      lastTime = getNow();
      if (typeof global.requestAnimationFrame === 'function') {
        rafId = global.requestAnimationFrame(loop);
      }
    }

    function stopLoop() {
      if (rafId !== null && typeof global.cancelAnimationFrame === 'function') {
        global.cancelAnimationFrame(rafId);
      }
      rafId = null;
    }

    function addListener(target, event, fn, opts) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(event, fn, opts);
      listeners.push({ target: target, event: event, fn: fn, opts: opts });
    }

    function clearListeners() {
      for (var i = 0; i < listeners.length; i++) {
        var l = listeners[i];
        if (l.target && typeof l.target.removeEventListener === 'function') {
          l.target.removeEventListener(l.event, l.fn, l.opts);
        }
      }
      listeners.length = 0;
    }

    function bindInteractions() {
      if (!canvas) return;
      if (canvas.style) {
        canvas.style.cursor = 'grab';
        if (!canvas.style.touchAction) {
          canvas.style.touchAction = 'pan-y';
        }
      }

      var onDragStart = function (clientX, clientY, pointerId) {
        state.isDragging = true;
        state.lastDragX = clientX;
        state.lastDragY = clientY;
        state.activePointerId = pointerId;
        state.velYaw = 0;
        state.velPitch = 0;
        state.targetYaw = null;
        state.targetPitch = null;
        state.idleAfterDrag = 0;
        if (canvas && canvas.style) canvas.style.cursor = 'grabbing';
      };

      var onDragMove = function (clientX, clientY) {
        if (!state.isDragging) return;
        var dx = clientX - state.lastDragX;
        var dy = clientY - state.lastDragY;
        state.lastDragX = clientX;
        state.lastDragY = clientY;

        var dYaw = dx * 0.0085;
        var dPitch = dy * 0.0068;
        state.yaw += dYaw;
        state.pitch = clamp(state.pitch + dPitch, MIN_PITCH, MAX_PITCH);
        state.velYaw = clamp(dYaw * 55, -8.5, 8.5);
        state.velPitch = clamp(dPitch * 55, -6.5, 6.5);
      };

      var onDragEnd = function () {
        if (!state.isDragging) return;
        state.isDragging = false;
        state.activePointerId = null;
        state.idleAfterDrag = 0;
        if (canvas && canvas.style) canvas.style.cursor = 'grab';
      };

      if (typeof global.PointerEvent === 'function') {
        addListener(canvas, 'pointerdown', function (e) {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          onDragStart(e.clientX, e.clientY, e.pointerId);
          if (canvas.setPointerCapture) {
            try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
          }
        });
        addListener(canvas, 'pointermove', function (e) {
          if (!state.isDragging || (state.activePointerId !== null && e.pointerId !== state.activePointerId)) return;
          onDragMove(e.clientX, e.clientY);
        });
        addListener(canvas, 'pointerup', function (e) {
          if (state.activePointerId !== null && e.pointerId !== state.activePointerId) return;
          onDragEnd();
        });
        addListener(canvas, 'pointercancel', onDragEnd);
      } else {
        addListener(canvas, 'mousedown', function (e) {
          if (e.button !== 0) return;
          onDragStart(e.clientX, e.clientY, null);
        });
        addListener(global, 'mousemove', function (e) {
          if (state.isDragging) onDragMove(e.clientX, e.clientY);
        });
        addListener(global, 'mouseup', onDragEnd);
      }

      // Two-finger touch pinch zoom without hijacking single-finger vertical page scroll
      addListener(canvas, 'touchstart', function (e) {
        if (e.touches && e.touches.length === 2) {
          var dx = e.touches[0].clientX - e.touches[1].clientX;
          var dy = e.touches[0].clientY - e.touches[1].clientY;
          state.pinchDist = Math.sqrt(dx * dx + dy * dy);
        }
      }, { passive: true });

      addListener(canvas, 'touchmove', function (e) {
        if (e.touches && e.touches.length === 2 && state.pinchDist > 0) {
          var dx = e.touches[0].clientX - e.touches[1].clientX;
          var dy = e.touches[0].clientY - e.touches[1].clientY;
          var dist = Math.sqrt(dx * dx + dy * dy);
          var delta = (state.pinchDist - dist) * 0.015;
          state.pinchDist = dist;
          state.targetDistance = clamp(state.targetDistance + delta, MIN_DIST, MAX_DIST);
        }
      }, { passive: true });

      // Clamped wheel zoom ONLY while actively dragging or holding Ctrl/Meta (never hijacks page scroll!)
      addListener(canvas, 'wheel', function (e) {
        if (state.isDragging || e.ctrlKey || e.metaKey) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          var step = clamp(e.deltaY, -120, 120) * 0.0055;
          state.targetDistance = clamp(state.targetDistance + step, MIN_DIST, MAX_DIST);
        }
      }, { passive: false });

      // Double-click smoothly resets view
      addListener(canvas, 'dblclick', resetView);
    }

    function destroy() {
      stopLoop();
      clearListeners();
      if (resizeObserver) {
        try { resizeObserver.disconnect(); } catch (_) {}
        resizeObserver = null;
      }
      if (engine) {
        engine.destroy();
        engine = null;
      }
      if (canvas && canvas.style) {
        canvas.style.cursor = '';
      }
      canvas = null;
    }

    function init(canvasEl, initialModelType) {
      destroy();
      canvas = resolveCanvas(canvasEl);
      if (!canvas) {
        return { mode: 'canvas2d', destroy: destroy };
      }

      var type = normalizeArtifactType(initialModelType || state.currentType);
      state.currentType = type;
      var def = ARTIFACT_VIEW_DEFAULTS[type];
      state.yaw = def.yaw;
      state.pitch = def.pitch;
      state.targetYaw = null;
      state.targetPitch = null;
      state.velYaw = 0;
      state.velPitch = 0;
      state.distance = def.dist;
      state.targetDistance = def.dist;
      state.isDragging = false;
      state.idleAfterDrag = 2.0;

      var THREE = getThree();
      if (THREE) {
        engine = createArtifactWebGLEngine(THREE, canvas, state);
      }
      if (!engine) {
        engine = createArtifactCanvas2DEngine(canvas, state);
      }
      if (!engine) {
        return { mode: 'canvas2d', destroy: destroy };
      }

      handleResize();
      bindInteractions();
      addListener(global, 'resize', handleResize, { passive: true });

      if (typeof document !== 'undefined') {
        isHidden = !!document.hidden;
        addListener(document, 'visibilitychange', function () {
          isHidden = !!document.hidden;
          if (isHidden) {
            stopLoop();
          } else {
            lastTime = getNow();
            startLoop();
          }
        });
      }

      if (typeof global.ResizeObserver === 'function') {
        try {
          resizeObserver = new global.ResizeObserver(handleResize);
          resizeObserver.observe(canvas);
        } catch (_) {
          resizeObserver = null;
        }
      }

      engine.update(0.016);
      startLoop();

      return {
        mode: engine.mode,
        destroy: destroy
      };
    }

    function setArtifact(modelType) {
      var nextType = normalizeArtifactType(modelType);
      state.currentType = nextType;
      var def = ARTIFACT_VIEW_DEFAULTS[nextType];
      // Normalize yaw to avoid spinning multiple full rotations on transition
      var twoPi = Math.PI * 2;
      state.yaw = ((state.yaw % twoPi) + twoPi) % twoPi;
      if (state.yaw > Math.PI) state.yaw -= twoPi;
      state.targetYaw = def.yaw;
      state.targetPitch = def.pitch;
      state.targetDistance = def.dist;
      state.velYaw = 0;
      state.velPitch = 0;
    }

    function setAutoRotate(enabled) {
      state.autoRotate = !!enabled;
      if (state.autoRotate) {
        state.idleAfterDrag = 2.0;
      }
    }

    function resetView() {
      var def = ARTIFACT_VIEW_DEFAULTS[state.currentType] || ARTIFACT_VIEW_DEFAULTS.huTablet;
      var twoPi = Math.PI * 2;
      state.yaw = ((state.yaw % twoPi) + twoPi) % twoPi;
      if (state.yaw > Math.PI) state.yaw -= twoPi;
      state.targetYaw = def.yaw;
      state.targetPitch = def.pitch;
      state.targetDistance = def.dist;
      state.velYaw = 0;
      state.velPitch = 0;
    }

    function zoom(delta) {
      var d = Number(delta);
      if (!isFinite(d)) return;
      state.targetDistance = clamp(state.targetDistance + d, MIN_DIST, MAX_DIST);
    }

    return {
      init: init,
      setArtifact: setArtifact,
      setAutoRotate: setAutoRotate,
      resetView: resetView,
      zoom: zoom,
      destroy: destroy
    };
  })();

  /* =========================================================================
   * 5. Export Globals on window
   * ========================================================================= */

  global.DiRenjieScene = DiRenjieScene;
  global.DiRenjieArtifactStage = DiRenjieArtifactStage;
})(typeof window !== 'undefined' ? window : globalThis);
