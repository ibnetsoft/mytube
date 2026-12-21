---
name: zelva_parallax_story
description: "🎞️ Vite + Three.js production kit for Zelva-style 2.5D hand-drawn parallax storytelling: multi-plane Z-depth staging, retro ink-wash illustrated cutouts, still-to-film 3D camera moves, neural TTS with word-level sync, headless Chrome WebGL capture, and -14 LUFS FFmpeg MP4 muxing. Use whenever the user wants a Zelva-style 2.5D true-story or historical animated video."
---

# 🎞️ ZelvaStudio — 2.5D Hand-Drawn Ink-Wash Parallax Storytelling

A self-contained, end-to-end production lineup built on **Vite + Three.js / WebGL multi-plane 2.5D depth staging + illustrated cutout/ink-wash assets**, **neural TTS** (`edge-tts` with `WordBoundary` timestamps), **headless Chrome / Playwright WebGL capture**, and **FFmpeg MP4 muxing**.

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
- https://www.youtube.com/shorts/bWVInx31YCc
- https://www.youtube.com/shorts/VgjOg5IciqE
- https://www.youtube.com/shorts/u3DRph6VJGo
- https://www.youtube.com/shorts/06zjd6N_3b4
- https://www.youtube.com/shorts/nS2rfO9gUKY
- https://www.youtube.com/shorts/IigjG_pH2vM

**🔒 Locked Style Bible Pillars** (validate and tighten against the inspected frames):

| 🏛️ Pillar | 📌 What to Lock |
| :--- | :--- |
| **1 · True-Story Script & Retention Formula** | Instant high-stakes hook (0–3s); rapid-fire narrative escalation (1.5–2.5s visual cuts); character consistency across scenes; turning-point tension beat; punchy ironic/triumphant payoff |
| **2 · Retro Hand-Drawn / Ink-Wash Art Direction** | Bold ink-outline caricature proportions; expressive facial acting; warm earthy/vintage color palette (sepia, muted teal, burnt ochre, crimson accents); watercolor/gouache paper texture; character-sheet consistency rules |
| **3 · "2D World, 3D Camera" Multi-Plane Parallax Architecture** | Split every shot into **Foreground (occluders/soft blur) → Midground (characters/props) → Background (painted environment/sky)** on separate Z-depth planes in WebGL/Three.js so virtual camera sweeps create real parallax without flat Ken Burns slides |
| **4 · Atmospheric Lighting, Grain & Film Finish** | Warm-vs-cool dramatic rim lighting; subtle vignette; fine paper/film grain overlay; ambient motion inside the frame (drifting snow, rain, flickering lantern/torchlight, dust motes, subtle character breathing/head tilts) |
| **5 · Camera Choreography, Captions & Sound Design** | Continuous 3D camera language informed by **`cinematic-skills`** (`shot-director` + `still-to-film`: dolly push-ins, parallax trucks, dramatic close-up cuts, whip-pan transitions); bold readable word-by-word captions in safe zones; cinematic risers/foley hits/moody documentary underscore |

---

## 🚀 Step 2 — 5-Stage Video Production Pipeline

### 🟡 Stage 1 — Format, Topic Pitch & Custom Script *(wait for the user's green light)*

Hold off on creating any project files until the user confirms both points below.

1. **Aspect Ratio & Resolution**
   - Vertical `9:16` (`1080×1920`) — **Default**, for YouTube Shorts / Reels / TikTok
   - Alternative options: `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`)
2. **Content Source — pick a pitch or bring your own script**
   - Pitch **5 gripping 50–75s true-story / historical / survival / con-artist / folklore topics** tailor-made for high-retention 2.5D illustrated storytelling. Each idea needs: **Title**, **1-line Hook**, **Key Visual Set-Pieces (Foreground/Midground/Background moments)**, **Final Twist or Payoff**.
   - Make it clear the user can either choose one of the five pitches **or** paste their own script / concept (verbatim or rough draft).

> 🛑 **STOP here and wait for the user's selections before entering Stage 2.**

### 🟢 Stage 2 — Beat Sheet, Voiceover / Audio & Word-Level Timing

Once the user gives the go-ahead:

1. **Rapid-Fire Shot List & Beat Map** — write a tight, gripping 50–75s narrative script (or segment the user's custom script) into **2–3.5s visual shots**, carrying explicit Foreground/Midground/Background layer notes, character expressions, and 3D camera moves.
2. **Voiceover & Word-Level Timing** — synthesize dramatic storytelling narration with **`edge-tts`** and pull word-level `WordBoundary` timestamps (`timings.json`) to drive shot cuts, expression changes, camera whips, and burned-in captions.
3. **Cinematic Score & Foley SFX** — build and mix a moody documentary underscore (tense low strings/pulse → emotional swell) plus sharp transition SFX (whooshes, risers, impacts, ambient wind/rain/paper texture) beneath the voiceover, mastered to **`-14 LUFS`**.

### 🔵 Stage 3 — Modular Visual Engine Build (matched to the chosen aspect ratio)

Assemble a complete, self-contained Vite project framed for the selected canvas (`1080×1920`, `1920×1080`, or `1080×1080`):
- Apply **`threejs-skills`** to stage every shot across true **3D Z-depth planes** (blurred foreground occluders, bold ink-outlined midground characters/props with subtle breathing/head-tilt/blink motion, richly shaded painted backgrounds, atmospheric particles, warm vintage color grading, vignette, fine paper/film grain).
- Apply **`cinematic-skills`** (`shot-director` + `still-to-film`) for continuous, motivated 3D virtual camera choreography (parallax trucks, slow tension push-ins, whip cuts, Dutch tilts) with zero static slides and clean aspect-aware safe zones.
- Build a deterministic, beat-driven **`DirectorTimeline`** (`setTime(t)`) synced to `timings.json` with punchy word-by-word captions and verified forward/reverse seeking.

### 🟣 Stage 4 — Visual, Technical & Sync QA *(self-check and fix)*

- Using **`webapp-testing`** (or a dedicated headless Chrome / Puppeteer QA harness): run `vite build`, serve `dist/`, and capture exact target-resolution PNG screenshots of **every beat / shot** (plus a contact sheet), while checking **forward and reverse seeking** on `window.DirectorTimeline.setTime(t)`.
- Make sure you see **0 console / WebGL errors**, zero layer-edge clipping during 3D camera pans, consistent character silhouette/palette across shots, crisp contrast & vintage film finish, safe-zone caption clearance, and tight audio-to-caption sync.
- Inspect the captured frames with your image-reading tool. Fix any visual, layout, contrast, or console issue you find; rebuild and re-verify before the final render.

### 🔴 Stage 5 — Final Render, Verification & Handoff

- Capture all frames at **30fps** (or **60fps** if requested) and pipe them into FFmpeg to mux the final **MP4** (`libx264`, `-crf 18`, `-pix_fmt yuv420p`, `aac 192k`, `-movflags +faststart`) with the mastered **`-14 LUFS`** audio mix.
- Run final verification: FFmpeg stream / codec / resolution / loudness check plus an encoded-MP4 spot-check frame strip.
- **Deliver the result:** auto-open / reveal the rendered MP4 on the user's machine (`open` on macOS, `start` on Windows, `xdg-open` on Linux), then hand over the clickable file path plus a short summary of what was rendered.
