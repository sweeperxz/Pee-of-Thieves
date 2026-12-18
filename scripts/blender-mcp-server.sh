#!/usr/bin/env bash
# Запуск headless-сервера Blender MCP (сокет 127.0.0.1:9876) для агентов OpenCode.
# Для GUI-сессии Blender запускать не нужно: addon «Blender MCP» включён,
# панель открывается по Ctrl+Shift+M (или в N-панели) → Start Server.
set -euo pipefail

BLENDER="${BLENDER_BIN:-$(command -v blender || true)}"
[ -z "$BLENDER" ] && BLENDER="$HOME/.local/bin/blender"
if [ ! -x "$BLENDER" ]; then
  echo "Blender не найден. Установите Blender 4.2+ или укажите BLENDER_BIN=/path/to/blender" >&2
  exit 1
fi

LAUNCH="$(ls -d "$HOME"/.config/blender/*/scripts/addons/blender_mcp_addon/server/_launch.py 2>/dev/null | sort -V | tail -1 || true)"
if [ -z "$LAUNCH" ]; then
  echo "Addon blender_mcp_addon не найден в ~/.config/blender/*/scripts/addons/. Установите его по Docs/ASSET_PIPELINE.md" >&2
  exit 1
fi

if (exec 3<>/dev/tcp/127.0.0.1/9876) 2>/dev/null; then
  exec 3>&- 3<&-
  echo "Порт 127.0.0.1:9876 уже слушается — сервер Blender MCP уже запущен."
  exit 0
fi

LOG="${MCP_LOG:-/tmp/opencode/blender-mcp-server.log}"
PIDFILE="/tmp/opencode/blender-mcp.pid"
mkdir -p "$(dirname "$LOG")"
rm -f "$LOG"
nohup "$BLENDER" -b --python "$LAUNCH" > "$LOG" 2>&1 &
PID=$!
echo "$PID" > "$PIDFILE"

for _ in $(seq 1 40); do
  if grep -q "MCP_SOCKET_READY" "$LOG" 2>/dev/null; then
    echo "Blender MCP готов: 127.0.0.1:9876 (pid $PID, лог $LOG). Остановка: kill $PID"
    exit 0
  fi
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "Blender завершился с ошибкой. См. $LOG:" >&2
    tail -n 20 "$LOG" >&2
    exit 1
  fi
  sleep 0.5
done

echo "Blender MCP не ответил за 20 с. См. $LOG" >&2
tail -n 20 "$LOG" >&2
exit 1
