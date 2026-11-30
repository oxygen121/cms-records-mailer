"""Local-only mono PCM diarization; no retained voice embeddings or audio."""
import json
import os
import tempfile
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import numpy as np
import torch
from pyannote.audio import Pipeline

MAX_SECONDS = 4 * 3600
MAX_BYTES = MAX_SECONDS * 32000 + 65536
torch.set_num_threads(max(1, min(16, int(os.getenv("PYANNOTE_THREADS", "6")))))
torch.set_num_interop_threads(1)
pipeline = Pipeline.from_pretrained("/model")
if pipeline is None:
    raise RuntimeError('Local Community-1 model not available')
pipeline.to(torch.device("cpu"))
lock = threading.Lock()

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, status, payload):
        data = json.dumps(payload, allow_nan=False).encode()
        if len(data) > 4 * 1024 * 1024:
            status, data = 413, b'{"error":"oversized result"}'
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        if self.path == "/health":
            self.reply(200, {"model": "community-1", "device": "cpu", "busy": lock.locked()})
        else:
            self.reply(404, {})

    def do_POST(self):
        if self.path != "/diarize":
            return self.reply(404, {})
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self.reply(400, {})
        if size <= 44 or size > MAX_BYTES or self.headers.get("Transfer-Encoding"):
            return self.reply(413, {})
        if not lock.acquire(blocking=False):
            return self.reply(409, {"error": "busy"})
        try:
            self.connection.settimeout(120)
            with tempfile.TemporaryFile() as temp:
                remaining = size
                while remaining:
                    data = self.rfile.read(min(remaining, 1024 * 1024))
                    if not data:
                        raise ValueError("incomplete audio")
                    temp.write(data)
                    remaining -= len(data)
                temp.seek(0)
                with wave.open(temp, "rb") as wav:
                    if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (1, 2, 16000):
                        raise ValueError("unsupported PCM")
                    frames = wav.getnframes()
                    if frames <= 0 or frames > MAX_SECONDS * 16000:
                        raise ValueError("duration limit")
                    raw = wav.readframes(frames)
                    if len(raw) != frames * 2:
                        raise ValueError("truncated PCM")
                audio = torch.from_numpy(np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768).unsqueeze(0)
                with torch.inference_mode():
                    output = pipeline({"waveform": audio, "sample_rate": 16000})
                def turns(annotation):
                    return [{"start": float(t.start), "end": float(t.end), "cluster": str(s)}
                            for t, _, s in annotation.itertracks(yield_label=True)]
                self.reply(200, {"duration": frames / 16000, "turns": turns(output.exclusive_speaker_diarization),
                                 "regular": turns(output.speaker_diarization)})
        except Exception as exc:
            print("Diarization failed:", type(exc).__name__, flush=True)
            self.reply(500, {"error": "diarization failed"})
        finally:
            lock.release()

print('Pyannote Community-1 ready (CPU, offline)', flush=True)
ThreadingHTTPServer(("0.0.0.0", 8090), Handler).serve_forever()
