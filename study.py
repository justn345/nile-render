# Turns a video or a voice recording into things any AI can read: still pictures every few seconds and
# every spoken word with its time. Runs on GitHub's free machines with free open-source tools (FFmpeg and
# faster-whisper), so an AI connected to Nile Motion studies a video with its own reasoning and nobody's
# AI keys are spent.
#   python study.py study-job.json study.json
import base64
import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request



class Fail(Exception):
    """A failure with a reason in plain words, saved for the app instead of a bare crash."""


def main():
    job = json.load(open(sys.argv[1]))
    out_path = sys.argv[2]
    src = str(job.get("source", ""))
    mode = "words" if job.get("mode") == "words" else "study"
    u = urllib.parse.urlparse(src)
    local = os.environ.get("STUDY_LOCAL") == "1"
    if not local and (u.scheme != "https" or not u.hostname or not u.hostname.endswith(".public.blob.vercel-storage.com")):
        raise Fail("The file isn't in Nile Motion's storage, so it was refused.")

    if local and os.path.exists(src):
        path = src
    else:
        path = "study-src"
        try:
            r = urllib.request.urlopen(src, timeout=120)
        except Exception as e:
            raise Fail(f"The audio or video file couldn't be downloaded ({type(e).__name__}). It may have been deleted.")
        with r, open(path, "wb") as f:
            total = 0
            while True:
                chunk = r.read(1 << 20)
                if not chunk:
                    break
                total += len(chunk)
                if total > 1024 * 1024 * 1024:
                    raise Fail("The file is over 1 GB.")
                f.write(chunk)


    def probe(p):
        r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", p], capture_output=True, text=True)
        j = json.loads(r.stdout or "{}")
        kinds = {s.get("codec_type") for s in j.get("streams", [])}
        return float(j.get("format", {}).get("duration") or 0), "video" in kinds, "audio" in kinds


    duration, has_video, has_audio = probe(path)
    if duration <= 0:
        raise Fail("The file has no length. Is it a video or a sound file?")
    if duration > 3 * 3600:
        raise Fail("The file is over 3 hours.")

    frames = []
    if mode == "study" and has_video:
        want = max(4, min(int(job.get("max_frames") or 24), 40))
        step = max(1.0, duration / want)
        os.makedirs("frames", exist_ok=True)
        t = min(0.5, duration / 2)
        while t < duration and len(frames) < want:
            name = f"frames/{len(frames):03d}.jpg"
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.2f}", "-i", path, "-frames:v", "1", "-vf", "scale='min(640,iw)':-2", "-q:v", "6", name], check=False)
            if os.path.exists(name) and os.path.getsize(name) > 0:
                frames.append({"at": round(t, 2), "jpeg": base64.b64encode(open(name, "rb").read()).decode()})
            t += step

    words, text, language = [], "", ""
    if has_audio:
        # FFmpeg turns the sound into plain 16 kHz numbers; the speech reader gets those directly
        # (its own file reader breaks with newer PyAV versions).
        pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True)
        if pcm.returncode != 0 or not pcm.stdout:
            raise Fail("The sound in the file couldn't be read. Try another format, such as MP3 or WAV.")
        import numpy as np

        audio = np.frombuffer(pcm.stdout, dtype=np.int16).astype(np.float32) / 32768.0
        try:
            from faster_whisper import WhisperModel

            model = WhisperModel(os.environ.get("STUDY_MODEL", "base"), device="cpu", compute_type="int8")
        except Exception as e:
            raise Fail(f"The free speech reader couldn't be loaded ({type(e).__name__}). Try again in a few minutes.")
        hint = str(job.get("hint", ""))[:400] or None
        segments, info = model.transcribe(audio, word_timestamps=True, vad_filter=True, initial_prompt=hint)
        language = info.language
        parts = []
        for seg in segments:
            parts.append(seg.text.strip())
            for w in seg.words or []:
                word = w.word.strip()
                if word:
                    words.append({"text": word[:40], "start": round(w.start, 3), "end": round(w.end, 3)})
            if len(words) > 20000:
                break
        text = " ".join(parts)

    json.dump({"mode": mode, "duration": round(duration, 2), "has_video": has_video, "has_audio": has_audio, "language": language, "text": text[:200000], "words": words, "frames": frames}, open(out_path, "w"))
    print(f"Studied {round(duration)} s: {len(frames)} pictures, {len(words)} words")


if __name__ == "__main__":
    out = sys.argv[2] if len(sys.argv) > 2 else "study.json"
    try:
        main()
    except Fail as e:
        json.dump({"error": str(e)}, open(out, "w"))
        print("Study stopped:", e)
    except Exception as e:  # anything unexpected still gets a reason the app can show
        json.dump({"error": f"The study stopped on an unexpected error ({type(e).__name__}: {str(e)[:160]})."}, open(out, "w"))
        print("Study stopped:", type(e).__name__)
