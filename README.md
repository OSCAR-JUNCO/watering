# Watering

Automatic plant watering with an Arduino.

The Arduino reads soil moisture sensors, switches the watering pump on and off, and sends its readings over the serial port. On the computer side, the project has two parts:

- **Logger** (`logger.py`): reads the readings from the serial port and stores them in a SQLite database.
- **Dashboard** (`app.py`): a small Flask web page showing the current moisture and pump state of each sensor, with a chart of their history.

## Run on a PC

Needs Python 3.10 or later. From the project folder:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Then, in two terminals (with the venv activated):

```bash
python logger.py           # reads the Arduino, writes watering.db in the project folder
flask --app app run        # dashboard on http://127.0.0.1:5000
```

The dashboard works without the logger, showing what is already in the database.

## Install on the Raspberry Pi

The logger and the dashboard run as two systemd services: they start at boot and restart if they crash.

```bash
sudo apt install git python3-venv
git clone git@github.com:OSCAR-JUNCO/watering.git
cd watering
git checkout v0.2.0        # the version to install
./deploy/install.sh
```

Run it as your normal user: it asks for `sudo` when needed. The dashboard is then on `http://<pi-address>:5000`.

### Update or roll back

```bash
cd watering
git fetch --tags
git checkout v0.3.0        # or an older tag to roll back
./deploy/install.sh
```

The database is not touched by an update.

### Settings

Edit `/etc/watering.env` (serial port, baud rate, dashboard port, database location), then:

```bash
sudo systemctl restart watering-logger watering-web
```

After changing `WATERING_SERIAL_PORT`, run `./deploy/install.sh` again instead: the logger starts only once that port exists (at boot it waits for the Arduino, and it starts again when the Arduino is plugged back in), and the installer is what points it at the new port.

Defaults: Arduino on `/dev/ttyACM0` at 9600 baud, dashboard on port 5000, database in `/var/lib/watering/watering.db`.

### Logs and status

```bash
systemctl status watering-logger watering-web
journalctl -u watering-logger -u watering-web -f
```
