#!/usr/bin/env bash
# Acceso a la base de datos de desarrollo: consola SQL y respaldos.
#
# Quién lo usa: `make db-shell` y `make db-dump`.
# Uso directo: bash scripts/dev/base_datos.sh {shell|dump}
#
# Se conecta con el usuario de la aplicación (el de .env), igual que lo haría
# DBeaver o pgAdmin desde Windows (puerto POSTGRES_PORT, 5433 en desarrollo).
#
# Qué NO hace: no restaura respaldos sobre la base de desarrollo (eso borra
# datos y se hace a mano).

set -euo pipefail

# shellcheck source=scripts/dev/comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"

readonly BACKUP_DIR="${ROOT_DIR}/backups"

cmd_shell() {
  cargar_env
  # PGPASSWORD por variable de entorno: no aparece en la línea de comandos.
  PGPASSWORD="${POSTGRES_PASSWORD}" exec psql \
    -h "${POSTGRES_HOST}" -p "${POSTGRES_PORT}" -U "${POSTGRES_USER}" -d "${POSTGRES_DB}"
}

cmd_dump() {
  cargar_env
  mkdir -p "${BACKUP_DIR}"
  local stamp file
  stamp="$(date -u +%Y%m%dT%H%MZ)"
  file="${BACKUP_DIR}/${POSTGRES_DB}_${stamp}.dump"
  paso "Respaldando ${POSTGRES_DB} (formato personalizado de pg_dump, comprimido)"
  # Formato -Fc: comprimido y restaurable por partes con pg_restore. Incluye
  # tablas, índices y el esquema de Alembic. --no-owner: en el servidor
  # general de Oráculo el dueño será otro usuario (F5).
  PGPASSWORD="${POSTGRES_PASSWORD}" pg_dump -Fc --no-owner \
    -h "${POSTGRES_HOST}" -p "${POSTGRES_PORT}" -U "${POSTGRES_USER}" \
    -d "${POSTGRES_DB}" -f "${file}"
  ok "Archivo: ${file} ($(du -h "${file}" | cut -f1))"
  local tables
  tables="$(pg_restore --list "${file}" | grep -c ' TABLE DATA ' || true)"
  ok "Tablas con datos en el respaldo: ${tables}"
}

case "${1:-}" in
  shell) cmd_shell ;;
  dump) cmd_dump ;;
  *) echo "Uso: $0 {shell|dump}" >&2; exit 2 ;;
esac
