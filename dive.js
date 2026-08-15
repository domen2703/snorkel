/* ==========================================================================
   Snorkel Explore — scroll-driven descent

   Hero clip loops above the fold, the descent is scrubbed by scroll, the
   footer clip loops once the page bottoms out.

   The descent is a JPEG sequence stepped on a canvas, on every device. It
   used to scrub the source video on desktop, which is cheaper to ship but
   never truly smooth: an exact seek has to decode from the preceding
   keyframe forward, so the descent advances only as fast as seeks happen to
   land, and a seek that arrives late shows as a stall. Painting a decoded
   still costs nothing and always lands on the frame the scroll asked for.

   Each hand-off is a cross-fade rather than a cut. The clips no longer share
   exact boundary frames — the descent is a separate render, framed a couple
   of pixels off the two clips either side of it — and a cut puts that seam
   on screen for a frame. A dissolve short enough to read as a cut hides it.
   ========================================================================== */

(function () {
  "use strict";

  var PORTRAIT = window.matchMedia(
    "(orientation: portrait) and (max-width: 900px)"
  ).matches;

  var DIR = PORTRAIT ? "media/phone/" : "media/";
  var FRAME_PREFIX = DIR + "frames/frame-";
  var TOTAL_FRAMES = 361;

  var stage = document.querySelector(".stage");
  var heroVideo = document.getElementById("stage-video");
  var footerVideo = document.getElementById("stage-footer-video");
  var canvas = document.getElementById("stage-canvas");

  if (!stage || !canvas) return;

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

  /* ============================================================== descent */

  var ctx = canvas.getContext("2d", { alpha: false });
  var images = new Array(TOTAL_FRAMES);
  var ready = new Array(TOTAL_FRAMES);
  var drawn = -1;
  var painted = false;
  var sizedW = 0;
  var sizedH = 0;

  /* Reallocating the backing store clears it, so it is done only when the
     viewport really changed size. A phone fires resize continuously while the
     address bar collapses, and reallocating on each one threw the frame away
     mid-scroll and repainted it — the descent's one visible stutter. */
  function sizeCanvas() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.round(window.innerWidth * dpr);
    var h = Math.round(window.innerHeight * dpr);
    if (w === sizedW && h === sizedH) return false;
    sizedW = canvas.width = w;
    sizedH = canvas.height = h;
    drawn = -1; /* the store is blank again; whatever was up must be redrawn */
    return true;
  }

  function paint(img) {
    var cw = canvas.width,
      ch = canvas.height,
      iw = img.naturalWidth,
      ih = img.naturalHeight;
    if (!iw || !ih) return;
    /* The same fit object-fit: cover gives the two clips, so the three layers
       are cropped identically and a cross-fade between them holds still. */
    var s = Math.max(cw / iw, ch / ih);
    ctx.drawImage(img, (cw - iw * s) / 2, (ch - ih * s) / 2, iw * s, ih * s);

    if (!painted) {
      painted = true;
      /* Only now is it safe to fade the hero out: until the canvas holds a
         frame it is a blank rectangle, and handing the stage to it early is
         what used to flash black on the first scroll of a cold load. */
      stage.classList.add("is-scrub-ready");
    }
  }

  /* The nearest frame that has arrived. With the load order below, that is
     never far: the whole descent is covered coarsely within the first dozen
     frames, so an early scroll shows the right moment slightly soft in time
     rather than the wrong moment entirely. */
  function nearest(i) {
    if (ready[i]) return i;
    for (var d = 1; d < TOTAL_FRAMES; d++) {
      if (i - d >= 0 && ready[i - d]) return i - d;
      if (i + d < TOTAL_FRAMES && ready[i + d]) return i + d;
    }
    return -1;
  }

  function seek(progress) {
    var i = Math.round(progress * (TOTAL_FRAMES - 1));
    var j = nearest(i);
    if (j === -1 || j === drawn) return;
    paint(images[j]);
    drawn = j;
  }

  function srcFor(n) {
    var s = String(n + 1);
    while (s.length < 4) s = "0" + s;
    return FRAME_PREFIX + s + ".jpg";
  }

  /* Coarse to fine, rather than first to last. Loading in order means that a
     reader who scrolls before the sequence is in has nothing ahead of them —
     every frame past the download edge falls back to the last one that
     arrived, and the descent sticks. Halving the stride each pass covers the
     whole scroll almost immediately and then fills in: after a dozen frames
     no scroll position is more than a handful of frames from a real one, and
     every pass after that halves the error again.

     The two ends come first: they are the frames the hero and footer clips
     cross-fade with, and they are the two the reader is guaranteed to see. */
  function loadOrder(n) {
    var order = [0, n - 1];
    var seen = new Array(n);
    seen[0] = seen[n - 1] = true;
    for (var step = 64; step >= 1; step = step >> 1) {
      for (var i = 0; i < n; i += step) {
        if (!seen[i]) {
          seen[i] = true;
          order.push(i);
        }
      }
    }
    return order;
  }

  var order = loadOrder(TOTAL_FRAMES);
  var next = 0;
  var loaded = 0;

  /* Hand over to the footer clip once the descent has a working head start,
     not once it is finished. The full sequence is fifteen megabytes; waiting
     for the last frame meant the footer clip — five more — only began
     downloading around the time the reader was already near the bottom. With
     the coarse-first order above, this many frames is a complete pass over
     the descent rather than its opening seconds. */
  var HANDOVER = 24;

  function done() {
    if (++loaded === HANDOVER) armFooter();
  }

  function pump() {
    if (next >= order.length) return;
    var i = order[next++];
    var img = new Image();
    img.decoding = "async";

    var settled = false;
    var settle = function (ok) {
      if (settled) return;
      settled = true;
      if (ok) {
        images[i] = img;
        ready[i] = true;
        apply(); /* a frame this position wanted may have just arrived */
      }
      done();
      pump();
    };

    img.onload = function () {
      settle(true);
    };
    img.onerror = function () {
      settle(false);
    };
    img.src = srcFor(i);

    /* Warm the decode alongside, so the first drawImage of this frame is a
       copy rather than a decode on the main thread. Deliberately not what the
       queue waits on: decode() is not guaranteed to settle for an image the
       page never renders, and in a background tab it can hang outright —
       which, if the queue hung on it, would stop the descent loading at
       whatever handful of frames were in flight. Progress rides on onload;
       this is only an optimisation on top. */
    if (img.decode) img.decode().catch(function () {});
  }

  sizeCanvas();
  window.addEventListener("resize", function () {
    if (sizeCanvas()) apply();
  });
  for (var k = 0; k < 8; k++) pump();

  /* ============================================================== footer */

  /* Marked `preload="none"` in the markup so it never competes with the
     descent for bandwidth. Arming it is what starts the download, and that
     happens as soon as the descent has its first pass — not on arrival at the
     bottom, which is far too late to have a frame ready. */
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
      /* The hero also stands in while the canvas is still blank, so it keeps
         playing until the descent has actually taken the stage. */
      if (mode === "hero" || !painted) {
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
      var wanted = mode === "footer" ? footerVideo : heroVideo;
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
      var wanted = mode === "footer" ? footerVideo : heroVideo;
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
