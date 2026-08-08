/* ==========================================================================
   Snorkel Explore — scroll-driven descent

   Three clips share one fixed stage and one scroll position:

     hero    loops above the fold
     scroll  paused, its currentTime driven directly by scroll progress
     footer  loops once the page bottoms out

   The boundary frames are shared between clips, so every hand-off is a hard
   cut with nothing to blend. Scrubbing the source video rather than a JPEG
   frame sequence keeps the scroll footage at the same quality as the two
   clips either side of it, and guarantees its last frame is exactly the
   footer clip's first frame — they come out of the same export.
   ========================================================================== */

(function () {
  "use strict";

  /* Portrait phones get their own recomposed footage rather than a centre
     crop of the landscape cut. Landscape phones keep the wide set, which is
     why this tests orientation and not width alone. Decided once at load:
     re-fetching on every device rotation would cost far more than the
     cover-fit crop it would save. */
  var PORTRAIT = window.matchMedia(
    "(orientation: portrait) and (max-width: 900px)"
  ).matches;

  var DIR = PORTRAIT ? "media/phone/" : "media/";
  var HERO_SRC = DIR + "hero.mp4";
  var SCROLL_SRC = DIR + "scroll.mp4";
  var FOOTER_SRC = DIR + "footer.mp4";

  var stage = document.querySelector(".stage");
  var heroVideo = document.getElementById("stage-video");
  var scrollVideo = document.getElementById("stage-scroll-video");
  var footerVideo = document.getElementById("stage-footer-video");

  if (!stage || !scrollVideo) return;

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* iOS only honours inline autoplay when muted and playsinline are true as
     *properties* at the moment the source is attached — the attributes alone
     are not enough once src is assigned from script. This is why the phone
     hero was loading but never starting. */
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

  if (heroVideo) heroVideo.src = HERO_SRC;
  scrollVideo.src = SCROLL_SRC;

  /* ------------------------------------------------------------ scrubbing */

  var duration = 0;
  scrollVideo.addEventListener("loadedmetadata", function () {
    duration = scrollVideo.duration || 0;
    apply();
  });

  function scrubLength() {
    var doc = document.documentElement;
    return Math.max(doc.scrollHeight - window.innerHeight, 1);
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  var lastSeek = -1;
  function seekTo(progress) {
    if (!duration) return;
    var t = clamp(progress * duration, 0, Math.max(duration - 0.02, 0));
    /* Skip sub-frame moves: at 24fps anything under ~1/48s lands on the frame
       already on screen, and a redundant seek is the main cause of stutter. */
    if (Math.abs(t - lastSeek) < 0.02) return;
    lastSeek = t;
    if (scrollVideo.fastSeek) {
      try {
        scrollVideo.fastSeek(t);
        return;
      } catch (e) {
        /* fall through to currentTime */
      }
    }
    scrollVideo.currentTime = t;
  }

  /* --------------------------------------------------------------- footer */

  /* The footer clip is only ever seen at the very bottom, so it is not
     fetched until the reader is most of the way down. */
  var footerArmed = false;
  function armFooter() {
    if (footerArmed || !footerVideo) return;
    footerArmed = true;
    footerVideo.src = FOOTER_SRC;
  }

  /* ---------------------------------------------------------------- modes */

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
        /* Rewind so the next arrival starts on the frame the scroll clip
           ends on, rather than wherever it was left. */
        if (footerArmed) footerVideo.currentTime = 0;
      }
    }
  }

  function play(v) {
    var p = v.play();
    if (p && p.catch) p.catch(function () {});
  }

  /* --------------------------------------------------------------- render */

  function apply() {
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var len = scrubLength();
    var progress = clamp(y / len, 0, 1);

    seekTo(progress);

    if (progress > 0.75) armFooter();

    /* A 2px tolerance: browsers report fractional scroll offsets and some
       never quite reach scrollHeight - innerHeight exactly. */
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

  /* ----------------------------------------------------------------- init */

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

  /* Autoplay can be refused until a clip is decodable; retry once it is. */
  function retryOn(v, wanted) {
    if (!v || reduced) return;
    v.addEventListener("canplay", function () {
      if (mode === wanted) play(v);
    });
  }
  retryOn(heroVideo, "hero");
  retryOn(footerVideo, "footer");

  if (reduced) {
    if (heroVideo) heroVideo.removeAttribute("autoplay");
    if (heroVideo) heroVideo.pause();
  }

  /* Last resort for the strictest autoplay policies (iOS Low Power Mode
     refuses inline autoplay outright): start on the reader's first touch. */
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
