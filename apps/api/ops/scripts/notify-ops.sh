#!/usr/bin/env bash
set -euo pipefail

event=${1:-}
[[ "$event" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.@-]{0,127}$ ]] ||
  { echo "identificador de evento inválido" >&2; exit 2; }
: "${OPS_ALERT_WEBHOOK_FILE:?configure o arquivo privado do webhook}"
webhook=$(<"$OPS_ALERT_WEBHOOK_FILE")
[[ "$webhook" == https://* && "$webhook" != *[$'\r\n\t "\\']* ]] ||
  { echo "webhook HTTPS inválido" >&2; exit 2; }

# A URL fica no stdin do curl. O alerta contém apenas o identificador operacional.
status=$(printf 'url = "%s"\n' "$webhook" |
  curl --config - --proto '=https' --fail --silent --max-time 15 --max-redirs 0 \
    --output /dev/null --write-out '%{http_code}' --header 'Content-Type: application/json' \
    --data-binary "{\"text\":\"PsicoDesk: evento operacional $event\"}")
[[ "$status" == 2[0-9][0-9] ]]
echo "Alerta operacional recebido pelo webhook."
