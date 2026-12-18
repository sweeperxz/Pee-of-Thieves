#!/usr/bin/env bash
# Запуск MCP-моста Blender без GUI (фолбэк, если GUI Blender не запущен).
# Использует официальный аддон Blender Lab «MCP» 1.0.3 в Blender 5.1+:
#   blender --background --online-mode --command blender_mcp
# Слушает localhost:9876 — тот же порт, что и GUI-аддон.
set -euo pipefail

if (exec 3<>/dev/tcp/127.0.0.1/9876) 2>/dev/null; then
  exec 3>&- 3<&-
  echo "Порт localhost:9876 уже слушается (GUI Blender с MCP-мостом или headless-сервер уже запущены)."
  exit 0
fi

BLENDER="${BLENDER_BIN:-}"
if [ -z "$BLENDER" ]; then
  for cand in "$HOME/Documents/blender-5.3.1-linux-x64/blender" "$HOME/.local/bin/blender"; do
    if [ -x "$cand" ]; then BLENDER="$cand"; break; fi
  done
fi
if [ -z "$BLENDER" ] || [ ! -x "$BLENDER" ]; then
  echo "Blender 5.1+ не найден. Укажите BLENDER_BIN=/path/to/blender" >&2
  exit 1
fi

MCP_ADDON="$(ls -d "$HOME"/.config/blender/*/extensions/user_default/mcp 2>/dev/null | sort -V | tail -1 || true)"
if [ -z "$MCP_ADDON" ]; then
  echo "Официальный аддон «MCP» не найден в ~/.config/blender/*/extensions/user_default/mcp." >&2
  echo "Установите mcp-1.0.3.zip через Blender → Preferences → Add-ons → Install from Disk." >&2
  exit 1
fi

LOG="${MCP_LOG:-/tmp/opencode/blender-mcp-server.log}"
PIDFILE="/tmp/opencode/blender-mcp.pid"
mkdir -p "$(dirname "$LOG")"
rm -f "$LOG"
nohup "$BLENDER" -b --online-mode --command blender_mcp > "$LOG" 2>&1 &
PID=$!
echo "$PID" > "$PIDFILE"

for _ in $(seq 1 40); do
  if (exec 3<>/dev/tcp/127.0.0.1/9876) 2>/dev/null; then
    exec 3>&- 3<&-
    echo "Blender MCP bridge готов: localhost:9876 (headless pid $PID, лог $LOG). Остановка: kill $PID"
    exit 0
  fi
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "Blender завершился с ошибкой. См. $LOG:" >&2
    tail -n 20 "$LOG" >&2
    exit 1
  fi
  sleep 0.5
done

echo "MCP-мост не ответил за 20 с. См. $LOG" >&2
tail -n 20 "$LOG" >&2
exit 1
