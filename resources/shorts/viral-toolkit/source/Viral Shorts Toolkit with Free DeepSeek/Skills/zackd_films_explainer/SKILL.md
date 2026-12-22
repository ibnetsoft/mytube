---
name: zackd_films_explainer
description: "🔬 Three.js production kit for Zack D. Films-style 3D visual explainers: clean stylized PBR/cutaway 3D models & physics simulations, ultra-tight 35–55s hooks, neural TTS with word-level sync, headless Chrome WebGL capture, and -14 LUFS FFmpeg MP4 muxing. Use whenever the user wants a Zack D. Films-style 3D explainer or 'what happens if' simulation."
---

# 🔬 Zack D. Films — 3D PBR Visual & Physics Explainer

A self-contained, end-to-end production lineup built on **Three.js + Vite + clean stylized PBR/cutaway 3D models & physics animations**, **neural TTS** (`edge-tts` with `WordBoundary` timestamps), **headless Chrome / Playwright WebGL capture**, and **FFmpeg MP4 muxing**.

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
- https://www.youtube.com/shorts/BOQ7bYmEjIw
- https://www.youtube.com/shorts/55s4jBuVNFA
- https://www.youtube.com/shorts/ePPFoLQn_wo
- https://www.youtube.com/shorts/yFg_CkJnUAU
- https://www.youtube.com/shorts/y5AxNh-KsiE
- https://www.youtube.com/shorts/j4-TjOXh9mU
- https://www.youtube.com/shorts/v0iSrGWmJ3M
- https://www.youtube.com/shorts/7MJxHk4iv5E
- https://www.youtube.com/shorts/vHE_9gQSU1U

**🔒 Locked Style Bible Pillars** (validate and tighten against the inspected frames):

| 🏛️ Pillar | 📌 What to Lock |
| :--- | :--- |
| **1 · Ultra-Tight Script & Retention Formula** | Zero-fluff frame-1 hook (0–3s, often second-person *"you"* or an immediate visual question); 2–4s cause-and-effect beats; clear step-by-step escalation; calm-yet-gripping narration tone; crisp closing insight or loopable payoff (35–55s total) |
| **2 · Stylized 3D PBR & Minimalist Set Language** | Clean, readable, slightly stylized 3D geometry (smooth bevels, tactile matte-plastic/wood/metal/organic PBR shaders); zero visual clutter — only the hero subject and 2–3 essential props in frame so every beat reads in under 0.5s |
| **3 · Visual Proof, Physics & Cutaway Grammar (Three.js-ready)** | Translucent X-ray shells; glowing force/center-of-mass/signal indicators; interlocking parts; chemical/physical transformations; smooth step-by-step demonstrations |
| **4 · Lighting, Depth of Field & Post-Processing** | Clean studio or softly blurred contextual environments; strong soft key light + crisp rim separation; grounded contact shadows; shallow macro DOF; selective glow/bloom on active highlights; ACES filmic tone mapping |
| **5 · Camera Choreography, Captions & Sound Design** | Macro camera moves informed by **`cinematic-skills`** (tight push-ins, smooth hero orbits, overhead physics views, rapid beat cuts); high-contrast 1–3 word pop-in captions in safe zones; crisp tactile foley SFX (clicks, clinks, whooshes, pops) over a subtle tension/curiosity bed |

---

## 🚀 Step 2 — 5-Stage Video Production Pipeline

### 🟡 Stage 1 — Format, Topic Pitch & Custom Script *(wait for the user's green light)*

Hold off on creating any project files until the user confirms both points below.

1. **Aspect Ratio & Resolution**
   - Vertical `9:16` (`1080×1920`) — **Default**, for YouTube Shorts / Reels / TikTok
   - Alternative options: `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`)
2. **Content Source — pick a pitch or bring your own script**
   - Pitch **5 viral 35–55s 3D visual explainer topics** spanning counterintuitive physics, clever ancient/historical mechanisms, surprising human psychology/biology, everyday science tricks. Each idea needs: **Title**, **Frame-1 Visual Hook**, **Core 3D Demonstration / Physics Visual**, **Satisfying Payoff**.
   - Make it clear the user can either choose one of the five pitches **or** paste their own script / concept (verbatim or rough draft).

> 🛑 **STOP here and wait for the user's selections before entering Stage 2.**

### 🟢 Stage 2 — Beat Sheet, Voiceover / Audio & Word-Level Timing

Once the user gives the go-ahead:

1. **Zero-Fluff Script & Visual Beat Sheet** — write a razor-tight 35–55s script (or segment the user's custom script) into **2–4s visual beats**, carrying explicit 3D action, physics/cutaway state, and camera cues.
2. **Voiceover & Word-Level Timing** — synthesize crisp, fast-paced narration with **`edge-tts`** and pull word-level `WordBoundary` timestamps (`timings.json`) to drive beat cuts, physical actions, highlight glows, and 1–3 word pop-in captions.
3. **Tactile Foley SFX & Underscore** — build and mix crisp kinetic SFX (wood/metal clicks, sliding blocks, whooshes, signal pulses) plus an understated curiosity underscore beneath the voiceover, mastered to **`-14 LUFS`**.

### 🔵 Stage 3 — Modular Visual Engine Build (matched to the chosen aspect ratio)

Assemble a complete, self-contained Vite project framed for the selected canvas (`1080×1920`, `1920×1080`, or `1080×1080`):
- Apply **`threejs-skills`** for clean, tactile PBR 3D modeling, accurate physical/mechanical motion, translucent cutaway/X-ray highlights, force/indicator overlays, soft studio lighting with grounded shadows, shallow macro DOF, subtle bloom, and ACES tone mapping.
- Apply **`cinematic-skills`** for smooth, purposeful 3D camera choreography (macro push-ins, orbital inspection sweeps, top-down/profile physics angles, crisp beat cuts) with aspect-aware safe zones.
- Build a deterministic, beat-driven **`DirectorTimeline`** (`setTime(t)`) synced to `timings.json` with bold 1–3 word pop-in captions and verified forward/reverse seeking.

### 🟣 Stage 4 — Visual, Technical & Sync QA *(self-check and fix)*

- Using **`webapp-testing`** (or a dedicated headless Chrome / Puppeteer QA harness): run `vite build`, serve `dist/`, and capture exact target-resolution PNG screenshots of **every beat / shot** (plus a contact sheet), while checking **forward and reverse seeking** on `window.DirectorTimeline.setTime(t)`.
- Make sure you see **0 console / WebGL errors**, zero mesh interpenetration or floating geometry, unmistakable visual clarity on every beat, balanced studio lighting/shadows/DOF, safe-zone caption clearance, and tight audio-to-caption sync.
- Inspect the captured frames with your image-reading tool. Fix any visual, layout, contrast, or console issue you find; rebuild and re-verify before the final render.

### 🔴 Stage 5 — Final Render, Verification & Handoff

- Capture all frames at **30fps** (or **60fps** if requested) and pipe them into FFmpeg to mux the final **MP4** (`libx264`, `-crf 18`, `-pix_fmt yuv420p`, `aac 192k`, `-movflags +faststart`) with the mastered **`-14 LUFS`** audio mix.
- Run final verification: FFmpeg stream / codec / resolution / loudness check plus an encoded-MP4 spot-check frame strip.
- **Deliver the result:** auto-open / reveal the rendered MP4 on the user's machine (`open` on macOS, `start` on Windows, `xdg-open` on Linux), then hand over the clickable file path plus a short summary of what was rendered.
