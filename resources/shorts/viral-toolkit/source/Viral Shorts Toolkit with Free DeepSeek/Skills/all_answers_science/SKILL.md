---
name: all_answers_science
description: "🧩 Vite production kit for All Answers-style visual science, paradox & logic puzzle explainers: crisp blueprint SVG/Canvas/optional Three.js diagrams, live tabular-nums counters, naive-trap vs. winning-proof comparisons, neural TTS with word-level sync, headless Chrome capture, and -14 LUFS FFmpeg MP4 muxing. Use whenever the user wants an All Answers-style paradox, math, or logic riddle video."
---

# 🧠 All Answers — Visual Science, Paradox & Logic Puzzle Explainer

A self-contained, end-to-end production lineup built on **Vite + crisp blueprint SVG / HTML5 Canvas / optional Three.js physics & logic diagrams**, **neural TTS** (`edge-tts` with `WordBoundary` timestamps), **headless Chrome / Playwright capture**, and **FFmpeg MP4 muxing**.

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
- https://www.youtube.com/watch?v=iuJF3pib56U
- https://www.youtube.com/shorts/xAFDEoCjark
- https://www.youtube.com/shorts/SNTF4ooQAn4
- https://www.youtube.com/shorts/jBK_XXa9Rqg
- https://www.youtube.com/shorts/eH5pvtImnUI

**🔒 Locked Style Bible Pillars** (validate and tighten against the inspected frames):

| 🏛️ Pillar | 📌 What to Lock |
| :--- | :--- |
| **1 · Paradox & Riddle Storytelling Formula** | Impossible-sounding question hook on Frame 0 (0–4s); visual setup of constraints; the *"intuitive trap"* (playing out why the obvious guess fails live); step-by-step visual proof (2–5s beats); crisp *"aha!"* resolution |
| **2 · Minimalist Blueprint Vector Visual Language** | Deep blueprint navy radial canvas (`#080B1E` corners → `#17244B` center) with faint square drafting grid & 45° diagonal blueprint hatching for solid masses; crisp white monoline geometric silhouettes & wireframe globes; strict semantic color coding — Warm Amber (`#EDA355`) for active insight/numbers/light, Coral Red (`#E5555B`) for failed attempts/limits exceeded, Mint/Teal (`#5EEAD4`) for verified truths & winning solutions |
| **3 · Live Visual Proof Mechanics** | Animated `tabular-nums` step counters & running clocks/timers (`19 / 17` vs `17 / 17`); dotted orbital/crossing/photon trails; split-screen *"Attempt 1 vs. Solution"* comparisons; rounded pill callout badges (`10 MIN, NOT 15`, `SAME SPEED, LONGER PATH`) |
| **4 · Typography, Motion & Easing** | Technical monospace with slashed/dotted zeros and mandatory `font-variant-numeric: tabular-nums` so counters never jitter; snappy ease-out / spring-pop motion; zero paragraph clutter; 2–4 word center-bottom karaoke captions with active amber word in safe zones |
| **5 · Framing & Sound Design** | Smooth 2D/2.5D zoom-ins onto active variables informed by **`cinematic-skills`**; crisp UI/clock-tick/fail-thud/aha-chime micro-SFX; light curious rhythmic underscore with a pre-reveal drop mixed under **`-14 LUFS`** narration |

---

## 🚀 Step 2 — 5-Stage Video Production Pipeline

### 🟡 Stage 1 — Format, Topic Pitch & Custom Script *(wait for the user's green light)*

Hold off on creating any project files until the user confirms both points below.

1. **Aspect Ratio & Resolution**
   - Vertical `9:16` (`1080×1920`) — **Default**, for YouTube Shorts / Reels / TikTok
   - Alternative options: `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`)
2. **Content Source — pick a pitch or bring your own script**
   - Pitch **5 viral 45–65s science paradox, counterintuitive math, or classic logic puzzle topics** (e.g., Rope Around the Earth, Two-Fuse 45-Minute Timer, Monty Hall 100-Door Proof, Birthday Paradox 253 Pairs, 100 Prisoners Loop Strategy). Each idea needs: **Title**, **Impossible-Sounding Hook**, **Visual Proof / Interactive Diagram Shown**, **Mind-Blowing 'Aha!' Payoff**.
   - Make it clear the user can either choose one of the five pitches **or** paste their own script / concept (verbatim or rough draft).

> 🛑 **STOP here and wait for the user's selections before entering Stage 2.**

### 🟢 Stage 2 — Beat Sheet, Voiceover / Audio & Word-Level Timing

Once the user gives the go-ahead:

1. **Step-by-Step Visual Proof Beat Sheet** — write a crystal-clear, curiosity-driven 45–65s script (or split the user's custom script) into **3–5s logical beats** (Hook → Rules → Naive Trap → Winning Insight → Verified Proof), carrying explicit counter, animation, and visual-state cues.
2. **Voiceover & Word-Level Timing** — synthesize crisp explainer narration with **`edge-tts`** and pull word-level `WordBoundary` timestamps (`timings.json`) to drive diagram transitions, live counters, timer ticks, and burned-in captions.
3. **Curious Sound Design** — build and mix crisp micro-SFX (clock ticks, step pops, gentle fail-thud vs. aha-chime, slide whooshes) plus a subtle minimalist curious underscore beneath the voiceover, mastered to **`-14 LUFS`**.

### 🔵 Stage 3 — Modular Visual Engine Build (matched to the chosen aspect ratio)

Assemble a complete, self-contained Vite project framed for the selected canvas (`1080×1920`, `1920×1080`, or `1080×1080`):
- Build genuinely animated, mathematically accurate visual proofs (moving travelers/planets/light pulses, live `tabular-nums` clocks & counters, *"Wrong Guess"* vs. *"Winning Trick"* comparisons, animated rule badges, clean vector arrows/paths).
- Apply **`cinematic-skills`** for purposeful zoom-ins, reframing pans, Frame 0 poster composition, and aspect-aware safe zones (Shorts/Reels UI margins on `9:16`).
- Build a deterministic, beat-driven **`DirectorTimeline`** (`setTime(t)`) synced to `timings.json` with high-contrast pop-in captions and verified forward/reverse seeking.

### 🟣 Stage 4 — Visual, Technical & Sync QA *(self-check and fix)*

- Using **`webapp-testing`** (or a dedicated headless Chrome / Puppeteer QA harness): run `vite build`, serve `dist/`, and capture exact target-resolution PNG screenshots of **every beat / shot** (plus a contact sheet), while checking **forward and reverse seeking** on `window.DirectorTimeline.setTime(t)`.
- Make sure you see **0 console / runtime errors**, mathematically accurate counters/timers/labels on every step, zero typography overlap or clipping, crisp blueprint contrast, safe-zone caption clearance, and tight word-to-diagram sync.
- Inspect the captured frames with your image-reading tool. Fix any visual, layout, contrast, or console issue you find; rebuild and re-verify before the final render.

### 🔴 Stage 5 — Final Render, Verification & Handoff

- Capture all frames at **30fps** (or **60fps** if requested) and pipe them into FFmpeg to mux the final **MP4** (`libx264`, `-crf 18`, `-pix_fmt yuv420p`, `aac 192k`, `-movflags +faststart`) with the mastered **`-14 LUFS`** audio mix.
- Run final verification: FFmpeg stream / codec / resolution / loudness check plus an encoded-MP4 spot-check frame strip.
- **Deliver the result:** auto-open / reveal the rendered MP4 on the user's machine (`open` on macOS, `start` on Windows, `xdg-open` on Linux), then hand over the clickable file path plus a short summary of what was rendered.
