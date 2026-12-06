# Runtime image for conversions (#2156 stage 3). Build context holds only the built binary.
FROM debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
RUN apt-get update && apt-get install -y --no-install-recommends strace && rm -rf /var/lib/apt/lists/*
COPY anydoc-convert /usr/local/bin/anydoc-convert
USER 65534:65534
