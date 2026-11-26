#!/usr/bin/env bash
# Copia del monitor de noticias los geodatos que usa el globo: mapa base de
# Protomaps (mundo y México), texturas NASA de día y de noche, estrellas,
# fuentes y sprites del mapa, y las capas que hoy pide map/style.ts.
#
# Por qué copiar y no regenerar: son los mismos archivos que el monitor ya
# descargó y validó (sus ADR-0008 y 0017), y regenerarlos baja ~1.4 GB de
# internet. Por qué copiar y no enlazar: si el monitor los regenera o los
# borra, este módulo no se rompe (ADR-0001).
#
# Quién lo usa: `make geo-copiar`. Se puede repetir: solo copia lo que
# cambió (cp -u).
#
# Qué NO hace: no escribe nada en el monitor (solo lee) ni sube estos
# archivos a git (geodata/ está en .gitignore).

set -euo pipefail

# shellcheck source=scripts/dev/comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"

readonly MONITOR_OUTPUT="${MONITOR_DIR:-${ROOT_DIR}/../monitor-noticias}/geodata/output"
readonly DESTINO="${ROOT_DIR}/geodata/output"
# muestras_tierra son recortes de prueba del monitor (make geo-earth ARGS=--muestra).
readonly EXCLUIDOS=(muestras_tierra)

paso "Copiando geodatos desde ${MONITOR_OUTPUT}"
[[ -d "${MONITOR_OUTPUT}" ]] || fallo "No existe ${MONITOR_OUTPUT}. ¿El monitor tiene sus geodatos generados?"
mkdir -p "${DESTINO}"
for origen in "${MONITOR_OUTPUT}"/*; do
  nombre="$(basename "${origen}")"
  if [[ " ${EXCLUIDOS[*]} " == *" ${nombre} "* ]]; then
    continue
  fi
  cp -ru --preserve=timestamps "${origen}" "${DESTINO}/"
  ok "${nombre} ($(du -sh "${DESTINO}/${nombre}" | cut -f1))"
done
ok "Total en ${DESTINO}: $(du -sh "${DESTINO}" | cut -f1)"
