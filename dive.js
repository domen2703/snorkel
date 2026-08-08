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
    v.controls = false;
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    /* The spelling older iOS reads. Harmless everywhere else. */
    v.setAttribute("webkit-playsinline", "");
  }

  prime(heroVideo);
  prime(scrollVideo);
  prime(footerVideo);

  /* Assigning src is enough — it starts the resource selection algorithm on
     its own. Do not add a load() call after it: load() aborts the load already
     in flight and restarts it outside any user gesture, and WebKit treats that
     as grounds to withhold autoplay, which is how the hero ends up sitting
     behind a tap-to-play button on iOS. */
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
    var descentLoaded = 0;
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

    /* Hand over to the footer clip once the descent has a working head start,
       not once it is finished. The full sequence is 219 files and about seven
       megabytes; waiting for the last one meant that on a phone the footer
       clip — five more megabytes — only began downloading around the time the
       reader was already near the bottom, and the stage held the descent's
       last frame because the clip still had nothing to paint. A couple of
       dozen frames covers the opening of the scroll; the rest of the sequence
       and the footer clip then load alongside each other, both of them well
       ahead of being needed. */
    var HANDOVER = 24;

    var done = function () {
      if (++descentLoaded === HANDOVER) armFooter();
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
        done();
        pump();
      };
      img.onerror = function () {
        done();
        pump();
      };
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

    /* Same hand-off as the phone path: the footer clip waits until the
       descent has everything it needs. */
    scrollVideo.addEventListener("canplaythrough", armFooter);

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

  /* Marked `preload="none"` in the markup so it never competes with the
     descent for bandwidth. Arming it is what starts the download, and that
     happens as soon as the descent is loaded — not on arrival at the bottom,
     which is far too late to have a frame ready. */
  var footerArmed = false;
  var footerReady = false;

  function armFooter() {
    if (footerArmed || !footerVideo) return;
    footerArmed = true;
    footerVideo.preload = "auto";
    /* Same as the hero: src alone, never load(). */
    footerVideo.src = DIR + "footer.mp4";
  }

  /* =============================================================== modes */

  function play(v) {
    if (!v || reduced) return;
    var p = v.play();
    if (p && p.catch) p.catch(function () {});
  }

  var mode = "";

  function setMode(next) {
    if (next !== mode) {
      mode = next;
      stage.classList.toggle("is-scrubbing", next === "scrub");
      stage.classList.toggle("is-footer", next === "footer");

      /* The loop starts from its first frame every time it comes back up.
         Guarded on metadata: seeking a clip that has not loaded yet only
         interrupts the fetch it is waiting on. */
      if (next !== "footer" && footerVideo && footerVideo.readyState >= 1) {
        footerVideo.currentTime = 0;
      }
    }
    syncPlayback();
  }

  /* Runs on every frame rather than only on a mode change. A clip the browser
     stopped on its own — a backgrounded tab, an iOS interruption, an autoplay
     attempt that was rejected before the source had loaded — would otherwise
     stay paused for good, because a mode that never changes never asks it to
     play a second time. */
  function syncPlayback() {
    /* The readiness gate is not a playback concern and runs either way: a
       reader who asked for reduced motion still gets a still frame here, and
       it should be the footer clip's, not whatever the descent ended on.

       HAVE_CURRENT_DATA — the clip owns a frame it can actually paint. Until
       this flips, the stage keeps showing the descent's last frame, so
       bottoming out before the download finishes shows the reef rather than
       an empty black stage. Sticky: a later network stall drops readyState
       back, and cutting away at that point would only flicker. */
    if (!footerReady && footerVideo && footerVideo.readyState >= 2) {
      footerReady = true;
      stage.classList.add("is-footer-ready");
    }

    if (reduced) return;

    if (heroVideo) {
      if (mode === "hero") {
        if (heroVideo.paused) play(heroVideo);
      } else if (!heroVideo.paused) {
        heroVideo.pause();
      }
    }

    if (footerVideo && footerArmed) {
      if (mode === "footer") {
        if (footerVideo.paused) play(footerVideo);
      } else if (!footerVideo.paused) {
        footerVideo.pause();
      }
    }
  }

  /* ============================================================== render */

  function apply() {
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var len = scrubLength();
    var progress = clamp(y / len, 0, 1);

    seek(progress);

    /* Backstop, in case the hand-off above has not fired yet. */
    if (progress > 0.25) armFooter();

    /* The tolerance is relative, not the 2px it was. On a phone the address
       bar collapses as you scroll, so innerHeight grows under you and the
       scroll length this is measured against moves while you are moving —
       land a pixel or two short of an absolute threshold and the footer never
       arrives at all. Four thousandths of the page is a few pixels on a long
       one and still well inside the last frame of the descent. */
    if (y >= len - Math.max(2, len * 0.004)) setMode("footer");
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

  /* Every point at which a clip's readiness can change, so the first frame
     that becomes available is acted on rather than waited out. */
  ["loadeddata", "canplay", "canplaythrough", "playing", "waiting"].forEach(
    function (ev) {
      if (heroVideo) heroVideo.addEventListener(ev, syncPlayback);
      if (footerVideo) footerVideo.addEventListener(ev, syncPlayback);
    }
  );

  if (reduced && heroVideo) {
    heroVideo.removeAttribute("autoplay");
    heroVideo.pause();
  }

  /* Autoplay policies do not all decide at the same moment. Some refuse the
     first attempt and allow a later one, some only make up their mind once
     enough of the clip has buffered, and iOS in particular can decline while
     the tab is still settling. The readiness events above cover most of it;
     this covers the rest, by simply asking again a handful of times over the
     first few seconds and then stopping. It costs nothing once something is
     playing — syncPlayback only calls play() on a clip that is paused. */
  if (!reduced) {
    var attempts = 0;
    var nudge = setInterval(function () {
      syncPlayback();
      var wanted = mode === "hero" ? heroVideo : mode === "footer" ? footerVideo : null;
      if (++attempts >= 12 || (wanted && !wanted.paused)) clearInterval(nudge);
    }, 400);
  }

  /* Last resort for the strictest policies — Low Power Mode and Low Data Mode
     both refuse inline autoplay outright, and no amount of retrying moves
     them. The clips carry no audio track, which is what normally buys an
     exemption, but where it does not the first touch has to serve. Kept
     listening rather than spent on a single `once`, since an early tap can
     land before the clip has loaded and be wasted. */
  if (!reduced) {
    var EVENTS = ["touchstart", "pointerdown", "keydown"];

    var kick = function () {
      syncPlayback();
      var wanted = mode === "hero" ? heroVideo : mode === "footer" ? footerVideo : null;
      if (wanted && !wanted.paused) {
        EVENTS.forEach(function (ev) {
          window.removeEventListener(ev, kick);
        });
      }
    };

    EVENTS.forEach(function (ev) {
      window.addEventListener(ev, kick, { passive: true });
    });
  }
})();
