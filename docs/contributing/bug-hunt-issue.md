# The "Find 10 bugs" issue for something new

Every new language, framework, tool or resource type gets one open "Find 10 bugs" issue. Our own tests check what we thought of; this issue
asks other people to use the addition for real. The addition is not finished until the issue is open.

1. Open it as soon as the pull request is merged, one issue per addition: Quarkus and Spring Boot are two issues, not one.
2. Search first, so there is no second one: [open bug hunts](https://github.com/flisk-sh/flisk-cli/issues?q=is%3Aissue+is%3Aopen+label%3Adogfood+%22Find+10+bugs%22).
3. Title: `Find 10 bugs: <addition>`, for example `Find 10 bugs: Java with Quarkus`.
4. Labels: `dogfood`, `good first issue`, `help wanted`, `difficulty: easy`. Cannot add labels? Write them as the first line.
5. Text: copy the block below and replace every word in capitals (`AREA`, `COMMAND` and the two sentences).
6. Link the issue in a comment on the merged pull request.

`````markdown
**This task: find 10 bugs in flisk-cli and open one issue for each.** You do not need to fix them.

**Your area: AREA.** ONE SENTENCE ON WHAT IT IS AND THE COMMAND THAT ADDS IT.

Comment `I'll take this` before you start, so two people do not hunt the same thing.

## Things to try

Start with these, then go your own way. Ticking them is not required.

- [ ] Follow its guide word for word on an empty folder
- [ ] Add it with `flisk resource`, `flisk create` and `flisk tool add`, and compare what each writes
- [ ] Start it with `flisk up`, edit a file, and check that the change arrives
- [ ] Break the code on purpose and check that the error says what to do
- [ ] Add two of them, and one next to a website that calls it
- [ ] Run it with `--local`, without Docker
- [ ] Restart, stop and remove it, and check that nothing stays behind
- [ ] ONE OR TWO THINGS THAT ONLY THIS ADDITION HAS
- [ ] Read the browser console and the terminal for errors after each step

## What counts as a bug

| Counts | Does not count |
| --- | --- |
| It crashes, hangs or loses work | An idea for a new feature |
| It says one thing and does another | A style you would have chosen differently |
| An error that does not say what to do | The same cause reported twice |
| Docs or buttons that do not work as written | Something you saw once and could not repeat |

## Example of a good report

> **Title:** Deleting the open task leaves its text on screen
> **Steps:** 1. Create a task. 2. Keep it open. 3. Delete it from the sidebar.
> **Expected:** the screen shows another task or an empty state. **Actual:** the deleted text stays and sending fails.
> **Evidence:** screenshot, commit `abc1234`, macOS 15, Chrome.
> **Acceptance criteria:** after a delete, no text of that task is shown.

The example is made up; do not file it.

## Stuck?

Ask in a comment here or on [Discord](https://discord.gg/qMu5Xn8Kaq). You may hand in your 10 bugs one at a time. If someone claimed this more than 21 days ago and filed nothing, you may take it.

## Step 1: install the dogfood skill

The skill tells your AI coding agent (for example Claude Code) to use the product like a real user and write down what breaks. You need Node.js and an agent that supports skills.

```sh
npm install -g agent-browser
agent-browser install
npx skills add vercel-labs/agent-browser --skill dogfood -g
```

## Step 2: start it

You need Node.js 22.12+, Docker, [Tilt](https://docs.tilt.dev/install.html) 0.25+ and [Bun](https://bun.sh) 1.2+ (`flisk doctor` says what is missing). Install with `npm install -g @flisk-sh/flisk` and work in an empty test folder. If `COMMAND` is refused as unknown, your version is older than this addition: [build the CLI from `main`](https://github.com/flisk-sh/flisk-cli/blob/main/docs/contributing/quick-start.md).

## Step 3: run the skill

The skill is written for web pages. This is not only a web page, so send your agent this:

```
/dogfood Use flisk-cli as a real user would, in the terminal or the app. Focus on AREA. Find 10 bugs.
```

The report lands in `./dogfood-output/`. Repeat each bug yourself before you file it. No agent? Hunt by hand; the rules are the same.

Go at a human pace against live sites: no load tests, no scripted loops (they run on free plans with daily limits), and no fake content that other people can see.

## Step 4: open 10 issues

[Search open and closed issues](https://github.com/flisk-sh/flisk-cli/issues?q=is%3Aissue) first. Then open [one new issue](https://github.com/flisk-sh/flisk-cli/issues/new) per bug, with this text:

```
Found in bug hunt #<number of this issue>

## Problem
What goes wrong, and why a user cares.

## Steps to reproduce
1. ...

## Expected
## Actual

## Evidence
Screenshot, video or pasted output. Flisk version (npx @flisk-sh/flisk --version), output of flisk doctor, OS.

## Root cause
File and line, if you found it. Write "not checked" if not.

## Acceptance criteria
- [ ] What must be true for this bug to count as fixed.
```

**Security problems:** do not open a public issue. Report it privately through a [GitHub security advisory](https://github.com/flisk-sh/flisk-cli/security/advisories/new), as [SECURITY.md](https://github.com/flisk-sh/flisk-cli/blob/main/.github/SECURITY.md) says.

## Labels

Add labels to every bug you open. If GitHub does not let you (only maintainers and triagers can), write them as the first line of the issue, for example `Labels: bug, dogfood, good first issue`, and a maintainer adds them.

| Label | When |
| --- | --- |
| `bug`, `dogfood` | every issue |
| `has-repro` | the steps reproduce it every time |
| `good first issue`, `difficulty: easy` | a small fix in one place that a newcomer can take |
| `difficulty: medium` | the fix needs several modules |
| `priority: P2` | blocks or misleads a user |
| `priority: P3` | cosmetic, no user is blocked |

## Acceptance criteria

- [ ] 10 new issues, one bug each, all in this area or found while testing it
- [ ] None of them repeats an existing issue
- [ ] Each was reproduced twice, by you
- [ ] Each has steps, expected, actual, evidence and its own acceptance criteria
- [ ] Each has its labels, or a `Labels:` line
- [ ] No keys, tokens or private data in text or screenshots

## Definition of done

A comment here lists the 10 issue links, and a maintainer has checked them. Found fewer than 10 after a real try? List what you found and what you tested.
`````
