window.QUIZ_BANKS.push({
  id: "realtime-collaboration",
  title: "Real-Time Collaboration & Sync",
  description:
    "OT vs CRDT, transport choice, presence, optimistic local edits, offline queues — the 'Design Google Docs / Figma multiplayer' follow-up territory.",
  questions: [
    {
      id: "rt-1",
      scenario:
        "You're adding multiplayer to a design tool. Concurrent edits are mostly **property changes on distinct objects** (move this rect, recolor that text). You run an authoritative server. A teammate insists you need a full text-style CRDT like Yjs for correctness.",
      question: "What is the strongest counter-position?",
      options: [
        "With a central server ordering ops, per-property **last-writer-wins on object fields** resolves nearly all design-tool conflicts acceptably; full sequence CRDTs solve the much harder collaborative-*text* problem and bring metadata/tombstone overhead this data model doesn't need",
        "CRDTs require peer-to-peer topologies, so they cannot be used at all when an authoritative server exists",
        "CRDTs are correct here but too slow: merge computation is quadratic in document size, which design documents can't afford",
        "He's right — without a CRDT, two users moving different objects concurrently will produce a corrupted document unless you add pessimistic object locking"
      ],
      answer: 0,
      optionNotes: [
        "This is Figma's documented architecture: the server orders changes; each object property independently takes the last write; concurrent edits to *different* properties or objects merge trivially. Character-sequence CRDTs earn their complexity for collaborative text, where interleaving insertions in a shared sequence is genuinely hard. Match the mechanism to the conflict structure of your data.",
        "False — CRDTs work fine with servers (the server is just another replica, often a relay). Their P2P *capability* is a feature, not a requirement. This is a common vocabulary-level misunderstanding.",
        "Fabricated complexity claim. Mature CRDT implementations (Yjs) merge efficiently — the real costs are per-character metadata, tombstone growth, and integration complexity, not quadratic merges.",
        "Backwards: edits to *different* objects don't conflict at all under property-level LWW with server ordering — no locking needed. Locking is a UX tool some tools add for explicit 'I'm editing this' semantics, not a correctness requirement here."
      ],
      deepDive: {
        headline:
          "Conflict resolution should match the conflict structure of your data. Object-property edits merge with per-field LWW + server ordering; shared *sequences* (text) are what demand OT or CRDTs.",
        layers: [
          {
            title: "The mechanism: why text is the hard case",
            body:
              "Text is a single shared sequence where concurrent inserts at the same position must interleave sanely and indices shift under every edit — 'insert at offset 12' is meaningless once a peer inserted at offset 3. **OT** fixes this by transforming incoming ops against concurrent ones (needs a central server to define ordering — Google Docs). **CRDTs** fix it by giving every character a stable identity with ordering rules so merges commute (Yjs, Automerge). A design document is *not* one shared sequence: it's a map of objects with independent fields, so most 'conflicts' are edits to different keys — no transformation needed."
          },
          {
            title: "Where design tools do need sequence-like care",
            body:
              "Two spots: **z-order/child order** — concurrent 'insert at index 3' from two users breaks under naive indices, which is why Figma uses **fractional indexing** (each child's position is a fraction; insert between neighbors by averaging; ties broken deterministically). And **reparenting** — two users moving the same subtree, or creating a parent cycle, needs explicit server-side validation (reject or repair). Plus one true-conflict case: same property, same object, near-simultaneously — LWW means one user's drag visually 'loses', which Figma accepts as tolerable UX rather than surfacing merge UI."
          },
          {
            title: "The decision framework to state out loud",
            body:
              "- Central server + mostly independent fields → **per-property LWW** (Figma).\n- Collaborative rich text → **OT** with a server (Google Docs) or a **text CRDT** (Notion-style blocks embed one per text run).\n- Offline-first or P2P requirements → CRDTs earn their overhead because they merge without coordination.\n\nAlso name the tradeoff you're accepting: LWW discards one concurrent write silently; CRDTs preserve both but can produce merged states neither user intended. 'Correct' in collaboration means *convergent and acceptable*, not lossless."
          }
        ],
        interviewAngle:
          "Follow-ups: 'Two users drag the same shape at once — what does each see, frame by frame?' (both preview locally; server orders commits; loser snaps on ack), 'How do you order children concurrently?' (fractional indexing + tiebreak), and 'What changes if you add offline editing?' (queued ops rebase on reconnect — LWW gets riskier as the offline window grows)."
      }
    },
    {
      id: "rt-2",
      scenario:
        "Your collaborative editor needs: (a) document ops delivered to and from the server with low latency, and (b) live cursor positions of collaborators, which fire up to 60×/second per user and are cosmetic.",
      question: "How should transport and message handling be designed?",
      options: [
        "One WebSocket connection for both, but treat the streams differently: ops are sequenced, acked, and buffered for reliability; cursor updates are throttled at the source, coalesced to latest-wins, and interpolated on the receiving end",
        "WebSocket for ops; a separate Server-Sent Events channel for cursors, since SSE's auto-reconnect makes it better suited to lossy presence data",
        "HTTP long polling for ops (simpler to make reliable behind proxies) and WebSocket only for cursors, where latency matters most",
        "WebRTC data channels peer-to-peer for cursors (lowest latency, no server hop) with a WebSocket to the server for ops"
      ],
      answer: 0,
      optionNotes: [
        "One duplex connection, two delivery contracts. Ops need ordering, acknowledgement, and replay-on-reconnect — that's protocol logic you build *on top of* the socket. Cursors need none of that: send at most ~30Hz, keep only the latest per peer (skip intermediate positions), and smooth remote rendering with interpolation. Splitting transports doubles connection management for no gain.",
        "SSE is server→client only — cursors must also go *up*, so you'd need a separate POST path per cursor move. Auto-reconnect is nice but WebSocket reconnect logic is table stakes anyway; two channels means two auth/reconnect/ordering stories.",
        "Backwards on both counts: ops are your latency-critical, bidirectional stream (long polling adds round-trip overhead and ordering pain), and building reliability onto long polling is harder, not easier, than acking over a socket.",
        "P2P cursor fan-out means N² connections in a 10-person doc, NAT traversal/TURN infrastructure, and divergence from the server's session view (who's actually here). Real products relay presence through the server — the extra ~30ms is invisible for cosmetic data."
      ],
      deepDive: {
        headline:
          "Transport choice is the easy half. The senior answer is the *delivery semantics* layered on it: reliable-ordered for document ops, lossy latest-wins for presence — over the same socket.",
        layers: [
          {
            title: "The mechanism: two contracts, one pipe",
            body:
              "**Ops**: client tags each op with a sequence number; server acks with the authoritative revision; client keeps unacked ops in a buffer to resend after reconnect; receiver applies in server order. Effectively TCP-like semantics at the app layer.\n\n**Presence**: each `{userId, cursor, selection}` message supersedes the previous — no queue, no ack, no replay. Throttle at the sender (rAF-aligned or ~30Hz), coalesce in the socket layer if backpressure builds, and drop everything on reconnect except a fresh snapshot. Multiplexed as tagged frames (`{type: 'op'|'presence', ...}`) over one WebSocket."
          },
          {
            title: "Making remote cursors feel smooth",
            body:
              "You receive discrete positions at 20–30Hz but render at 60fps — so **interpolate**: ease each remote cursor toward its latest known position over ~100ms rather than teleporting it. (Same technique games use for entity movement.) Cut presence traffic further by sending only on meaningful change, pausing when the tab is hidden, and scoping broadcasts to viewers of the same document/page. Presence also carries selection highlights and 'user X is editing this object' hints — same lossy contract."
          },
          {
            title: "Transport taxonomy worth reciting",
            body:
              "- **WebSocket**: full duplex, low overhead — the default for editors (Figma, Google Docs ops).\n- **SSE**: server→client only, plain HTTP, auto-reconnect with `Last-Event-ID` — great for feeds, notifications, LLM token streams; wrong for bidirectional editing.\n- **Long polling**: the fallback when proxies/legacy infra kill both.\n- **WebRTC**: P2P media and data; earns its complexity for voice/video or serverless collab, not for cursors in a server-backed app.\n\nAlways mention reconnection: exponential backoff + jitter, resume ops from last acked revision, re-send presence snapshot. Interviewers deduct for transports without a reconnect story."
          }
        ],
        interviewAngle:
          "Follow-ups: 'What exactly happens on reconnect?' (resync from last acked rev: replay buffered local ops, fetch missed remote ops), 'How would you scale presence fan-out to a 200-viewer document?' (server-side coalescing, broadcast at fixed tick, interest scoping), and 'When would you pick SSE over WebSocket?' (unidirectional streams behind plain HTTP infra)."
      }
    },
    {
      id: "rt-3",
      scenario:
        "In your collaborative editor, a user drags a shape. You apply the move locally at 60fps (optimistic), send the committed op to the server, and the server may **reject** it (permissions changed, element was deleted by a peer, revision conflict).",
      question: "How should the client reconcile optimistic local state with server authority?",
      options: [
        "Track a queue of pending (unacked) local ops on top of the last server-confirmed state; on ack, promote; on rejection or conflicting remote op, **rewind to confirmed state, then replay the surviving pending ops** so the UI converges without losing later local edits",
        "On rejection, roll back by applying the op's inverse patch to current state; the inverse is exact, so no other bookkeeping is needed",
        "Avoid the problem: make mutations pessimistic — acquire a short-lived server lock on the element at drag start, so commits can never be rejected",
        "On any rejection, discard local state and re-fetch the full document from the server, since partial reconciliation risks divergence"
      ],
      answer: 0,
      optionNotes: [
        "This is the client-prediction/server-reconciliation pattern (shared with multiplayer games): confirmed state + pending queue is the invariant that survives *every* case — acks, rejections, and interleaved remote ops. Rejection = drop that op from the queue, rebase the rest onto confirmed state. Later local edits that didn't depend on the rejected one survive.",
        "Applying an inverse onto *current* state is only correct if nothing else touched the affected data since — but remote ops and later local ops may have. Inverse-on-top works for single-user undo; under concurrency it can corrupt (e.g., inverse resurrects a shape a peer deleted). You need the rewind-and-replay discipline.",
        "Locks fix rejection by importing worse problems: lock acquisition latency before every drag (kills the 60fps optimistic feel), lock leakage on disconnect (needs TTLs), and terrible UX under contention. Some tools add *advisory* editing indicators, but pessimistic locking as the core model is a downgrade.",
        "Correct but disproportionate: a full refetch on every rejection makes the editor stutter and discards the user's other in-flight edits. It's the right *last-resort* recovery for detected divergence (checksum mismatch), not the routine path."
      ],
      deepDive: {
        headline:
          "Optimistic UI needs an invariant, not a hack: UI state = server-confirmed state + replay of pending local ops. Every ack, rejection, and remote op is handled by updating one of those two inputs and recomputing.",
        layers: [
          {
            title: "The mechanism: the reconciliation loop",
            body:
              "Keep `confirmed` (document at the server's last acked revision) and `pending[]` (local committed ops not yet acked, each with a client sequence ID). Displayed state is `apply(confirmed, pending)`. Events:\n\n- **Ack(op)**: fold op into `confirmed`, pop from `pending`.\n- **Remote op**: apply to `confirmed`, then re-apply `pending` on top (transforming/rebasing where they touch the same data).\n- **Reject(op)**: remove from `pending`, recompute. The shape visibly snaps back — optionally with a subtle animation or toast so it doesn't read as a glitch.\n\nWith cheap per-object patches, 'recompute' is fast; you re-render only affected objects."
          },
          {
            title: "Idempotency and identity",
            body:
              "Reconnects mean retries, and retries mean the server may see an op twice — so every op carries a **client-generated unique ID** and the server deduplicates. Same reason newly created elements get client-generated IDs (UUIDs or userID-prefixed counters): the shape must be addressable by follow-up local ops *before* the server ever confirms it, and two clients must never mint the same ID. This one decision — client IDs everywhere — quietly enables optimistic creation, dedup, and offline queues."
          },
          {
            title: "Degrees of the same pattern",
            body:
              "This exact structure spans systems: game netcode calls it client-side prediction + server reconciliation; OT clients keep an outstanding-op buffer and transform remote ops against it; mobile apps call it an offline mutation queue. The *depth* of conflict handling scales with disconnection window: seconds offline → replay usually just works; hours offline → replay meets heavily diverged state, and per-op LWW may silently clobber — which is when products add merge review UX or restrict offline capability. Recognizing it's one pattern with a tunable window is the senior insight."
          }
        ],
        interviewAngle:
          "Follow-ups: 'A peer deletes the shape mid-drag — walk me through every state your client passes through', 'Why client-generated IDs?' (addressable-before-ack + dedup), and 'How does the user *see* a rejection?' (snap-back with affordance — silent reversion reads as data loss)."
      }
    },
    {
      id: "rt-4",
      scenario:
        "Design-tool documents must support **offline editing**: a user edits on a flight, reopens connectivity, and syncs. The server keeps canonical state; other collaborators kept editing meanwhile.",
      question: "Which client persistence + sync design is right?",
      options: [
        "Persist a local snapshot plus an **append-only queue of committed ops** (IndexedDB); on reconnect, pull remote ops since the last synced revision, rebase the local queue on top, push with client op IDs for idempotency, and surface true conflicts",
        "Persist the full document on every change and, on reconnect, upload it; the server three-way-merges the two document states against their common ancestor snapshot",
        "Use localStorage for the op queue (synchronous writes can't be interrupted by tab close) and IndexedDB only for large binary assets like images",
        "Don't queue ops — record the user's *actions* (command names + parameters) and re-execute them against the fresh server state on reconnect, guaranteeing semantic correctness"
      ],
      answer: 0,
      optionNotes: [
        "Snapshot + op log is the canonical shape: the snapshot bounds replay time, the log preserves *intent* at fine grain for rebasing, client op IDs make retries idempotent, and revision tracking tells you exactly which remote ops you missed. This mirrors the server's own append-only-log + periodic-snapshot storage design.",
        "State-based merge discards intent: a three-way diff of two big object graphs can't distinguish 'moved then resized' from 'resized differently', produces coarse conflicts, and uploads megabytes where kilobytes of ops suffice. Op-based sync exists precisely because intent merges better than state.",
        "localStorage is synchronous (janks the main thread on every write), tiny (~5MB), string-only, and unavailable in workers. IndexedDB is async, transactional, and holds structured data + blobs — it's the right store for *both* the queue and assets. The 'can't be interrupted' claim buys nothing: IndexedDB transactions are durable too.",
        "Replaying commands against *changed* state is semantic quicksand: 'align selected to frame' re-executed against a frame a peer moved produces a different result than the user saw and approved offline. Ops record what the user's action *did*; re-execution recomputes what it *would do now* — silently different. Tempting, and wrong in the worst way."
      ],
      deepDive: {
        headline:
          "Offline sync = local snapshot + append-only op log + revision cursor + idempotent push. You're building a small replicated log, and every shortcut away from that shape loses either intent or convergence.",
        layers: [
          {
            title: "The mechanism: the reconnect handshake",
            body:
              "1. Client says: 'I'm at revision R, here are my queued ops (with client IDs).'\n2. Server returns ops R+1..N (or a snapshot if the gap is huge — replaying three days of a busy doc is worse than refetching).\n3. Client applies remote ops to its confirmed state, rebases queued local ops on top (per-property LWW makes most rebases trivial; structural ops — reparent, reorder, delete — need real transformation or validation).\n4. Client pushes; server dedupes by op ID, orders, broadcasts.\n\nThe revision cursor and op IDs are what make this safe to interrupt and retry at any step — reconnects during sync are the common case, not the edge case."
          },
          {
            title: "Client storage layering",
            body:
              "**IndexedDB** holds: the last confirmed snapshot (structured-clone of the normalized document), the op queue, and cached binary assets. Write-behind, not write-through: commit ops to memory synchronously for UI responsiveness, flush to IndexedDB on a debounced/idle schedule with atomic transactions. For crash safety the queue flush should be prompt (an op that only exists in memory dies with the tab). Big serializations belong in a **Web Worker** so persistence never competes with pointer input — same off-main-thread principle as rendering."
          },
          {
            title: "The honesty layer: what offline can't promise",
            body:
              "Long-divergence merges have no universally correct answer: LWW silently drops the older concurrent write, and the probability of *meaningful* conflict grows with the offline window. Products manage this with policy, not algorithms — Figma historically constrained offline to open-document sessions rather than arbitrary cold-start editing; other tools show merge review UI or fork the document. Saying 'here's my convergence mechanism, and here's the UX policy for the cases it can't resolve meaningfully' is exactly the two-level answer senior interviews reward. CRDTs shift the tradeoff (automatic convergence, weaker intent preservation) but don't eliminate it."
          }
        ],
        interviewAngle:
          "Follow-ups: 'The user edited offline for 3 days and the doc changed heavily — walk through the reconnect', 'Why IndexedDB over localStorage?' (async, transactional, size, workers), and 'A queued op targets an element a peer deleted — reject, resurrect, or ask?' (policy question — justify one)."
      }
    },
    {
      id: "rt-5",
      scenario:
        "Multiplayer is live. A user hits Ctrl+Z after moving a shape — but since their move, a peer recolored that same shape and created three unrelated elements.",
      question: "What should undo do, and how must history be structured to support it?",
      options: [
        "Undo reverts only the user's *own* last committed op — the move — by emitting its inverse as a **new op** on the shared timeline, leaving the peer's recolor and creations untouched; history is per-user, op-attributed, not a global stack",
        "Undo pops the global op log's last entry regardless of author — anything else makes clients' histories diverge from the server's canonical order",
        "Undo restores the user's last full-document snapshot from before the move, since op-level surgery can't be consistent under concurrency",
        "Disable undo while other users are actively editing the same document region, re-enabling it when the region is quiet — correctness over convenience"
      ],
      answer: 0,
      optionNotes: [
        "Multiplayer undo = 'revert *my* last intent, as a new edit'. The inverse op flows through the same pipeline as any edit (ordered, broadcast, itself undoable via redo), so peers just see the shape move back. Note the composition: the shape returns to its old position but keeps the peer's new color — undo is per-op, per-author, per-*property*, not a time machine.",
        "Popping the global log means your Ctrl+Z reverts a *peer's* recolor — universally wrong UX (you'd be silently destroying someone else's work), and 'rewinding' shared history breaks every client that already built on it. Shared timelines are append-only; undo appends.",
        "Snapshot-restore nukes the peer's concurrent recolor and their three new elements — restoring *your* past by destroying *their* present. This is the single most common wrong answer; interviewers set this trap deliberately.",
        "Region-locking undo is unpredictable (button randomly disabled), racy (what's 'quiet'?), and unnecessary — the inverse-as-new-op model is always available and conflict-safe. Don't trade a solved problem for a UX regression."
      ],
      deepDive: {
        headline:
          "In multiplayer, undo is not rewinding history — history is append-only and shared. Undo appends the inverse of *your* last op as a new op. Per-user stacks, inverse ops, one pipeline.",
        layers: [
          {
            title: "The mechanism: per-user history over a shared log",
            body:
              "Each client keeps its own undo stack of `{op, inverseOp}` for ops *it* authored. Ctrl+Z takes your stack's top, dispatches `inverseOp` as a brand-new op (new ID, new revision), and moves the entry to your redo stack. The server doesn't even need to know it was 'an undo' — it's just an op. Redo dispatches the original op again. A new local edit after undo clears your redo stack, same as single-player. Peers' stacks are untouched; their Ctrl+Z reverts *their* ops."
          },
          {
            title: "The subtle part: inverses against moved-on state",
            body:
              "Your inverse was computed against the state at commit time, but the document has advanced. Per-property inverses (`{id, field, before}`) compose well: reverting `position` doesn't touch the peer's `fill` change. Genuinely stale cases need policy: undoing your move of a shape the peer has since **deleted** → typically a no-op (or resurrect — Figma leans toward making undo 'win' by restoring, since the user asked for that state back); undoing your delete after a peer edited a child → restore with their edit where representable. State the rule you'd pick and why; interviewers care that you see the cases."
          },
          {
            title: "Why the command/op architecture predicted this",
            body:
              "Everything here falls out of earlier decisions: ops are intent-sized transactions (undo granularity is right automatically), each op carries an author (per-user filtering is possible), inverses are stored patches (revert doesn't recompute), and all mutations flow through one dispatcher (an undo op is validated, ordered, broadcast, and persisted like any edit — no special path). When a candidate's single-user design already has command objects with inverse patches, the multiplayer-undo answer is one sentence. When it doesn't, this question is where the design collapses — which is exactly why it gets asked."
          }
        ],
        interviewAngle:
          "Follow-ups: 'You undo a move of a shape a peer deleted — what happens?' (policy: no-op vs resurrect; justify), 'What clears the redo stack?' (your own new edit), and 'Does the server treat undo ops specially?' (no — that's the elegance; it's just an op)."
      }
    }
  ]
});
