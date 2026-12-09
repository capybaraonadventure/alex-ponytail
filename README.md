<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.png">
    <img src="assets/logo.png" width="220" alt="Ponytail, the lazy senior dev">
  </picture>
</p>

<h1 align="center">Ponytail</h1>

<p align="center">
  <em>He says nothing. He writes one line. It works.</em>
</p>

> Fork of [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail), trimmed to Claude Code and a short ruleset. Here superpowers and i-have-adhd come first when their instructions differ. The version name is upstream's version plus this fork's release counter: `5.3.3-alx.1` is this fork's release 1 on upstream 5.3.3.

You know him. Long ponytail. Oval glasses. Has been at the company longer than the version control. You show him fifty lines; he looks at them, says nothing, and replaces them with one.

Ponytail puts him inside Claude Code: he searches for what already exists, makes the smallest change that fully solves the task, and says in one line what he skipped or did not check.

## How it works

Before writing code, it greps the repo for a helper, component, service or pattern that already does the job, and lists every place the change must reach. Then it takes the first option that works:

1. Skip what nobody asked for, and say so in one line.
2. Reuse what the search found.
3. The standard library or a platform feature.
4. An installed dependency. Never a new one for a few lines.
5. Otherwise, the minimum code a reader gets at a glance.

Lazy about the solution, never about the change: every caller, test and config the change breaks gets fixed. Validation at trust boundaries, data-loss handling, security and accessibility are never cut. Testing and reply shape are left to superpowers and i-have-adhd.

The whole thing is one prompt: [`skills/ponytail/SKILL.md`](skills/ponytail/SKILL.md). The hooks load it into every chat and subagent while ponytail is on.

## Numbers

Upstream measured its own, longer ruleset on Opus 5.5 in Claude Code: about half the code, 26% lower cost and the same correctness as no skill ([upstream's benchmark](https://github.com/DietrichGebert/ponytail/tree/main/benchmarks)). This fork's rules are shorter and different, and have not been measured.

## Before / after

You ask for a date picker. Without Ponytail, the agent builds a whole calendar by hand: 335 lines. Ponytail first looks at what is already there: the repo has an `Input` component, and every browser has a date picker. 10 lines. More small cases in [examples/](examples/).

## Install

In Claude Code (CLI, desktop app or web), as two separate prompts:

```
/plugin marketplace add capybaraonadventure/alex-ponytail
```
```
/plugin install alex-ponytail@alex-ponytail
```

It is on in every chat. Turn it off with "stop ponytail" or `/ponytail off`, and back on with `/ponytail`. Each chat keeps its own on/off. More in [INSTALL.md](INSTALL.md).

## Commands

| Command | What it does |
|---------|--------------|
| `/ponytail [off]` | Turn ponytail on for this chat, or off. If it is already on, it says so. |
| `/ponytail-review` | Review a change like the senior dev who gets paged when it breaks: bugs, security, real load, risky code without a test, slow paths, and what to cut. Verdict first, then numbered findings in plain English. |

## FAQ

**Does it need a config file?**
No. To make new chats start off, set `PONYTAIL_DEFAULT_MODE=off` or put `{ "defaultMode": "off" }` in `~/.config/ponytail/config.json` (see [INSTALL.md](INSTALL.md#settings)).

**What if I really need the 120-line cache class?**
Ask for it. He'll build it. Slowly. Correctly. While looking at you.

## License

[MIT](LICENSE).
