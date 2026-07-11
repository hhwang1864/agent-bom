window.QUIZ_BANKS.push({
  id: "rendering-architecture",
  title: "Rendering & Canvas Architecture",
  description:
    "DOM vs SVG vs Canvas vs WebGL, hybrid renderers, hit testing, zoom fidelity, and text editing — the core of 'Design Figma/Excalidraw' questions.",
  questions: [
    {
      id: "rnd-1",
      scenario:
        "You are designing a Figma-class UI design tool. Files routinely contain **tens of thousands of elements** in deeply nested frames, with clipping, masks, blend modes, and pixel-perfect text. Users expect 60fps pan/zoom.",
      question: "Which rendering architecture is the strongest default proposal?",
      options: [
        "GPU-backed rendering (WebGL/WebGPU) for the scene, with DOM overlays for text editing, inputs, and interaction chrome",
        "SVG, because vector graphics stay crisp at any zoom and every shape is individually addressable for events",
        "Absolutely-positioned DOM nodes with CSS transforms, since the browser's compositor already GPU-accelerates transforms",
        "A single Canvas 2D context, redrawing the full scene on every frame with `requestAnimationFrame`"
      ],
      answer: 0,
      optionNotes: [
        "At this scale you need full control over compositing, caching, and batched GPU draws. Keeping DOM overlays for text editing and UI chrome buys back the browser behavior (IME, focus, accessibility) that raw GL loses. This hybrid is effectively what Figma ships.",
        "SVG is retained-mode: every shape is a DOM node. Tens of thousands of nodes overwhelm style/layout/paint, and effects like blend modes and masks at scale get expensive. SVG is the right call for diagramming tools with hundreds of shapes, not this.",
        "CSS transforms composite cheaply, but each element still pays layout-tree and paint costs, and deep clipping/masking hierarchies force expensive stacking-context work. DOM degrades noticeably past a few hundred shapes.",
        "Canvas 2D removes DOM overhead but stays on a mostly-CPU raster path with no batching control; full-scene redraw of tens of thousands of elements with effects blows the frame budget. It also still leaves you rebuilding text editing and hit testing."
      ],
      deepDive: {
        headline:
          "Pick the renderer from the scene profile — element count, hierarchy depth, effects, text fidelity — not from familiarity. At Figma scale that means GPU + hybrid overlays.",
        layers: [
          {
            title: "The mechanism: retained vs immediate mode",
            body:
              "DOM and SVG are **retained-mode**: the browser owns a node per shape and re-renders it for you, giving free hit testing, events, and accessibility — but every node adds cost to style resolution, layout, and paint, so performance scales with total element count.\n\nCanvas 2D and WebGL are **immediate-mode**: you draw pixels yourself each frame. You escape DOM overhead, but you now own the scene graph, hit testing, event dispatch, text layout, and invalidation. WebGL adds GPU batching and shaders on top, which is what lets one draw call render thousands of shapes."
          },
          {
            title: "The tradeoff table interviewers want to hear",
            body:
              "- **DOM**: fastest to build, best accessibility, dies past a few hundred elements. Right for website builders (Webflow's published output).\n- **SVG**: crisp at any zoom, addressable shapes, struggles past low thousands of nodes. Right for diagramming (draw.io, Lucidchart).\n- **Canvas 2D**: fast for hundreds-to-thousands of simple shapes, pixel access for freehand drawing; you rebuild hit testing and text.\n- **WebGL/WebGPU**: tens of thousands of elements with effects; the cost is building an engine — scene management, culling, glyph atlases, debugging pain.\n\nThe senior move is stating the default: **hybrid** — an optimized engine for the content layer, plus a separate overlay layer for handles, guides, and text editing."
          },
          {
            title: "How real tools land",
            body:
              "Figma wrote its own WebGL renderer (now WebGPU-capable) with a custom text engine because browser text couldn't give cross-platform pixel fidelity. Excalidraw uses Canvas 2D — its scenes are smaller and freehand-heavy. draw.io stays on SVG because diagrams have few elements and need trivially addressable shapes. tldraw notably uses DOM/React for shapes and gets away with it via aggressive culling — proof that the answer follows the scene profile, not dogma."
          }
        ],
        interviewAngle:
          "Expect follow-ups like: 'What exactly breaks first if you use SVG?' (style/layout cost per node, filter performance) and 'What do you lose by going WebGL and how do you get it back?' (text/IME → DOM overlay during edit; accessibility → parallel semantic tree; hit testing → your own spatial index)."
      }
    },
    {
      id: "rnd-2",
      scenario:
        "Your canvas-based whiteboard implements zoom with `canvas.style.transform = \"scale(2)\"`. Users complain everything goes **blurry** when zoomed in, then sharpens after a pause.",
      question: "What is the root cause, and what is the correct fix?",
      options: [
        "The canvas backing store is a fixed-resolution bitmap; scaling it up interpolates pixels. Fix: redraw the scene at the new scale (and multiply by `devicePixelRatio`), using the cheap CSS transform only as a live preview during the gesture",
        "Image smoothing is enabled by default; setting `ctx.imageSmoothingEnabled = false` will keep shapes crisp under CSS scale",
        "The GPU compositor downsamples layers over 4096px; splitting the canvas into smaller tiles under that limit keeps zoom sharp",
        "CSS `transform: scale()` is subpixel-inaccurate; switching to `zoom: 2` makes the browser re-rasterize the canvas contents"
      ],
      answer: 0,
      optionNotes: [
        "A canvas is a raster buffer with fixed pixel dimensions. CSS transforms stretch those existing pixels — the browser cannot re-render content it never retained. Sharp zoom means re-executing your draw calls at the new scale factor. The preview-then-redraw pattern (cheap transform during the pinch, real redraw on settle) is exactly the 'sharpens after a pause' behavior done deliberately.",
        "`imageSmoothingEnabled` only affects how the canvas draws images *into* its own buffer. It does nothing to how the compositor scales the canvas element itself — the buffer is still fixed-resolution.",
        "Texture size limits are real but are not what causes uniform blurriness at 2x zoom; this misdiagnoses interpolation as downsampling. Tiling is a scaling strategy for huge scenes, not the fix for raster stretch.",
        "`zoom` triggers layout but a canvas's buffer resolution is set by its `width`/`height` attributes, not CSS — the browser still scales the same bitmap. No CSS property re-executes your drawing code."
      ],
      deepDive: {
        headline:
          "Canvas is a bitmap, not a description of shapes. Anything that scales the element scales pixels; only re-running your draw calls at the new scale produces new detail.",
        layers: [
          {
            title: "The mechanism: backing store vs CSS size",
            body:
              "A `<canvas>` has two sizes: the **backing store** (`canvas.width/height` — actual pixels) and the **CSS size** (layout box). The browser scales the former to fit the latter. On a 2x display you already need `canvas.width = cssWidth * devicePixelRatio` plus `ctx.scale(dpr, dpr)` just to look sharp at zoom 1. Zooming multiplies on top: effective resolution should track `dpr * zoom`, which means redrawing — the retained-mode luxury of 'the browser re-rasterizes vectors for free' is exactly what you gave up when you left SVG."
          },
          {
            title: "The production pattern: cheap preview, real settle",
            body:
              "Redrawing a large scene on every frame of a pinch gesture may not hit 60fps, so real tools do both:\n\n- During the gesture: apply a CSS transform to the existing bitmap. Blurry, but instant.\n- On gesture end (or rAF-throttled during it, if the scene is cheap): redraw at the new scale.\n\nAdd a cap: at very high zoom you don't allocate `dpr * zoom` sized buffers (memory explodes quadratically) — you re-render only the visible viewport region at that density. Viewport culling and zoom fidelity are the same problem."
          },
          {
            title: "Where this couples to the rest of the design",
            body:
              "Zoom belongs in `ViewportState { zoom, x, y }` as app state, separate from the document. Every subsystem consumes it: rendering multiplies it into the transform matrix, hit testing inverts it to map screen → world coordinates, and the interaction overlay renders handles in **screen space** so an 8px resize knob stays 8px at 400% zoom. If your selection handles grow when zooming, you've drawn them in the wrong layer — a classic tell interviewers probe for."
          }
        ],
        interviewAngle:
          "Follow-ups: 'How does devicePixelRatio interact with zoom?' (multiply, but cap the buffer), 'Why do your selection handles scale with zoom and how do you fix it?' (separate screen-space overlay), and 'What happens to memory at 1000% zoom?' (render viewport-only, never a full-document buffer)."
      }
    },
    {
      id: "rnd-3",
      scenario:
        "Your drawing tool renders 5,000 elements to a single canvas. On `pointermove` you must know which element is under the cursor for hover highlights. Profiling shows hit testing is eating the frame budget.",
      question: "What is the right hit-testing architecture?",
      options: [
        "Query a spatial index (quadtree/R-tree/uniform grid) for candidates near the pointer, then test those few precisely in reverse z-order; update the index incrementally as element bounds change",
        "Render each element to a hidden canvas in a unique flat color and read the pixel under the cursor with `getImageData` to identify the element",
        "Give each element an invisible absolutely-positioned DOM proxy and let the browser's `elementFromPoint` do hit testing natively",
        "Iterate all elements front-to-back testing rotated-bounds containment, but throttle `pointermove` handling to every 50ms to keep the main thread free"
      ],
      answer: 0,
      optionNotes: [
        "This is the canonical answer: the index prunes 5,000 elements down to a handful of candidates in roughly O(log n), the precise pass (rotation-aware point-in-shape, topmost wins) runs on only those, and incremental updates keep the index correct as things move. Snapping, marquee selection, and viewport culling reuse the same structure.",
        "Color-picking is a legitimate GPU technique, but as the primary strategy here it costs a second full scene render, and `getImageData` forces a GPU→CPU readback that stalls the pipeline — on every pointermove. It also can't express 'all elements in this marquee' or 'nearest snap target' queries.",
        "5,000 DOM proxies reintroduces exactly the DOM-scaling cost you left the DOM to avoid, and keeping proxy positions in sync with canvas transforms during pan/zoom is a correctness minefield.",
        "Throttling to 50ms treats the symptom: hover feedback now visibly lags the pointer (users perceive ~100ms+), and the work is still O(n) per test. The fix is algorithmic, not temporal."
      ],
      deepDive: {
        headline:
          "Immediate-mode rendering means you own hit testing. Make it scale by splitting it into a cheap broad phase (spatial index) and a precise narrow phase (geometry tests on few candidates).",
        layers: [
          {
            title: "The mechanism: broad phase / narrow phase",
            body:
              "Game engines named this pattern. **Broad phase**: a spatial index maps regions of space to elements whose axis-aligned bounding boxes intersect them — quadtrees subdivide space adaptively, uniform grids bucket by cell and are simpler and often faster for evenly distributed scenes, R-trees group by object bounds. **Narrow phase**: for the few candidates, transform the pointer into each element's local space (inverting viewport and element transforms) and run the precise test — point-in-rect, point-in-path, alpha-aware for images. Walk candidates in reverse z-order and return the first hit so the topmost element wins."
          },
          {
            title: "The part people forget: incremental maintenance",
            body:
              "The index is only correct if every move, resize, rotate, create, delete, and reparent updates it. Rebuilding from scratch each frame is O(n) and defeats the purpose. This is a strong argument for funneling all document mutations through a single dispatcher/command pipeline: one code path knows to update the index, rather than N interaction handlers each remembering to. During a drag you typically update the dragged element's entry per frame but can defer rebalancing until commit."
          },
          {
            title: "One index, many consumers",
            body:
              "The same structure answers: marquee selection (box query), snapping (nearest edges/centers within threshold of the dragged bounds), viewport culling (what intersects the screen — the render loop's question), and connector routing in diagram tools. Mentioning this reuse is a senior signal: you're designing one spatial subsystem, not four ad-hoc scans. Excalidraw long shipped with linear scans and it was fine at hundreds of elements — also worth saying: don't build a quadtree for a scene of 50 shapes."
          }
        ],
        interviewAngle:
          "Follow-ups: 'How do you hit-test a rotated element?' (inverse-transform the point into local space, test axis-aligned), 'When would a uniform grid beat a quadtree?' (dense, evenly distributed scenes; simpler incremental updates), and 'Where does the index get updated?' (the mutation pipeline — ties into your command system)."
      }
    },
    {
      id: "rnd-4",
      scenario:
        "In your canvas-based editor, double-clicking a text element should enter text editing. A teammate proposes implementing the caret, selection ranges, and keyboard handling directly in the canvas renderer.",
      question: "Why do mature canvas tools overlay a DOM editable element for text editing instead?",
      options: [
        "Because browser text input carries an iceberg of behavior — IME composition for CJK input, dead keys, autocorrect, emoji pickers, screen-reader integration — that canvas reimplementation will get wrong; the overlay inherits it all, then commits the result back to the document on exit",
        "Because the Canvas 2D API cannot measure text, so caret positions cannot be computed without DOM layout",
        "Because canvas has no keyboard events, so keystrokes can only be captured by focusable DOM elements like `<textarea>`",
        "Because text rendered on canvas is always lower quality than DOM text, and edit mode would make the mismatch visible"
      ],
      answer: 0,
      optionNotes: [
        "The killer is input methods you can't see in an ASCII-only demo: IME composition windows for Chinese/Japanese/Korean, dead-key accents, voice dictation, assistive tech. A hidden or positioned `contenteditable`/`textarea` overlay during edit mode gets all of it from the browser for free; on blur/Escape you write the final text back into the document model and re-render on canvas.",
        "Canvas does measure text — `ctx.measureText` returns width and font metrics. It's coarse (per-string, not full line-breaking boxes), but measurement is not the blocker; input behavior is.",
        "Keyboard events go to whatever has focus, and a canvas can receive focus via `tabindex`. Raw keydown events are available — what's missing is the *semantics* built on top of them (composition, autocorrect), which no keydown handler can reconstruct.",
        "Canvas text quality is fine — same font rasterizer. Figma renders text on GPU precisely for *more* fidelity control. Quality isn't the issue; editing behavior is."
      ],
      deepDive: {
        headline:
          "Never reimplement text input. Render text however you like, but during editing, borrow the browser's input stack via a DOM overlay — it's the only way IME, accessibility, and platform conventions work.",
        layers: [
          {
            title: "The mechanism: edit mode as a state transition",
            body:
              "Double-click hit-tests to a text element and flips `InteractionState` to `text-editing` with that element's ID. The app positions a DOM editable over the element's screen-space bounds (viewport transform applied), matching font, size, and line height so the swap is invisible; the canvas either hides that one element or dims it. Keystrokes now belong to the browser. On commit (blur, Escape, click-away), the overlay's value becomes a single document transaction — one undo entry — and the overlay unmounts."
          },
          {
            title: "Why IME is the non-negotiable",
            body:
              "IME input is a multi-keystroke *composition*: the user types phonetics, an underlined provisional string appears, they pick from a candidate window, and only then does text commit. This flows through `compositionstart/update/end` events and needs the composition UI anchored to a real editable element. A canvas keydown handler sees a stream of events that don't map to output characters — every from-scratch canvas text editor breaks CJK input first, which is disqualifying for a global product. Figma, despite owning a full GPU text renderer, still routes editing input through hidden DOM elements."
          },
          {
            title: "The rendering/editing split, generalized",
            body:
              "The deeper pattern: **rendering fidelity and input handling are separable concerns**. Figma renders text with its own layout engine (consistent line breaks across platforms — browser text layout differs per OS) while borrowing DOM for input. This is the same hybrid principle as the interaction overlay: use the low-level renderer where you need control and scale, and lean on the browser where it encodes twenty years of platform behavior. Owning full rich-text layout (wrapping, ligatures, bidi, shaping) is why 'rich text editor' is its own system design question."
          }
        ],
        interviewAngle:
          "Follow-ups: 'How do you keep the overlay aligned during pan/zoom mid-edit?' (recompute from viewport transform, or lock the viewport while editing), 'What granularity does typing get in undo history?' (coalesce per edit session or word boundary), and 'What breaks with screen readers if you skip the overlay?' (everything — canvas text is invisible to AT)."
      }
    },
    {
      id: "rnd-5",
      scenario:
        "Panning a 3,000-element document redraws the full scene every frame and you're missing 60fps on mid-tier hardware. The scene contains complex groups whose contents rarely change during a pan.",
      question: "Which combination of optimizations most directly fixes pan performance?",
      options: [
        "Viewport culling with a small overscan buffer, plus caching stable subtrees as offscreen bitmaps/textures composited during the pan, with rAF-aligned batching of pointer input",
        "Move all drawing into a Web Worker with `OffscreenCanvas` so the main thread never blocks, keeping the full-scene redraw as is",
        "Debounce pan rendering to 80ms after the last `pointermove`, showing a low-res proxy in between",
        "Switch shape rasterization to WASM, since JavaScript's per-draw-call overhead is the dominant cost at this element count"
      ],
      answer: 0,
      optionNotes: [
        "This attacks the actual waste on both axes: culling makes work proportional to what's visible instead of document size (with overscan so fast pans don't reveal gaps), layer caching means unchanged groups are one `drawImage` blit instead of hundreds of path fills, and rAF batching stops you from rendering more often than the display refreshes. Panning becomes almost pure composition.",
        "OffscreenCanvas moves the cost off the main thread but doesn't reduce it — you'll still miss frames in the worker, just with extra input-forwarding latency and architectural complexity. Parallelism is a supplement to, not a substitute for, doing less work.",
        "Debouncing continuous direct-manipulation input is the classic mistake: the canvas visibly freezes or degrades during the gesture. Pans need *throttling to the frame rate* (rAF), never settling-based delays — debounce belongs on autosave and thumbnails.",
        "It misidentifies the bottleneck: the problem is drawing 3,000 elements when ~200 are visible, and re-tessellating groups that didn't change. WASM makes the wasted work faster; culling and caching remove it. Optimize the algorithm before the constant factor."
      ],
      deepDive: {
        headline:
          "Rendering cost should scale with what the user can see, not with document size. Cull to the viewport, cache what didn't change, and never draw faster than the display refreshes.",
        layers: [
          {
            title: "The mechanism: culling and invalidation",
            body:
              "Each frame, query your spatial index for elements intersecting the viewport rect expanded by an overscan margin (so fast pans don't expose blank canvas before the next frame catches up) and draw only those. Pair it with **partial invalidation**: track dirty regions or dirty elements, and when only one shape moves, avoid re-rendering unrelated content. A separate interaction overlay layer helps here — selection outlines and guides redraw constantly without touching the scene layer."
          },
          {
            title: "Layerization: turning subtrees into blits",
            body:
              "A complex group whose contents are static during a pan can be rendered once into an offscreen canvas (or GPU texture) and thereafter composited with a single `drawImage`. That's the browser compositor's own trick, rebuilt at app level. The hard part is **invalidation discipline**: the cache must be evicted on content edits, style changes, transform changes to descendants, and zoom changes (a bitmap cached at zoom 1 looks blurry at zoom 4 — caches are zoom-sensitive). Cache keys and eviction rules are where the bugs live; say that out loud in an interview."
          },
          {
            title: "Frame pacing: rAF alignment, and only then parallelism",
            body:
              "`pointermove` can fire at 240Hz on high-refresh input devices while the display paints at 60Hz — handling every event wastes three-quarters of your work and can *feel* laggier due to main-thread contention. Accumulate the latest pointer state and flush once per `requestAnimationFrame`. After culling, caching, and pacing are in place, *then* OffscreenCanvas + workers (or WASM geometry) is a legitimate next tier — Figma runs its engine in WASM — but parallelizing a wasteful pipeline just makes waste concurrent."
          }
        ],
        interviewAngle:
          "Follow-ups: 'How does your cache interact with zoom?' (zoom-keyed or re-rasterize on settle), 'What invalidates a cached group?' (enumerate the triggers — content, style, descendant transform, zoom), and 'Why is rAF throttling better than a 16ms setTimeout throttle?' (aligned to actual vsync, pauses in background tabs, coalesces naturally)."
      }
    }
  ]
});
