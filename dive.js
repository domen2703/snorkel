/* ==========================================================================
   Snorkel Explore — scroll-driven descent
   Frame 1 of the sequence matches the hero video's first/last frame, so the
   swap from video to canvas at the first scroll pixel is seamless.
   No CSS transitions or animations are used: every visual change here is
   driven directly by scroll position.
   ========================================================================== */

(function () {
  "use strict";

  var TOTAL = 219;               // frames in media/frames
  var PAD = 3;                   // ezgif-frame-001.jpg
  var PREFIX = "media/frames/ezgif-frame-";
  var SUFFIX = ".jpg";

  var stage = document.querySelector(".stage");
  var video = document.getElementById("stage-video");
  var canvas = document.getElementById("stage-canvas");
  var dive = document.getElementById("dive");
  var copy = document.getElementById("dive-copy");
  var cue = document.getElementById("dive-cue");
  var header = document.querySelector(".site-header");

  if (!stage || !canvas || !dive) return;

  var ctx = canvas.getContext("2d", { alpha: false });
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* On small screens load every other frame — half the bytes, and scrubbing
     stays smooth because the pace is set by the reader's scroll, not by fps. */
  var step = window.matchMedia("(max-width: 700px)").matches ? 2 : 1;

  var numbers = [];
  for (var n = 1; n <= TOTAL; n += step) numbers.push(n);
  if (numbers[numbers.length - 1] !== TOTAL) numbers.push(TOTAL);

  var COUNT = numbers.length;
  var images = new Array(COUNT);
  var ready = new Array(COUNT);
  var loadedCount = 0;
  var currentIndex = -1;
  var inDive = false;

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

  /* Cover-fit, same framing rule as object-fit: cover on the video. */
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
      loadedCount++;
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
      var i = next++;
      load(i, pump);
    }

    // Frame 1 first — it is also the video poster, so it is likely cached.
    load(0, function () {
      for (var k = 0; k < concurrency; k++) pump();
    });
  }

  /* ------------------------------------------------------------ scroll */

  function scrubLength() {
    return Math.max(dive.offsetHeight - window.innerHeight, 1);
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  /* Synchronous: safe to call from anywhere. showFrame() and the class
     toggles are all no-ops when nothing has actually changed. */
  function render() {
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var progress = clamp(y / scrubLength(), 0, 1);

    showFrame(Math.round(progress * (COUNT - 1)));

    /* Above the fold the looping video plays; the moment the page moves we
       hand over to the canvas. Frame 1 matches the video, so it lines up. */
    var wantDive = y > 0;
    if (wantDive !== inDive) {
      inDive = wantDive;
      stage.classList.toggle("is-scrubbing", inDive);
      if (video && !reduced) {
        if (inDive) video.pause();
        else video.play().catch(function () {});
      }
    }

    /* Hero copy clears out over the first stretch of the descent so the
       reef is unobstructed. Driven by scroll, not by a timed animation. */
    if (copy) {
      var fade = clamp(1 - progress / 0.14, 0, 1);
      copy.style.opacity = fade;
      copy.style.visibility = fade === 0 ? "hidden" : "visible";
    }
    if (cue) {
      cue.style.opacity = clamp(1 - progress / 0.05, 0, 1);
    }

    /* Solid header only once the black content has reached the top. */
    if (header) header.classList.toggle("is-solid", progress >= 1);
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

  /* Some browsers restore scroll position after load; re-sync once settled. */
  window.addEventListener("load", render);

  /* A hidden tab suspends rAF, so any scrolling that happened while we were
     away has not been drawn. Catch up the moment we are visible again. */
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      ticking = false;
      render();
    }
  });

  if (video) {
    if (reduced) {
      video.removeAttribute("autoplay");
      video.pause();
    } else {
      // Autoplay can be refused until the video is ready; retry once it is.
      video.addEventListener("canplay", function () {
        if (!inDive) video.play().catch(function () {});
      });
    }
  }
})();
