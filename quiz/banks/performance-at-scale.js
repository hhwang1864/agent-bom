window.QUIZ_BANKS.push({
  id: "performance-at-scale",
  title: "Performance at Scale",
  description:
    "Virtualization, main-thread budgets, INP, workers, scheduling, and loading strategy — keeping heavy UIs at 60fps and interactions under 200ms.",
  questions: [
    {
      id: "pf-1",
      scenario:
        "A chat/feed surface must render a 50,000-item history with **variable-height** items (text, images, link cards), support jumping to arbitrary offsets from search results, and keep scroll smooth on mid-tier Android.",
      question: "Which list architecture actually handles this?",
      options: [
        "Windowed virtualization with **estimated sizes + post-render measurement**: render only viewport ± overscan, position items via a running offset built from measured-or-estimated heights, correct estimates as items mount, and anchor scroll during corrections to prevent visible jumps",
        "Fixed-row virtualization: enforce a uniform item height via CSS (`max-height` + truncation), because variable-height virtualization is too unreliable to ship",
        "Render all 50,000 items but apply `content-visibility: auto` with `contain-intrinsic-size`, letting the browser skip offscreen rendering work natively",
        "Progressive pagination: render the newest 200 items, prepend older pages on scroll-up, and rely on the DOM staying small because users rarely scroll far"
      ],
      answer: 0,
      optionNotes: [
        "This is the real architecture (react-virtuoso, TanStack Virtual): estimates make jump-to-offset possible before measuring everything, measurement corrects the layout as truth arrives, and **scroll anchoring** during corrections is the difference between smooth and janky. It's the only option that satisfies all three requirements.",
        "Surrendering the requirement, not meeting it — truncating chat messages and collapsing images to a fixed box is a product regression. Variable-height virtualization is a solved problem with known patterns; 'too unreliable' was true in 2016, not now.",
        "`content-visibility` skips rendering work but you still pay 50,000 DOM nodes: memory, slow initial construction, accessibility-tree bloat, and style/layout costs that containment doesn't fully erase. It's an excellent *complement* for medium lists (hundreds to low thousands), not a substitute for windowing at 50k.",
        "Works until search: 'jump to a message from 2022' either loads everything between (back to the original problem) or teleports with no anchor. Unbounded prepending also grows the DOM forever during long sessions — the memory leak is just slower."
      ],
      deepDive: {
        headline:
          "Virtualization = rendering cost proportional to the viewport, not the dataset. Variable heights make it an estimation-and-correction system, and scroll anchoring is what makes the corrections invisible.",
        layers: [
          {
            title: "The mechanism: the windowing loop",
            body:
              "Maintain `offset[i]` = sum of heights of items 0..i-1 (heights are measured where known, estimated otherwise — a Fenwick tree or chunked sums keeps updates cheap at 50k). On scroll: binary-search the first visible index, render `[first - overscan, last + overscan]` into an absolutely-positioned layer inside a spacer div of total estimated height. On mount, `ResizeObserver` reports real heights; update the sums. If a correction changes heights *above* the viewport, adjust `scrollTop` by the delta in the same frame — that's scroll anchoring, and skipping it makes content visibly lurch while reading."
          },
          {
            title: "The chat-specific traps",
            body:
              "- **Bottom-anchored scroll**: new messages arrive at the bottom; keep the view pinned unless the user has scrolled up (then show a 'new messages' pill).\n- **Images loading late**: an image completing changes item height — same correction path as estimation, which is why one unified measurement pipeline matters. Reserve space via known aspect ratios to reduce corrections.\n- **Jump-to-search-result**: scroll to the *estimated* offset, render, measure, correct — accept one settle frame.\n- **Overscan asymmetry**: bias overscan in the scroll direction; touch flings on Android are where blank flashes appear first.\n- Recycle row components (stable keys by item, not index) to avoid mount/unmount churn."
          },
          {
            title: "Knowing the alternatives' domains",
            body:
              "This is a favorite discriminator question because every option is right *somewhere*: fixed-height virtualization is perfect for data grids and log viewers; `content-visibility: auto` shines for long *documents* and medium lists without JS; pagination is right when access is genuinely sequential. The senior answer names the requirement that kills each one here (variable heights kill fixed rows; 50k nodes kill content-visibility; random access kills pagination) rather than asserting one true pattern. Bonus depth: virtualization hurts accessibility (Ctrl+F, screen-reader item counts) — mention `aria-setsize`/`aria-posinset` and you're in the top percentile."
          }
        ],
        interviewAngle:
          "Follow-ups: 'A user scrolls up 10,000 messages then an image above the viewport loads — what exactly happens?' (height correction + scroll anchor compensation), 'How do you virtualize with CSS grid/masonry?' (much harder — column-aware offset math), and 'What breaks for screen readers and how do you mitigate?'"
      }
    },
    {
      id: "pf-2",
      scenario:
        "Field data shows your dashboard's **INP is 650ms** (poor). The worst interaction: clicking a table-filter chip. DevTools shows the click handler synchronously filters 100k rows, updates React state, and the subsequent render commits 2,000 row components.",
      question: "What is the highest-leverage fix strategy?",
      options: [
        "Split the interaction: give **immediate visual feedback** in the event handler (pressed state, spinner), yield to let the frame paint, then run the heavy filter+render as deferred work — moving computation off the critical input path (and off-thread or into smaller chunks if still slow)",
        "Wrap the filter computation in `useMemo` so repeated clicks on the same chip skip recomputation, and memoize row components with `React.memo` to cut the commit cost",
        "Debounce the click handler by 150ms so rapid successive chip clicks coalesce into one filter pass instead of several",
        "Move the filtering to the server: paginate to 50 rows per response so the client never holds 100k rows, eliminating both the compute and the render cost"
      ],
      answer: 0,
      optionNotes: [
        "INP measures click → **next paint**. The fix is architectural: paint something *now* (chip toggles instantly), then do the work — `startTransition` marks the re-render interruptible, or explicit yielding (`scheduler.yield()` / chunking) breaks the long task. This directly attacks the metric and matches how responsive apps are actually structured: feedback first, work second.",
        "Memoization skips *repeated* work — the first click on each chip (the interaction users actually feel and the one field data records) still runs the full 650ms synchronously. Useful hygiene, wrong lever for INP.",
        "Debouncing *input events* helps when events arrive faster than needed (typing, resize). A single deliberate click gains nothing — you've added 150ms of guaranteed dead time *before* the same 650ms of work. INP gets worse, not better.",
        "Legitimate long-term architecture, but now every chip click pays network latency (and needs loading/error/race handling) — you've traded a fixable 650ms compute for a variable 100–500ms round trip, plus offline fragility. It also dodges the interviewer's actual question: how do you make heavy client work responsive?"
      ],
      deepDive: {
        headline:
          "INP is about the gap between interaction and next paint, not total work time. Decouple them: paint feedback immediately, then run heavy work in interruptible, yielded, or off-thread form.",
        layers: [
          {
            title: "The mechanism: anatomy of one interaction",
            body:
              "INP = input delay (main thread busy when the click lands) + processing (your handlers) + presentation delay (render/layout/paint before the frame ships). A 650ms synchronous handler means nothing paints for 650ms — the UI is frozen with the chip un-toggled. The fix sequence: (1) in the handler, update only cheap state (chip active, table dimmed); (2) let that paint; (3) run the filter as deferred work — React `startTransition`/`useDeferredValue` make the expensive re-render interruptible by new input; outside React, chunk the loop and yield (`scheduler.yield()`, or `setTimeout(0)` slices) so no task exceeds ~50ms."
          },
          {
            title: "The escalation ladder",
            body:
              "When yielding isn't enough:\n\n- **Web Worker**: move the 100k-row filter off-thread entirely; the main thread only receives the result. Watch the `postMessage` clone cost for big payloads — send indices, not row objects, or use transferables/SharedArrayBuffer.\n- **Better data structures**: pre-built indexes (by filterable field) turn O(n) scans into lookups — often the real fix.\n- **Virtualize the commit**: 2,000 row components should have been ~30 visible ones (see the virtualization question) — the render half of the cost mostly disappears.\n- **Incremental display**: show the first page of matches instantly, stream the rest.\n\nOrder matters: cheaper feedback → less work → work elsewhere. Workers-first is over-engineering when an index would do."
          },
          {
            title: "Field vs lab, and why this metric exists",
            body:
              "INP replaced FID (in 2024) precisely because FID only measured input *delay* of the first interaction — apps could freeze for a second during handling and still score perfectly. INP samples near-worst interactions across the whole session, so one janky filter chip on a heavily-used dashboard dominates your score. Debugging flow: field data (RUM, `PerformanceObserver` event timing) tells you *which* interaction; lab tracing (DevTools Performance panel, long task attribution) tells you *why*. Optimizing lab-only is how teams ship 'fixes' that don't move the field number — say 'field first' in interviews."
          }
        ],
        interviewAngle:
          "Follow-ups: 'startTransition vs a Web Worker — when is each right?' (interruptible render vs off-thread compute; transition doesn't help if the *computation* blocks), 'Why did INP replace FID?' (delay-only vs full interaction, first-only vs whole session), and 'How do you find the offending interaction in production?' (event-timing PerformanceObserver → attribution)."
      }
    },
    {
      id: "pf-3",
      scenario:
        "A junior engineer 'optimized' drag-resize of dashboard panels: the `pointermove` handler reads `element.offsetWidth`, computes the new size, writes `element.style.width`, then reads the neighbor's `getBoundingClientRect()` to adjust it — all per event. It's janky on 120Hz displays.",
      question: "What is actually wrong, and what is the fix?",
      options: [
        "Interleaved reads and writes force **synchronous layout** (layout thrashing) multiple times per event, and `pointermove` outpaces the display's refresh; fix: batch all reads, then all writes, coalesced to one pass per frame via `requestAnimationFrame`",
        "Pointer events run on the compositor thread, so touching layout properties from them forces a main-thread hop; fix: switch to mouse events, which are main-thread native",
        "`getBoundingClientRect` is the bottleneck since it includes transforms; fix: replace it with the cheaper `offsetWidth`/`offsetTop` family throughout the handler",
        "Inline style writes bypass the CSSOM fast path and invalidate the whole stylesheet; fix: toggle pre-defined classes and let one class swap replace the style writes"
      ],
      answer: 0,
      optionNotes: [
        "Two compounding defects: each write dirties layout, so the *next* read can't use cached geometry — the browser runs layout synchronously mid-handler, several times per event (thrashing); and at 120Hz+ input rates you do all of it more often than frames ship. Read phase → write phase, once per rAF, and prefer `transform` for the live preview so the compositor does the animation.",
        "Fabricated model: pointer *and* mouse events both dispatch on the main thread (only some scroll/touch handling is compositor-side). Switching event types changes nothing about layout cost.",
        "Both APIs force layout when it's dirty — that's the whole problem. `offsetWidth` is not meaningfully cheaper; the cost is the synchronous reflow either triggers, not the call itself. Swapping read APIs while keeping the interleave keeps the thrash.",
        "Inline style writes don't invalidate stylesheets — they set one element's style attribute, typically *cheaper* to match than class-based rules. Classes vs inline styles is a maintainability question, not this performance bug."
      ],
      deepDive: {
        headline:
          "Layout reads after layout writes force synchronous reflow — the classic thrash. Structure interaction code as read-then-write phases, flushed once per animation frame, and keep continuous previews on compositor-friendly properties.",
        layers: [
          {
            title: "The mechanism: why interleaving is quadratic-feeling",
            body:
              "The browser lazily batches layout: writes mark the tree dirty; layout normally runs once before paint. But a geometry read (`offsetWidth`, `getBoundingClientRect`, `getComputedStyle` for layout props) on a dirty tree can't return stale numbers — it triggers **forced synchronous layout** right there. Interleave R,W,R,W and you pay full layout per pair, per event, at up to 240 events/sec. The fix is phase discipline: gather every measurement first (clean tree → cached, cheap), then perform every mutation (dirty the tree once), then let the frame's single layout handle it."
          },
          {
            title: "The interaction-loop pattern",
            body:
              "Production drag code looks like: `pointermove` handler *only* records the latest pointer position (and calls `preventDefault` if needed); a rAF callback — scheduled once, not per event — reads that latest value, computes, and applies. This coalesces 240Hz input to display rate for free. For the live preview, write `transform: translate/scale` (compositor-only, no layout, no paint of surrounding content) and commit real `width`/`left` once on pointer-up — the same **preview cheap / commit real** shape as the canvas-zoom and undo-coalescing answers. Also: `will-change` or a dedicated layer on the dragged panel prevents repaint bleed into neighbors."
          },
          {
            title: "Naming it in the pipeline",
            body:
              "The rendering waterfall — JS → style → layout → paint → composite — is the shared vocabulary here. `transform`/`opacity` enter at composite (cheapest); `color` costs paint; `width` costs layout onward (most expensive). Thrashing is 'forcing layout to run inside the JS stage, repeatedly'. Tools: DevTools Performance panel flags forced reflows with a warning triangle linking the exact read; the old FastDOM library exists purely to enforce read/write phases. If asked 'why does `transform: scale` sometimes look blurry mid-gesture' — rasterization at the old scale — you tie this back to the canvas-zoom question and demonstrate the model transfers."
          }
        ],
        interviewAngle:
          "Follow-ups: 'Name three APIs that force layout' (offsetWidth, getBoundingClientRect, getComputedStyle geometry props, scrollTop reads), 'Why is transform cheaper than width?' (skips layout+paint, compositor-only), and 'How would you catch this in CI?' (perf traces asserting no long tasks / forced-reflow warnings in an automated interaction test)."
      }
    },
    {
      id: "pf-4",
      scenario:
        "Your image-heavy commerce landing page has **LCP of 4.8s** on 4G mobile. The LCP element is the hero image, loaded via CSS `background-image` on a component that a client-side A/B framework mounts after hydration. The page also eagerly loads 40 below-fold product images.",
      question: "Which set of changes attacks the actual critical path?",
      options: [
        "Make the hero discoverable and prioritized: server-render it as `<img fetchpriority=\"high\">` (or preload it) so the browser finds it in the initial HTML, take it out of the post-hydration A/B path, and lazy-load below-fold images so they stop competing for bandwidth",
        "Convert every image to AVIF with responsive `srcset`, cutting total image bytes roughly in half across the page",
        "Inline the hero as a base64 data URI in the HTML so it needs zero extra requests, and add `loading=\"lazy\"` to all 40 below-fold images",
        "Adopt SSR with streaming and route-level code splitting so hydration completes sooner, letting the A/B framework mount the hero earlier"
      ],
      answer: 0,
      optionNotes: [
        "The killer is **discovery time**: a CSS background image is invisible to the preload scanner, and one gated behind JS + hydration + A/B assignment starts downloading seconds after the HTML arrived. Put the URL in the initial HTML (or `<link rel=preload>`), mark it `fetchpriority=high`, and clear the bandwidth contention from 40 eager images — this collapses the request waterfall, which is where the 4.8s lives.",
        "Real but second-order: halving bytes of an image that *starts downloading at 3.5s* still misses. Format/sizing optimizations multiply a small transfer time; they can't fix a late start. Do it after the critical path is fixed.",
        "Half right (lazy below-fold), half wrong: base64-inlining a hero-sized image bloats the HTML document itself by ~133% of image bytes, delaying *everything* including first paint — and it can't be cached separately or served responsively. Inlining is for icons, not LCP heroes.",
        "Faster hydration helps many things, but it optimizes the wrong dependency: the hero shouldn't *depend* on hydration at all. Even instant hydration leaves the A/B assignment + render + fetch chain; the fix is removing links from the chain, not accelerating them."
      ],
      deepDive: {
        headline:
          "LCP is usually a request-waterfall problem, not a bytes problem. The wins come from making the LCP resource discoverable in the initial HTML, prioritized, and uncontended — then optimize its bytes.",
        layers: [
          {
            title: "The mechanism: the discovery chain",
            body:
              "Trace when the hero request can *start*: HTML arrives → CSS downloads and parses (background-image URLs are only found here — the preload scanner reads HTML, not CSS) → but this one is set by JS, so: JS bundle downloads → executes → hydrates → A/B framework assigns variant → component mounts → style computed → *now* the fetch begins. Four network round trips of serialization before byte one. `<img src>` in server HTML is found by the preload scanner in milliseconds, even before CSS finishes. Every LCP audit starts with: 'when does the browser learn this URL exists, and at what priority?'"
          },
          {
            title: "Priority and contention",
            body:
              "Images default to Low priority until layout proves they're in-viewport — often upgraded too late. `fetchpriority=\"high\"` (or preload with it) front-loads the hero; `loading=\"lazy\"` on below-fold images removes 40 competitors from the same connection (on HTTP/2 they multiplex, but bandwidth is still shared — on 4G this is decisive). Never lazy-load the LCP element itself: `loading=lazy` on the hero *adds* delay (waits for layout). The A/B test belongs server-side (edge middleware picks the variant, HTML ships with the winner) — client-side experimentation frameworks are a notorious LCP tax."
          },
          {
            title: "The full checklist, ordered by leverage",
            body:
              "1. LCP resource in initial HTML, `fetchpriority=high` (discovery + priority).\n2. Kill render/fetch chains: no CSS-hidden, JS-mounted, or hydration-gated heroes.\n3. Uncontend: lazy below-fold, defer non-critical JS.\n4. TTFB: CDN, edge caching, streaming HTML.\n5. Bytes: responsive `srcset/sizes`, AVIF/WebP, correct dimensions (also fixes CLS via reserved aspect-ratio).\n6. `decoding=async`, and preconnect to the image CDN origin.\n\nKnowing the *order* is the senior signal — candidates who lead with 'convert to WebP' reveal they've never debugged one of these with a waterfall open."
          }
        ],
        interviewAngle:
          "Follow-ups: 'Why doesn't the preload scanner see background-image?' (it scans raw HTML; CSS URLs resolve at style/layout time), 'When is preloading harmful?' (unused preloads steal bandwidth from real critical resources — a top-10 mistake), and 'How do you keep the A/B test without the LCP tax?' (server/edge-side variant assignment)."
      }
    },
    {
      id: "pf-5",
      scenario:
        "Your collaborative editor must generate document thumbnails, parse large pasted documents, and run autosave serialization — while a user may be mid-drag. The team debates what belongs in Web Workers.",
      question: "Which work division is architecturally sound?",
      options: [
        "Workers get the **pure compute**: serialization, parsing, compression, image decode/resize, thumbnail rasterization via `OffscreenCanvas`; the main thread keeps DOM, input handling, and the interactive render loop — with structured-clone/transfer costs shaping message design",
        "Workers should handle all state management: move the document store and reducers into a SharedWorker so mutations never compete with rendering, with the main thread as a pure view layer",
        "Since Workers can't touch the DOM, they're limited to stateless math; anything holding document state must stay on the main thread to avoid cloning, so only image decode qualifies here",
        "Skip workers: `requestIdleCallback` schedules the same background work in idle periods without the serialization overhead, achieving equivalent responsiveness with less complexity"
      ],
      answer: 0,
      optionNotes: [
        "The dividing line is DOM-dependence and latency class: CPU-bound, seconds-tolerant work (serialize, parse, compress, rasterize) moves off-thread; input→render stays on-thread. And the postMessage caveat is load-bearing: structured clone of a huge document can itself jank the main thread — hence transferables, chunked messages, or keeping a document *replica* in the worker updated by ops.",
        "Possible (some apps do worker-side stores) but not 'sound as stated': every user input would round-trip worker-ward before the UI updates, adding latency to the most latency-sensitive path, and each message pays clone costs. Editors need synchronous local state for optimistic 60fps interaction — the opposite allocation.",
        "The premise ('must stay to avoid cloning') gives up too early: ops-based replication (send small diffs, keep a worker-side copy) and transferable buffers exist precisely to avoid re-cloning state. Workers hold state fine — they just can't touch the DOM.",
        "`requestIdleCallback` still runs on the main thread — a 900ms serialization doesn't fit in 50ms idle slices without manual chunking, and 'idle' evaporates the moment the user starts dragging, either starving your autosave or blocking the drag. Cooperative scheduling ≠ parallelism; it's the pre-worker fallback, not the equivalent."
      ],
      deepDive: {
        headline:
          "Partition by dependency and deadline: DOM-touching, frame-deadline work stays on the main thread; CPU-bound, seconds-deadline work goes to workers — and message-passing cost is a first-class design constraint, not a footnote.",
        layers: [
          {
            title: "The mechanism: what workers can and can't do",
            body:
              "Workers run JS on separate threads with no DOM, no layout, no `window` — but full access to fetch, IndexedDB, WASM, and `OffscreenCanvas` (real GPU rasterization off-thread, which is how thumbnail generation works without touching the visible canvas). Communication is `postMessage` with **structured clone** (deep copy — O(size), on both sides) unless you use **transferables** (ArrayBuffer ownership moves in O(1), source loses access) or **SharedArrayBuffer** (true shared memory; requires cross-origin isolation headers; brings atomics and real concurrency care). Message design *is* the architecture: send ops/diffs, not documents."
          },
          {
            title: "The worker-side replica pattern",
            body:
              "For autosave/thumbnails you need document state in the worker without cloning 50MB per save. Solution: the worker holds a **replica**, kept current by streaming it the same committed ops the store applies locally (tiny messages, already serializable — your op-based architecture pays off again). Autosave then serializes *inside* the worker from its own copy: zero main-thread cost at save time. This is also how WASM engines (Figma's core) and worker-side search indexes operate. Fallback when replicas are overkill: serialize on the main thread but *chunked with yields*, or snapshot into a transferable buffer."
          },
          {
            title: "The scheduling spectrum",
            body:
              "Know the whole ladder, cheapest first: (1) **do less** (memoize, index, virtualize); (2) **defer** — `startTransition`, `requestIdleCallback`, `scheduler.postTask` with priorities, for work that fits in slices; (3) **parallelize** — workers, for work that doesn't; (4) **native** — WASM for hot compute kernels. Each rung adds complexity; senior judgment is stopping at the lowest rung that meets the deadline. rIC is great for prefetching and analytics flushes; it's the wrong tool for a 900ms serialize. And measure the clone tax before celebrating: a worker that receives 200ms-to-clone payloads made the main thread *worse*."
          }
        ],
        interviewAngle:
          "Follow-ups: 'How does the autosave worker get the document without cloning it every time?' (op-fed replica), 'Transferables vs SharedArrayBuffer?' (ownership move vs shared memory + isolation requirements), and 'Why not put the whole store in a worker?' (input latency — synchronous optimistic updates need main-thread state)."
      }
    }
  ]
});
