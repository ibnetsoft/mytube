---
name: roblox_style_3d
description: "🧱 Three.js production kit for blocky 3D character storytime videos: Roblox-style articulated blocky character rigs, swappable expressive 2D faces, stylized 3D town sets, dramatic faction conflicts, neural TTS with word-level sync, headless Chrome WebGL capture, and -14 LUFS FFmpeg MP4 muxing. Use whenever the user wants a PixelatePast or Roblox-style blocky 3D storytime video."
---

# 🧱 PixelatePast — Blocky 3D Character Storytime (Roblox Style)

A self-contained, end-to-end production lineup built on **Three.js + Vite + articulated blocky 3D character rigs & stylized 3D town sets**, **neural TTS** (`edge-tts` with `WordBoundary` timestamps), **headless Chrome / Playwright WebGL capture**, and **FFmpeg MP4 muxing**.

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
- https://www.youtube.com/shorts/3PxOkfXCuKs
- https://www.youtube.com/shorts/UCxyQyPFwgE
- https://www.youtube.com/shorts/nZkoFTS4JTw
- https://www.youtube.com/shorts/WYVArFXXFEM
- https://www.youtube.com/shorts/rcPgz3t-D5M

**🔒 Locked Style Bible Pillars** (validate and tighten against the inspected frames):

| 🏛️ Pillar | 📌 What to Lock |
| :--- | :--- |
| **1 · Viral Storytime Script Formula** | Cold-open world-rule hook (0–4s, e.g., *"In this town, you're either X or Y..."*); escalating conflict beats (2–4s per shot); character stakes; dramatic turning point; twist/cliffhanger ending |
| **2 · Blocky 3D Character Design & Animation (Three.js-ready)** | Roblox/blocky stylized torso, pivoted arms/legs, beveled head; faction color-coding & outfits/accessories; swappable expressive 2D face decals (shocked, determined, sad, smirking); walk/sprint cycles; dramatic acting poses |
| **3 · Stylized 3D World & Set Design** | Modular low-poly/blocky town architecture; faction banners/signage; clear visual contrast between opposing zones/colors (e.g., Blue vs. Orange); props; atmospheric particles (rain, dust, glowing embers, speed lines) |
| **4 · Lighting, Mood & Post-Processing** | Dramatic sunset/night/overcast sky lighting; directional shadows; warm-vs-cool rim lighting for hero silhouettes; atmospheric fog; subtle bloom on practical lights/eyes/banners; ACES tone mapping |
| **5 · Camera Choreography, Captions & Audio Pacing** | Fast cinematic cuts informed by **`cinematic-skills`** (establishing wide → over-the-shoulder dialogue → tight face push-in → sprint tracking shot → climactic low-angle reveal); bold pop-in word-by-word storytime captions; dramatic audio risers/hits/emotional underscore |

---

## 🚀 Step 2 — 5-Stage Video Production Pipeline

### 🟡 Stage 1 — Format, Topic Pitch & Custom Script *(wait for the user's green light)*

Hold off on creating any project files until the user confirms both points below.

1. **Aspect Ratio & Resolution**
   - Vertical `9:16` (`1080×1920`) — **Default**, for YouTube Shorts / Reels / TikTok
   - Alternative options: `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`)
2. **Content Source — pick a pitch or bring your own script**
   - Pitch **5 viral 45–60s Blocky 3D Storytime ideas** built around high-stakes fictional rules, divided towns/factions, secret friendships, or absurd-yet-emotional twists. Each idea needs: **Title**, **1-line Hook**, **Core Visual Conflict (Faction A vs. Faction B)**, **Climactic Twist / Cliffhanger**.
   - Make it clear the user can either choose one of the five pitches **or** paste their own script / concept (verbatim or rough draft).

> 🛑 **STOP here and wait for the user's selections before entering Stage 2.**

### 🟢 Stage 2 — Beat Sheet, Voiceover / Audio & Word-Level Timing

Once the user gives the go-ahead:

1. **Dramatic Beat Sheet** — write a tight, gripping 45–60s storytime script (or segment the user's custom script) into **2–4s visual shots**, carrying explicit character poses, facial expressions, and camera-cut cues.
2. **Voiceover & Word-Level Timing** — synthesize expressive storytime narration with **`edge-tts`** and pull word-level `WordBoundary` timestamps (`timings.json`) to drive shot cuts, expression swaps, dramatic camera zooms, and pop-in captions.
3. **Cinematic Underscore & SFX** — build and mix a dramatic mood underscore (tense pulse → emotional swell) plus punchy transition SFX (whooshes, bass hits, footsteps/risers) beneath the voiceover, mastered to **`-14 LUFS`**.

### 🔵 Stage 3 — Modular Visual Engine Build (matched to the chosen aspect ratio)

Assemble a complete, self-contained Vite project framed for the selected canvas (`1080×1920`, `1920×1080`, or `1080×1080`):
- Apply **`threejs-skills`** to build articulated `BlockyCharRig` characters (torso, pivoted arms/legs, beveled head, faction color outfits/props, dynamic Canvas-rendered 2D expressive faces), stylized modular 3D town environments, dramatic lighting/shadows, fog, bloom, and ACES tone mapping.
- Apply **`cinematic-skills`** for dynamic 3D storytelling camera work (establishing town wide, over-the-shoulder confrontations, tight dramatic face push-ins, tracking sprint shots, climactic low-angle reveals) with aspect-aware safe zones.
- Build a deterministic, beat-driven **`DirectorTimeline`** (`setTime(t)`) synced to `timings.json` with bold pop-in word-by-word captions and verified forward/reverse seeking.

### 🟣 Stage 4 — Visual, Technical & Sync QA *(self-check and fix)*

- Using **`webapp-testing`** (or a dedicated headless Chrome / Puppeteer QA harness): run `vite build`, serve `dist/`, and capture exact target-resolution PNG screenshots of **every beat / shot** (plus a contact sheet), while checking **forward and reverse seeking** on `window.DirectorTimeline.setTime(t)`.
- Make sure you see **0 console / WebGL errors**, clean character grounding (no floating feet or limb clipping), readable facial expressions, strong faction color contrast, safe-zone caption clearance, and exact audio-to-caption timing sync.
- Inspect the captured frames with your image-reading tool. Fix any visual, layout, contrast, or console issue you find; rebuild and re-verify before the final render.

### 🔴 Stage 5 — Final Render, Verification & Handoff

- Capture all frames at **30fps** (or **60fps** if requested) and pipe them into FFmpeg to mux the final **MP4** (`libx264`, `-crf 18`, `-pix_fmt yuv420p`, `aac 192k`, `-movflags +faststart`) with the mastered **`-14 LUFS`** audio mix.
- Run final verification: FFmpeg stream / codec / resolution / loudness check plus an encoded-MP4 spot-check frame strip.
- **Deliver the result:** auto-open / reveal the rendered MP4 on the user's machine (`open` on macOS, `start` on Windows, `xdg-open` on Linux), then hand over the clickable file path plus a short summary of what was rendered.
