#!/bin/zsh
# Double-click to view the collection on this Mac. Close the window to stop.
cd "${0:A:h}" || exit 1
PORT=${PORT:-8765}
URL="http://localhost:$PORT"
if curl -sf -o /dev/null "$URL/collection.json"; then
  echo "Already running. Opening $URL"
  open "$URL"
  exit
fi
python3 tools/check.py || { echo; echo "Fix the mistake above, then try again."; exit 1; }
(for i in {1..50}; do curl -sf -o /dev/null "$URL/collection.json" && { open "$URL"; break; }; sleep 0.2; done) &
echo "Opening $URL. Keep this window open while you use the site."
exec python3 -m http.server "$PORT" --bind 127.0.0.1 --directory site 2>/dev/null
