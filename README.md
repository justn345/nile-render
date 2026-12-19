# nile-render

Turns Nile Motion videos into MP4 files. Nile Motion starts the "Render video" workflow when you press Render HD MP4: it opens the video in headless Chrome, captures every frame, encodes it with FFmpeg and uploads the MP4 back to Nile Motion's storage.

Private details never appear in the run history: the job arrives sealed, and Nile Motion only unseals it for this repository's own workflow, proven by GitHub's signed OIDC token.

Run it locally: `npm install`, `npx playwright install chromium`, then `node render.mjs video.html out.mp4 --fps 30`.
