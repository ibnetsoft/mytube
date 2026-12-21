---
name: minutephysics_explainer
description: "✏️ Vite production kit for MinutePhysics-style 2D whiteboard & hand-drawn marker doodle explainers: SVG stroke-dashoffset live felt-tip drawing with organic ink wobble, warm physical paper texture, sparse Sharpie color-coding, enthusiastic neural TTS with word-level sync, headless Chrome capture, and -14 LUFS FFmpeg MP4 muxing. Use whenever the user wants a MinutePhysics, AsapSCIENCE, or whiteboard doodle explainer video."
---

# ✏️ MinutePhysics — 2D Whiteboard Hand-Drawn Marker Doodle

A self-contained, end-to-end production lineup built on **Vite + crisp SVG `stroke-dashoffset` live marker-drawing engine with organic ink wobble & optional animated marker nib**, **neural TTS** (`edge-tts` with `WordBoundary` timestamps), **headless Chrome / Playwright capture**, and **FFmpeg MP4 muxing**.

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
- https://www.youtube.com/watch?v=tmNXKqeUtJM
- https://www.youtube.com/watch?v=xgFKxFX3IwY
- https://www.youtube.com/watch?v=5qYRfCnIITk
- https://www.youtube.com/watch?v=8wDha-G35KA
- https://www.youtube.com/watch?v=QXXqSh5qAuA

**🔒 Locked Style Bible Pillars** (validate and tighten against the inspected frames):

| 🏛️ Pillar | 📌 What to Lock |
| :--- | :--- |
| **1 · Curiosity-First Science Storytelling Formula** | Direct intriguing question/paradox hook (0–5s); step-by-step intuitive setup (`The Setup`); competing hypotheses or decision-matrix breakdown (`Argument for A` vs. `Argument for B`); clear visual *"aha!"* proof; concise conceptual punchline |
| **2 · Physical Paper Canvas & Felt-Tip Ink Aesthetic** | Warm off-white physical paper/whiteboard surface (`#F5F4EF`–`#EFEFE9`) with subtle paper grain and soft vignette; generous **60–75% clean whitespace**; chunky charcoal-black felt-tip marker ink (`#1C1C1C`) with subtle organic hand-drawn wobble (`feTurbulence`) and rounded stroke caps |
| **3 · Sparse Sharpie Color-Coding & Mixed-Media Cutouts** | Royal Blue (`#2563EB`) vs. Tangerine Orange (`#EA580C`) for contrasting choices/forces; Emerald Green (`#16A34A`) for checkmarks/valid zones; Crimson Red (`#DC2626`) for X-marks/contradictions; Sun Yellow (`#FACC15`) for energy/stars; occasional drop-shadowed paper-cutout definition/chart strips |
| **4 · Live Stroke-Drawing Mechanics & Handwritten Typography** | Real-time progressive `stroke-dashoffset` line drawing (optionally traced by a subtle felt-tip marker tip) synced directly to spoken phrases; clean handwritten marker headers with hand-drawn underlines; minimalist doodle figures, thought bubbles, 2×2 payoff grids, orbital/force arrows |
| **5 · Infinite-Whiteboard Framing & Tactile Sound Design** | Overhead tabletop framing with smooth infinite-canvas pans to fresh paper informed by **`cinematic-skills`**; crisp marker-scratch & paper-slide micro-SFX over a light cheerful acoustic-pluck/piano underscore mixed under **`-14 LUFS`** enthusiastic science narration |

---

## 🚀 Step 2 — 5-Stage Video Production Pipeline

### 🟡 Stage 1 — Format, Topic Pitch & Custom Script *(wait for the user's green light)*

Hold off on creating any project files until the user confirms both points below.

1. **Aspect Ratio & Resolution**
   - Horizontal `16:9` (`1920×1080`) — **Default**, classic YouTube whiteboard science explainer
   - Alternative options: `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`)
2. **Content Source — pick a pitch or bring your own script**
   - Pitch **5 viral 60–95s MinutePhysics-style whiteboard explainer topics** (counterintuitive physics, decision-theory paradoxes like Newcomb's Problem, astronomy quirks, optics, everyday math puzzles). Each idea needs: **Title**, **0–5s Question Hook**, **Key Hand-Drawn Whiteboard Diagrams / Matrices**, **Crisp 'Aha!' Payoff**.
   - Make it clear the user can either choose one of the five pitches **or** paste their own script / concept (verbatim or rough draft).

> 🛑 **STOP here and wait for the user's selections before entering Stage 2.**

### 🟢 Stage 2 — Beat Sheet, Voiceover / Audio & Word-Level Timing

Once the user gives the go-ahead:

1. **Stroke-by-Stroke Whiteboard Beat Sheet** — write a clear, enthusiastic 60–95s script (or map the user's custom script) into **3–5s sketch-note beats**, pinning down each handwritten heading, live-drawn doodle figure/diagram/matrix, Sharpie color-coding, and paper-cutout callout.
2. **Voiceover & Word-Level Timing** — synthesize warm, curious science narration with **`edge-tts`** and pull word-level `WordBoundary` timestamps (`timings.json`) so every marker stroke, underline, arrow, and checkmark draws live on the exact spoken words.
3. **Tactile Whiteboard Sound Design** — build and mix subtle felt-tip marker-scratch / paper-wipe SFX and a light upbeat acoustic-pluck/piano underscore beneath the voiceover, mastered to **`-14 LUFS`**.

### 🔵 Stage 3 — Modular Visual Engine Build (matched to the chosen aspect ratio)

Assemble a complete, self-contained Vite project framed for the selected canvas (`1080×1920`, `1920×1080`, or `1080×1080`):
- Build reusable **Hand-Drawn Whiteboard Modules**: progressive `drawPath(d, progress)` strokes with optional moving marker nib, handwritten underlined headers, minimalist doodle figures, thought bubbles, 2×2 comparison matrices, force/orbit arrows, Sharpie color accents, and drop-shadowed paper-cutout strips.
- Apply **`cinematic-skills`** for smooth infinite-whiteboard pans/wipes to fresh paper, motivated zoom-ins onto key sketches, Frame 0 clean poster title, and aspect-aware safe zones.
- Build a deterministic, beat-driven **`DirectorTimeline`** (`setTime(t)`) synced to `timings.json` and verified for forward/reverse seeking.

### 🟣 Stage 4 — Visual, Technical & Sync QA *(self-check and fix)*

- Using **`webapp-testing`** (or a dedicated headless Chrome / Puppeteer QA harness): run `vite build`, serve `dist/`, and capture exact target-resolution PNG screenshots of **every beat / shot** (plus a contact sheet), while checking **forward and reverse seeking** on `window.DirectorTimeline.setTime(t)`.
- Make sure you see **0 console / runtime errors**, authentic hand-drawn ink contrast on warm paper, generous uncluttered whitespace, zero overlapping handwritten labels or clipped diagrams, and tight word-to-stroke drawing sync.
- Inspect the captured frames with your image-reading tool. Fix any visual, layout, contrast, or console issue you find; rebuild and re-verify before the final render.

### 🔴 Stage 5 — Final Render, Verification & Handoff

- Capture all frames at **30fps** (or **60fps** if requested) and pipe them into FFmpeg to mux the final **MP4** (`libx264`, `-crf 18`, `-pix_fmt yuv420p`, `aac 192k`, `-movflags +faststart`) with the mastered **`-14 LUFS`** audio mix.
- Run final verification: FFmpeg stream / codec / resolution / loudness check plus an encoded-MP4 spot-check frame strip.
- **Deliver the result:** auto-open / reveal the rendered MP4 on the user's machine (`open` on macOS, `start` on Windows, `xdg-open` on Linux), then hand over the clickable file path plus a short summary of what was rendered.
