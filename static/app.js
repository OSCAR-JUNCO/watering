// @ts-check

/**
 * @typedef {object} Latest
 * @property {number} ts        Unix time (seconds)
 * @property {number} moisture  0-100 %
 * @property {number} pump      0 = off, 1 = on
 */

/** @typedef {[ts: number, moisture: number, pump: number]} Point */

/**
 * @typedef {object} SensorData
 * @property {Latest} latest
 * @property {Point[]} points
 */

/**
 * Response of GET /api/readings.
 * @typedef {object} ReadingsResponse
 * @property {number} now       Server unix time (seconds)
 * @property {number} hours
 * @property {number} bucket_s  Seconds averaged into one point
 * @property {Record<string, SensorData>} sensors  Keyed by sensor id
 */

/** @typedef {{ x: number, y: number | null }} XY  y = null breaks the line */

/**
 * The part of the Chart.js API used here. Chart.js is loaded as a global
 * from the CDN in index.html, so this file has no import to take types from.
 * @typedef {object} ChartInstance
 * @property {{ datasets: { data: XY[] }[] }} data
 * @property {{ scales: { x: { min?: number, max?: number } } }} options
 * @property {(mode?: string) => void} update
 */

/** @type {new (canvas: HTMLCanvasElement, config: object) => ChartInstance} */
const Chart = /** @type {any} */ (globalThis).Chart;

const REFRESH_MS = 30_000;
const STALE_AFTER_S = 5 * 60;

/**
 * Typed querySelector that fails loudly if the element is missing.
 * @template {Element} T
 * @param {ParentNode} root
 * @param {string} selector
 * @param {new () => T} type
 * @returns {T}
 */
function $(root, selector, type) {
  const el = root.querySelector(selector);
  if (!(el instanceof type)) throw new Error(`Missing element: ${selector}`);
  return el;
}

const sensorsEl = $(document, "#sensors", HTMLElement);
const statusEl = $(document, "#status", HTMLElement);
const cardTemplate = $(document, "#sensor-card", HTMLTemplateElement);
const rangeButtons = /** @type {NodeListOf<HTMLButtonElement>} */ (
  document.querySelectorAll(".range button")
);

/**
 * @typedef {object} Card
 * @property {HTMLElement} moisture
 * @property {HTMLElement} pump
 * @property {HTMLElement} age
 * @property {ChartInstance} chart
 */

/** @type {Map<string, Card>} */
const cards = new Map();

let hours = 24;

/**
 * @param {string} name  CSS custom property, e.g. "--line"
 * @returns {string}
 */
function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/**
 * @param {number} ms
 * @returns {string}
 */
function formatTick(ms) {
  const d = new Date(ms);
  return hours > 24
    ? d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" })
    : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/**
 * @param {number} seconds
 * @returns {string}
 */
function formatAge(seconds) {
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86400)} days ago`;
}

/**
 * @param {string} id
 * @returns {Card}
 */
function createCard(id) {
  const fragment = /** @type {DocumentFragment} */ (cardTemplate.content.cloneNode(true));
  $(fragment, ".name", HTMLElement).textContent = `Sensor ${id}`;
  const canvas = $(fragment, "canvas", HTMLCanvasElement);
  const moisture = $(fragment, ".moisture", HTMLElement);
  const pump = $(fragment, ".pump", HTMLElement);
  const age = $(fragment, ".age", HTMLElement);

  // Insert into the page before creating the chart: Chart.js needs the canvas
  // to be in a document with a window (template content has none).
  sensorsEl.append(fragment);

  /** @type {Card} */
  const card = {
    moisture,
    pump,
    age,
    chart: new Chart(canvas, {
      type: "line",
      data: {
        datasets: [
          {
            label: "Moisture %",
            data: [],
            borderColor: cssVar("--line"),
            borderWidth: 2,
            pointRadius: 0,
            tension: 0.2,
          },
          {
            // Pump state drawn as a shaded band: 100 when on, 0 when off.
            label: "Pump",
            data: [],
            stepped: true,
            fill: "origin",
            borderWidth: 0,
            pointRadius: 0,
            backgroundColor: cssVar("--pump") + "33",
          },
        ],
      },
      options: {
        animation: false,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              /** @param {{ parsed: XY }[]} items */
              title: (items) => new Date(items[0].parsed.x).toLocaleString(),
              /** @param {{ datasetIndex: number, parsed: XY }} item */
              label: (item) =>
                item.datasetIndex === 0
                  ? `Moisture: ${item.parsed.y}%`
                  : `Pump: ${(item.parsed.y ?? 0) > 0 ? "on" : "off"}`,
            },
          },
        },
        scales: {
          x: {
            type: "linear",
            ticks: { maxTicksLimit: 6, callback: formatTick },
          },
          y: { min: 0, max: 100, ticks: { stepSize: 25 } },
        },
      },
    }),
  };

  return card;
}

/**
 * Map points to chart data, inserting a null where readings are missing for
 * more than 3 buckets, so the chart shows a gap instead of a straight line.
 * @param {Point[]} points
 * @param {number} bucketS
 * @param {(point: Point) => number} value
 * @returns {XY[]}
 */
function withGaps(points, bucketS, value) {
  /** @type {XY[]} */
  const out = [];
  points.forEach((point, i) => {
    const prev = points[i - 1];
    if (prev && point[0] - prev[0] > 3 * bucketS) {
      out.push({ x: (prev[0] + bucketS) * 1000, y: null });
    }
    out.push({ x: point[0] * 1000, y: value(point) });
  });
  return out;
}

/**
 * @param {Card} card
 * @param {SensorData} sensor
 * @param {number} now      Unix time (seconds)
 * @param {number} bucketS  Seconds per point
 */
function updateCard(card, sensor, now, bucketS) {
  const { latest, points } = sensor;
  const age = now - latest.ts;

  card.moisture.textContent = latest.moisture.toFixed(0);
  card.pump.textContent = latest.pump ? "Pump ON" : "Pump off";
  card.pump.classList.toggle("on", latest.pump === 1);
  card.age.textContent = `Last reading ${formatAge(age)}`;
  card.age.classList.toggle("stale", age > STALE_AFTER_S);

  const [moistureSet, pumpSet] = card.chart.data.datasets;
  moistureSet.data = withGaps(points, bucketS, ([, moisture]) => moisture);
  pumpSet.data = withGaps(points, bucketS, ([, , pump]) => (pump ? 100 : 0));
  card.chart.options.scales.x.min = (now - hours * 3600) * 1000;
  card.chart.options.scales.x.max = now * 1000;
  card.chart.update();
}

async function refresh() {
  try {
    const response = await fetch(`/api/readings?hours=${hours}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    /** @type {ReadingsResponse} */
    const data = await response.json();

    const ids = Object.keys(data.sensors).sort((a, b) => Number(a) - Number(b));
    for (const id of ids) {
      let card = cards.get(id);
      if (!card) {
        card = createCard(id);
        cards.set(id, card);
      }
      updateCard(card, data.sensors[id], data.now, data.bucket_s);
    }

    statusEl.textContent = `Updated ${new Date().toLocaleTimeString()}`;
    statusEl.classList.remove("error");
  } catch (err) {
    statusEl.textContent = `Update failed: ${err instanceof Error ? err.message : err}`;
    statusEl.classList.add("error");
  }
}

for (const button of rangeButtons) {
  button.addEventListener("click", () => {
    hours = Number(button.dataset.hours);
    for (const b of rangeButtons) b.setAttribute("aria-pressed", String(b === button));
    refresh();
  });
}

refresh();
setInterval(refresh, REFRESH_MS);
