# nile-render

Turns Nile Motion videos into MP4 files. Nile Motion starts the "Render video" workflow when you press Render HD MP4: it opens the video in headless Chrome, captures every frame, encodes it with FFmpeg and uploads the MP4 back to Nile Motion's storage.

Private details never appear in the run history: the job arrives sealed, and Nile Motion only unseals it for this repository's own workflow, proven by GitHub's signed OIDC token.

Long videos (over 90 seconds) are cut into pieces of about 45 seconds that render at the same time on up to 20 machines, then joined into one MP4 with the sound added. Pieces passed between machines are sealed with a key only that render knows, and they are deleted when the join finishes.

Run it locally: `npm install`, `npx playwright install chromium`, then `node render.mjs video.html out.mp4 --fps 30`.

## Voices (speak.yml)
`speak.yml` voices a script for an AI connected to Nile Motion through its MCP. It checks out the public nile-voice code, runs Kokoro on a normal CPU, turns the track into small Opus audio and uploads it with its word timings to private storage. The job arrives sealed and is opened only after GitHub's OIDC token proves the request comes from this workflow; the script and the voice never appear in this repo or its logs.

## Edits (edit.yml)
`edit.yml` edits finished MP4s for the MCP with FFmpeg: trim, cut a section, join videos, fit to 9:16, 16:9, 1:1 or 4:5, remove silences, lay music under the voice and lower it while someone speaks, even out loudness to -14 LUFS, and overlay a logo. Sources are only fetched from Nile Motion's own storage. Test locally with `EDIT_LOCAL=1 node edit.mjs edit-job.json out.mp4`.

## Studies (study.yml)

`study.py` turns a video or a voice recording into still pictures every few seconds and every spoken word with its time, using FFmpeg and the open-source faster-whisper (base model, MIT). An AI connected to Nile Motion then studies the video or uses the timings with its own reasoning, so no AI keys are spent. The result goes to private storage with a key made for that job only.
