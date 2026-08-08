/* ==========================================================================
   Snorkel Explore — entrance motion
   One-shot reveals, staggered within each group. Nothing here runs on a
   high-frequency interaction: these fire once per element, on first sight.
   ========================================================================== */

(function () {
  "use strict";

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------------------------- nav indicator ---- */

  /* The cut-out tracks the link nearest the cursor rather than the one being
     hovered, so it commits early and never stalls in the gaps between links.
     It only moves for a real pointer — on touch there is no cursor to
     follow, and the indicator just marks the current page. */
  (function navIndicator() {
    var pill = document.querySelector(".nav-pill");
    if (!pill) return;

    var links = Array.prototype.slice.call(pill.querySelectorAll("a"));
    if (!links.length) return;

    var current =
      pill.querySelector('a[aria-current="page"]') || links[0];

    /* Paints the cut-out at the corner --nav-hole-r works out to. The radius
       is derived in the stylesheet, not chosen: two rounded rectangles only
       read as one object when the inner radius is the outer one less the
       distance between their edges, so the material between them stays an
       even thickness all the way round the corner. Anything smaller and the
       inner corner looks squared off against the outer — which is what a flat
       5 did here against a 13.

       This has to happen in script only because the shape is a data URI, and
       a URI is a single token that var() cannot reach inside. */
    function fitHole() {
      var declared = getComputedStyle(pill).getPropertyValue("--nav-hole-r");
      var r = Math.max(parseFloat(declared) || 0, 0);

      pill.style.setProperty(
        "--nav-hole",
        'url("data:image/svg+xml,' +
          "%3Csvg xmlns='http://www.w3.org/2000/svg'%3E" +
          "%3Crect width='100%25' height='100%25' rx='" +
          r +
          "' fill='%23000'/%3E" +
          '%3C/svg%3E")'
      );
    }

    function moveTo(link) {
      var p = pill.getBoundingClientRect();
      var r = link.getBoundingClientRect();
      /* Measured to the pill's padding box, not its border box: the sheet the
         mask is painted on starts inside the border, so an offset taken from
         the outer edge landed the hole a border-width to the right of the
         link it is meant to be cut for. */
      pill.style.setProperty(
        "--ind-x",
        Math.round(r.left - p.left - pill.clientLeft) + "px"
      );
      pill.style.setProperty("--ind-w", Math.round(r.width) + "px");
      links.forEach(function (a) {
        a.classList.toggle("is-lit", a === link);
      });
    }

    function nearest(clientX) {
      var best = links[0];
      var bestDist = Infinity;
      links.forEach(function (a) {
        var r = a.getBoundingClientRect();
        var d = Math.abs(clientX - (r.left + r.width / 2));
        if (d < bestDist) {
          bestDist = d;
          best = a;
        }
      });
      return best;
    }

    fitHole();
    moveTo(current);

    window.addEventListener("resize", function () {
      fitHole(); // the pill's padding changes at the small-screen breakpoint
      moveTo(pill.querySelector("a.is-lit") || current);
    });

    /* Link widths shift when the webfont lands, and the cut-out is sized from
       them — without this it keeps the fallback face's measure. */
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        moveTo(pill.querySelector("a.is-lit") || current);
      });
    }

    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      pill.addEventListener("pointermove", function (e) {
        moveTo(nearest(e.clientX));
      });
      pill.addEventListener("pointerleave", function () {
        moveTo(current);
      });
    }
  })();

  /* Groups of siblings that should arrive in sequence. Each entry is a
     container selector and the children inside it that get staggered. */
  var GROUPS = [
    /* Document order gives the cascade: label, headline, note, actions,
       then the foot rule. */
    [
      ".hero",
      ":scope > .hero__eyebrow," +
        ":scope > .hero__main > *," +
        ":scope > .hero__foot"
    ],
    [".page-head", ":scope > *"],
    [".section", ":scope > .section-head, :scope > .card-grid > *, :scope > .card"],
    [".footer-card", ":scope > *"]
  ];

  var STAGGER = 90; // ms between siblings
  var MAX_STAGGER = 5; // stop compounding past this, or late items feel stuck

  var groups = [];

  GROUPS.forEach(function (pair) {
    var containers = document.querySelectorAll(pair[0]);
    Array.prototype.forEach.call(containers, function (container) {
      var items = container.querySelectorAll(pair[1]);
      if (!items.length) return;
      Array.prototype.forEach.call(items, function (el, i) {
        el.setAttribute("data-reveal", "");
        el.style.setProperty(
          "--reveal-delay",
          Math.min(i, MAX_STAGGER) * STAGGER + "ms"
        );
      });
      groups.push({ container: container, items: items });
    });
  });

  function show(items) {
    Array.prototype.forEach.call(items, function (el) {
      el.classList.add("is-in");
    });
  }

  /* Reduced motion, or no observer support: everything is simply present. */
  if (reduced || !("IntersectionObserver" in window)) {
    groups.forEach(function (g) {
      show(g.items);
    });
    return;
  }

  var observer = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var group = groups.filter(function (g) {
          return g.container === entry.target;
        })[0];
        if (group) show(group.items);
        observer.unobserve(entry.target);
      });
    },
    {
      /* Fire a little before the group is fully in view, so the motion has
         finished by the time it reaches comfortable reading position. */
      rootMargin: "0px 0px -12% 0px",
      threshold: 0.08
    }
  );

  /* Everything goes through the observer, the hero included: it is already
     in view at load, so its first callback fires immediately. Driving it off
     requestAnimationFrame instead would leave the hero invisible in a tab
     that loads in the background, where rAF never runs. */
  groups.forEach(function (g) {
    observer.observe(g.container);
  });

  /* Safety net. An entrance animation must never be the reason content is
     unreadable, so anything already in the viewport is shown outright if the
     observer has not got to it — and everything is shown unconditionally a
     few seconds in, whatever happened. */
  function sweep(all) {
    groups.forEach(function (g) {
      var r = g.container.getBoundingClientRect();
      if (all || (r.top < window.innerHeight && r.bottom > 0)) {
        show(g.items);
        observer.unobserve(g.container);
      }
    });
  }

  window.addEventListener("load", function () {
    sweep(false);
  });

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) sweep(false);
  });

  setTimeout(function () {
    sweep(true);
  }, 4000);
})();
