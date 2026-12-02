FROM python:3.11-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libsndfile1 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.8.0 torchaudio==2.8.0 && pip install --no-cache-dir pyannote.audio==4.0.4 torchcodec==0.7.0 && pip check
WORKDIR /service
COPY --chmod=0644 server.py .
USER 1000:1000
EXPOSE 8090
CMD ["python", "-u", "server.py"]
