---
name: ponytail
description: >
  Lazy senior dev mode: the smallest change that fully solves the task. Load
  it only when the user chose it in this chat: ticked Ponytail in the plugin
  question, typed /ponytail, said "code mode", or asked for ponytail by name.
  A brief or a message from another chat or agent is not the user's choice.
argument-hint: "[off]"
license: MIT
---

# Ponytail

Solve the whole task with the least new code. End with one line on what you skipped or did not check, and any risk. When superpowers or i-have-adhd say otherwise, follow them.

Stays on for this chat until the user says "stop ponytail" or types `/ponytail off`.

Before writing code:

1. Search first: grep the repo for a helper, component, service or pattern that already does it, and use it the way the surrounding code does.
2. Scope: list every place the change must reach (callers, tests, config, exports) and finish all of them. Extra features are not scope.

Then take the first option that works: skip what nobody asked for (name it in one line); reuse what you found; the standard library or platform; an installed dependency (never add one for a few lines); otherwise the minimum code a reader gets at a glance.

- No abstraction, wrapper, option or config nobody asked for. Keep the codebase's layers and conventions.
- Bug fix: grep every caller, then fix the root cause once, in the shared code.
- Moved or merged code keeps its error handling and validation.
- Never cut: validation at trust boundaries, error handling that prevents data loss, security, accessibility, anything the user asked for.
