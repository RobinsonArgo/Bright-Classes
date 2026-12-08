# Bright Classes

Your Canvas classes in one Obsidian tab: what's due, your week, grades, class messages, a study plan and a four-year plan, next to your own notes. Sign in to Canvas once and it reads your classes every 30 minutes while Obsidian is open. It only reads; it never submits or changes anything on Canvas.


**Bright Classes is an add-on to [Argo-Link](https://github.com/RobinsonArgo/Argo-Link).** It's a separate download, but it only runs in a vault Argo-Link set up: Argo-Link brings in your classes, chats and documents. Bright Classes puts its own skill (`/classes`, or `$classes` in a Codex vault) into the vault, so Claude or Codex knows how to sync Canvas for you. Install Argo-Link first. Say "set up my study hours" and the same skill sets your study hours around your class schedule and fills grade weights Canvas lacks from your syllabi; change them any time.
## Tabs

| Tab | What it shows |
| --- | --- |
| **Today** | Today's classes (the one in progress highlighted), exams in the next 3 weeks, what's due today and tomorrow, today's study blocks, and new messages that need something from you. |
| **Due** | Everything due, sorted into Past due, Today, Tomorrow, This week and Later. Tick off paper work yourself. Each item can get its own note. |
| **Schedule** | Your week as a grid: classes, study blocks and exams, for this term and the next. Read from a note you write (see below). |
| **Classes** | A card per class: meeting times, what's due next, the latest announcement, recent files, and links to its notes, syllabus and Canvas. |
| **Notes** | Every note in your vault that belongs to a class, grouped by class, newest first. |
| **Grades** | Your grade from Canvas's scores, with category weights and "drop the lowest" rules. Try pretend scores, or ask what you need on one assignment to reach a target. If Canvas has no weights, type in the syllabus's. Mastery and pass/fail classes say so instead of showing a made-up percentage. |
| **Inbox** | Announcements and Canvas messages in one list (plus school email if Claude saves it; see below). |
| **Study plan** | Fills your study hours for the next 2 weeks. Soonest deadlines first; exams get 4 review blocks on different days, quizzes 2, labs, essays and projects 3; nothing in the 2 hours before a deadline. Add blocks to Google Calendar one at a time, or save them all as an .ics file. |
| **4-year plan** | Your plan term by term, grouped by school year, with a requirements checklist. Read from a note you write. |
| **Claude tools** | Buttons that open [Claude Code](https://claude.com/claude-code) in your vault with the request ready: start an assignment, a lesson, a step-by-step walkthrough, a practice quiz, or feedback on your work. Claude checks each class's AI rules first and never submits anything. `/teach` and `/guide` come with [Argo-Link](https://github.com/RobinsonArgo/Argo-Link). |

## Your schedule and plan are notes

Bright Classes reads two Markdown notes, so you can edit them like any note (or ask Claude to fill them in). The Schedule and 4-year plan tabs have a button that makes each one for you.

**Class schedule** (default `wiki/Planning/Class Schedule.md`): a table per term, and an Exams table.

```markdown
## Fall 2026
| Class | Days | Time | Where | Instructor |
| --- | --- | --- | --- | --- |
| BIO 101 | MWF | 9:00–9:50 | Science 120 | Lee |
| ENGL 110 | Tue/Thu | 2:00–3:15 | Library 4 | |

## Exams (Fall 2026)
| Date | Time | Class | Where |
| --- | --- | --- | --- |
| Mon Dec 14 | 7:30–10:00am | BIO 101 Final | |
```

Days are letters (M T W R F, with R or Th for Thursday) or names (Mon/Thu). Times without am/pm from 1 to 7 count as afternoon.

**Four-year plan** (default `wiki/Planning/Four-Year Plan.md`): a table per term (Course, Name, Units, Status, Counts for) and a `## Requirements` checklist (`- [x] done`, `- [ ] not yet`). Status is done, now, enrolled or planned.

## Install

Install [Argo-Link](https://github.com/RobinsonArgo/Argo-Link) first. Then quit Obsidian; the installer finds your vaults and asks which one.

**Mac, one line in Terminal:**
```
curl -fsSL https://raw.githubusercontent.com/RobinsonArgo/Bright-Classes/main/install.sh | zsh
```

**Windows, one line in PowerShell** (Start menu → type PowerShell → Enter):
```
irm https://raw.githubusercontent.com/RobinsonArgo/Bright-Classes/main/install.ps1 | iex
```

**Or double-click:** download this repo (**Code → Download ZIP**), unzip it, and double-click **Install Bright Classes.command** (Mac) or **Install Bright Classes.cmd** (Windows). If macOS says it can't verify the file: System Settings → Privacy & Security → **Open Anyway**. If Windows says it protected your PC: **More info → Run anyway**.

With [BRAT](https://github.com/TfTHacker/obsidian42-brat): **BRAT: Add a beta plugin**, paste `RobinsonArgo/Bright-Classes`, and turn it on. It updates itself from there.

By hand: put `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/RobinsonArgo/Bright-Classes/releases/latest) in `<your vault>/<config folder>/plugins/bright-classes/`, then turn it on.

## First steps

1. Open it from the graduation cap in the ribbon. In **Settings → Bright Classes**, enter your school's Canvas address (like `https://canvas.yourschool.edu`).
2. Click **Sign in to Canvas** and sign in the way you normally do. It syncs right away, then every 30 minutes while Obsidian is open (you can change that).
3. Under **Your classes**, give each class the name you use and its main note, so notes and schedules match up: `BIO 101 | Bio | Biology 101 | Notes/Biology`. Hide a course with `CHPL 100 | hide`.

## Privacy

- Canvas is read with your own sign-in, inside Obsidian, through Canvas's API: your classes, assignments and scores, assignment categories, announcements, your Canvas inbox, recent course files and calendar events. Nothing is changed on Canvas.
- What it reads is saved in your vault (`raw/Canvas/canvas.json` by default), and your settings, ticks and study plan in this plugin's `data.json`. Neither is encrypted, and neither is sent anywhere else.
- The sign-in is kept in Obsidian's own browser storage for this plugin, separate from your web browser.
- School email: Obsidian can't read Gmail, so the Inbox shows email only if a Claude Code skill saves it to `raw/Canvas/email.json` (`{"emails": [{"from", "subject", "date", "snippet", "course", "action", "url"}]}`).
- The Claude tools open Claude Code on your computer and copy the request to your clipboard. Claude Code's own terms apply to what you send it.

Desktop sync and the Claude tools need the desktop app; on a phone it shows what was last synced.

## License

MIT
