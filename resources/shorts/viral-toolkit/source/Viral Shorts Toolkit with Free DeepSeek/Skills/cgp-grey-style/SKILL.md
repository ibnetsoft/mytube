---
name: cgp-grey-style
description: "🧵 Vite-based production kit for CGP Grey-style deadpan infotainment essays: flat vector cartoon-comic hosts with glasses, flag-dressed personified nations, pull-down lecture screens, vector maps/charts/clipboards, brisk voice-first neural TTS with word-level sync, headless Chrome capture, and -14 LUFS FFmpeg MP4 muxing. Use whenever the user wants a CGP Grey-style explainer essay."
---

# 🧵 CGP Grey — Deadpan Infotainment Video Essay

A self-contained, end-to-end production lineup built on **Vite + SVG / HTML5 Canvas character rigging, vector maps, charts & lecture-screen props**, optional **Three.js globe/map projections**, **fast-paced neural TTS** (`edge-tts`), **headless Chrome / Playwright capture**, and **FFmpeg MP4 muxing**.

🧭 **How to operate:** run the 3 steps below in sequence — `Step 0: Environment Check` ➜ `Step 1: Style Bible Lock` ➜ `Step 2: 5-Stage Production`. The QA gate is non-negotiable; never skip it. Before any render begins, always stop at **Stage 1** so the user can sign off on aspect ratio and topic (or hand over a custom script).

---

## 🛠️ Step 0 — Environment & Companion Skills Audit *(auto-run first)*

### 🔍 0.1 Identify the Platform
Detect whether the machine runs **macOS / Windows / Linux**, then check the toolchain and companion skills in the tables below.

### 📦 0.2 Core Runtime Tools

| 🧰 Tool | 🎯 What It's For |
| :--- | :--- |
| **Node.js (v18+) & npm** | Vite project, rendering engine, Playwright/Puppeteer capture scripts |
| **Python 3 & pip** | Voiceover generation, word-timestamp extraction, DSP SFX / audio mixing |
| **`edge-tts`** (Python package) | Verify with `python3 -c "import edge_tts"` — supplies `WordBoundary` millisecond timestamps |
| **FFmpeg** | System `ffmpeg` on PATH, or `ffmpeg-static` via npm fallback — `-14 LUFS` mastering and H.264/AAC MP4 muxing |
| **Google Chrome / Chromium** | System browser binary, or Playwright/Puppeteer Chromium — headless 1080p / vertical capture |
| **`yt-dlp`** | Pulling reference YouTube keyframes and metadata for Step 1 |

### 🧩 0.3 Companion Video Production Skills (5)

Look in the active skills directory and install anything that's missing.

| 🧩 Skill | 🔗 Source | 🎯 Role |
| :--- | :--- | :--- |
| **`rea-video`** | `https://github.com/JuneYaooo/rea-video` | Shot-by-shot reference reverse-engineering |
| **`claude-video`** (`skills/watch`) | `https://github.com/bradautomates/claude-video` | Keyframe + transcript extraction, final MP4 spot-check |
| **`threejs-skills`** | `https://github.com/CloudAI-X/threejs-skills` | Modern Three.js / WebGL shaders, lighting, post-processing |
| **`cinematic-skills`** | `https://github.com/AustinZ21/cinematic-skills` | `shot-director` & `still-to-film` camera choreography |
| **`webapp-testing`** | `https://github.com/anthropics/skills/tree/main/skills/webapp-testing` | Headless browser console-error checks, multi-beat screenshot QA |

### ✅ 0.4 Install & Readiness Report
- Quietly check what's already there; install **only what's missing**, cleanly for the detected OS (if admin rights are needed, print the single exact command instead).
- Output a short **Environment Readiness Summary** tagged `✅ Ready` / `⚠️ Fallback` / `❌ Needs Action`.
- Then roll straight into Step 1 — or jump directly to Step 2 → Stage 1 if the Style Bible below already covers things and the user wants to start producing right away.

---

## 🎨 Step 1 — Reference Inspection & Style Bible Lock

Ground every design call in real visual evidence. Use **`rea-video`** and **`claude-video` (`/watch`)** — or `yt-dlp` + `ffmpeg` keyframe contact sheets — to study actual keyframes and pacing from these reference videos:

**🎞️ Reference Videos:**
- https://www.youtube.com/watch?v=m4O0Z6B08Ow
- https://www.youtube.com/watch?v=HSRmfNDk87s
- https://www.youtube.com/watch?v=58SrtQNt4YE
- https://www.youtube.com/watch?v=n1KgxqEQn0A
- https://www.youtube.com/watch?v=xfPKwJ7Qukc

**🔒 Locked Style Bible Pillars** (validate and tighten against the inspected frames):

| 🏛️ Pillar | 📌 What to Lock |
| :--- | :--- |
| **1 · Deadpan Infotainment Storytelling Formula** | Direct curiosity-provoking premise hook (0–5s); structured logical escalation (*"Why this weird system exists → why the obvious fix breaks → Option 1 / Option 2"*); rapid-fire 1–3s visual beats; dry visual irony & running gags (tombstones, exasperated sighs, literalized metaphors); punchy verdict |
| **2 · Signature Cartoon-Comic & Neutral-Stage Visual Language** | Clean flat mid-grey (`#A8A8A8`–`#B8B8B8`) or minimalist lecture-room canvas; bold black-outlined cartoon-comic host (circular head, rectangular glasses, snappy mouth/brow/arm pose swaps, desk + steaming mug + pull-down projection screen); personified nations/states in miniature flag tunics, crowns, or hats; crisp flat-shaded vector maps, coins, flags, clipboards, chalkboards |
| **3 · Visual Proof, Charts & Comedic Prop Mechanics** | Instant-read bar charts & red/green trend arrows (crimson = loss/broken, emerald = profit/fix); full-width crimson editorial chapter bars (`OPTION 1 \| KILL THE QUARTER`); handwritten-style clipboard checklists; pull-down screen slide swaps; literal visual props landing on exact spoken words |
| **4 · Typography, Snappy Cuts & Minimalist Motion** | Editorial small-caps serif (`Georgia` / `EB Garamond`) for chapter headers, paired with bold sans / handwritten marker for clipboards and chart labels; crisp snap-cuts, pop-in transforms, snappy ease-out slides |
| **5 · Framing & Voice-First Sound Design** | Clean static lecture framing punctuated by motivated punch-in zooms, map pans, hard comedic cuts informed by **`cinematic-skills`**; ultra-clean voice-first mix (`-14 LUFS`, ~175–195 WPM articulate deadpan pacing) with little to no constant music, accented only by sparse razor-sharp micro-SFX (projector click, coin clink, chalk scratch, stamp thud, crisp whoosh) |

---

## 🚀 Step 2 — 5-Stage Video Production Pipeline

### 🟡 Stage 1 — Format, Topic Pitch & Custom Script *(wait for the user's green light)*

Hold off on creating any project files until the user confirms both points below.

1. **Aspect Ratio & Resolution**
   - Horizontal `16:9` (`1920×1080`) — **Default**, classic YouTube infotainment essay
   - Alternative options: `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`)
2. **Content Source — pick a pitch or bring your own script**
   - Pitch **5 viral 60–120s CGP Grey-style explainer topics** (weird geography borders, broken everyday systems, hidden aviation/infrastructure rules, absurd laws, voting/economics paradoxes — e.g., *Why Airport Codes Make No Sense*, *Why Daylight Saving Time Won't Die*, *Why Paper Sizes (A4) Beat US Letter*). Each idea needs: **Title**, **Deadpan 0–5s Hook**, **Signature Comic Gags & Vector Diagrams**, **Punchy Closing Payoff**.
   - Make it clear the user can either choose one of the five pitches **or** paste their own script / concept (verbatim or rough draft).

> 🛑 **STOP here and wait for the user's selections before entering Stage 2.**

### 🟢 Stage 2 — Beat Sheet, Voiceover / Audio & Word-Level Timing

Once the user gives the go-ahead:

1. **Rapid-Fire Gag & Diagram Beat Sheet** — write a tight, zero-fluff, dryly witty 60–120s script (or map the user's custom script) into **2–4s visual beats** (Hook → Why It Exists → The Absurd Complication → Option 1 / Option 2 → Punchy Verdict), carrying explicit comic-host expressions, lecture-screen swaps, chart cues, and visual gags.
2. **Voiceover & Word-Level Timing** — synthesize articulate, brisk (~180 WPM) narration with **`edge-tts`** and pull word-level `WordBoundary` timestamps (`timings.json`) so every prop pop, pose swap, and punchline lands on the exact millisecond.
3. **Voice-First Sound Design** — build and mix sparse tactile micro-SFX (projector click, coin clink, stamp thud, chalk/pen scratch, comic ding, subtle whoosh) with dry voice dominance (minimal or zero music bed), mastered to **`-14 LUFS`**.

### 🔵 Stage 3 — Modular Visual Engine Build (matched to the chosen aspect ratio)

Assemble a complete, self-contained Vite project framed for the selected canvas (`1080×1920`, `1920×1080`, or `1080×1080`):
- Build a reusable **Comic Character System** (glasses-wearing host with swappable eyes/brows/mouths/arm gestures + personified characters wearing miniature flags, hats, or badges).
- Build crisp **Lecture-Stage & Explainer Modules**: desk + steaming mug + pull-down projection screen, crimson editorial chapter banners (`OPTION 1 | ...`), animated red/green bar & trend charts, vector maps, handwritten-style clipboard lists.
- Apply **`cinematic-skills`** for motivated punch-in cuts, map pans, Frame 0 clean thumbnail composition, and aspect-aware safe zones.
- Build a deterministic, beat-driven **`DirectorTimeline`** (`setTime(t)`) synced to `timings.json` and verified for forward/reverse seeking.

### 🟣 Stage 4 — Visual, Technical & Sync QA *(self-check and fix)*

- Using **`webapp-testing`** (or a dedicated headless Chrome / Puppeteer QA harness): run `vite build`, serve `dist/`, and capture exact target-resolution PNG screenshots of **every beat / shot** (plus a contact sheet), while checking **forward and reverse seeking** on `window.DirectorTimeline.setTime(t)`.
- Make sure you see **0 console / runtime errors**, clean character proportions & expression readability, zero overlapping chart labels or clipped props, high contrast against the neutral grey/white canvas, and exact word-to-gag sync.
- Inspect the captured frames with your image-reading tool. Fix any visual, layout, contrast, or console issue you find; rebuild and re-verify before the final render.

### 🔴 Stage 5 — Final Render, Verification & Handoff

- Capture all frames at **30fps** (or **60fps** if requested) and pipe them into FFmpeg to mux the final **MP4** (`libx264`, `-crf 18`, `-pix_fmt yuv420p`, `aac 192k`, `-movflags +faststart`) with the mastered **`-14 LUFS`** audio mix.
- Run final verification: FFmpeg stream / codec / resolution / loudness check plus an encoded-MP4 spot-check frame strip.
- **Deliver the result:** auto-open / reveal the rendered MP4 on the user's machine (`open` on macOS, `start` on Windows, `xdg-open` on Linux), then hand over the clickable file path plus a short summary of what was rendered.
