#!/usr/bin/with-contenv bashio
# shellcheck shell=bash
bashio::log.info "Starte Plantboard ..."
export DATA_DIR=/data
export PORT=8099
exec node /app/server/server.js
