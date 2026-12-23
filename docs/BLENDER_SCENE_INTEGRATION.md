# Blender scene production

Open **영상 → 블렌더 · 대본 3D 연출과 제품·그래프 영상**. The default
**일반 영상 · 대본 3D 연출** uses the scene's finalized script and timing.
Select one scene or a consecutive range of up to eight. Each request has its
own job and review. Earlier requests stay queued if a later request fails.
The optional note applies to each selected scene. Review the intent, timed shot
descriptions and actual MP4 before adoption. Users can still choose product
photos or bar charts with their previous 15-second limit.

## Script-driven scenes

The server checks the recording and subtitle identity, reads actual timed lines
and falls back to saved scene text for intervals without words. Two adjacent
script excerpts provide context. The client cannot set the source, paths,
camera plan or duration. The scene uses 2–1440 frames at 24 fps, 1280×720 or
720×1280. No uploaded picture or separate generated audio is required.

GPT-6.3 Astra sets the scene, light, objects, transform keyframes and up to
eight camera shots using the recorded frame numbers. A local validator enforces
strict keys, finite values, bounds, increasing timelines and subject motion.
One regeneration is allowed for an invalid plan. The trusted Blender program
builds original stylized meshes, animates joints, wheels and wings, and keys a
perspective camera for every frame. Blender saves an editable `scene.blend`
and the detailed plan locally. The web receives shot summaries and the MP4.
The default scene uses procedural figures. For recurring actors, turn on
**인물 연기 · 배역 고정과 립싱크**.

## Cast, performance and speech

- Choose one to three clothed adult avatars from eight pre-rigged models.
  Use the exact subtitle speaker names. The same cast appears in every selected
  scene. Submit separate ranges when the cast changes. Saved project role names
  reuse their model and costume. The worker checks each GLB against a pinned hash.
- Astra directs up to 12 beats per actor with timing, position, orientation,
  expression and camera cuts. Imported gestures and movement are combined with
  skeletal run, jump, crouch, dodge, punch and kick poses. This produces textured
  3D animation. It cannot guarantee live-action likeness, physical contact,
  obstacle avoidance or arbitrary fight choreography. Check framing and feet.
- Dialogue uses the verified master recording and subtitle timing. Assign
  speakers for multiple actors. Thoughts stay silent. To animate narration,
  enable **내레이션도 첫 번째 배역이 말하도록 설정**. Rhubarb runs locally in
  phonetic mode. Its sound classes drive the jaw and lips, with pauses gated
  by audio energy. This is approximate, especially for simultaneous voices.
- Review the separate, hash-verified MP4 with sound. The selected editing asset
  remains silent and the final mix uses the original recording. Changes to the
  master, speaker or timing require regeneration. Existing checks for separate
  per-scene recordings still apply.

Install once on the Windows worker with Python 3.11+ using
`python tools/install_blender_actors.py`. For offline installation pass
`--source <directory>` containing the pinned files listed in the installer.
The default library is `D:/AIRTools/Blender/AIRActors-v1`. Set
`AIR_BLENDER_ACTORS` on the installer and worker for a different location.
Retain the bundled licenses and notices for [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox),
[Avatar Studio](https://github.com/memoriesrohit/avatar-studio)
and [Rhubarb Lip Sync](https://github.com/DanielSWolf/rhubarb-lip-sync).
Keep the library operator-managed. No model-generated paths or code are accepted.

## Execution

### Cinematic actors

With acting enabled, **영화 조명 · 얼굴 디테일 · 한국어 발음 정렬** defaults on.
Blender uses a neutral, per-rig facial detail texture, AgX color management,
soft area lights and focus animated to follow the camera target. Detail is
baked once onto the original mesh. The lips and silhouette are preserved.
The camera and all action still render in 3D. The underlying hair, clothing
and anatomy are limited by the eight original assets. This is CGI.

Install the original library first. On the Windows worker install NumPy,
opencv-python and onnxruntime (tested with 2.2.1, 4.13.0 and 1.23.2 respectively).
Run `python tools/install_blender_cinema.py` once with Blender 4.5.9. The
installer verifies the pinned ONNX downloads and input rigs before generating
the additional `cinema-v1` directory. Keep its license and model cards.
Use an absolute `--source` folder with the filenames in FILES for offline
installation. [GFPGAN](https://github.com/TencentARC/GFPGAN) via the
[ONNX conversion](https://huggingface.co/sidkonduru/gfpgan-v1.4-onnx)
is used only for baking texture detail. No user footage or speech is sent to
these model repositories. Review model and data terms before redistribution.

For Korean dialogue the local [ko-jamo-base](https://huggingface.co/chegrowk/ko-jamo-base)
acoustic model aligns consonants and vowels to the approved 16 kHz audio.
Repeated tokens require a blank transition. The solver smooths adjacent vowel
poses, closes the lips for bilabials and does not bridge silent intervals.
The review shows how many lines actually used this alignment. Mixed scripts,
unusable alignments and other languages use the original acoustic recognizer.
Disabling cinematic mode retains the lightweight renderer and recognizer.

**2인 격투 안무** requires exactly two roles and at least one second.
It enables cinematic mode. Give the order and responses in the note.
Astra chooses up to 16 exchanges and the camera. The worker drives each
attack and response from one clock. Two-bone inverse kinematics solve the
elbows, knees and planted feet against guard, dodge or recoil targets.
Each exchange stores its planned impact frame and geometric reach error.
Reach error measures the pre-correction skeleton only.
Review hands, feet and camera coverage, especially in portrait compositions.

### Hair, cloth and contact

The **머리카락·의상 물리와 피부 광원 효과** option is enabled by default
with cinematic lighting on new web requests. Opt out for the faster path.
Previously queued jobs retain their original settings. Use Blender 4.5.9.
Cycles uses OptiX or CUDA when available. Eevee is the fallback when neither
device is present. The actual engine is recorded with each result.

The solver samples animated hair and clothing in world space. It integrates
inertia, damping, gravity and edge constraints, limits inward folds and bakes
up to 16 deformation modes per mesh as shape keys in the editable scene.
Hair cards can carry extra tapered fibres that share their attachment weights.
Cropped or scalp-only hairstyles may have no loose strands. Original skin,
hair, garment and eye regions use separate material responses. Geometry and
texture resolution still limit close-ups. This is a constrained simulation,
with no full cloth self-collision or individual strand dynamics.

For paired stunts the worker measures the posed striking hand or shoe against
the other actor's head, skin, clothing and shoes around each strike. A bounded
search offsets the wrist or ankle along the strike axis and solves the joints
again with the existing end rotation preserved. An additional all-frame
intersection pass checks both bodies. The viewer flags possible overlaps,
missed contacts above 8 mm and close evasions below 12 mm. Check the original
footage before adoption. These are sampled mesh distances. They exclude hair
and cannot certify force, continuous collision between frames or anatomy.
Detailed worker evidence stays alongside the Blender scene in
`physics.json`, `contact-samples.json` and `crossings.json`.

### Scanned portrait and captured strikes

Install the original rigs and cinema library, then run
`python tools/install_blender_capture.py` from the repository root.
The installer verifies the SHA-256 of each source in `capture-v1` and
preserves existing files. A mismatched file fails verification. This
installation uses fixed revisions, no project-supplied URLs or paths.

With physical effects on, **정밀 얼굴 연기 · 격투 모션 캡처** defaults on
for new requests. Choose **준 · 4K 얼굴 스캔 · 정장** for a new role to
use the scan. This variant requires capture mode and shares James's
underlying rig and suit, so the two cannot be cast together. An assigned
role keeps its identity. Existing queued settings remain unchanged.

The scan is registered in rest space against the face cage. Surface depth
is transferred to the basis and all expressions. Barycentric UV transfer
applies the 4096×4096 albedo and relief while excluding eyes, hairline and
mouth margins. The clothed body is still Rocketbox. The face controller
keys 48 expression channels from recorded speech and directed affect,
including lid motion, lip seal, asymmetry and gaze. The facial performance
is procedural. The source is a static head scan.

In paired scenes the worker evaluates BVH joint transforms at 120 Hz.
CMU 143_23 supplies the left jab and right cross. CMU 144_05 supplies
the front kick. The worker maps source peaks to the directed impacts,
transfers the effector path, joint bend, root displacement and torso
rotation into the actor's local frame and then solves the partner targets.
Guards, evasion, recoil and grounded support are choreographed. This is
a hybrid performance, with no paired capture. Contact diagnostics use
the posed cages before cosmetic face subdivision. `capture.json` records
the face channel count, scan registration and motion sample coverage.
`choreography.json` records each source clip and zero-based sample.

When publishing, carry the credits shown with the job into the final
video description or credits. Intermediate MP4 comments may be stripped
by external editors. The following credits also appear in CREDITS.txt.

- Infinite, 3D Head Scan by Lee Perry-Smith via
  [keijiro/InfiniteScan](https://github.com/keijiro/InfiniteScan),
  [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
  Adapted to a fictional rig by AIR Studio.
- Motion data from [CMU](http://mocap.cs.cmu.edu/), NSF EIA-0196217.
  BVH via [Shriinivas/cmubvh](https://github.com/Shriinivas/cmubvh).
  Retimed and retargeted by AIR Studio.

### Job lifecycle

The owner-authenticated `blender-scene` project endpoint freezes the current
scene/project versions, source SHA, narration/subtitle identity and settings in
`std_blender_scene_jobs`. The separate Blender worker claims with a short renewed
lease. Each lease has its own output directory. Cancellation fences completion
and the worker stops only its own subprocess tree when the lease is lost.
Crash recovery reclaims an expired lease without using old frames.

The trusted Python program converts validated JSON into a Blender scene. User
and model text is never executed as Python, C++ or a shell command. FFmpeg encodes
silent MP4 and fully decodes it, verifying the exact frame count. The worker then
uploads and downloads the result to verify its storage SHA. Completion registers
an `other` candidate; it is excluded from normal final-video selection.

The browser verifies the downloaded bytes, requires completed playback and a
review checkbox, then applies the SHA-bound candidate. The database atomically
checks ownership, versions and candidate identity, preserves the old video in
scene history, and selects only that scene. Script, narration, subtitles and
unrelated scene settings are not rewritten. The shared final-media resolver
honors this explicitly selected, reviewed Blender clip.

## Astra 6.3

The director uses exactly `gpt-6.3-astra` through the existing Codex
installation. Script mode requires the director. Product and chart modes
optionally use it to select supplied fact indices and an accent color.

The npm CLI 0.162.1 returned `model_not_in_accessible_catalog`. The same account
successfully ran the exact model with the bundled Codex CLI 0.179.0. The Windows
launcher finds the installed app runtime before the npm shim. For an explicit
native CLI path set `AIR_BLENDER_CODEX_PATH`. Global Codex settings are unchanged.

The idle worker probes the model with a small synthetic prompt on first use,
after a runtime path change or after seven days without a verified response.
Successful director jobs refresh the check. A failed check or director call
disables the capability and the worker retries checks at most hourly while idle.
The manual check is `python worker/blender_scene_worker.py --check-director`.
The live worker reports capability every 20 seconds. Explicit Astra jobs
require a valid direction and cannot silently use the default template.
The template-only option remains independent.

## Local worker

Use Blender 4.5 LTS. `AIR_BLENDER_PATH` overrides discovery. This machine uses the
official Blender 4.5.9 Windows archive on D:, verified against Blender's published
SHA-256: `41da973b9bf95bb312cbeff4d1982feb13259b43c821686b9bafea4dfe5477cf`.

Set `AIR_WORKER_ENV_FILE` to the existing private worker environment, then run
`tools/start_blender_scene.ps1`. It starts a hidden, singleton worker and preserves
other workers. `AIR_BLENDER_WORK_DIR` defaults to `D:/AIRTools/blender-jobs` on
Windows; `AIR_BLENDER_FONT` can select the font. Logs and render artifacts stay
outside the repository. The dedicated worker must remain running on the computer
for queued production; this is not a Vercel GPU process or an OS startup service.

## Verification

- Script mode tested from main `fc67ae9c`. Run the isolated queue fixture with
  `--prepare --story` for a timed rocket scene with a silent WAV and no image.
  A synthetic silent track verifies timing and preservation only.
- TypeScript, ESLint, production Next build and relevant Node/Python tests.
- Actual horizontal chart and vertical product renders, 48 frames each; full MP4
  decode, original image SHA preservation and `.blend` output verified.
- Browser fixture: offline/model-unavailable controls, request, actual MP4
  playback, byte verification, review/apply, desktop/mobile layout.
- Database tests: private table/function grants, unavailable model claims,
  cancelled leases, malformed receipts, owner checks, stale inputs and atomic
  selection preserving narration and history.
- Separate production queue fixture under `blender-smoke@air-studio.invalid`:
  synthetic product image and actual silent WAV, no TTS or paid video provider.
  Real claim → Blender → GCS roundtrip → candidate registration → reviewed fixture
  application and final-media selection were verified. The silent WAV SHA stayed
  unchanged. Actual stored candidate bytes were replayed in the browser fixture.
  Fixture browser/API assertions and production authenticated-user playback are
  distinct checks; existing customer projects were not used as test data.

For a separate director fixture, set an explicit unique `AIR_BLENDER_SMOKE_HOME`
under `G:/WorkData/TestOutputs` and run the smoke script with `--prepare --director`.
Use the same location for the browser playback test after reading the candidate.
The 2026-12-23 Astra fixture passed model selection, 48-frame render, storage
roundtrip, playback and reviewed application. No credentials belong in
those reports. The migration creates only the new private queue/worker tables and
their service-role RPCs; existing renderer policies remain unchanged.
