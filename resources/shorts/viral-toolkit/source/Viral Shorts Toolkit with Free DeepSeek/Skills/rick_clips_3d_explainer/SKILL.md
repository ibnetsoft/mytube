---
name: rick_clips_3d_explainer
description: "🎬 Three.js production kit that builds Rick Clips-style hybrid animated videos: comic ink-outline figures layered into hand-painted, contour-lined 3D scenes, voiced by neural TTS with word-level timing, frames grabbed through headless Chrome, and mastered to -14 LUFS MP4 via FFmpeg. Use whenever the user wants a Rick Clips-style video, an ink-comic 2D-in-3D clip, or a painted-3D micro explainer."
---

# 🎥 Rick Clips — 2D Comic Figures Inside Painted 3D Worlds

A drop-in, hands-off production flow built on **Three.js + Vite**, a **2D-in-3D comic-character rig**, **neural TTS** (`edge-tts` with `WordBoundary` timestamps), **headless Chrome / Playwright WebGL frame capture**, and **FFmpeg MP4 muxing**.

🧭 **How to operate:** walk through the 3 steps in order — `Step 0: Environment Check` ➜ `Step 1: Style Bible Lock` ➜ `Step 2: 5-Stage Production`. The QA gate is mandatory, never skip it. Before any render starts, always park at **Stage 1** and get the user's confirmation on aspect ratio and topic (or their custom script).

---

## 🛠️ Step 0 — Environment & Companion Skills Audit *(auto-run first)*

### 🔍 0.1 Identify the Platform
Figure out whether the machine runs **macOS / Windows / Linux**, then check the toolchain and companion skills listed below.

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

Every design call should rest on real visual evidence. Use **`rea-video`** and **`claude-video` (`/watch`)** — or `yt-dlp` + `ffmpeg` keyframe contact sheets — to study actual keyframes and pacing from these reference videos:

**🎞️ Reference Videos:**
- https://www.youtube.com/shorts/7xS87iActkU
- https://www.youtube.com/shorts/Mz72MuPgnGY
- https://www.youtube.com/shorts/eQR3pgMiUF0

**🔒 Locked Style Bible Pillars** (validate and tighten against the inspected frames):

| 🏛️ Pillar | 📌 What to Lock |
| :--- | :--- |
| **1 · Storytelling & Script Formula** | Hook structure (0–5s), beat duration (2–5s), deadpan pacing, narration tone, visual metaphors, ironic payoff |
| **2 · 2D Character Design & Animation** | Proportions, head / outline / shading rules, expression library, outfit & prop readability, noodle-limb motion, squash-and-stretch, 2D gag overlays |
| **3 · 3D Painted World & Shaders (Three.js-ready)** | Geometry style, ink contour / crease lines, procedural & painted textures, stylized VFX (smoke, sparks, water / heat shaders) |
| **4 · Lighting, Shadows & Post-Processing** | Warm-vs-cool color contrast, directional shadow setup, practical glows, atmospheric fog, bloom thresholds, macro DOF, ACES tone mapping |
| **5 · Framing, Camera Choreography & Captions** | Aspect-ratio safe-zone layout, camera angles / moves informed by **`cinematic-skills`** (push-ins, Dutch tilts, macro shots, whip zooms), transitions, burned-in word-by-word pop-in caption styling |

---

## 🚀 Step 2 — 5-Stage Video Production Pipeline

### 🟡 Stage 1 — Format, Topic Pitch & Custom Script *(wait for the user's green light)*

Hold off on creating any project files until the user confirms both points below.

1. **Aspect Ratio & Resolution**
   - `9:16` (`1080×1920`) — **Default**, for YouTube Shorts / Reels / TikTok
   - Alternative options: `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`)
2. **Content Source — pick a pitch or bring your own script**
   - Pitch **5 viral 45–60s topic ideas** matching the hook-and-payoff storytelling formula (weird historical engineering, hidden loopholes, counterintuitive physics). Each idea needs a **Title**, **one-line Hook**, and **Visual Payoff**.
   - Make it clear the user can either choose one of the five pitches **or** paste their own script / concept (verbatim or rough draft).

> 🛑 **STOP here and wait for the user's selections before entering Stage 2.**

### 🟢 Stage 2 — Beat Sheet, Voiceover / Audio & Word-Level Timing

Once the user gives the go-ahead:

1. **Script & Beat Map** — write a tight, deadpan 45–60s script (or split the user's custom script verbatim) into **2–5s visual beats**, each carrying an explicit 3D scene, character pose, and camera-move cue.
2. **Voiceover & Word-Level Timing** — synthesize clean narration with **`edge-tts`** and pull word-level `WordBoundary` timestamps (`timings.json`) to drive beat cuts, character poses, camera whips, and burned-in word-by-word captions.
3. **Micro-SFX & Bed** — add crisp, subtle timing SFX (whooshes, pops, ambient room tone / bed) mixed cleanly under the voiceover and mastered to **`-14 LUFS`**.

### 🔵 Stage 3 — Modular Visual Engine Build (matched to the chosen aspect ratio)

Stand up a complete, self-contained Vite project framed for the selected canvas (`1080×1920`, `1920×1080`, or `1080×1080`):
- Lean on **`threejs-skills`** for modern WebGL architecture: 2D ink-outlined `ToonRig` characters (outfits, props, expressions, noodle-limb poses), painted ink-outlined 3D environments, warm-vs-cool directional lighting / shadows, atmospheric fog, bloom, macro DOF, and ACES tone mapping.
- Lean on **`cinematic-skills`** for expressive 3D camera choreography (push-ins, Dutch tilts, macro shots, whip zooms) with aspect-aware safe zones (e.g., Shorts / Reels UI margins on `9:16`).
- Build a deterministic, beat-driven **`DirectorTimeline`** (`setTime(t)`) synced to `timings.json`, with lower-middle pop-in captions and clean state resets across every beat (verified for both forward and reverse seeking).

### 🟣 Stage 4 — Visual, Technical & Sync QA *(self-check and fix)*

- Using **`webapp-testing`** (or a dedicated headless Chrome / Puppeteer QA harness): run `vite build`, serve `dist/`, and capture exact target-resolution PNG screenshots of **every beat / shot** (plus a contact sheet), while checking **forward and reverse seeking** on `window.DirectorTimeline.setTime(t)`.
- Make sure you see **0 console / WebGL errors**, correct safe-zone cropping, character / limb alignment, clean state resets, balanced lighting / bloom / DOF, and accurate audio-caption sync.
- Inspect the captured frames with your image-reading tool. Fix any visual, layout, contrast, or console issue you find; rebuild and re-verify before the final render.

### 🔴 Stage 5 — Final Render, Verification & Handoff

- Capture all frames at **30fps** (or **60fps** if requested) and pipe them into FFmpeg to mux the final **MP4** (`libx264`, `-crf 18`, `-pix_fmt yuv420p`, `aac 192k`, `-movflags +faststart`) with the mastered **`-14 LUFS`** audio mix.
- Run final verification: FFmpeg stream / codec / resolution / loudness check plus an encoded-MP4 spot-check frame strip.
- **Deliver the result:** auto-open / reveal the rendered MP4 on the user's machine (`open` on macOS, `start` on Windows, `xdg-open` on Linux), then hand over the clickable file path plus a short summary of what was rendered.
