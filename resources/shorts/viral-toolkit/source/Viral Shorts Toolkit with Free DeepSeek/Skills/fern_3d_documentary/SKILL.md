---
name: fern_3d_documentary
description: "🕵️ Three.js production kit for Fern-style 3D investigative documentaries: atmospheric 3D noir dioramas, minimalist stylized figures, dark-mode 3D tactical maps, investigative HUD overlays, neural TTS with word-level sync, headless Chrome WebGL capture, and -14 LUFS FFmpeg MP4 muxing. Use whenever the user wants a Fern-style 3D thriller documentary."
---

# 🕵️ Fern — 3D Noir Investigative Documentary

A self-contained, end-to-end production lineup built on **Three.js + Vite + atmospheric 3D noir dioramas & tactical 3D maps**, **neural TTS** (`edge-tts` with `WordBoundary` timestamps), **headless Chrome / Playwright WebGL capture**, and **FFmpeg MP4 muxing**.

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
- https://www.youtube.com/watch?v=xV82vkJ5Pjw
- https://www.youtube.com/watch?v=a4EcjsnM6ro
- https://www.youtube.com/watch?v=_SH-lINJoZQ
- https://www.youtube.com/watch?v=aVA7aXOH1pk
- https://www.youtube.com/watch?v=PmtFtWVrxFE

**🔒 Locked Style Bible Pillars** (validate and tighten against the inspected frames):

| 🏛️ Pillar | 📌 What to Lock |
| :--- | :--- |
| **1 · Thriller Documentary Storytelling & Pacing** | Cold-open mystery/stakes hook (0–15s); calm deadpan investigative narration tone; chaptered act escalation; 4–7s deliberate cinematic beats; evidence reveals; haunting, thought-provoking closing synthesis |
| **2 · Stylized 3D Diorama & Character Language (Three.js-ready)** | Minimalist stylized/faceless 3D human figures (clean silhouette posture, subtle gestures, matte clay/cloth materials) inside moody, uncluttered architectural sets (offices, server rooms, shipping ports, city blocks, covert facilities) |
| **3 · 3D Tactical Maps, Satellites & Investigative HUD Overlays** | Dark-mode 3D terrain/globe flyovers; glowing route arcs; target rings; red/amber alert highlights; minimal monospace dossier tags (`DATE // LOCATION // FILE`); timeline bars; evidence/document callout cards |
| **4 · Noir Chiaroscuro Lighting, Atmosphere & Post-Processing** | Deep midnight-blue/slate shadows vs. warm amber/sodium-vapor/crimson practical accents (desk lamps, glowing screens, headlights, red warning lights); dense atmospheric fog; rain/dust particles; selective bloom; shallow DOF; subtle film grain; vignette; ACES filmic tone mapping |
| **5 · Camera Choreography, Captions & Sound Design** | Deliberate cinematic camera language informed by **`cinematic-skills`** (slow creeping push-ins, crane pull-backs, overhead surveillance shots, map-to-street match cuts); clean minimal documentary subtitles; brooding synth-drone / ticking-pulse / sub-bass hit audio pacing |

---

## 🚀 Step 2 — 5-Stage Video Production Pipeline

### 🟡 Stage 1 — Format, Topic Pitch & Custom Script *(wait for the user's green light)*

Hold off on creating any project files until the user confirms both points below.

1. **Aspect Ratio & Resolution**
   - Horizontal `16:9` (`1920×1080`) — **Default**, YouTube widescreen documentary
   - Alternative options: `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`)
2. **Content Source — pick a pitch or bring your own script**
   - Pitch **5 compelling 90–120s investigative mini-documentary topics** (high-stakes cyber heists, bizarre corporate/supply-chain mysteries, covert espionage operations, financial frauds, geopolitical chokepoints). Each idea needs: **Title**, **1-line Suspense Hook**, **Signature 3D Diorama & Tactical Map Set-Pieces**, **Closing Reveal**.
   - Make it clear the user can either choose one of the five pitches **or** paste their own script / concept (verbatim or rough draft).

> 🛑 **STOP here and wait for the user's selections before entering Stage 2.**

### 🟢 Stage 2 — Beat Sheet, Voiceover / Audio & Word-Level Timing

Once the user gives the go-ahead:

1. **Chaptered Investigative Script & Shot Sheet** — write a tight, suspenseful 90–120s documentary script structured into **3–4 chapters** and **4–7s visual shots** (or segment the user's custom script), carrying explicit 3D diorama staging, map flyover, lighting mood, and HUD overlay cues.
2. **Voiceover & Word-Level Timing** — synthesize calm, authoritative investigative narration with **`edge-tts`** and pull word-level `WordBoundary` timestamps (`timings.json`) to drive scene cuts, HUD dossier reveals, map trajectory arcs, and clean subtitles.
3. **Thriller Underscore & Atmospheric SFX** — build and mix a brooding documentary underscore (deep ambient synth drone, subtle rhythmic tension pulse, muted sub-bass hits on reveals) plus subtle foley SFX (computer hums, telemetry pings, distant rain/whooshes) beneath the voiceover, mastered to **`-14 LUFS`**.

### 🔵 Stage 3 — Modular Visual Engine Build (matched to the chosen aspect ratio)

Assemble a complete, self-contained Vite project framed for the selected canvas (`1080×1920`, `1920×1080`, or `1080×1080`):
- Apply **`threejs-skills`** to build moody 3D architectural dioramas, stylized minimalist 3D figures, dark-mode 3D tactical maps with animated glowing trajectory arcs and target pins, chiaroscuro practical lighting + shadows, volumetric-feel fog, rain/dust particles, selective bloom, shallow DOF, subtle film grain, and ACES tone mapping.
- Apply **`cinematic-skills`** for deliberate thriller camera choreography (slow creeping dolly push-ins, crane scale pull-backs, overhead surveillance angles, map-to-street transitions) paired with crisp monospace investigative HUD tags (`LOCATION // DATE // FILE`) and aspect-aware safe zones.
- Build a deterministic, beat-driven **`DirectorTimeline`** (`setTime(t)`) synced to `timings.json` with clean editorial captions and verified forward/reverse seeking.

### 🟣 Stage 4 — Visual, Technical & Sync QA *(self-check and fix)*

- Using **`webapp-testing`** (or a dedicated headless Chrome / Puppeteer QA harness): run `vite build`, serve `dist/`, and capture exact target-resolution PNG screenshots of **every beat / shot** (plus a contact sheet), while checking **forward and reverse seeking** on `window.DirectorTimeline.setTime(t)`.
- Make sure you see **0 console / WebGL errors**, readable shadow/highlight contrast (moody but never crushed into muddy black), clean 3D geometry with zero clipping, legible HUD/map labels, safe-zone subtitle clearance, and tight audio-visual sync.
- Inspect the captured frames with your image-reading tool. Fix any visual, layout, contrast, or console issue you find; rebuild and re-verify before the final render.

### 🔴 Stage 5 — Final Render, Verification & Handoff

- Capture all frames at **30fps** (or **60fps** if requested) and pipe them into FFmpeg to mux the final **MP4** (`libx264`, `-crf 18`, `-pix_fmt yuv420p`, `aac 192k`, `-movflags +faststart`) with the mastered **`-14 LUFS`** audio mix.
- Run final verification: FFmpeg stream / codec / resolution / loudness check plus an encoded-MP4 spot-check frame strip.
- **Deliver the result:** auto-open / reveal the rendered MP4 on the user's machine (`open` on macOS, `start` on Windows, `xdg-open` on Linux), then hand over the clickable file path plus a short summary of what was rendered.
