---
name: 3d-map-explainer
description: "🗺️ Hybrid 3D map-explainer production kit for vertical Shorts: photographic 3D satellite/relief maps on cobalt blueprint desks, mixed-media die-cut stickers and 2D ink-outlined cutouts, realistic illustrated aircraft/gull stickers, shallow-DOF hero-prop close-ups, calm soft-focus cuts, hand-lettered marker annotations, blueprint data panels, clause-driven camera flights, neural TTS with word-level sync, headless Chrome capture, and -14 LUFS FFmpeg MP4 muxing. Use whenever the user wants a 3D map explainer, geography/economics/data story, or tabletop relief-map vertical video."
---

# 🗺️ 3D Map Explainer — Mixed-Media Relief Maps & Diegetic Props

A self-contained, end-to-end production lineup built on **Vite + HTML5 / SVG / Canvas 2D / WebGL hybrid scenes + photographic satellite/relief map plates + 2D ink cutouts & die-cut stickers + realistic illustrated hero stickers + PBR-ish hero props**, **neural TTS** (`edge-tts` with `WordBoundary` timestamps), **headless Chrome / Playwright capture**, and **FFmpeg MP4 muxing**.

🧭 **How to operate:** run the 3 steps below in sequence — `Step 0: Environment Check` ➜ `Step 1: Style Bible Lock` ➜ `Step 2: 5-Stage Production`. The QA gate is non-negotiable; never skip it. Before any render begins, always stop at **Stage 1** so the user can sign off on aspect ratio, runtime and topic (or hand over a custom script).

---

## 🛠️ Step 0 — Environment & Companion Skills Audit *(auto-run first)*

### 🔍 0.1 Identify the Platform
Detect whether the machine runs **macOS / Windows / Linux**, then check the toolchain and companion skills in the tables below.

### 📦 0.2 Core Runtime Tools

| 🧰 Tool | 🎯 What It's For |
| :--- | :--- |
| **Node.js (v18+) & npm** | Vite project, rendering engine, Playwright/Puppeteer capture scripts |
| **Python 3 & pip** | Voiceover generation, word-timestamp extraction, map-plate cleanup (LANCZOS upscale / mild UnsharpMask), numpy audio synthesis + ducking + 2-pass loudnorm |
| **`edge-tts`** (Python package) | Verify with `python3 -c "import edge_tts"` — supplies `WordBoundary` millisecond timestamps |
| **FFmpeg** | System `ffmpeg` on PATH, or `ffmpeg-static` via npm fallback — 2-pass bitrate encode, `-14 LUFS` mastering and H.264/AAC MP4 muxing |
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

Ground every design call in real visual evidence. Use **`rea-video`** and **`claude-video` (`/watch`)** — or `yt-dlp` + `ffmpeg` full-frame decode and keyframe contact sheets (no 1 fps sampling; verify every cut, transition and reveal on exact-frame strips) — to study actual keyframes and pacing from these reference videos:

**🎞️ Reference Videos:**
- https://youtube.com/shorts/jW0QR07SykY?si=mKUssekSniRIyfuR
- https://youtube.com/shorts/v2SCcxmWckI?si=Ik_3o4iV4dUyUawE
- https://youtube.com/shorts/iZS0b9U9UPs?si=oxMleir-LwL2iUIN

**🔒 Locked Style Bible Pillars** (validate and tighten against the inspected frames):

| 🏛️ Pillar | 📌 What to Lock |
| :--- | :--- |
| **1 · Format, Look & Typography** | `1080×1920` vertical, **30 fps CFR**, H.264 High / yuv420p (TV range) + AAC-LC 44.1 kHz stereo 160 kbps, **2.6–3.0 Mbps total** (validated compact master: 2.76 video + 0.16 audio = 2.93 Mbps), `+faststart`; **runtime 62–86 s** for a full 4-act explainer or **38–42 s** for a compact one-breath short (validated: 40.00 s / 1200 frames, 106-word / 38.64 s VO + short hold); frame 0 is already a lit, moving 3D map (no black, no logo, no static title, no fade-in). **Captions:** lower-center around y = 1742 (≈73 % height), 1–2 lines, 3–8 words, **all white** — no colored keywords — consistent 800-weight Helvetica Neue / Arial (64 px at 1080w; final card 72–76 px), 8–9 px dark outline + soft shadow, quick 4-frame scale-in. **Text budget:** at most **one hero text group per beat** (giant number / rubber stamp / single key label or marker) plus the caption; coordinate readouts, repeated pills, subheadings, postmarks, extra form rows and dense prop micro-copy are opt-in only, default removed. **Color discipline:** white = captions, pills, giant neutral numbers; **yellow** = hand-lettered markers (one marker color per film); **lime** = money/value figures; **red** = stamps and danger; cobalt/teal/sepia/navy stay the beat palettes. Hand-lettered markers 56–84 px, 4–6 px dark outline; rubber stamps red `#E6392F`, rotated −4° to −8°, 8–12 px border, slight grunge; serif display only for era titles ("1970s"); avoid Impact, neon game-show glow and heavy strokes on every element; no UI chrome, no watermark, no letterboxing except the intentional evidence-strip treatment |
| **2 · The 3D Map World (three modes + airport beat)** | **A · Full-bleed satellite globe/relief map:** photographic satellite plate fills 100% of frame, deep teal ocean (`#062B3A`–`#0A3A48`) with bathymetry, baked relief shadows, soft vignette, semi-transparent drifting cloud layer between camera and map, glowing red marker dot (10–16 px halo) / optional white arrow; spotlight-mask island in near-black ocean (`#071D2D`–`#0A2A3F`) with bright reef ring. **B · Physical map sheet on cobalt blueprint desk:** slightly raised rectangular slab with 10–16 px warm-white border + thin dark edge shadow on cobalt grid (`#0B5CC8`, 8–12 % white grid lines every 36–48 px), camera tilts 20–30°, flat saturated region fills (blue/green/orange/red/yellow/purple) at 75–90 % opacity multiplied over terrain, 2–4 px white borders with rounded joins. **C · 3D cutaway interior:** one-wall-removed wood-panelled office, dome lights, tropical window, flag on pole, wooden desk, chairs, beige carpet, eye-level 28–35 mm camera 30–40° off-axis; soft PBR-ish surfaces + AO, warm tungsten interior vs cool daylight windows; 2D characters stand on the 3D floor with contact shadows. **Island framing scale:** title/BROKE/money-pile beats show a tiny island (~20 % frame width) in a large dark sea with glow halo; runway/fly-off close (~70–77 % width); phosphate ≈50–55 %; money pile ≈3× island so it buries it; keep island centre ≈0.45–0.50 frame height so the lower caption never overlaps terrain. **Airport / runway beat:** show the real satellite airport plate, measure the runway in image pixels first, rotate the plate so the runway runs nearly across frame (Nauru z15: plate rotated ≈−0.60 rad, map scale ≈2.24–2.36, runway ≈990 px long), overlay vector runway graphics locked to image space (rounded band 420×56 u, radius 13, fill `rgba(14,26,34,0.24)`, 1.8 u white edge, dashed white centreline, piano keys, yellow edge dots), park realistic jets nose-to-tail **on** the runway with contact shadows, then launch them along quadratic Bézier takeoff paths (`start + (350,−560)` to top-right) — never float planes over generic terrain |
| **3 · Mixed-Media Layer Stack, Stickers & Ink Rules** | Layer 0 plate → Layer 1 map graphics (borders, fills, glowing data lines 4–8 px core + 12–24 px bloom, hand-drawn white brackets, dashed routes, radius rings) → Layer 2 actors (2D ink cutouts, photo/realistic die-cut stickers, planes/cars/flags/tokens, all casting soft shadows) → Layer 3 typography (map labels, pills, giant numbers, stamps) → Layer 4 captions → Layer 5 atmosphere (cloud wisps, bloom, vignette, very light grain). **Ink/cel rules:** 3D map, room, furniture and hero props get **no ink outlines**; 2D humans use 6–9 px dark-brown (`#241812`) hand-inked contours + 3–4 px inner lines + 2–3 tone flat cel, 2.5–3 heads tall, simple dot eyes, pattern-filled clothing, organic wobble; 2D supporting animals/objects/flags use 5–8 px black outlines; photographic cutouts keep original detail with a 10–18 px thick white die-cut border + soft drop shadow (8–14 px down-right, 25–40 % opacity, 12–20 px blur). **Realistic illustrated hero stickers (planes, supercar, gull — optimized):** gradients, form shading, panel/feather detail, thin natural outline 1.5–3.5 px + unified white die-cut border drawn as one silhouette pass (`lineWidth = 2·border + inkWidth`) under the shadow, then fills + thin ink; top-down twin-engine airliner (origin at centre, nose +x, length ≈204 u, span ≈176 u, swept wings, raked winglets, cheatlines, windows, turbofans, nav lights) and natural-history gull (layered wings flapping around shoulder, yellow bill with red gony spot, pale iris, pink webbed feet); anchor by visual centre and always seat every sticker with a soft contact/shadow ellipse. Stickers pop in scale 0.75 → 1.06 → 1.0 over 8–12 frames with 1–2 frame squash and are deliberately oversized vs map scale (dingo ~300–450 px tall; car ~250–350 px long); markers only one color (yellow) per film |
| **4 · Camera Grammar, Pacing & Easing** | Default is a living 3D camera: continuous flights, 3–6 %/s push or 0.1–0.5 px/frame drift (never a static frame >4 s); settle τ = 0.23–0.47 s on snaps, τ = 0.6–1.3 s on long drifts; orbits/tilts 10–30° / 15–25°; title push-through as portal wipe; diegetic magnifying-glass lens as zoom window. **Calm cut policy (validated optimization):** hard cuts only at story beats and always masked by a symmetric **soft-focus zoom blur** — smoothstep in 0.20–0.32 s, out 0.26–0.38 s (total 0.5–0.7 s), peak zoom spread only **3–7 %** (`scale = 1 + k·blurWeight·0.115·smoothstep(u)`, `k≈0.38–0.58`), 14 scaled copies at ≈0.42/14 alpha over an opaque base, faint bloom only at peak, cut-flash **0.13–0.24**; short 1 s cards pre 0.20 / post 0.26 s; evidence montage pre 0.06–0.09 / post 0.10–0.15 s (`k≈0.22–0.32`); no double-flash, no violent whip, no crossfades, no Dutch >10°, no crash zoom without blur. **Impact tuning:** stamp descent 0.24 s from 1.8× to 1.0×, peak shake ≤2.6 px, object wobble ≤2.2 px or ≤0.02 rad; passport rise 0.58 s, flip 0.62 s with soft 0.42-alpha mid-flip flash, slow drift through the hold. **Pacing:** average setup 3–5 s, micro-beat every **1.5–3.0 s**, accelerating 3–5 s → 2–3 s → 1.5–2.5 s → 1.0–1.6 s low-point burst → one **4.0–5.7 s** hero-prop payoff. **Silky camera:** ease `0.78 * smoothstep(x) + 0.22 * x` with slow push 3–10 % + lateral drift 0.15–0.55 units on every 3D shot (DOM panel/map shots reuse the same eased `su`). **DOF:** maps stay deep-focus; hero-prop close-ups shallow DOF (center/bg Laplacian sharpness ratio ≥6×, 50–85 mm, f/1.8–f/2.8 look, background blur 15–30 px, subject 55–80 % of frame) |
| **5 · Light Rhythm, Hook, Twist Drop & Sound** | Every **3–5 s** make a clear grade move — luma shift ≥0.15 or saturation shift ≥0.20 or hue-family switch (teal → amber → cobalt → sepia → navy → overcast → navy); never >5 s in one grade; dark is deep teal/navy, never dead black (keep 8–12 % shadow detail); glow is semantic (cyan/white = geography, yellow = distance/emphasis, lime/green = money, red = danger/anomaly, blue = blueprint); grid/card grades: cobalt `#0C57BE`–`#0F64D2` with 54 px grid, data navy `#0E1B2E` / `#062A44`, lime `#C9F24D`–`#E6FF2E`. Hook: lit motion on frame 0, subject/target readable by **1.0–3.0 s**, hook locked by **1.7 s**, curiosity gap by 4–6 s, first twist at **12–23 s**. **Twist drop:** land the sub-bass 40–80 Hz impact + transient on the **exact twist frame**, hold the visual 2–4 frames after impact. **Mix (validated compact policy):** VO-first; a subtle continuous procedural bed is allowed — duck bed ≈56 % (≈6 dB) under VO with ~180 ms envelope + 50 ms smoothing, SFX ducked 26 %, pre-drop bed duck 82 % over `[drop−0.48, drop−0.04]`; reserve 0.8–1.5 s risers for only the 3–5 biggest drops; **no cut-transition whooshes** (scene changes carry score + VO only; a real page-flip is allowed only when a page opens); sparse motivated SFX, ≤2–3 events per 3 s, 1–3 layers each; thin the second half to ~1 accent every 2–3 s (~6–8 event types total); count-up ticks optional and only when explicitly requested (well below VO); master to **−14 LUFS integrated, LRA ≤4 LU, true peak ≤−1 dBTP** |

**Character acting & diegetic props (when the beat calls for them):**
- Pose-to-pose on VO beats: hold base pose → swap to accent pose on the stressed word → settle; 4–6 Hz mouth flaps, blink every 2–4 s, ±3–5° head tilt, 2–6° body lean, simple line-stroke/mitten arms; pop-in scale 0.78 → 1.05 → 1.0 over 8–12 frames; speaker gets a 3–5% bump; cutout puppets may squash/stretch/fold into props; no walk cycles.
- Idle motion is near-still: 1.8–7.3 px peak-to-peak at 0.5–1.0 Hz (breathing bob / slight drift); props idle too (train pin bobs 3–6 px at 1.0–1.5 Hz, "4H" glows at 0.8–1.2 Hz, marker halo breathes 4–8%, clouds drift 2–6 px/s).
- **One hero prop per beat**, filling 55–80% of frame, brightest/highest-contrast object, 1.5–6.0 s close-up; 3D props (alarm clock, passport, schedule board, stamps, tokens, car) have bevels, specular, AO, paper thickness, soft studio key/rim and no ink; 2D props have ink + white border + drop shadow; always a physical interaction (hand holds lens, stamp hits tokens, chief folds into car, seagull lands, passport opens) + slow push + gentle tilt + one accent action; audio accent lands on the reveal frame.

---

## 🚀 Step 2 — 5-Stage Video Production Pipeline

### 🟡 Stage 1 — Format, Runtime, Topic Pitch & Custom Script *(wait for the user's green light)*

Hold off on creating any project files until the user confirms all points below.

1. **Aspect Ratio & Resolution**
   - Vertical `9:16` (`1080×1920`) — **Default**, for YouTube Shorts / Reels / TikTok
   - Alternative options: `9:16` (`1080×1920`), `16:9` (`1920×1080`), `1:1` (`1080×1080`)
2. **Runtime**
   - **Compact one-breath cut: 38–42 s, 16–20 beats, ~100–110 words** (validated 40 s pattern) — recommended default for Shorts
   - **Full 4-act explainer: 60–86 s, 24–34 beats**
3. **Content Source — pick a pitch or bring your own script**
   - Pitch **5 viral 3D map-explainer topics** built for a 4-act structure (Hook → Baseline → First Twist → Escalation → Low-point burst → Hero-prop payoff): odd borders/geography anomalies, absurd time/measurement quirks, resource booms & busts, hidden infrastructure/supply-chain stories, strange laws/economies. Each idea needs: **Title**, **0–3s Visual Hook (lit moving map + target)**, **Core Map Mode & Infographic Mode**, **Key Numbers / Hero Prop**, **Final Twist or Ironic Payoff**.
   - Make it clear the user can either choose one of the five pitches **or** paste their own script / concept (verbatim or rough draft).

> 🛑 **STOP here and wait for the user's selections before entering Stage 2.**

### 🟢 Stage 2 — Beat Sheet, Voiceover / Audio & Word-Level Timing

Once the user gives the go-ahead:

1. **Beat Sheet, Not a Script** — write a tight, clause-driven VO (or segment the user's custom script) into **16–20 beats** for a compact 38–42 s cut or **24–34 beats** for a 60–86 s cut (each beat = one new number or one new consequence; VO sentences map to 1–2 beats). For every VO clause list: time, beat type (`map` / `panel` / `prop` / `character`), map mode (`satellite` / `sheet` / `room`), grade + palette, camera move, hero text group, overlay/sticker, and SFX. Pre-decide the palette arc with at least one luma swing ≥0.25 and one saturation swing ≥0.25 per act; alternate media every beat so no layout repeats twice in a row; ensure every 2–3 s either palette, layout mode or hero prop changes; plant the twist early as a visual pun.
2. **Voiceover & Word-Level Timing** — synthesize clean narration with **`edge-tts`** and pull word-level `WordBoundary` timestamps (`timings.json`) to drive beat cuts, sticker pops, label reveals, prop actions, and burned-in captions.
3. **VO-First Sound Design & Twist Drop** — build sparse punctuation SFX (sub-bass impact 40–80 Hz, stamp thud, plop, boing, soft horn, chime, low boom, page flip, room tone), optional subtle procedural bed (ducked ~56 % under VO); place the **drop on the exact twist frame** (0.45–0.5 s pre-gap + 0.8–1.5 s riser only on the 3–5 biggest drops + impact + music enters + 2–4 frame visual hold); **no cut-transition whooshes**; ≤2–3 events per 3 s with 1–3 layers; thin the second half to ~6–8 motivated accent types; count-up ticks only if the user explicitly asks; master to **−14 LUFS, LRA ≤4 LU, TP ≤−1 dBTP**; if only audio changes, remux with `-c:v copy -c:a aac -b:a 160k -movflags +faststart`.

### 🔵 Stage 3 — Modular Visual Engine Build (matched to the chosen aspect ratio)

Assemble a complete, self-contained Vite project framed for the selected canvas (`1080×1920`, `1920×1080`, or `1080×1080`):

- **Map plate build:** satellite/relief imagery at ≥2× target resolution; gentle cleanup only (2× LANCZOS + mild UnsharpMask radius ≈1.0 / percent 35–55 / threshold 3; never CLAHE or 150 %+ unsharp; keep natural satellite colour, saturation ≈0.93–1.0); bathymetry; low-frequency smooth relief (gaussian σ 6–8, displacement 0.05–0.07, subtle bump 0.01–0.015 on a subdivided plane — no high-frequency ridge noise); island-shaped alpha cutout derived from terrain mask (fill holes → dilate ~7 px → blur) over a near-black cloudy ocean plane (~0.7 darkening) plus soft teal radial glow ring (peak ≈0.3 alpha just outside reef, fading by ~2× island radius) — never a baked dark-sea square or hard disc; drifting semi-transparent cloud layer; soft vignette; sheet mode adds 12–16 px white border + slab thickness + drop shadow on the cobalt grid (`#0B5CC8`).
- **Hook / airport framing:** hook map is full-bleed and top-down (north-up overhead; plate larger than visible frame; drift + push never reveal plate edges; red dot/arrow aligned to projected marker). Airport beat follows the measured runway method in Pillar 2 (gridded crop → runway angle → rotate plate → tight scale ≈2.24–2.36 → runway overlay locked to image space → 7 jets in one line on the centreline → Bézier takeoff + trailing dashed arcs).
- **Overlay pack:** semantic glowing lines/arcs/brackets (cyan/white/yellow/red/lime), region fills (75–90 % opacity), dashed flight/route paths, pulsing radius rings, dark label pills (`#1B1F26`, 10–14 px radius, white 700-weight 26–32 px), coordinate readouts only when essential, giant flat map typography laid on the map plane, hand-lettered marker annotations, red rubber stamps, giant kinetic type wipes.
- **2D actor & sticker pack:** ink-outlined human cutouts (6–9 px `#241812` outer contour, 3–4 px inner lines, flat 2–3 tone cel, 2–3 mouth shapes, 1–2 arm poses, 2–3 reaction poses, blink); photographic die-cut stickers with 10–18 px white border + drop shadow; flag characters; supporting sheep/dingoes/tokens; **realistic illustrated hero stickers** built per Pillar 3 — top-down twin-engine airliner (≈0.50k scale, slots `[-392,-261,-130,0,130,261,392]·k`) and natural-history gull (wing flap around shoulder); all pop in with overshoot.
- **3D hero-prop kit:** beveled PBR-ish models (alarm clock, passport, schedule board, stamp, paper tokens, supercar, magnifying glass) with soft studio key + rim light, contact shadow, shallow-DOF camera preset, and one scripted physical interaction (stamp descent 0.24 s, passport rise 0.58 s / flip 0.62 s).
- **Infographic pack:** cobalt blueprint grid panel (`#0C57BE`–`#0F64D2`, 54 px grid, tracked caps header, lime active bar `#C9F24D`/`#E6FF2E`), dark navy data card (`#0E1B2E` / `#062A44`), diagonal split-screen with thick white divider, letterboxed 16:9 evidence-footage strip with blurred duplicate fill, hand-drawn portrait cutouts.
- **Text budget & palette discipline:** one hero text group per beat + white caption; default-remove subheadings, coordinate chips, repeated pills, postmarks, decorative prop micro-copy; white captions/pills/neutral numbers, yellow markers only, lime money values, red stamps — one marker color per film.
- **Camera & timeline:** apply **`threejs-skills`** for WebGL world/shaders and **`cinematic-skills`** for camera flights, push-ins, orbits/tilts and title push-throughs; apply the silky ease `0.78 * smoothstep(x) + 0.22 * x` with slow push 3–7 % + lateral drift on every 3D shot and calm soft-focus cut masks per Pillar 4; build a **deterministic** timeline (seeded RNG, no wall-clock, preloaded assets; e.g. `window.renderAt(t)` or `window.DirectorTimeline.setTime(t)`) synced to `timings.json`; clear the canvas every frame, fill an opaque ocean backdrop beneath any rotated plate, render masked cuts via an offscreen canvas, draw captions last on the main canvas; clean state resets verified for forward and reverse seeking.
- **Audio pipeline:** numpy synthesis for bed + SFX, sidechain duck (bed ~56 % under VO, SFX 26 %, pre-drop 82 %), true-peak limiter, 2-pass loudnorm to −14 LUFS; verify `ebur128=peak=true`.

### 🟣 Stage 4 — Visual, Technical & Sync QA *(self-check and fix)*

- Using **`webapp-testing`** (or a dedicated headless Chrome / Puppeteer QA harness): run `vite build`, serve `dist/`, and capture exact target-resolution PNG/JPEG screenshots of **every beat / shot** (plus a contact sheet at 1–2 fps and full-res crops of hero beats), while checking **forward and reverse seeking** on the timeline.
- Verify every locked Style Bible gate: frame 0 lit & moving map (mean luma ≈53); no dead/black frames (sample luma every 4th frame, mean >15); adjacent-frame diff smooth (no shake spikes near cuts); subject readable 1.0–3.0 s; hook locked 1.7 s; first twist 12–23 s; hero-prop payoff 4–6 s at end; grade/layout shift every 3–5 s (no monotone run >5 s); maps deep-focus with **no ink outlines on 3D world**; 2D human cutouts with 5–9 px ink + 2–3 tone cel + white sticker border + drop shadow; hero aircraft/animals/cars use realistic illustrated stickers (thin 1.5–3.5 px natural ink + unified white die-cut border + seated shadow), with realistic jets parked **on** the real runway; 3D props with soft PBR + shallow DOF (≥6×); camera never static >4 s; hard cuts masked by calm soft-focus zoom blur (0.5–0.7 s total, 3–7 % spread, flash ≤0.24), impact shake ≤2.6 px; idle 1.8–7.3 px at 0.5–1.0 Hz / mouth flaps 4–6 Hz / blink every 2–4 s; twist drop on exact reveal frame with pre-gap + 2–4 frame hold; **captions all white, one style/size, 3–8 words, lower-center, never covering prop detail**; **one hero text group per beat, no removed clutter text**; rotated-plate frames have opaque ocean corners (no stale caption/pixel ghosting); **0 console / WebGL errors**; audio ebur128 integrated/peak/LRA, per-second RMS vs VO, post-AAC peak, no cut whooshes, SFX thinned in second half.
- Inspect the captured frames with your image-reading tool. Fix any visual, layout, contrast, or console issue you find; rebuild and re-verify before the final render.

### 🔴 Stage 5 — Final Render, Verification & Handoff

- Capture all frames at **30fps** (or **60fps** if requested) into JPEG q≈95 frames, then encode with FFmpeg: convert full→TV range explicitly (`-vf "scale=in_range=full:out_range=tv,format=yuv420p" -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709`), **2-pass bitrate** (`-b:v 2760k -maxrate 4200k -bufsize 5520k -preset slow -profile:v high -level 4.2 -g 60`), audio AAC 160 kbps, `+faststart`. Do **not** rely on CRF 18/19 for grainy 1080×1920 output — CRF 19 ballooned to 13.4 Mbps; target total 2.6–3.0 Mbps.
- Run final verification: `ffprobe` stream/codec/resolution/frame count/duration/bitrate, `moov` before `mdat`, loudness `-14 LUFS / LRA ≤4 LU / TP ≤−1 dBTP`, duration 38–42 s or 60–86 s, plus an encoded-MP4 spot-check frame strip (hook frame, twist frame, hero-prop frame). Remux audio-only changes with `-c:v copy`.
- **Deliver the result:** auto-open / reveal the rendered MP4 on the user's machine (`open` on macOS, `start` on Windows, `xdg-open` on Linux), then hand over the clickable file path plus a short summary of what was rendered.

---

## 🚫 Do-Not List

- Do **not** cel-shade or ink-outline the 3D map, room, furniture or PBR hero props.
- Do **not** put gradients/airbrush shading on 2D human character cutouts; keep them flat 2–3 tone cel (realistic gradients belong only to hero vehicle/aircraft/animal stickers and PBR props).
- Do **not** use stubby flat-cel cartoon planes/cars/animals for hero recognition beats; use realistic illustrated die-cut stickers.
- Do **not** keep one palette for an entire act; no long teal-only, blue-only or sepia-only stretches.
- Do **not** use 1 fps slideshow pacing; no beat longer than ~4 s without a reframe or overlay event.
- Do **not** use unmasked hard cuts on ordinary map beats; no crossfades; no whip-zoom or hard camera shake — use calm soft-focus masks and ≤2.6 px impact shake.
- Do **not** color subtitle words; captions are all white with one consistent style/size.
- Do **not** fill the screen with subheadings, coordinate readouts, repeated pills or micro-copy on forms/passports; one hero label per beat.
- Do **not** use floaty perpetual sway or walk cycles; act pose-to-pose on VO beats.
- Do **not** drop music on a neutral beat or mid-sentence or mid-filler word; drop on the twist frame with a pre-gap, riser only on the biggest drops.
- Do **not** put a sound effect on every cut or stack many layers on every pop; keep the second half of the SFX layer sparse; count-up ticks are opt-in only.
- Do **not** blur maps with heavy DOF or tilt-shift; DOF is for hero props only.
- Do **not** leave uncovered corners transparent on rotated satellite plates (stale-pixel/caption ghosting); fill an opaque ocean backdrop and clear the canvas every frame.
- Do **not** add UI chrome, logo bugs, subscribe buttons, channel watermarks, black intro cards, or generic motion-graphics templates.
- Do **not** import rules from other style folders/blueprints into this style.
