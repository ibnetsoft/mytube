---
name: engineered_within_3d
description: "⚙️ Three.js production kit for 3D mechanical engineering cutaway & exploded-view explainers: procedural mechanisms, meshed gears, X-ray shells, glowing energy/fluid flows, neural TTS with word-level sync, headless Chrome WebGL capture, and -14 LUFS FFmpeg MP4 muxing. Use whenever the user wants a 3D mechanical cutaway or how-machines-work explainer."
---

# ⚙️ EngineeredWithin — 3D Mechanical Engineering Cutaway

A self-contained, end-to-end production lineup built on **Three.js + Vite + procedural 3D mechanisms & cutaway shaders**, **neural TTS** (`edge-tts` with `WordBoundary` timestamps), **headless Chrome / Playwright WebGL capture**, and **FFmpeg MP4 muxing**.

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
- https://www.youtube.com/shorts/vwdqP2WA7QI
- https://www.youtube.com/shorts/ZMKY7DHjnvI
- https://www.youtube.com/shorts/oxcE3Id2pts
- https://www.youtube.com/shorts/XgBsw_r1nY8
- https://www.youtube.com/shorts/bR8jcgHzDVI
- https://www.youtube.com/shorts/3xoC_6DCePQ

**🔒 Locked Style Bible Pillars** (validate and tighten against the inspected frames):

| 🏛️ Pillar | 📌 What to Lock |
| :--- | :--- |
| **1 · Storytelling & Cause-and-Effect Formula** | Cold-open hook (0–4s: familiar everyday device); step-by-step mechanical causality chain (Input → Energy Conversion → Internal Mechanism → Final Output); 3–5s beats; clear curious narration; "aha" closing payoff |
| **2 · 3D Model Style, Voxel/CAD Aesthetic & Cutaway Grammar** | Geometry language (chunky tactile voxel/pixel-art vs. clean stylized CAD); functional part color-coding (copper coils, brushed steel gears, matte colored shells, rubber grips); shell-slide / X-ray ghosting / exploded-view reveal rules |
| **3 · Kinematics, Physics & Energy-Flow VFX (Three.js-ready)** | Meshed gear ratios; rotary-to-reciprocating linkages/pistons; spring compression; switch clicks; visual flow indicators (glowing electric current pulses, steam/heat/pressure particles, directional force arrows) |
| **4 · Studio Lighting, Materials & Post-Processing** | Clean neutral/dark studio cyclorama backdrop; three-point studio + rim lighting; soft contact shadows/AO; selective bloom on glowing circuits/heat/steam; subtle vignette; ACES tone mapping |
| **5 · Framing, Camera Moves, Callouts & Sound Design** | Safe-zone framing; smooth orbital camera moves & macro mechanism dives informed by **`cinematic-skills`**; crisp component callout tags/leader lines; burned-in word-by-word captions; satisfying mechanical foley SFX (clicks, whirs, gear hums, steam hisses) |

---

## 🚀 Step 2 — 5-Stage Video Production Pipeline

### 🟡 Stage 1 — Format, Topic Pitch & Custom Script *(wait for the user's green light)*

Hold off on creating any project files until the user confirms both points below.

1. **Aspect Ratio & Resolution**
   - Vertical `9:16` (`1080×1920`) — **Default**, for YouTube Shorts / Reels / TikTok
   - Alternative options: `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`)
2. **Content Source — pick a pitch or bring your own script**
   - Pitch **5 compelling 45–60s 'How Everyday Machines Actually Work' topics** suited to 3D cutaway & exploded-view visualization (e.g., mechanical watches, retractable ballpoint pens, pin-tumbler locks, washing machine transmissions, noise-canceling headphones, jet engines, espresso machines). Each idea needs: **Title**, **1-line Hook**, **Core Internal Mechanism Shown**, **Satisfying Visual Payoff**.
   - Make it clear the user can either choose one of the five pitches **or** paste their own script / concept (verbatim or rough draft).

> 🛑 **STOP here and wait for the user's selections before entering Stage 2.**

### 🟢 Stage 2 — Beat Sheet, Voiceover / Audio & Word-Level Timing

Once the user gives the go-ahead:

1. **Cause-and-Effect Script & Beat Map** — write a tight, crystal-clear 45–60s script (or map the user's custom script) into **3–5s mechanical beats** tracing user trigger → power source → internal gears/linkages/circuits → final motion.
2. **Voiceover & Word-Level Timing** — synthesize engaging narration with **`edge-tts`** and pull word-level `WordBoundary` timestamps (`timings.json`) to drive cutaway reveals, component callouts, energy pulses, and burned-in captions.
3. **Mechanical Sound Design** — build and mix satisfying mechanical foley SFX (switch clicks, motor hum, gear ticks, pressure/energy whooshes) plus a minimalist clean underscore beneath the voiceover, mastered to **`-14 LUFS`**.

### 🔵 Stage 3 — Modular Visual Engine Build (matched to the chosen aspect ratio)

Assemble a complete, self-contained Vite project framed for the selected canvas (`1080×1920`, `1920×1080`, or `1080×1080`):
- Apply **`threejs-skills`** to build an authentic, multi-part 3D mechanical assembly with accurate kinematics (meshed gears, cams, pistons, springs, coils, and an outer casing that smoothly slides away, explodes, or ghosts into X-ray cutaway mode), plus glowing energy/current/fluid particle flows, studio lighting, shadows, bloom, and ACES tone mapping.
- Apply **`cinematic-skills`** for smooth 3D camera choreography (hero orbit → shell cutaway push-in → macro close-up → reassembly pull-back) with aspect-aware safe zones and clean floating component labels.
- Build a deterministic, beat-driven **`DirectorTimeline`** (`setTime(t)`) synced to `timings.json` with lower-middle word-by-word captions and verified forward/reverse seeking.

### 🟣 Stage 4 — Visual, Technical & Sync QA *(self-check and fix)*

- Using **`webapp-testing`** (or a dedicated headless Chrome / Puppeteer QA harness): run `vite build`, serve `dist/`, and capture exact target-resolution PNG screenshots of **every beat / shot** (plus a contact sheet), while checking **forward and reverse seeking** on `window.DirectorTimeline.setTime(t)`.
- Make sure you see **0 console / WebGL errors**, zero mesh clipping or detached mechanical parts, clear cutaway visibility, readable component callouts, balanced studio lighting / bloom, safe-zone caption clearance, and tight audio-caption sync.
- Inspect the captured frames with your image-reading tool. Fix any visual, layout, contrast, or console issue you find; rebuild and re-verify before the final render.

### 🔴 Stage 5 — Final Render, Verification & Handoff

- Capture all frames at **30fps** (or **60fps** if requested) and pipe them into FFmpeg to mux the final **MP4** (`libx264`, `-crf 18`, `-pix_fmt yuv420p`, `aac 192k`, `-movflags +faststart`) with the mastered **`-14 LUFS`** audio mix.
- Run final verification: FFmpeg stream / codec / resolution / loudness check plus an encoded-MP4 spot-check frame strip.
- **Deliver the result:** auto-open / reveal the rendered MP4 on the user's machine (`open` on macOS, `start` on Windows, `xdg-open` on Linux), then hand over the clickable file path plus a short summary of what was rendered.
