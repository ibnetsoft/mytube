---
name: vox_style_explainer
description: "📰 Vite production kit for Vox-style editorial explainer videos: HTML5/SVG/Canvas/Three.js mixed-media collage, yellow highlighter swipes, animated charts/maps, neural TTS with word-level sync, headless Chrome capture, and -14 LUFS FFmpeg MP4 muxing. Use whenever the user wants a Vox-style journalism or editorial explainer video."
---

# 📰 Vox — Editorial Mixed-Media & Data Explainer

A self-contained, end-to-end production lineup built on **Vite + HTML5 / SVG / Canvas / Three.js WebGL motion graphics**, **neural TTS** (`edge-tts` with `WordBoundary` timestamps), **headless Chrome / Playwright capture**, and **FFmpeg MP4 muxing**.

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
- https://www.youtube.com/watch?v=uK_1UiwTANw
- https://www.youtube.com/watch?v=OPInvKC5zRc
- https://www.youtube.com/watch?v=r0750q5e-Us

**🔒 Locked Style Bible Pillars** (validate and tighten against the inspected frames):

| 🏛️ Pillar | 📌 What to Lock |
| :--- | :--- |
| **1 · Journalistic Storytelling & Script Formula** | Cold-open hook structure (0–15s); thesis statement; chapter/act pacing; average shot/beat duration (4–7s); evidence-stacking cadence; narration tone (curious, authoritative, conversational); closing synthesis |
| **2 · Editorial Typography & Highlighting System** | Headline serif vs. data sans-serif vs. monospace pairings; Vox yellow highlighter swipes/underlines (`#FFF200` / `#F5D800`); animated article/study quote callout cards; lower-third source citations; keyword emphasis rules |
| **3 · Mixed-Media Collage & Visual Language** | Tactile paper/newsprint backgrounds; subtle film/halftone grain; cutout silhouettes with soft drop shadows; split-screen comparisons; archival document overlays; concrete hex palette (warm off-white/cream paper, dark-mode data slate, charcoal ink, Vox yellow accents, muted editorial reds/teals) |
| **4 · Data Viz, Maps, 3D & Motion Graphics** | Animated bar/line/timeline charts; map zoom-ins with pins & dotted route paths (2D SVG vs. Three.js 3D parallax); scale/percentage callouts; step-by-step diagram builds; snappy editorial ease-out + subtle `8–12fps` posterize-time tactile texture |
| **5 · Composition, Camera Language & Sound Design** | Grid-aligned framing (`80px` safe margins on 16:9); camera pan/zoom choreography across infinite paper canvases informed by **`cinematic-skills`**; paper-rip/slide/match-cut transitions; subtle UI/paper-rustle/highlighter SFX; `-14 LUFS` documentary audio pacing |

---

## 🚀 Step 2 — 5-Stage Video Production Pipeline

### 🟡 Stage 1 — Format, Topic Pitch & Custom Script *(wait for the user's green light)*

Hold off on creating any project files until the user confirms both points below.

1. **Aspect Ratio & Resolution**
   - Horizontal `16:9` (`1920×1080`) — **Default**, YouTube / widescreen editorial explainer
   - Alternative options: `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`)
2. **Content Source — pick a pitch or bring your own script**
   - Pitch **5 compelling 90–120s Vox-style explainer topics** (debunked everyday science, hidden economics behind consumer products, surprising urban/design history, geopolitical/policy explainers). Each idea needs: **Title**, **1-line Cold-Open Hook**, **Core Data/Visual Proof** (chart, map, 3D spatial diagram, timeline, or headline breakdown), **Closing Insight**.
   - Make it clear the user can either choose one of the five pitches **or** paste their own script / concept (verbatim or rough draft).

> 🛑 **STOP here and wait for the user's selections before entering Stage 2.**

### 🟢 Stage 2 — Beat Sheet, Voiceover / Audio & Word-Level Timing

Once the user gives the go-ahead:

1. **Script & Beat Map** — write a tight, journalistic 90–120s script structured into **3–4 mini-chapters** and **4–7s visual beats** (or split the user's custom script verbatim), carrying explicit visual & camera cues (headline highlight, chart build, map pan/flyover, cutout collage, quote card).
2. **Voiceover & Word-Level Timing** — synthesize documentary narration with **`edge-tts`** and pull word-level `WordBoundary` timestamps (`timings.json`) to drive beat cuts, yellow highlighter swipes, chart reveals, and synced editorial captions.
3. **Editorial Underscore & Micro-SFX** — build and mix a subtle documentary underscore (soft rhythmic marimba/pizzicato + low pad) and tactile micro-SFX (paper slides, ticks, pin pops) cleanly beneath the voiceover, mastered to **`-14 LUFS`**.

### 🔵 Stage 3 — Modular Visual Engine Build (matched to the chosen aspect ratio)

Assemble a complete, self-contained Vite project framed for the selected canvas (`1080×1920`, `1920×1080`, or `1080×1080`):
- **Aspect-Aware Layout & Safe Zones:** adapt the editorial grid, card stacking (side-by-side for `16:9`, vertical stacked cards & larger bold typography for `9:16`, centered grid for `1:1`), and safe margins.
- **Editorial Design System:** tactile paper/film grain canvas, Vox yellow highlighter wipe animations synced to exact spoken words, serif/sans/mono typography hierarchy, source-citation lower-thirds, archival study/article callout cards.
- **Data Viz, Maps & 3D Components:** animated charts/timelines, map/diagram builds, layered cutout cards with drop shadows; apply **`threejs-skills`** for 3D maps/globes/parallax and **`cinematic-skills`** for intentional camera pans, push-ins, and transitions.
- **Deterministic `DirectorTimeline`:** synced directly to `timings.json` with `setTime(t)` verified for forward and reverse seeking.

### 🟣 Stage 4 — Visual, Technical & Sync QA *(self-check and fix)*

- Using **`webapp-testing`** (or a dedicated headless Chrome / Puppeteer QA harness): run `vite build`, serve `dist/`, and capture exact target-resolution PNG screenshots of **every beat / shot** (plus a contact sheet), while checking **forward and reverse seeking** on `window.DirectorTimeline.setTime(t)`.
- Make sure you see **0 console / runtime errors**, zero typography overflow or clipping, crisp chart/badge legibility, fine grain quality (no blocky artifacts on dark frames), highlighter-to-word timing sync, caption safe-zone clearance, and clean state resets.
- Inspect the captured frames with your image-reading tool. Fix any visual, layout, contrast, or console issue you find; rebuild and re-verify before the final render.

### 🔴 Stage 5 — Final Render, Verification & Handoff

- Capture all frames at **30fps** (or **60fps** if requested) and pipe them into FFmpeg to mux the final **MP4** (`libx264`, `-crf 18`, `-pix_fmt yuv420p`, `aac 192k`, `-movflags +faststart`) with the mastered **`-14 LUFS`** audio mix.
- Run final verification: FFmpeg stream / codec / resolution / loudness check plus an encoded-MP4 spot-check frame strip.
- **Deliver the result:** auto-open / reveal the rendered MP4 on the user's machine (`open` on macOS, `start` on Windows, `xdg-open` on Linux), then hand over the clickable file path plus a short summary of what was rendered.
