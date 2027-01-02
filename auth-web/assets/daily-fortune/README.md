# Daily fortune assets

`zodiac-atlas.png` is original built-in image_gen artwork generated for this AIR
Studio feature on 2026-12-22. It contains 12 reviewed isolated animal icons with
transparent background, four columns by three rows, in zodiac order. This is a
source atlas only: the actual publishing template is always two columns by six
rows, 1080×1920. The renderer scales each animal to a 48×48 icon next to its name.

For the Korean daily reading connected to the Announcer Kim YouTube channel,
the episode date selects one of six Monday-to-Sunday themes. A daily shuffle
controls the first 144 frames (12 frames per sign at 24 fps). The artwork and
text remain in zodiac order. Each motion tile uses its own blank backing from
the illustrated card and an isolated sprite. The job layout stores the theme
and zero-based turn for each sign. Retries reproduce the same order.
The still image, schedule, publication checks and audio settings remain independent
of the opening. Existing media are reused.

Source generation: `exec-f2574616-6b33-4ecb-a05f-18bf8bd98d62.png` in the bound
desktop thread. No external animal-art download or model API key is required at
daily runtime. Korean text is drawn from the existing Noto Sans KR font as glyph
paths, so no external font service or image-model lettering is used.

The gentle background score is an original local pad/bell composition generated
by `fortuneMusicWav`. It contains no voice, sampled recording, or paid music API
call. It is used only by this feature's new files; existing recordings and music
settings are untouched.
