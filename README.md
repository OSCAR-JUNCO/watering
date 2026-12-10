# Watering

Automatic plant watering with an Arduino.

The Arduino reads soil moisture sensors, switches the watering pump on and off, and sends its readings over the serial port. On the computer side, the project has two parts:

- **Logger** (`logger.py`): reads the readings from the serial port and stores them in a SQLite database.
- **Dashboard** (`app.py`): a small Flask web page showing the current moisture and pump state of each sensor, with a chart of their history.
