/* ==========================================================================
   Snorkel Explore — scroll-driven descent

   Hero clip loops above the fold, the descent is scrubbed by scroll, the
   footer clip loops once the page bottoms out. Every hand-off is a hard cut
   because the clips share their boundary frames.

   The descent uses two different engines on purpose:

     desktop  scrubs the source video — highest quality, and seeking is
              cheap enough on a desktop decoder
     phones   step a preloaded JPEG sequence on a canvas — phone decoders
              seek far too slowly for 24fps scrubbing to hold up
   ========================================================================== */

(function () {
  "use strict";

  var PORTRAIT = window.matchMedia(
    "(orientation: portrait) and (max-width: 900px)"
  ).matches;

  var DIR = PORTRAIT ? "media/phone/" : "media/";
  var FRAME_PREFIX = DIR + "frames/ezgif-frame-";
  var TOTAL_FRAMES = 219;

  var stage = document.querySelector(".stage");
  var heroVideo = document.getElementById("stage-video");
  var scrollVideo = document.getElementById("stage-scroll-video");
  var footerVideo = document.getElementById("stage-footer-video");
  var canvas = document.getElementById("stage-canvas");

  if (!stage) return;

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* iOS only honours inline autoplay when muted and playsinline are true as
     *properties* at the moment the source is attached — the attributes alone
     are not enough once src is assigned from script. */
  function prime(v) {
    if (!v) return;
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
  }

  prime(heroVideo);
  prime(scrollVideo);
  prime(footerVideo);

  if (heroVideo) heroVideo.src = DIR + "hero.mp4";

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function scrubLength() {
    var doc = document.documentElement;
    return Math.max(doc.scrollHeight - window.innerHeight, 1);
  }

  /* ===================================================== descent engines */

  var seek; // seek(progress 0..1)

  if (PORTRAIT && canvas) {
    /* ---- phones: preloaded JPEG sequence on a canvas ------------------ */
    var ctx = canvas.getContext("2d", { alpha: false });
    var images = new Array(TOTAL_FRAMES);
    var ready = new Array(TOTAL_FRAMES);
    var drawn = -1;

    var sizeCanvas = function () {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      canvas.style.width = window.innerWidth + "px";
      canvas.style.height = window.innerHeight + "px";
      drawn = -1;
    };

    var paint = function (img) {
      var cw = canvas.width,
        ch = canvas.height,
        iw = img.naturalWidth,
        ih = img.naturalHeight;
      if (!iw || !ih) return;
      var s = Math.max(cw / iw, ch / ih);
      ctx.drawImage(img, (cw - iw * s) / 2, (ch - ih * s) / 2, iw * s, ih * s);
    };

    var nearest = function (i) {
      if (ready[i]) return i;
      for (var d = 1; d < TOTAL_FRAMES; d++) {
        if (i - d >= 0 && ready[i - d]) return i - d;
        if (i + d < TOTAL_FRAMES && ready[i + d]) return i + d;
      }
      return -1;
    };

    seek = function (progress) {
      var i = Math.round(progress * (TOTAL_FRAMES - 1));
      var j = nearest(i);
      if (j === -1 || j === drawn) return;
      paint(images[j]);
      drawn = j;
    };

    var srcFor = function (n) {
      var s = String(n + 1);
      while (s.length < 3) s = "0" + s;
      return FRAME_PREFIX + s + ".jpg";
    };

    var next = 0;
    var pump = function () {
      if (next >= TOTAL_FRAMES) return;
      var i = next++;
      var img = new Image();
      img.decoding = "async";
      img.onload = function () {
        images[i] = img;
        ready[i] = true;
        apply(); // a frame this scroll position wanted may have just arrived
        pump();
      };
      img.onerror = pump;
      img.src = srcFor(i);
    };

    sizeCanvas();
    window.addEventListener("resize", sizeCanvas);
    for (var k = 0; k < 8; k++) pump();
  } else if (scrollVideo) {
    /* ---- desktop: scrub the source video ------------------------------ */
    scrollVideo.src = DIR + "scroll.mp4";

    var duration = 0;
    var pending = null; // latest requested time while a seek is in flight

    scrollVideo.addEventListener("loadedmetadata", function () {
      duration = scrollVideo.duration || 0;
      apply();
    });

    /* Apply the newest target the moment the previous seek lands. Without
       this, every seek requested mid-flight is dropped and the descent
       advances only as often as seeks happen to complete — which is what
       turns 24fps footage into a handful of visible frames. */
    scrollVideo.addEventListener("seeked", function () {
      if (pending === null) return;
      var t = pending;
      pending = null;
      scrollVideo.currentTime = t;
    });

    seek = function (progress) {
      if (!duration) return;
      var t = clamp(progress * duration, 0, Math.max(duration - 0.02, 0));
      /* Half a frame at 24fps. Anything finer lands on the frame already
         on screen and only costs a redundant seek. */
      if (Math.abs(t - scrollVideo.currentTime) < 0.02) return;
      if (scrollVideo.seeking) {
        pending = t;
        return;
      }
      /* Deliberately not fastSeek(): it snaps to the nearest keyframe, which
         is exactly what makes the descent skip whole groups of frames. */
      scrollVideo.currentTime = t;
    };
  } else {
    seek = function () {};
  }

  /* ============================================================== footer */

  var footerArmed = false;
  function armFooter() {
    if (footerArmed || !footerVideo) return;
    footerArmed = true;
    footerVideo.src = DIR + "footer.mp4";
  }

  /* =============================================================== modes */

  function play(v) {
    var p = v.play();
    if (p && p.catch) p.catch(function () {});
  }

  var mode = "";
  function setMode(next) {
    if (next === mode) return;
    mode = next;
    stage.classList.toggle("is-scrubbing", next === "scrub");
    stage.classList.toggle("is-footer", next === "footer");

    if (heroVideo && !reduced) {
      if (next === "hero") play(heroVideo);
      else heroVideo.pause();
    }
    if (footerVideo && !reduced) {
      if (next === "footer") {
        play(footerVideo);
      } else {
        footerVideo.pause();
        if (footerArmed) footerVideo.currentTime = 0;
      }
    }
  }

  /* ============================================================== render */

  function apply() {
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var len = scrubLength();
    var progress = clamp(y / len, 0, 1);

    seek(progress);

    if (progress > 0.75) armFooter();

    /* 2px tolerance: browsers report fractional offsets and some never quite
       reach scrollHeight - innerHeight exactly. */
    if (y >= len - 2) setMode("footer");
    else if (y > 0) setMode("scrub");
    else setMode("hero");
  }

  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      apply();
    });
  }

  /* ================================================================ init */

  apply();

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", apply);
  window.addEventListener("load", apply);

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      ticking = false;
      apply();
    }
  });

  function retryOn(v, wanted) {
    if (!v || reduced) return;
    v.addEventListener("canplay", function () {
      if (mode === wanted) play(v);
    });
  }
  retryOn(heroVideo, "hero");
  retryOn(footerVideo, "footer");

  if (reduced && heroVideo) {
    heroVideo.removeAttribute("autoplay");
    heroVideo.pause();
  }

  /* Last resort for the strictest autoplay policies (iOS Low Power Mode
     refuses inline autoplay outright): start on the first interaction. */
  if (!reduced) {
    var kick = function () {
      if (mode === "hero" && heroVideo && heroVideo.paused) play(heroVideo);
      if (mode === "footer" && footerVideo && footerVideo.paused) play(footerVideo);
    };
    ["touchstart", "pointerdown", "keydown"].forEach(function (ev) {
      window.addEventListener(ev, kick, { once: true, passive: true });
    });
  }
})();
