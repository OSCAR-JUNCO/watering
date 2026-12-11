#!/usr/bin/env bash
# Install or update the watering services on the Pi.
#
# Run from any folder as your normal user (not root), after checking out
# the version to install:
#   git fetch --tags && git checkout v0.2.0 && ./deploy/install.sh
# It asks for sudo for the system parts. Safe to run again: it never
# touches the database or an existing /etc/watering.env.
set -euo pipefail

APP_DIR=$(cd "$(dirname "$0")/.." && pwd)
RUN_USER=$(id -un)
DATA_DIR=/var/lib/watering
ENV_FILE=/etc/watering.env
SERVICES=(watering-logger watering-web)

if [[ $EUID -eq 0 ]]; then
    echo "Run this as your normal user, not root: it uses sudo when needed." >&2
    exit 1
fi

echo "==> Python environment ($APP_DIR/.venv)"
if ! python3 -m venv "$APP_DIR/.venv"; then
    echo "Could not create the venv. Install it with: sudo apt install python3-venv" >&2
    exit 1
fi
"$APP_DIR/.venv/bin/pip" install --quiet -r "$APP_DIR/requirements.txt"

echo "==> Serial port access for $RUN_USER"
if ! id -nG "$RUN_USER" | grep -qw dialout; then
    sudo usermod -aG dialout "$RUN_USER"
fi

echo "==> Settings ($ENV_FILE)"
if [[ ! -f $ENV_FILE ]]; then
    sudo install -m 644 "$APP_DIR/deploy/watering.env" "$ENV_FILE"
    echo "    created with defaults"
else
    echo "    kept as is"
fi

echo "==> Data folder ($DATA_DIR)"
sudo systemctl stop "${SERVICES[@]}" 2>/dev/null || true
sudo install -d -o "$RUN_USER" -g "$RUN_USER" "$DATA_DIR"
# Move a database left in the project folder by an older version.
if [[ -f $APP_DIR/watering.db && ! -e $DATA_DIR/watering.db ]]; then
    for f in "$APP_DIR"/watering.db "$APP_DIR"/watering.db-wal "$APP_DIR"/watering.db-shm; do
        if [[ -e $f ]]; then mv "$f" "$DATA_DIR/"; fi
    done
    echo "    moved the existing database from $APP_DIR"
fi

echo "==> Services"
# The logger waits for the serial port's device unit, so read the port now:
# the last uncommented WATERING_SERIAL_PORT= line, else the default.
SERIAL_PORT=$(sed -n 's/^WATERING_SERIAL_PORT=//p' "$ENV_FILE" | tail -n 1 | tr -d "\"' ")
SERIAL_PORT=${SERIAL_PORT:-/dev/ttyACM0}
SERIAL_DEVICE=$(systemd-escape --path --suffix=device "$SERIAL_PORT")
echo "    logger waits for $SERIAL_PORT ($SERIAL_DEVICE)"
# Device unit names can hold backslashes (\x2d): escape them for sed.
SERIAL_DEVICE_SED=$(printf '%s' "$SERIAL_DEVICE" | sed 's/[\\&|]/\\&/g')
for s in "${SERVICES[@]}"; do
    sed -e "s|@APP_DIR@|$APP_DIR|g" -e "s|@USER@|$RUN_USER|g" \
        -e "s|@SERIAL_DEVICE@|$SERIAL_DEVICE_SED|g" "$APP_DIR/deploy/$s.service" |
        sudo tee "/etc/systemd/system/$s.service" >/dev/null
done
sudo systemctl daemon-reload
# reenable, not enable: drops the link to the old port's device after a change.
sudo systemctl reenable --quiet "${SERVICES[@]}"
if [[ -e $SERIAL_PORT ]]; then
    sudo systemctl restart "${SERVICES[@]}"
else
    # Restarting would wait 90 s for the port, then fail.
    sudo systemctl restart watering-web
    echo "    $SERIAL_PORT not found: the logger starts when the Arduino is plugged in"
fi

sleep 2
for s in "${SERVICES[@]}"; do
    echo "    $s: $(systemctl is-active "$s" || true)"
done
echo "Dashboard: http://$(hostname -I | awk '{print $1}'):5000"
echo "Logs:      journalctl -u watering-logger -u watering-web -f"
