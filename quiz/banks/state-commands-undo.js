window.QUIZ_BANKS.push({
  id: "state-commands-undo",
  title: "State Modeling, Commands & Undo/Redo",
  description:
    "Scene graphs, normalized stores, command pipelines, transaction coalescing, history granularity — how editors keep complex state predictable.",
  questions: [
    {
      id: "st-1",
      scenario:
        "You are modeling the document for a design editor: elements nest inside frames, users reparent elements by dragging between groups, and the properties panel edits one element while the layers panel shows the whole tree.",
      question: "How should the scene graph be stored on the client?",
      options: [
        "A normalized flat map of `id → element`, where hierarchy is expressed with `parentId` plus an ordered `childIds` array; the tree is derived, not stored",
        "A recursively nested tree of element objects, mirroring the visual hierarchy so rendering can walk it directly",
        "Two parallel stores: a nested tree for rendering and a flat index for lookups, kept in sync by the mutation layer",
        "A flat array of elements ordered by z-index, with grouping expressed as a `groupId` tag on each element"
      ],
      answer: 0,
      optionNotes: [
        "Normalization gives O(1) lookup for the properties panel, makes reparenting two cheap operations (splice an ID out of one `childIds`, into another), keeps updates shallow for immutable stores (change one map entry, not a deep clone path), and serializes/diffs cleanly for persistence, undo patches, and collaboration ops.",
        "Nested trees read naturally but every deep update in an immutable store means cloning the whole ancestor path, finding an element is O(n) tree search, and reparenting means surgery at two arbitrary depths. Rendering can walk a derived tree; storage shouldn't be shaped by one consumer.",
        "Two sources of truth for structure is a standing invitation for desync bugs — every mutation path must update both atomically, forever. Store normalized once; *derive* the tree view (memoized) for consumers that want it.",
        "A single flat array with group tags can't express nesting (groups inside groups), makes sibling order within a parent implicit, and turns 'move this subtree' into a scan-and-filter. It underfits the actual data shape."
      ],
      deepDive: {
        headline:
          "Store entities normalized (flat, keyed by ID, with explicit parent/child references); derive every hierarchical or ordered view from it. Structure-as-data beats structure-as-nesting.",
        layers: [
          {
            title: "The mechanism: why flat wins for mutation",
            body:
              "Editors are mutation-heavy. Compare 'set fill of element X' in both models: normalized → replace one entry in a map; nested → walk to X, then (immutably) clone every ancestor up to the root. Compare reparenting: normalized → remove ID from `childIds` of A, insert into B at index i, update `parentId`; nested → locate and splice two subtrees. Sibling order lives in the parent's ordered `childIds`, which doubles as the z-order within that container — stacking is derived from a depth-first walk."
          },
          {
            title: "What stays out of the document",
            body:
              "Only durable document state belongs here. Selection, hover, viewport (zoom/pan), active tool, and in-progress drag geometry are **ephemeral app state** — they live beside the document (e.g., `CanvasState { viewport, selection, tool, interaction }`), are never serialized with the file, and never enter undo history. A classic senior-signal sentence: 'Selection is app state, not document state; it should support multi-select naturally as a set of IDs.' Mixing these is the root cause of bugs like undo restoring someone's old selection."
          },
          {
            title: "Downstream payoffs",
            body:
              "The same normalized shape is what makes the rest of the design cohere: undo patches are small (`{id, before, after}`), collaboration ops address elements by stable ID, persistence can diff and sync per-entity, and derived indexes (spatial index for hit testing, name index for search) hang off one canonical store. Redux popularized this as `normalizr`-style state; Figma's multiplayer docs describe the document as exactly this — a tree encoded as a map of objects with parent references and fractional-index sibling ordering."
          }
        ],
        interviewAngle:
          "Follow-ups: 'How do you represent z-order?' (ordered childIds per parent; fractional indexing if collaborators insert concurrently), 'What's the cost of deriving the tree every render?' (memoize by parent version), and 'Which state survives serialization?' (document yes; selection/viewport no — or separately per user)."
      }
    },
    {
      id: "st-2",
      scenario:
        "Dragging a shape emits ~60 position updates per second. With naive Redux-style history, a two-second drag creates 120 undo entries, and pressing Ctrl+Z steps the shape back pixel by pixel.",
      question: "What is the correct architecture for undo granularity?",
      options: [
        "Split interactions into a **preview phase** (per-frame draft updates that bypass history) and a **commit phase** (one transaction on pointer-up that produces a single history entry reflecting user intent)",
        "Keep recording every update but deduplicate at undo time: pressing Ctrl+Z pops entries until the element ID under change differs from the previous entry",
        "Throttle drag updates so state only changes every 300ms, reducing a two-second drag to about seven history entries",
        "Snapshot the document on a fixed 1-second timer during interactions, so history density is bounded regardless of input rate"
      ],
      answer: 0,
      optionNotes: [
        "History should record **committed user intents**, not input noise. During the drag, preview geometry lives in interaction state (or as uncommitted draft mutations); on pointer-up, one transaction captures start→end. This is why command systems expose explicit transaction boundaries or `commitUpdate()`-style APIs — coalescing is designed in, not patched on.",
        "Undo-time heuristics guess at intent after the fact and guess wrong: two consecutive drags of the same element would collapse into one undo, and interleaved multi-element operations shred the heuristic. Granularity must be decided when the edit is committed, where intent is known.",
        "Throttling changes the sampling rate, not the model — you still get N entries per drag (seven junk entries instead of 120), *and* you've degraded preview smoothness. It also does nothing for typing, nudging, or any other continuous interaction.",
        "Timer snapshots are disconnected from intent boundaries: a drag can straddle a tick (two arbitrary entries), and two quick separate edits can merge into one. Undo must align with what the user perceives as 'an action'."
      ],
      deepDive: {
        headline:
          "Undo units = committed user intents. Separate high-frequency preview state from committed document mutations, and make coalescing an explicit transaction boundary at commit time.",
        layers: [
          {
            title: "The mechanism: preview/commit as a state machine",
            body:
              "Pointer-down starts an `InteractionState` (e.g., `drag-selection`) capturing origin geometry. Pointer-move updates draft geometry each rAF — the renderer shows it, but the document either isn't touched or receives explicitly-uncommitted updates. Pointer-up computes the final delta, dispatches one command, clears the interaction. Escape mid-drag simply discards the draft — a free 'cancel' feature that the naive design can't express without polluting history."
          },
          {
            title: "Coalescing rules beyond dragging",
            body:
              "- **Typing**: coalesce consecutive keystrokes into one entry per editing session, word boundary, or pause — not per character.\n- **Keyboard nudging**: merge rapid repeated arrow-key nudges of the same selection into one entry (often with a time window).\n- **Multi-element operations**: align 40 elements = one entry containing 40 sub-updates, applied and reverted atomically.\n- **Excluded entirely**: hover, focus, viewport, and (usually) selection changes — ephemeral state never enters history.\n\nEach history item stores either inverse patches (`{id, before, after}` per touched element) or a snapshot reference; on undo, apply inverses in reverse order inside one atomic transaction."
          },
          {
            title: "Why this shape survives collaboration",
            body:
              "One more rule completes the model: a new committed edit after an undo **clears the redo stack** — the user chose a different future. And in multiplayer, undo must revert only *your own* committed commands, not peers' — which is only tractable because history entries are discrete intent-sized transactions attributable to an author. Figma's undo is exactly this: your undo re-applies the inverse of your op as a *new* op, so peers see it as a fresh edit rather than history rewriting."
          }
        ],
        interviewAngle:
          "Follow-ups: 'What does Escape during a drag do in your model?' (discard draft — no history entry), 'How do you coalesce typing?' (session/pause boundaries), and 'Undo in multiplayer — whose edits move?' (own ops only, applied as new inverse ops)."
      }
    },
    {
      id: "st-3",
      scenario:
        "Two designs are proposed for undo storage in an editor whose documents reach 50MB of element data: (A) push a full immutable document snapshot per history entry; (B) store inverse patches — the minimal before/after data each command touched.",
      question: "Which is the right call, and what nuance makes this less obvious than it looks?",
      options: [
        "Inverse patches as the primary design — but note that snapshots with **structural sharing** (persistent data structures) are also viable since unchanged subtrees are shared by reference, and patches must be applied/reverted atomically to stay consistent",
        "Snapshots, because patches accumulate drift: repeated apply/revert cycles of floating-point positions compound rounding errors that snapshots are immune to",
        "Snapshots, because inverse patches cannot represent structural operations like reparenting or deletion of a subtree, which have no single 'before value'",
        "Inverse patches, primarily because snapshots make redo impossible without storing a second forward snapshot per entry, doubling memory"
      ],
      answer: 0,
      optionNotes: [
        "Patches scale with edit size, not document size — a one-property change stores bytes. The nuance: naive deep-copy snapshots are absurd at 50MB × N entries, but *structurally shared* snapshots (Immer/Immutable.js-style) only copy the changed path, so the real memory gap narrows a lot. Patches still win for serializability (they double as sync/collaboration ops) but demand atomic apply/revert discipline.",
        "Backwards on the facts: apply/revert of stored before/after values is exact — you restore the recorded value, you don't recompute it. There is no compounding arithmetic in patch replay.",
        "Patches represent structure fine: a subtree deletion's inverse is 'reinsert these serialized elements at this parent/index'; reparenting's inverse is the reverse move. Command systems in production editors do exactly this.",
        "False dilemma: with a history pointer into a snapshot list, redo is just moving the pointer forward — snapshots naturally give you both directions from one sequence. The real considerations are memory shape and serializability, not redo feasibility."
      ],
      deepDive: {
        headline:
          "Store history as inverse patches sized to the edit, not the document — but know that structural sharing rescues snapshots, because interviewers will test whether you understand *why* each approach costs what it costs.",
        layers: [
          {
            title: "The mechanism: what each entry actually holds",
            body:
              "**Patch model**: each history item = `{do: [...], undo: [...]}` — minimal field-level deltas per touched element (`{id, field, before, after}`), plus structural ops (insert/remove/move with enough data to reverse). Undo applies the inverse list in reverse order, atomically. **Snapshot model**: each item = a reference to the whole document value; with persistent data structures, pushing a snapshot after changing one element copies only the path from root to that element (O(depth)), sharing everything else. The 50MB scare is real only for naive `structuredClone` snapshots."
          },
          {
            title: "The deciding criteria",
            body:
              "- **Serializability**: patches are small, meaningful records — they double as the wire format for collaboration ops, autosave deltas, and an append-only revision log. Snapshots serialize as whole documents.\n- **Semantic clarity**: a patch says *what changed* (drives multiplayer, changelogs, selective undo); a snapshot diff must be recomputed to learn that.\n- **Simplicity**: snapshots are nearly impossible to get wrong; patch systems have a bug class where an imperfect inverse silently corrupts documents. Mitigation: derive inverses mechanically from the mutation (Immer emits patches + inverse patches from the same producer), never hand-write them.\n- **Memory**: patches ∝ edit size; shared snapshots ∝ changed-path size — closer than people assume."
          },
          {
            title: "How this connects outward",
            body:
              "The patch model is the local end of a spectrum that extends to the backend: an **append-only op log with periodic snapshots** is the standard persistence/versioning design (replay ops from the nearest snapshot to restore any revision). Undo/redo, autosave, offline queueing, version history, and multiplayer sync all become views over the same op stream. Saying 'my undo entries are the same ops I'd send over the wire' is the sentence that ties a whole system design answer together."
          }
        ],
        interviewAngle:
          "Follow-ups: 'How do you guarantee inverses are correct?' (generate them from the mutation, don't hand-write; property-test apply∘revert = identity), 'How big is your history cap and what happens past it?' (drop oldest; version history on the server covers the long tail), and 'What exactly does Immer give you here?' (patches + inversePatches from one producer)."
      }
    },
    {
      id: "st-4",
      scenario:
        "Your editor adds a read-only 'viewer' role. A teammate implements it by disabling the toolbar buttons, ignoring keyboard shortcuts in the shortcut handler, and short-circuiting drag handlers when `isReadonly` is true.",
      question: "What is the architectural critique of this approach?",
      options: [
        "Enforcement is scattered across every input source, so each new surface — context menus, command palette, plugins, paste handlers, collaboration echoes — is a fresh chance to leak a write; mutating actions should be rejected centrally in the dispatcher instead",
        "It creates a performance problem: dozens of `isReadonly` checks on hot input paths add measurable latency to pointer handling",
        "It is fine for the UI but incomplete: readonly must also be enforced by freezing the store objects with `Object.freeze` so accidental mutations throw in development",
        "The real flaw is visual: disabled buttons communicate readonly state, but drag handlers should instead show a toast explaining why the action was blocked"
      ],
      answer: 0,
      optionNotes: [
        "Because every mutation flows through one dispatch pipeline, the pipeline is the single choke point where policy can be enforced **once, for every source — including sources that don't exist yet**. UI affordances (disabled buttons) remain as communication, but they're presentation, not enforcement.",
        "Boolean checks are nanoseconds; input handling latency lives in layout, paint, and handler work. This critique misses the actual defect, which is correctness-by-vigilance.",
        "Freezing catches accidental direct mutation in dev, but it's a debugging aid, not an authorization design — it doesn't express 'viewers may pan and select but not edit', and throwing at mutation time deep in a handler is a crash, not a policy.",
        "UX feedback matters but is orthogonal: polished toasts on a leaky enforcement model still leak. The question is where writes are *stopped*, not how their refusal is communicated."
      ],
      deepDive: {
        headline:
          "Cross-cutting policy belongs at the narrowest waist of the architecture. In a Flux-style editor, that waist is the dispatcher — enforce readonly once there, and no input surface can leak a write.",
        layers: [
          {
            title: "The mechanism: why the dispatcher is the waist",
            body:
              "The unidirectional flow — Input → Command → Action → Dispatcher → Store → View — exists precisely so that *all* mutations converge on one pipeline. Enforcement there means classifying actions (document-mutating vs app-state like selection and viewport, which viewers should still be allowed to change) and discarding mutating ones in readonly mode. The alternative is N distributed checks whose correctness depends on every future contributor remembering the rule — a review burden that compounds forever."
          },
          {
            title: "The pattern generalizes: middleware at the choke point",
            body:
              "Readonly is one instance of a family that all want the same seat: permission checks (view/comment/edit roles), element **locking** (reject transforms targeting locked IDs), rate limiting, telemetry, validation, and the readonly-ish states during document loading or sync recovery. Redux middleware, tldraw's side-effect manager, and ProseMirror's `filterTransaction` are all this shape: intercept the transaction stream once, apply policy uniformly. Remote collaboration ops usually bypass the *local* readonly gate — they're already authorized upstream — which is exactly the kind of subtlety a single choke point makes explicit instead of accidental."
          },
          {
            title: "Defense in depth: client policy is UX, server policy is security",
            body:
              "The dispatcher gate makes the client *coherent*, not *secure* — anyone can run arbitrary code in their own browser. The server must independently reject writes from viewer-role sessions (authorization on the op-ingest endpoint). The client-side gate's job is honest UX (no half-applied edits that later bounce) and architectural hygiene. Distinguishing 'client enforcement for coherence, server enforcement for security' is a senior-level distinction interviewers explicitly listen for."
          }
        ],
        interviewAngle:
          "Follow-ups: 'Which actions should viewers still be allowed to dispatch?' (selection, viewport, comments — app state and permitted features), 'How does element locking share this mechanism?' (same gate, per-target predicate), and 'What stops a malicious viewer with DevTools?' (nothing client-side — the server op validation does)."
      }
    },
    {
      id: "st-5",
      scenario:
        "Users can trigger 'duplicate selection' from a toolbar button, Ctrl+D, a context menu, and a command palette. A junior implementation gives each surface its own handler that manipulates the store directly, and the behaviors have already drifted (the palette version doesn't offset the copy).",
      question: "What architecture prevents this class of drift?",
      options: [
        "A command system: named, self-contained command objects (with `canExecute` guards and transaction-wrapped execution) as the single implementation, with shortcuts, menus, and palette as thin adapters that only *invoke* commands",
        "A shared utility function `duplicateSelection(store)` that all four handlers import, so the logic lives in one module",
        "Event delegation: all four surfaces dispatch a DOM CustomEvent that a single root listener handles, guaranteeing one code path",
        "Consolidate the surfaces: make the palette and menu synthesize Ctrl+D key events so only the keyboard path contains real logic"
      ],
      answer: 0,
      optionNotes: [
        "Commands are the missing abstraction between raw input and store mutations: one registry entry owns the behavior, its enablement predicate (`canExecute`: is selection non-empty? is the document readonly?), its transaction/undo semantics, and its metadata (label, shortcut hint) — which the palette and menus *derive their UI from*. Input surfaces shrink to keybinding tables and lists that call `execute('duplicate-selection')`.",
        "A shared function fixes today's duplication but leaves everything else unowned: each caller still separately decides *whether* it's allowed (enablement drifts next — the button greys out, the shortcut doesn't), there's no uniform transaction wrapping, and the palette can't enumerate 'all available commands' from imports.",
        "DOM events give you a bus, not an architecture: payloads are untyped, there's no enablement model, no undo integration, and handlers are invisible to tooling. You've centralized the *transport* while leaving the semantics as scattered as before.",
        "Synthesizing keyboard events is a hack with real failure modes — focus-dependent dispatch, IME interference, untestability — and it inverts the layering: keyboard input becomes the API, when it should be the thinnest adapter of all."
      ],
      deepDive: {
        headline:
          "Introduce a command layer: user intent gets a name, one implementation, one enablement rule, and one undo boundary — and every input surface becomes a thin adapter that invokes it.",
        layers: [
          {
            title: "The mechanism: anatomy of a command",
            body:
              "A command bundles: an **id** (`duplicate-selection`), **metadata** (label, icon, default keybinding), **canExecute(state)** (non-empty selection, not readonly, not mid-interaction), and **execute(ctx)** which runs inside a transaction so it commits exactly one history entry. The flow becomes Input → Command → Action(s) → Dispatcher → Store. The palette *lists* registered commands filtered by `canExecute`; menus and toolbars bind enablement to the same predicate — the greyed-out state can no longer drift from the shortcut's behavior because they are the same object."
          },
          {
            title: "The keybinding system as data, not code",
            body:
              "With commands in place, shortcuts become a declarative table: `{'mod+d': 'duplicate-selection', 'mod+shift+k': '...'}` — resolved per platform (Cmd vs Ctrl), context-aware (text-editing mode captures keys before canvas shortcuts), and user-remappable for free. This is how VS Code works: every function is a command in a registry; keybindings, menus, palette, *and the extension API* are all adapters over it. Excalidraw and Figma follow the same shape. It's also the testing seam — you test `duplicate-selection` once, not four input paths."
          },
          {
            title: "Why this is the interview's connective tissue",
            body:
              "The command layer is where several other answers plug in: **undo/redo** records committed commands (intent-sized entries, st-2), **readonly** filters at dispatch (st-4), **collaboration** serializes committed commands' effects as ops, and **macros/scripting/plugins** compose commands. When asked 'how do keyboard shortcuts work?', the senior answer is mostly about commands, with a short footnote about `keydown`. Naming the pattern and its consumers is what separates 'I'd add a helper function' from architecture."
          }
        ],
        interviewAngle:
          "Follow-ups: 'How does the palette know what to show and what's disabled?' (registry + canExecute), 'How do you handle Cmd/Ctrl and shortcut conflicts in text-edit mode?' (contextual keybinding resolution before command dispatch), and 'Where would plugins hook in?' (they register commands — same contract as built-ins)."
      }
    }
  ]
});
