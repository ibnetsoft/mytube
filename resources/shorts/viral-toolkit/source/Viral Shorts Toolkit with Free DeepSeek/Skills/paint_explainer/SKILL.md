---
name: paint_explainer
description: "🎨 Vite production kit for Paint-Explainer-style MS-Paint comic & meme-face listicle videos: oversized hand-drawn meme-adjacent heads on thin comic bodies, a persistent white top entry banner, crude flat-painted MS-Paint backdrops, bold outlined red/yellow stat callouts, brisk conversational neural TTS, headless Chrome capture, and -14 LUFS FFmpeg MP4 muxing. Use whenever the user wants a Paint Explainer or MS-Paint comic listicle video."
---

# 🖌️ The Paint Explainer — MS-Paint Comic & Meme-Face Listicle

A self-contained, end-to-end production lineup built on **Vite + crisp SVG / HTML5 Canvas hand-drawn comic character rig, crude MS-Paint scenes & top-banner listicle engine**, **neural TTS** (`edge-tts` with `WordBoundary` timestamps), **headless Chrome / Playwright capture**, and **FFmpeg MP4 muxing**.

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
- https://www.youtube.com/watch?v=4cjR90xjd3o
- https://www.youtube.com/watch?v=G_Nhqv2A-vk
- https://www.youtube.com/watch?v=JEmJ2JF3UQo
- https://www.youtube.com/watch?v=ZIl4S9piTEw
- https://www.youtube.com/watch?v=UPsfiEAm3vE

**🔒 Locked Style Bible Pillars** (validate and tighten against the inspected frames):

| 🏛️ Pillar | 📌 What to Lock |
| :--- | :--- |
| **1 · Rapid-Fire Listicle & Escalation Storytelling Formula** | Immediate curiosity hook (0–4s); rapid anthology/listicle structure (*"Entry 1 → Entry 2 → Entry 3"*, 15–30s each); brisk 1.5–3s visual gags; incredulous conversational narration tone; punchy ironic twist at the end of every entry |
| **2 · Signature MS-Paint & Meme-Face Character Language** | Thin black-line comic bodies topped with **oversized round hand-drawn / Wojak-adjacent expressive heads** with soft radial grey edge-shading; exaggerated eyes/brows/mouth swaps (smug, horrified, confused, scheming, unimpressed); crude hats/wigs/helmets; cloned crowd walls (`86,000 people`); optional framed portrait cutouts on comic bodies |
| **3 · Stark White Canvas & Crude Flat-Painted Backdrops** | Clean pure-white (`#FFFFFF`) background for exposition and stark divider cards (`THE PROOF`), alternating with charmingly crude MS-Paint flat-shaded night streets, courtrooms, oceans, rockets, scrolls beneath a **persistent white top entry banner** (`PROJECT ORION`, `THE BAT BOMB`) |
| **4 · Typography, Outlined Callouts & Snappy Motion** | Rounded comic/marker typography (`Comic Neue` / `Comic Sans MS` / `Chalkboard SE` / `Patrick Hand`) — bold black all-caps in the top entry strip, plus **crimson-red (`#E53935`) or bright-yellow (`#FFD54F`) text with thick black outlines** for dates, names, shocking stats; instant snap-cuts and sudden face-zoom pops |
| **5 · Framing & Voice-First Comic Sound Design** | Hard cuts and sudden close-up punch-ins on expressive faces informed by **`cinematic-skills`**; clean brisk voice-first mix (`-14 LUFS`, ~170–190 WPM) with a light unobtrusive loop and crisp comic micro-SFX (pops, scribbles, dramatic thuds, entry whooshes) |

---

## 🚀 Step 2 — 5-Stage Video Production Pipeline

### 🟡 Stage 1 — Format, Topic Pitch & Custom Script *(wait for the user's green light)*

Hold off on creating any project files until the user confirms both points below.

1. **Aspect Ratio & Resolution**
   - Horizontal `16:9` (`1920×1080`) — **Default**, classic YouTube listicle explainer
   - Alternative options: `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`)
2. **Content Source — pick a pitch or bring your own script**
   - Pitch **5 viral 60–110s Paint-Explainer-style listicle / mini-anthology topics** (e.g., *3 Insane Engineering Projects That Almost Happened*, *3 Historical Heists Ruined by One Tiny Mistake*, *3 Bizarre Cold War Plans That Were Actually Real*, *3 Wild Survival Stories*, *3 Everyday Inventions Created By Accident*). Each idea needs: **Title**, **0–4s Hook**, **The 3–4 Rapid-Fire Entries & Comic Visual Gags**, **Ironic Closing Punchline**.
   - Make it clear the user can either choose one of the five pitches **or** paste their own script / concept (verbatim or rough draft).

> 🛑 **STOP here and wait for the user's selections before entering Stage 2.**

### 🟢 Stage 2 — Beat Sheet, Voiceover / Audio & Word-Level Timing

Once the user gives the go-ahead:

1. **Listicle Script & Expression Beat Map** — write a tight, conversational, darkly funny 60–110s script structured into **3–4 rapid-fire entries** and **2–3.5s visual beats** (or map the user's custom script), pinning down the top banner title, character face expression, MS-Paint prop/scene, and bold red/yellow outlined stat callouts.
2. **Voiceover & Word-Level Timing** — synthesize brisk conversational narration with **`edge-tts`** and pull word-level `WordBoundary` timestamps (`timings.json`) to drive entry-banner swaps, expression pops, crowd-clone reveals, and outlined callouts.
3. **Comic Micro-SFX & Clean Audio Mix** — build and mix crisp comic SFX (pops, whooshes, dramatic thuds, scroll flicks, stingers) with a light unobtrusive underscore beneath clear narration, mastered to **`-14 LUFS`**.

### 🔵 Stage 3 — Modular Visual Engine Build (matched to the chosen aspect ratio)

Assemble a complete, self-contained Vite project framed for the selected canvas (`1080×1920`, `1920×1080`, or `1080×1080`):
- Build a reusable **Meme-Face Comic Rig** (thin noodle-like limbs + oversized round hand-drawn heads with soft radial grey shading + 8+ swappable comic expressions + crude hats/props + instant crowd-cloner).
- Build the **Persistent Top White Entry Banner**, stark white exposition cards, crude flat-shaded MS-Paint backdrops, and bold black-outlined red/yellow comic stat callouts.
- Apply **`cinematic-skills`** for snappy comedic cuts, sudden shocked-face punch-in zooms, Frame 0 clean thumbnail composition, and aspect-aware safe zones.
- Build a deterministic, beat-driven **`DirectorTimeline`** (`setTime(t)`) synced to `timings.json` and verified for forward/reverse seeking.

### 🟣 Stage 4 — Visual, Technical & Sync QA *(self-check and fix)*

- Using **`webapp-testing`** (or a dedicated headless Chrome / Puppeteer QA harness): run `vite build`, serve `dist/`, and capture exact target-resolution PNG screenshots of **every beat / shot** (plus a contact sheet), while checking **forward and reverse seeking** on `window.DirectorTimeline.setTime(t)`.
- Make sure you see **0 console / runtime errors**, unmistakable comedic facial expressions, crisp top-banner clearance, zero overlapping outlined callouts, clean white/painted scene contrast, and tight word-to-gag sync.
- Inspect the captured frames with your image-reading tool. Fix any visual, layout, contrast, or console issue you find; rebuild and re-verify before the final render.

### 🔴 Stage 5 — Final Render, Verification & Handoff

- Capture all frames at **30fps** (or **60fps** if requested) and pipe them into FFmpeg to mux the final **MP4** (`libx264`, `-crf 18`, `-pix_fmt yuv420p`, `aac 192k`, `-movflags +faststart`) with the mastered **`-14 LUFS`** audio mix.
- Run final verification: FFmpeg stream / codec / resolution / loudness check plus an encoded-MP4 spot-check frame strip.
- **Deliver the result:** auto-open / reveal the rendered MP4 on the user's machine (`open` on macOS, `start` on Windows, `xdg-open` on Linux), then hand over the clickable file path plus a short summary of what was rendered.
