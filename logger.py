#!/usr/bin/env python3
"""Reads JSON lines from the Arduino over serial and stores them in SQLite.

Expected line format:
    {"sensor":1,"moisture":42,"pump":0}
"""

import json
import sqlite3
import time
from pathlib import Path

import serial  # pip install pyserial

# ---------- Settings ----------
SERIAL_PORT = "/dev/ttyACM0"   # change on the Pi if needed (ls /dev/ttyACM*)
BAUD_RATE = 9600               # must match Serial.begin() in the sketch
DB_FILE = Path(__file__).resolve().parent / "watering.db"
RECONNECT_DELAY_S = 5
# ------------------------------


def init_db():
    db = sqlite3.connect(DB_FILE)
    db.execute("PRAGMA journal_mode=WAL")  # lets the web app read while we write
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS readings (
            ts       INTEGER NOT NULL,   -- unix time (seconds)
            sensor   INTEGER NOT NULL,
            moisture REAL    NOT NULL,
            pump     INTEGER NOT NULL
        )
        """
    )
    db.execute("CREATE INDEX IF NOT EXISTS idx_readings_sensor_ts ON readings (sensor, ts)")
    db.commit()
    return db


def parse_line(raw):
    """Return (sensor, moisture, pump) or None if the line is invalid."""
    try:
        data = json.loads(raw)
        return int(data["sensor"]), float(data["moisture"]), int(data["pump"])
    except (ValueError, KeyError, TypeError):
        return None


def run(db):
    with serial.Serial(SERIAL_PORT, BAUD_RATE, timeout=2) as ser:
        print(f"Connected to {SERIAL_PORT} at {BAUD_RATE} baud")
        time.sleep(2)            # opening the port resets the Arduino
        ser.reset_input_buffer()

        while True:
            raw = ser.readline().decode("utf-8", errors="ignore").strip()
            if not raw:
                continue         # timeout, no data yet

            parsed = parse_line(raw)
            if parsed is None:
                print(f"Ignored invalid line: {raw!r}")
                continue

            sensor, moisture, pump = parsed
            db.execute(
                "INSERT INTO readings (ts, sensor, moisture, pump) VALUES (?, ?, ?, ?)",
                (int(time.time()), sensor, moisture, pump),
            )
            db.commit()
            print(f"sensor={sensor} moisture={moisture} pump={pump}")


def main():
    db = init_db()
    while True:
        try:
            run(db)
        except serial.SerialException as e:
            print(f"Serial error: {e} - retrying in {RECONNECT_DELAY_S}s")
            time.sleep(RECONNECT_DELAY_S)
        except KeyboardInterrupt:
            print("Stopped")
            break
    db.close()


if __name__ == "__main__":
    main()
