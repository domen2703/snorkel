/* ==========================================================================
   Snorkel Explore — scroll-driven descent
   The reef sequence is the page background, so it scrubs across the whole
   document: the top of the page is the surface, the bottom is the reef.
   Frame 1 matches the hero video's first and last frame, which is why the
   hand-off at the first scroll pixel needs no crossfade.
   ========================================================================== */

(function () {
  "use strict";

  var TOTAL = 219;
  var PAD = 3;
  var SUFFIX = ".jpg";

  /* Portrait phones get their own recomposed footage rather than a centre
     crop of the landscape frames. Landscape phones keep the wide set, which
     is why this tests orientation and not width alone. The choice is made
     once at load: re-fetching ~7 MB on every device rotation would cost far
     more than the cover-fit crop it would save. */
  var PORTRAIT = window.matchMedia(
    "(orientation: portrait) and (max-width: 900px)"
  ).matches;

  var PREFIX = PORTRAIT
    ? "media/phone/frames/ezgif-frame-"
    : "media/frames/ezgif-frame-";

  var HERO_SRC = PORTRAIT ? "media/phone/hero.mp4" : "media/hero.mp4";
  var FOOTER_SRC = PORTRAIT ? "media/phone/footer.mp4" : "media/footer.mp4";

  var stage = document.querySelector(".stage");
  var video = document.getElementById("stage-video");
  var footerVideo = document.getElementById("stage-footer-video");
  var canvas = document.getElementById("stage-canvas");

  if (!stage || !canvas) return;

  /* The hero video, its poster and the frame sequence are all chosen by the
     single PORTRAIT check above, so a phone can never end up playing the
     landscape hero against portrait scroll frames. This has to happen in JS:
     <source media> is ignored by iOS Safari, and `poster` has no media form
     at all. The markup ships no src, so nothing is fetched before this runs. */
  if (video) {
    video.setAttribute("poster", PREFIX + "001" + SUFFIX);
    video.src = HERO_SRC;
  }

  var ctx = canvas.getContext("2d", { alpha: false });
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Phones now have footage cut for them, so they get the full sequence.
     Only an explicit data-saver request halves it — scrubbing survives that
     because the pace is set by the reader's scroll, not by a frame rate. */
  var conn = navigator.connection || {};
  var step = conn.saveData ? 2 : 1;

  var numbers = [];
  for (var n = 1; n <= TOTAL; n += step) numbers.push(n);
  if (numbers[numbers.length - 1] !== TOTAL) numbers.push(TOTAL);

  var COUNT = numbers.length;
  var images = new Array(COUNT);
  var ready = new Array(COUNT);
  var currentIndex = -1;

  function src(num) {
    var s = String(num);
    while (s.length < PAD) s = "0" + s;
    return PREFIX + s + SUFFIX;
  }

  /* ------------------------------------------------------------ canvas */

  function sizeCanvas() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = window.innerWidth;
    var h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    currentIndex = -1; // force a redraw at the new size
  }

  /* Cover-fit: same framing rule as object-fit: cover on the video. */
  function paint(img) {
    var cw = canvas.width;
    var ch = canvas.height;
    var iw = img.naturalWidth;
    var ih = img.naturalHeight;
    if (!iw || !ih) return;

    var scale = Math.max(cw / iw, ch / ih);
    var w = iw * scale;
    var h = ih * scale;
    ctx.drawImage(img, (cw - w) / 2, (ch - h) / 2, w, h);
  }

  /* While frames are still arriving, fall back to the closest one we have
     so scrubbing never shows a blank canvas. */
  function nearestReady(i) {
    if (ready[i]) return i;
    for (var d = 1; d < COUNT; d++) {
      if (i - d >= 0 && ready[i - d]) return i - d;
      if (i + d < COUNT && ready[i + d]) return i + d;
    }
    return -1;
  }

  function showFrame(i) {
    var j = nearestReady(i);
    if (j === -1 || j === currentIndex) return;
    paint(images[j]);
    currentIndex = j;
  }

  /* ----------------------------------------------------------- loading */

  function load(i, done) {
    var img = new Image();
    img.decoding = "async";
    img.onload = function () {
      images[i] = img;
      ready[i] = true;
      /* Repaint as frames arrive: the page can load already scrolled (scroll
         restoration, a refresh part-way down), and the frame this position
         needs may not have existed the last time we drew. */
      render();
      done();
    };
    img.onerror = done;
    img.src = src(numbers[i]);
  }

  function loadAll() {
    var next = 0;
    var concurrency = 8;

    function pump() {
      if (next >= COUNT) return;
      load(next++, pump);
    }

    // Frame 1 first — it is also the video poster, so it is likely cached.
    load(0, function () {
      for (var k = 0; k < concurrency; k++) pump();
    });
  }

  /* ------------------------------------------------------------ scroll */

  function scrubLength() {
    var doc = document.documentElement;
    return Math.max(doc.scrollHeight - window.innerHeight, 1);
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  /* The footer clip is 5 MB and only ever seen at the very bottom, so it is
     not fetched until the reader is most of the way down. */
  var footerArmed = false;
  function armFooter() {
    if (footerArmed || !footerVideo) return;
    footerArmed = true;
    footerVideo.src = FOOTER_SRC;
  }

  /* hero | scrub | footer — exclusive, and each transition is a cut rather
     than a blend because the boundary frames are shared: the hero clip's
     first frame is sequence frame 1, and the footer clip's is frame 219. */
  var mode = "";
  function setMode(next) {
    if (next === mode) return;
    mode = next;
    stage.classList.toggle("is-scrubbing", next === "scrub");
    stage.classList.toggle("is-footer", next === "footer");

    if (video && !reduced) {
      if (next === "hero") video.play().catch(function () {});
      else video.pause();
    }
    if (footerVideo && !reduced) {
      if (next === "footer") {
        footerVideo.play().catch(function () {});
      } else {
        footerVideo.pause();
        /* Back to the top of the clip so the next arrival starts on the
           frame the sequence just ended on, not wherever it left off. */
        if (footerArmed) footerVideo.currentTime = 0;
      }
    }
  }

  /* Synchronous and idempotent: safe to call from anywhere. showFrame() and
     setMode() are no-ops when nothing has actually changed. */
  function render() {
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var len = scrubLength();
    var progress = clamp(y / len, 0, 1);

    showFrame(Math.round(progress * (COUNT - 1)));

    if (progress > 0.8) armFooter();

    /* A 2px tolerance: browsers report fractional scroll offsets, and some
       never quite reach scrollHeight - innerHeight exactly. */
    if (y >= len - 2) setMode("footer");
    else if (y > 0) setMode("scrub");
    else setMode("hero");
  }

  /* Coalesce scroll bursts into one paint per frame. */
  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      render();
    });
  }

  /* -------------------------------------------------------------- init */

  sizeCanvas();
  loadAll();
  render();

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", function () {
    sizeCanvas();
    render();
  });

  /* The document can grow after load (fonts, images), which changes the
     scrub range — re-sync when it settles. */
  window.addEventListener("load", render);

  /* A hidden tab suspends rAF, so scrolling that happened while we were away
     has not been drawn. Catch up the moment we are visible again. */
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      ticking = false;
      render();
    }
  });

  if (footerVideo && !reduced) {
    /* The source is attached only once the reader is near the bottom, so the
       first play() almost always lands before the clip is decodable. Retry
       when it is, provided we are still down there. */
    footerVideo.addEventListener("canplay", function () {
      if (mode === "footer") footerVideo.play().catch(function () {});
    });
  }

  if (video) {
    if (reduced) {
      video.removeAttribute("autoplay");
      video.pause();
    } else {
      // Autoplay can be refused until the video is ready; retry once it is.
      video.addEventListener("canplay", function () {
        if (mode === "hero") video.play().catch(function () {});
      });
    }
  }
})();
