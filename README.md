<div align="center">

# Stardust Software Factory ✨

**Build solo. Ship like a team.**

Turn your AI subscriptions into a coordinated engineering team.

Delegate features, maximize your tokens, and ship with proof that things actually work.

[![MIT License](https://img.shields.io/badge/license-MIT-8b7cf6?style=flat-square)](LICENSE)
[![macOS](https://img.shields.io/badge/runs_on-macOS-1f1d2e?style=flat-square&logo=apple&logoColor=white)](#-get-started)
[![Codex](https://img.shields.io/badge/Codex-1f1d2e?style=flat-square&logo=openai&logoColor=white)](#-get-started)
[![Claude Code](https://img.shields.io/badge/Claude_Code-1f1d2e?style=flat-square&logo=anthropic&logoColor=white)](#-get-started)
[![GLM](https://img.shields.io/badge/GLM-open_weights-1f1d2e?style=flat-square)](#-get-started)

<a href="docs/assets/demo.mp4"><img src="docs/assets/demo.gif" width="100%" alt="Demo with step captions: a task is typed into the control room, built by Claude Sonnet, reviewed by Codex, lands in Needs you with before and after proof, and is approved, merged after CI and shipped, followed by the usage and velocity charts"></a>

<sub>The real control room, recorded with sample tasks · <a href="docs/assets/demo.mp4">Watch in full quality</a></sub>

</div>

<br>

## 🌀 Solo building with AI is messy

- 🔀 **Agent juggling.** Three subscriptions, twelve sessions, lost context.
- 🔋 **Token anxiety.** Hit your 5-hour limit. Switch agents. Repeat.
- 🤷 **Model confusion.** Sol, Terra, Astra. Which one for a bug fix?
- 🗂️ **No big picture.** Six sessions open. What's building? What's shipped?
- 📜 **Review fatigue.** 300 lines of diff. Does the button work?
- 🩶 **Too little fun.** Everything feels so gray.

## ✨ It doesn't have to be

- 🎬 **Proof, not promises.** See it work before you ship it.
- 🔋 **Every token counts.** Queue at night, wake up to results.
- 🧠 **Smart model routing.** Cheap for the simple. Powerful for the complex.
- 🧑‍✈️ **One control room.** Every project, task and agent. On your phone too, with [hosted mode](#-get-started).
- 🛟 **Keep things moving.** Automatic retries, reviews and resumes.
- 🎮 **Actually fun.** Watch your little engineering team come to life.

## 🧪 Proof-oriented development

**"Done" isn't proof.**

> 📝 You brief → 🔨 Agent builds → 🔍 Another agent reviews → 🎬 You get proof → ✅ You approve → 🚀 It ships

Smaller contexts. Fewer wasted tokens. Independent reviews. Real evidence.

**You focus on what to build, not how it's built.**

## 📸 Inside the control room

<table>
<tr>
<td width="32%" valign="top"><a href="docs/assets/demo-mobile.mp4"><img src="docs/assets/demo-mobile.gif" width="100%" alt="The control room on a phone: queue a task, review before and after proof, approve and merge"></a><br><sub>📱 <b>Ship from your pocket.</b> Queue, review, approve. Needs <a href="docs/hosting.md">hosted mode</a>.</sub></td>
<td valign="top"><img src="docs/assets/usage.png" width="100%" alt="Token insights: usage by provider and model, with live quota for Codex and Claude Code"><br><sub>📊 <b>Know your tokens.</b> Live quota across subscriptions.</sub><br><br><img src="docs/assets/velocity.png" width="100%" alt="Velocity: tasks shipped per day across projects"><br><sub>📈 <b>See your progress.</b> Every feature shipped, every project.</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/assets/routing.png" width="100%" alt="Model routing: routine builds on standard models, risky changes escalated to a stronger model after review"><br><sub>🧭 <b>See your models at work.</b> The right model for each task.</sub></td>
</tr>
</table>

## 🚀 Get started

**All you need:**
- 🍎 A Mac (kept on while the factory works)
- 🐙 A GitHub repo with CI
- 🤖 Codex or Claude Code subscription (both is better)

**Optional:** GLM (z.ai), pay per use.

**Pick a mode.** You can start local and move to hosted later.

| | 💻 Local | ☁️ Hosted |
| :-- | :-- | :-- |
| **Best for** | Trying it out, working at your Mac | Using it from your phone, anywhere |
| **Control Room** | Opens on your Mac only | Your own web address, with Google sign-in |
| **Tasks and proof** | Stored on your Mac | Stored in your own PostgreSQL database |
| **Extra accounts** | None | Vercel, PostgreSQL (such as Neon), Google Cloud |
| **Cost** | Free | Can be free for personal use, within free-tier limits |
| **Setup** | One command | [Hosted setup guide](docs/hosting.md) |

Either way, the agents work on your Mac, so keep it on and online.

### 👋 Human?

Give your agent this repo.

### 🤖 Agent?

Follow [SETUP.md](SETUP.md).

<details>
<summary>🛠️ Prefer to do it yourself?</summary>
<br>

```sh
git clone https://github.com/stardust-builders/stardust-factory.git
cd stardust-factory
python3 runner/install.py --repo OWNER/REPO
```

The installer checks for what it needs (Node.js, the GitHub CLI and [T3 Code](https://github.com/pingdotgg/t3code)) and tells you what's missing. Everything else is in [SETUP.md](SETUP.md).

</details>

## 🧾 Good to know

- 💸 **Free & open source.** MIT licensed. Bring your own subscriptions.
- 🛡️ **Safe by design.** Proof, approval and passing CI before merge.
- 🔒 **Your data is yours.** Agents run on your Mac. Code goes only to the models you choose and to GitHub. Hosted mode keeps tasks and proof in your own database.
- 🧍 **Made for solo builders.** One person per install.

<br>

<div align="center">

[How it works](docs/architecture.md) · [Setup guide](SETUP.md) · [Hosted setup](docs/hosting.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT License](LICENSE)

<sub>Made with ✨ by Stardust Builders</sub>

</div>
