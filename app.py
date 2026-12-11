#!/usr/bin/env python3
"""Small web dashboard for the watering logger.

Reads the database written by logger.py (read-only). See README.md to run it.
"""

import sqlite3
import time
from contextlib import closing

from flask import Flask, abort, jsonify, render_template, request

from config import DB_FILE

MAX_POINTS = 300          # max chart points per sensor (older data is averaged)
MAX_HOURS = 24 * 31

app = Flask(__name__)


def get_db():
    # Read-only: the web app can never lock or modify the logger's database.
    return sqlite3.connect(f"file:{DB_FILE}?mode=ro", uri=True)


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/readings")
def readings():
    hours = request.args.get("hours", default=24, type=float)
    sensor = request.args.get("sensor", type=int)
    if not 0 < hours <= MAX_HOURS:
        abort(400, f"hours must be between 0 and {MAX_HOURS}")

    now = int(time.time())
    since = now - int(hours * 3600)
    bucket = max(1, int(hours * 3600 / MAX_POINTS))  # seconds per chart point

    sensor_filter = "AND sensor = ?" if sensor is not None else ""
    sensor_args = (sensor,) if sensor is not None else ()

    if not DB_FILE.exists():  # logger has not written anything yet
        return jsonify({"now": now, "hours": hours, "bucket_s": bucket, "sensors": {}})

    with closing(get_db()) as db:
        # Downsampled history: average moisture per bucket, pump ON if it ran at all.
        rows = db.execute(
            f"""
            SELECT sensor, (ts / ?) * ? AS t, AVG(moisture), MAX(pump)
            FROM readings
            WHERE ts >= ? {sensor_filter}
            GROUP BY sensor, t
            ORDER BY sensor, t
            """,
            (bucket, bucket, since, *sensor_args),
        ).fetchall()

        # Latest raw reading per sensor (even if older than the time window).
        latest = db.execute(
            f"""
            SELECT sensor, ts, moisture, pump
            FROM readings r
            WHERE ts = (SELECT MAX(ts) FROM readings WHERE sensor = r.sensor)
            {sensor_filter}
            GROUP BY sensor
            """,
            sensor_args,
        ).fetchall()

    sensors = {}
    for s, ts, moisture, pump in latest:
        sensors[str(s)] = {
            "latest": {"ts": ts, "moisture": moisture, "pump": pump},
            "points": [],
        }
    for s, t, moisture, pump in rows:
        sensors[str(s)]["points"].append([t, round(moisture, 1), pump])

    return jsonify({"now": now, "hours": hours, "bucket_s": bucket, "sensors": sensors})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
