FROM bluenviron/mediamtx:1.21.4 AS media
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends iptables util-linux && rm -rf /var/lib/apt/lists/*
COPY --from=media /mediamtx /usr/local/bin/mediamtx
WORKDIR /app
COPY camera_address.py prepare_relay.py start.sh ./
ENTRYPOINT ["sh", "/app/start.sh"]
