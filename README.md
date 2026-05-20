# agent-bom

A bill of materials for the agents I run — skills, prompts, and workflows for Claude Code and Codex CLI.

## Layout

```
agent-bom/
├── claude/
│   └── skills/        # Claude Code skills (drop-in for ~/.claude/skills/)
└── codex/
    └── skills/        # Codex CLI skills (coming soon)
```

## Claude skills

Eleven skills, mostly built around a TDD-first spec-driven workflow.

| Skill | Purpose |
|---|---|
| `spec` | Dispatcher — routes to plan / implement / verify phases for features and bugfixes |
| `spec-plan` | Explore the codebase, design a plan, get approval |
| `spec-implement` | TDD loop for each task in the plan |
| `spec-verify` | Tests, execution, rules audit, code review |
| `spec-bugfix-plan` | Investigate root cause, design fix, get approval |
| `spec-bugfix-verify` | Bugfix verification — tests, quality checks, fix confirmation |
| `fix` | Quick-lane bugfix workflow — investigate, RED test, fix, verify |
| `prd` | Generate Product Requirements Documents with optional research |
| `create-skill` | Build a new skill interactively |
| `setup-rules` | Generate modular project rules and document MCP servers |
| `benchmark` | Quantitative before/after comparisons for rules / skills / workflows |

Each skill is a self-contained directory with `SKILL.md`, `orchestrator.md`, `manifest.json`, and (for the larger ones) a `steps/` folder.

### Install

Copy the skills you want into your Claude Code skills directory:

```bash
# All of them
cp -R claude/skills/* ~/.claude/skills/

# Or a specific one
cp -R claude/skills/spec ~/.claude/skills/
```

After copying, restart Claude Code so the skill registry picks them up. Invoke with `/spec`, `/fix`, `/prd`, etc.

## Codex skills

Placeholder — content to follow. See [`codex/README.md`](codex/README.md).

## License

MIT — see [`LICENSE`](LICENSE).
