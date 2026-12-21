# Cuts the characters out of each storyboard picture (rembg, free, on the CPU) so Nile Motion can move them
# in front of their background for a 3D feel. Reads layers-job.json, writes layers.json (PNG with transparency).
import base64, io, json, sys, urllib.request
from PIL import Image
from rembg import new_session, remove

job = json.load(open(sys.argv[1]))
session = new_session(job.get("model") or "isnet-anime")
out = []
for p in job["panels"][:24]:
    url = p["url"]
    if not url.startswith("https://") or ".public.blob.vercel-storage.com/" not in url:
        continue
    with urllib.request.urlopen(url, timeout=60) as r:
        img = Image.open(io.BytesIO(r.read())).convert("RGB")
    img.thumbnail((1280, 1280))
    cut = remove(img, session=session, alpha_matting=False)
    # Keep only clear shapes: drop faint edges the cut-out leaves around the character.
    alpha = cut.getchannel("A").point(lambda a: 0 if a < 40 else a)
    cut.putalpha(alpha)
    covered = sum(1 for a in alpha.getdata() if a > 128) / (img.width * img.height)
    buf = io.BytesIO()
    cut.save(buf, "PNG", optimize=True)
    out.append({"n": p["n"], "png": base64.b64encode(buf.getvalue()).decode(), "covered": round(covered, 3)})
    print("panel", p["n"], "done", round(covered, 3))
json.dump({"panels": out}, open(sys.argv[2], "w"))
