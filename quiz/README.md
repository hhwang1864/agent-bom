# Senior Front End System Design Quiz

An interactive quiz for drilling **senior-level front end system design** — the kind of hard, scenario-based questions asked in hellointerview / GreatFrontEnd-style interviews ("Design Figma", "Design a news feed", "Design Google Docs").

The core idea: **getting a question wrong is the product.** Every miss unlocks a layered deep dive —

1. **Why your pick fails** — a specific critique of the chosen option (every distractor is a real mistake engineers make, not filler).
2. **Layer 1 — the mechanism** — how the thing actually works under the hood.
3. **Layer 2 — the tradeoffs** — the decision framework and where each alternative *would* be right.
4. **Layer 3 — real-world grounding** — how Figma / Excalidraw / Google Docs / Slack actually built it, and how the concepts connect across questions.
5. **How an interviewer pushes on this** — the follow-up probes you'd get in a real loop.

## Usage

No build step, no dependencies. Open it directly:

```bash
open quiz/index.html        # macOS
xdg-open quiz/index.html    # Linux
```

or serve the folder (`npx serve quiz`) if you prefer.

- Pick a topic bank, the **Full mock exam** (12 random questions across all topics), or **Review your misses**.
- Keyboard: `1`–`4` to answer, `Enter` for next, `Esc` to quit to the menu.
- Option order is shuffled per attempt.
- Misses are tracked in `localStorage`; the review deck clears a question once you answer it correctly.

## Topic banks

| Bank | Territory |
|---|---|
| Rendering & Canvas Architecture | DOM vs SVG vs Canvas vs WebGL, hybrid renderers, hit testing, zoom fidelity, canvas text editing |
| State Modeling, Commands & Undo/Redo | Normalized scene graphs, command systems, transaction coalescing, history granularity, readonly enforcement |
| Real-Time Collaboration & Sync | OT vs CRDT vs property-LWW, transports, presence, optimistic reconciliation, offline sync, multiplayer undo |
| Performance at Scale | Variable-height virtualization, INP, layout thrashing, LCP waterfalls, Web Worker partitioning |
| Data Fetching, Caching & Architecture | Typeahead races, cursor pagination, normalized caches, chat delivery guarantees, stale-while-revalidate |

## Adding questions

Each bank is a plain JS file in `banks/` that pushes onto `window.QUIZ_BANKS`. A question looks like:

```js
{
  id: "unique-id",                 // stable — miss-tracking keys on it
  scenario: "Optional context...", // rendered as a callout above the question
  question: "The question itself",
  options: ["A", "B", "C", "D"],   // shuffled at render time
  answer: 0,                       // index into options (pre-shuffle)
  optionNotes: ["why right/wrong", ...],  // one per option, same order
  deepDive: {
    headline: "One-sentence core principle",
    layers: [ { title, body }, ... ],      // body supports **bold**, `code`, "- " bullets, blank-line paragraphs
    interviewAngle: "Follow-up probes an interviewer would ask"
  }
}
```

To add a new bank, create `banks/<name>.js` with the same shape (`id`, `title`, `description`, `questions`) and add a `<script src>` tag for it in `index.html`.

## Question design bar

Questions aim for the senior discriminator, not recall:

- Every option is defensible-sounding; distractors encode *real* misconceptions (e.g. "AbortController alone fixes the typeahead race", "debounce the drag handler").
- Stems are scenarios with constraints, because system design answers are only right relative to constraints.
- Explanations say where the *wrong* options would have been right — knowing an option's valid domain is the actual senior skill.
