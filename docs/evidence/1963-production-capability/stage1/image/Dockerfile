# #1963 stage 1: the layer-1 oracle image. Network only while this image is built (owner decision, Issue #1963
# 2026-12-02); every container from it runs with --network none. No assets (images, music, 3D models) are fetched.
# Base: asc-1892-video:1 (Ubuntu 24.04, Node 22.12.0, Python 3.12.3, Playwright Chromium, ffmpeg 6.1.1), checked by id before the build (README.md).
FROM asc-1892-video:1
USER root
# Manim's build and run requirements (Cairo, Pango) and a venv; no LaTeX (the fixtures say so).
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv python3-dev build-essential pkg-config \
      libcairo2-dev libpango1.0-dev && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/manim && /opt/manim/bin/pip install --no-cache-dir manim==0.22.1 \
    && /opt/manim/bin/pip freeze > /opt/manim/freeze.txt
COPY package.json /opt/asc1963/package.json
RUN cd /opt/asc1963 && npm install --ignore-scripts --no-audit --no-fund --save-exact && npm ls --all > /opt/asc1963/npm-ls.txt
USER pwuser
