"""Settings shared by logger.py and app.py, read from environment variables.

The defaults suit running from the project folder on a PC. On the Pi, the
systemd services set these from /etc/watering.env (see deploy/).
"""

import os
from pathlib import Path

PROJECT_DIR = Path(__file__).resolve().parent

# SQLite database written by the logger and read by the web app.
DB_FILE = Path(os.environ.get("WATERING_DB", PROJECT_DIR / "watering.db"))

# Serial connection to the Arduino.
SERIAL_PORT = os.environ.get("WATERING_SERIAL_PORT", "/dev/ttyACM0")
BAUD_RATE = int(os.environ.get("WATERING_BAUD_RATE", "9600"))  # must match Serial.begin()
