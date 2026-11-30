ARG BUILD_FROM=ghcr.io/home-assistant/amd64-base:latest
FROM ${BUILD_FROM}

# Node.js – die App selbst hat keine weiteren Abhängigkeiten
RUN apk add --no-cache nodejs

WORKDIR /app
COPY server /app/server
COPY www /app/www
COPY run.sh /run.sh
RUN chmod a+x /run.sh

CMD [ "/run.sh" ]
