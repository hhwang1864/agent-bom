window.QUIZ_BANKS.push({
  id: "data-caching-architecture",
  title: "Data Fetching, Caching & App Architecture",
  description:
    "Typeahead races, feed pagination, normalized caches, optimistic mutations — the classic 'Design a news feed / autocomplete / chat app' question set.",
  questions: [
    {
      id: "dc-1",
      scenario:
        "Your typeahead search fires a request per keystroke (debounced 200ms). QA reports: typing 'figma' quickly sometimes shows results for 'fig' — the **final rendered results don't match the final query**. Latency varies 80–900ms per request.",
      question: "What is the root cause and the complete fix?",
      options: [
        "Out-of-order responses: a slow earlier request resolves *after* a fast later one and overwrites it. Fix: make renders honor only the latest issued query — abort superseded requests (`AbortController`) **and** drop stale responses that land anyway (sequence check against the current query)",
        "The debounce is too short for the API's tail latency; raising it to 900ms guarantees the previous response returns before the next request can be issued",
        "HTTP/2 multiplexing doesn't guarantee response ordering; switching the search endpoint to HTTP/1.1 with a single keep-alive connection restores FIFO responses",
        "Results are cached under the wrong key; namespacing the cache by full query string prevents 'fig' entries from being served for 'figma'"
      ],
      answer: 0,
      optionNotes: [
        "A classic race: request('fig') at t=0 takes 900ms; request('figma') at t=400 takes 100ms and renders; then 'fig' resolves at t=900 and clobbers it. Abort alone is insufficient — an in-flight response can still complete around the abort — so the render path must *also* verify the response belongs to the current query (token/sequence/query-string comparison). Belt and suspenders, both required.",
        "No debounce value fixes a race — it only shrinks the window. With 80–900ms latency variance, any two requests can still resolve out of order, and a 900ms debounce makes the feature feel broken (users perceive typeahead lag beyond ~300ms total).",
        "Misdiagnosis: the reordering happens at the application layer (independent async promises resolving in completion order), not the transport. Even perfectly FIFO responses wouldn't fix it — your `.then` callbacks still run whenever each promise settles. Also, downgrading protocols for this would be absurd operationally.",
        "Caching hygiene matters (and per-query keys are correct) but this bug happens with no cache at all — it's about *which response wins the final render*, not where responses are stored."
      ],
      deepDive: {
        headline:
          "Any UI fed by per-input async requests has a last-write-wins race. Correctness requires the render to validate 'is this response for the *current* input?' — cancellation is an optimization, not the guarantee.",
        layers: [
          {
            title: "The mechanism: why the race is structural",
            body:
              "Each keystroke spawns an independent promise; promises resolve in *completion* order, not issue order; each resolution writes to shared UI state. Three fixes in increasing strength: (1) **stale-drop** — capture the query (or a monotonic token) at issue time and compare at resolve time; mismatch → discard; (2) **abort** — `AbortController` per query, aborting the previous — saves bandwidth and server load but a response mid-flight can still land; (3) **latest-only pipeline** — an abstraction that structurally holds one in-flight request (RxJS `switchMap`, React Query per-key deduplication, a small async generator). In an interview, name (1) as the invariant and (2) as the optimization."
          },
          {
            title: "The rest of a senior typeahead answer",
            body:
              "- **Debounce** (~150–300ms) shapes traffic; it never provides correctness.\n- **Cache** results per normalized query (LRU, short TTL) — instant results when the user backspaces; also enables serving 'fig' *as a placeholder* while 'figma' loads, if you choose that UX deliberately.\n- **Race-free UX details**: keep showing previous results dimmed while loading (no flash of empty), highlight the matched prefix, preserve keyboard-highlighted index only when the list is stable.\n- **Request shaping**: minimum query length, trim/normalize before keying, server-side rate limits as backstop.\n- Prefix caches can *seed* longer queries (filter 'fig' results client-side while 'figma' fetches) — say it's a UX choice, not a correctness mechanism."
          },
          {
            title: "The pattern generalizes everywhere",
            body:
              "This exact bug ships constantly in: filter panels (pf-2's dashboard), tab switches racing content loads, route transitions racing data (why routers cancel stale loaders), and `useEffect` fetches (the cleanup-function stale-flag idiom is fix #1 in React clothing). React Query/SWR solve it structurally by keying responses to inputs — a response for key 'fig' can never render into key 'figma'. Recognizing 'response keyed to input' as the deep fix — rather than 'add AbortController' as a ritual — is what distinguishes the senior answer."
          }
        ],
        interviewAngle:
          "Follow-ups: 'AbortController alone — why insufficient?' (abort is racy with completion; the render-time check is the invariant), 'Where else in an SPA does this bug appear?' (route loaders, tabs, filters), and 'How does React Query make it impossible?' (responses bind to query keys, not to shared mutable state)."
      }
    },
    {
      id: "dc-2",
      scenario:
        "Your infinite-scroll news feed uses `GET /feed?offset=40&limit=20`. Users report **duplicate posts** appearing as they scroll, and sometimes posts they saw vanish on refresh-free scrolling. The feed inserts new posts at the top continuously.",
      question: "Why does this happen, and what is the fix?",
      options: [
        "Offset pagination indexes into a **moving list**: every new post at the top shifts every offset, so page N+1 re-serves items from page N (duplicates) or skips items. Fix: cursor-based pagination — an opaque cursor pinned to a stable sort key (e.g., post ID / created_at of the last delivered item)",
        "The browser or CDN is caching the offset URLs; adding `Cache-Control: no-store` to feed responses forces fresh pages and eliminates the duplicates",
        "Two scroll events fire before the first page finishes loading, double-fetching the same offset; an `isLoading` guard around the fetch call removes the duplicates",
        "The feed ranking is non-deterministic across requests; making the ranker deterministic per session (seeded) makes offsets stable without changing the API"
      ],
      answer: 0,
      optionNotes: [
        "Offsets are positions, and positions move when the underlying list mutates. 'Give me items after post 812' (cursor) is immune to insertions above; 'give me items 40–59' is not. Cursors encode the sort-key position (often `(created_at, id)` for tiebreaks) opaquely, and every serious feed API (Twitter/X, Facebook, Slack) works this way. Duplicates *and* skips are the same bug's two faces.",
        "Caching would serve *stale* pages, but the duplicates occur with completely fresh responses — the offsets themselves point at shifted content. `no-store` also throws away legitimate caching wins while leaving the actual bug intact.",
        "A real (and common) secondary bug, and the guard is worth having — but it can't explain items *vanishing*, and duplicates here appear across *different* offsets, not repeated identical requests. Fixing the guard alone leaves the structural problem.",
        "Non-deterministic ranking causes item *reordering* between pages, a related but different artifact. The described duplicates happen even with a perfectly deterministic reverse-chronological sort — insertion shift is sufficient cause. Seeding also freezes ranking freshness for dubious benefit."
      ],
      deepDive: {
        headline:
          "Never paginate a mutating list by position. Paginate by *value* — a cursor anchored to the last item's stable sort key — so upstream insertions can't shift your window.",
        layers: [
          {
            title: "The mechanism: cursors under the hood",
            body:
              "A cursor is typically base64 of the last item's sort tuple: `{created_at: ..., id: ...}` (the ID breaks timestamp ties — timestamps alone lose items sharing a millisecond). The query becomes `WHERE (created_at, id) < (:c_ts, :c_id) ORDER BY created_at DESC, id DESC LIMIT 20` — an index range scan, which is also *faster* than OFFSET (which counts and discards N rows, degrading linearly with depth). Opaqueness matters: clients must treat cursors as tokens, letting the server evolve the encoding. Ranked (non-chronological) feeds cursor over `(score_snapshot, id)` or use session-pinned result sets."
          },
          {
            title: "Client-side responsibilities remain",
            body:
              "Cursors fix the API; the client still needs:\n\n- **Deduplication by ID** on merge — network retries, edge caches, or ranking drift can still occasionally re-deliver an item; a `Map<id, post>` (your normalized store) makes duplicates structurally impossible to render.\n- **In-flight guard + retry** with the same cursor (idempotent by design — offsets never were).\n- **New-content strategy at the top**: continuous prepend yanks content under the reader; the standard pattern is a 'N new posts' pill that anchors scroll until clicked (Twitter's approach).\n- **Scroll restoration**: store the item ID anchor, not pixel offset, so restoring after navigation survives list changes.\n- Bidirectional cursors (`before`/`after`) for jump-into-middle entry points like permalinks."
          },
          {
            title: "When offset is actually fine — and the wider family",
            body:
              "Offset pagination is legitimate for stable/admin datasets needing 'jump to page 47' — cursors can't random-access. Know the trade: cursors give consistency + O(log n) access but only relative navigation. The same 'anchor to values, not positions' principle recurs across the stack: scroll anchoring in virtualized lists (pf-1), fractional indexing for collaborative z-order (rt-1), and resumable streams via `Last-Event-ID`. Feeds also pair pagination with **TTL-based staleness** and pull-to-refresh semantics — cursor pagination for *append*, refresh-from-top for *rebase* — worth one sentence in any feed design."
          }
        ],
        interviewAngle:
          "Follow-ups: 'Design the cursor for a *ranked* (non-chronological) feed' (score snapshot or pinned result set — and the staleness tradeoff), 'Why is OFFSET slow at depth 10,000?' (scan-and-discard), and 'How do you show new posts without yanking scroll?' (pill + anchor — ties into scroll anchoring)."
      }
    },
    {
      id: "dc-3",
      scenario:
        "In your social app, the same post appears in the home feed, a hashtag feed, search results, and a detail modal. Liking it in the modal must update every surface instantly. Currently each view holds its own copy from its own API response, and they visibly disagree.",
      question: "What client cache architecture fixes this class of bug permanently?",
      options: [
        "Normalize: a single entity store keyed by type+ID holds each post exactly once; feeds/search/detail views store only **arrays of IDs** and read entities via subscription, so one write to `post:812` updates every subscriber",
        "An event bus: when any view mutates a post, it broadcasts `POST_UPDATED` and every mounted view patches its own copy of that post in place",
        "Single-source refetching: after any mutation, invalidate and refetch every active query so all views converge on fresh server state within one round trip",
        "Shared query keys: ensure all four surfaces request the same endpoint with identical parameters so the HTTP cache serves one shared response object to all of them"
      ],
      answer: 0,
      optionNotes: [
        "Deduplication by construction: there is nothing to keep in sync because there is only one copy. Views become projections (ID lists + lookups), mutations touch one record, and every consumer re-renders from subscription. This is Relay's architecture, Apollo's normalized cache, and the store shape you already chose for the design editor's scene graph (st-1) — same principle, different domain.",
        "The bus patches N copies instead of eliminating them: every view must implement the patch handler for every mutation type forever (like, edit, delete, author-rename…), unmounted-then-remounted views miss events and rehydrate stale, and the ordering of bus events vs in-flight fetches is a race generator. Synchronization-by-notification is the bug factory normalization exists to close.",
        "Correct end-state but brutal cost: four refetches per like, visible latency before consistency (the modal shows the new state, the feed lags a round trip), offline breakage, and server load scaling with mutation rate. Refetch/invalidation is the right tool for *server-computed* changes (feed reordering); local field flips should propagate locally.",
        "The four surfaces legitimately call *different* endpoints (feed, hashtag, search, detail) — forcing them onto one is an API redesign that fights the product. And a shared response object mutated in place is aliasing, not architecture: no subscriptions, no update semantics, just spooky action at a distance."
      ],
      deepDive: {
        headline:
          "Consistency bugs between views are a data-shape problem: any datum stored twice will eventually disagree. Normalize entities to one record keyed by ID; make views ID-driven projections.",
        layers: [
          {
            title: "The mechanism: the store shape",
            body:
              "`entities: { posts: {812: {...}}, users: {34: {...}} }` plus view state like `homeFeed: { ids: [812, 790, ...], cursor, staleAt }`. API responses are **normalized on ingest**: walk the payload, upsert each entity by `(type, id)`, replace nested objects with references (`authorId: 34`), store the ID list on the view. A like is now `entities.posts[812].liked = true` — one write; the feed row, search hit, and modal all subscribe to that record (via selector memoization so only components reading post 812 re-render). Relay does this via schema knowledge; Apollo via `__typename+id`; Redux via `normalizr`/RTK entity adapters; you can hand-roll it in a Map + subscriptions."
          },
          {
            title: "What normalization costs — and the optimistic-mutation payoff",
            body:
              "Honest tradeoffs: ingest-time processing per response, garbage collection of orphaned entities (Relay retains per-view references), and **partial entities** — search may return a slim post (no body); the store must merge fields, and views must tolerate or trigger fill-in fetches for missing ones. The payoff compounds with optimistic updates: flip `liked` + increment count on click, fire the request, and on failure invert the *same single record* — every surface rolls back in lockstep for free. With copies-per-view, optimistic rollback across four surfaces is a horror story. This is dc/rt convergence: the normalized store is the client-side 'confirmed + pending' substrate (rt-3) for social apps."
          },
          {
            title: "Where the boundary sits",
            body:
              "Normalize **entities** (things with identity that appear in multiple places); don't normalize **view-computed** payloads (a ranked feed's order, aggregations, search snippets) — those belong to the query that produced them, keyed by query, with TTL/invalidation semantics. That's the modern split: React Query/SWR manage *query-level* caching (staleness, refetch, dedup) and are famously document-cached, which is why heavy multi-view apps layer entity normalization on top or reach for Relay/Apollo/RTK-Query-with-adapters. Being able to say 'query cache for freshness, entity store for identity' — and where each invalidates — is the architectural sentence this question is fishing for."
          }
        ],
        interviewAngle:
          "Follow-ups: 'Search returns a partial post object — what does your store do?' (field-merge + tolerate/fill missing), 'How does optimistic like-rollback work across all four views?' (invert one record), and 'What does React Query *not* give you here?' (document cache per query key — cross-query entity consistency is on you)."
      }
    },
    {
      id: "dc-4",
      scenario:
        "Your chat app sends messages optimistically. Users on flaky mobile report: messages **appearing twice**, messages **reordering** after reconnect, and 'sent' messages silently vanishing after an app restart. Send flow: append to UI → POST → replace temp message with server response.",
      question: "Which protocol design fixes all three failure modes?",
      options: [
        "Client-generated message IDs (UUID) used as **idempotency keys** server-side; per-conversation ordering assigned by the **server sequence**, with client timestamps display-only; and an outbox persisted to IndexedDB with status (`pending/sent/failed`) that survives restarts and drives resend + explicit failure UI",
        "Deduplicate defensively on the client: before rendering any incoming message, compare (sender, text, ±2s timestamp) against recent messages and drop near-matches; order by client timestamp for send-order fidelity",
        "Make sends transactional: block the composer with a spinner until the server acks each message, eliminating temp messages and thus duplication and loss by construction",
        "Move to exactly-once delivery: have the server track processed message hashes forever and use WebSocket acks with automatic retry, guaranteeing each message is delivered and stored exactly once"
      ],
      answer: 0,
      optionNotes: [
        "Each symptom maps to a missing piece: duplicates ← retries without idempotency (client ID lets the server upsert, and lets the client reconcile echo-vs-temp by ID instead of heuristics); reordering ← trusting client clocks (skewed by minutes on mobile; server seq is the truth, client time is for display); vanishing ← the outbox living only in memory (persist it; restart resumes `pending` sends and *shows* `failed` ones with retry affordance).",
        "Content heuristics are guaranteed to be wrong in both directions: 'ok' sent twice deliberately gets swallowed; the same message with a retouched emoji renders twice. And client timestamps *cause* the reordering (clock skew) — this doubles down on it. Identity must be explicit (IDs), never inferred from content.",
        "Fixes duplication by destroying the product: chat's entire feel is fire-and-forget; blocking per message on mobile RTTs makes it unusable, and it *still* doesn't fix restart loss (an un-acked POST at kill time is still ambiguous — did it land?). You need idempotent retry regardless, so the blocking bought nothing.",
        "'Exactly-once delivery' over a network is famously impossible (the ack can always be lost after processing) — what's achievable is **at-least-once delivery + idempotent processing**, which is... option A. This answer describes the right ingredients under a wrong guarantee, and 'track hashes forever' is an unbounded-memory version of the idempotency key with content-collision bugs."
      ],
      deepDive: {
        headline:
          "Reliable messaging over unreliable networks = at-least-once retry + idempotent processing (client IDs) + server-assigned ordering + a durable outbox. Every chat system converges on this shape.",
        layers: [
          {
            title: "The mechanism: one message's life",
            body:
              "Compose → mint `clientId` (UUID), append to conversation with `status: pending`, persist to the IndexedDB outbox, render immediately (clock icon). Send (POST or socket frame) carrying `clientId`. Server: `INSERT ... ON CONFLICT (client_id) DO NOTHING`-style upsert, assigns `(serverSeq, serverTime)`, fans out. Client receives the echo, matches by `clientId`, merges server fields, status → `sent`, removes from outbox. Timeout/failure → retry with backoff (same `clientId`, so retries are free); permanent failure → `failed` + tap-to-retry. Restart → load outbox, resume. The echo-matching by ID is also what stops the 'temp message + broadcast copy' double-render bug."
          },
          {
            title: "Ordering: whose clock counts?",
            body:
              "Client clocks skew (minutes, on mobile) and jump (NTP, timezone) — sort by them and messages interleave nonsensically after reconnects. The server assigns a per-conversation monotonic sequence at ingest; clients sort by it, full stop. The subtlety: a *pending* message has no seq yet — render it at the tail (optimistically last); when the ack arrives with the real seq it may **shift** if others' messages landed first during your outage. That visible shift is correct behavior, and gap detection (`seq` jumps from 41 to 44) doubles as the client's missed-message fetch trigger after reconnect — same resumable-log thinking as rt-4's revision cursor."
          },
          {
            title: "The distributed-systems truth underneath",
            body:
              "This question is the front-end face of a classic result: exactly-once *delivery* is impossible (two-generals); exactly-once *effect* is achievable via at-least-once delivery + idempotent receivers. Idempotency keys are the universal implementation — Stripe's API, message queues, and every chat protocol (WhatsApp, Slack's `client_msg_id`) use them. Recognizing the pattern lets you reuse it: rt-3's op IDs, rt-4's offline queue, and this outbox are the *same design* at three scales. If an interviewer hears you say 'at-least-once plus idempotency, because exactly-once delivery doesn't exist', the question is over."
          }
        ],
        interviewAngle:
          "Follow-ups: 'Why can't the server just dedupe by content hash?' (legitimate repeats; unbounded retention; explicit identity is O(1) and correct), 'A pending message shifts position when acked — bug or feature?' (correct; explain why), and 'How does the client detect messages it missed while offline?' (seq gaps → fetch range — the log-cursor pattern again)."
      }
    },
    {
      id: "dc-5",
      scenario:
        "You own a documentation-heavy dashboard. Product wants pages to feel **instant on revisit** while never showing data older than a minute or so without correction. You're choosing the caching posture for its data layer (client fetching library + HTTP layer).",
      question: "Which posture matches the requirement, and what must you get right for it to be safe?",
      options: [
        "Stale-while-revalidate: serve the cached version instantly, revalidate in the background, and update in place when fresh data lands — made safe by bounding staleness (TTL), keying caches precisely (auth/params/vary), and designing the UI for content that may *change after paint*",
        "Cache-first with long TTLs and manual purge: serve cache for 24h, and have mutation endpoints purge affected keys so users never see stale data",
        "Network-first with cache fallback: always try the network with a 3s timeout, falling back to cache only when offline — freshness by default, instant only when unreachable",
        "No-cache with aggressive prefetching: keep responses uncached but prefetch every visible link's data on hover, so revisits feel instant without any staleness risk"
      ],
      answer: 0,
      optionNotes: [
        "SWR is precisely 'instant + eventually corrected': paint from cache in ~0ms, revalidate, reconcile. The safety list is the senior half: staleness bounds (`stale-while-revalidate=60` / `staleTime`), cache keys that include auth context and params (the classic leak: cached response served across users), and UI tolerance for post-paint updates (no layout jumps under the user's cursor — anchor, don't yank).",
        "Purge-on-mutation only covers changes that flow through *your* mutation endpoints — cross-service writes, background jobs, and other users' edits all bypass it, leaving 24h of staleness. Cache invalidation as the sole freshness mechanism is the famously hard problem; TTL-bounded revalidation is the pragmatic backstop it needs.",
        "Backwards against the stated requirement: revisit latency = network RTT on the happy path, so nothing is instant; the cache only helps when offline. Network-first is right for data that must never be stale (prices at checkout, auth state) — the requirement here explicitly tolerates ~a minute.",
        "Hover-prefetch is a great *addition* but as the whole posture it's fragile: it only warms what users hover (mobile has no hover), multiplies request volume speculatively, and a prefetched-but-uncached response is stale the instant it lands anyway — you've rebuilt a cache with worse eviction and called it something else."
      ],
      deepDive: {
        headline:
          "Stale-while-revalidate is the default posture for read-heavy UIs: instant paint from cache, background truth-check, in-place reconcile — with staleness bounded by policy, not hope.",
        layers: [
          {
            title: "The mechanism at both layers",
            body:
              "**HTTP**: `Cache-Control: max-age=0, stale-while-revalidate=60` — within the SWR window, the browser/CDN serves stale *and* revalidates in the background; pair with `ETag`/`If-None-Match` so revalidation is a cheap 304 when nothing changed. CDNs (and service workers via Workbox) implement the same semantics for shared caches.\n\n**Client library**: React Query/SWR reimplement the pattern in memory — `staleTime` (how long data is trusted untouched) vs `gcTime` (how long unused data stays for instant paint), revalidate on mount/focus/reconnect, deduplicate concurrent requests per key. Both layers coexist: memory cache for instant intra-session paint, HTTP layer for cross-session and shared caching."
          },
          {
            title: "The failure modes that page people",
            body:
              "- **Cache-key leaks**: user A's cached response served to user B — keys must incorporate auth (or `Vary: Authorization` / private caches only). The single most dangerous caching bug.\n- **Unbounded staleness**: SWR without revalidate-on-focus keeps a backgrounded tab's data frozen for hours — revalidate on visibility/reconnect.\n- **Post-paint mutation jank**: revalidation replacing content under the user mid-read/mid-click — reconcile stably (keyed lists, scroll anchoring, don't reset in-progress form state), or for volatile lists show a 'content updated' affordance instead of hot-swapping.\n- **Thundering revalidation**: N components → one keyed request (dedup), and jittered TTLs at the CDN.\n- **Mutations**: after a write, *invalidate* affected keys (refetch) or write-through the response — never let SWR windows delay read-your-own-writes."
          },
          {
            title: "Choosing postures deliberately",
            body:
              "The taxonomy worth reciting: **cache-first** (immutable, hashed assets — cache forever, change the URL to update); **SWR** (read-heavy, staleness-tolerant data — this case); **network-first** (correctness-critical reads: prices, permissions, balances); **network-only + optimistic** (mutations); **cache-only** (offline shells). The requirement sentence — 'instant on revisit, corrected within a minute' — *is* the SWR spec, and mapping product language to cache posture is exactly the skill being probed. Bonus: this is also how Next.js ISR works server-side (serve stale page, regenerate in background) — same pattern, different tier."
          }
        ],
        interviewAngle:
          "Follow-ups: 'staleTime vs gcTime in React Query?' (trust window vs retention window), 'How do you guarantee read-your-own-writes after a mutation?' (invalidate or write-through the mutation response), and 'What Vary/key discipline prevents serving one user's data to another?' (auth in the key; private cache directives)."
      }
    }
  ]
});
