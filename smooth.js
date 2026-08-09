/* ==========================================================================
   Smooth scroll — Lenis

   Lenis keeps driving the real document scroll, it only eases the position it
   lands on. That matters here: the descent in dive.js reads pageYOffset off
   ordinary scroll events, so it scrubs against the eased position for free,
   and nothing has to be rewired to a virtual scroller.

   No GSAP on this site, so Lenis runs its own rAF loop rather than borrowing
   a ticker.
   ========================================================================== */

(function () {
  "use strict";

  if (!window.Lenis) return; /* the CDN is down, or blocked — native scroll */

  /* Easing the scroll is motion the reader did not ask for, and it is the
     kind reduced-motion is about: the page keeps travelling after the input
     stops. Left native for anyone who has asked for less. */
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  window.lenis = new Lenis({
    /* Low enough to read as gliding rather than sliding. The descent is
       scrubbed frame by frame against this, so anything floatier starts to
       feel like the footage is lagging the wheel rather than following it. */
    lerp: 0.09,
    smoothWheel: true,
    /* Touch is left alone deliberately. iOS already has momentum of its own,
       and syncTouch fights it — the descent scrubs fine on the native one. */
    syncTouch: false,
    /* The skip link is an in-page anchor; without this Lenis swallows it. */
    anchors: true,
    autoRaf: true,
  });
})();
