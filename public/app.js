import { showMap } from "/map.js";

/** Colors for the trip strip and the map. */
const KINDS = {
  rain: { label: "Rain", color: "#1f7ae0" },
  mixed: { label: "Rain and snow", color: "#0f9d8a" },
  snow: { label: "Snow", color: "#a45ee5" },
  "freezing rain": { label: "Freezing rain", color: "#e0367c" },
  possible: { label: "Possible", color: "#1f7ae0" },
  dry: { label: "Dry", color: "var(--dry)" },
};

const $ = (id) => document.getElementById(id);
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const config = fetch("/api/config").then((r) => r.json()).catch(() => ({}));

const QUARTER_HOUR = 15 * 60_000;
$("depart").value = toLocalInput(new Date(Math.ceil(Date.now() / QUARTER_HOUR) * QUARTER_HOUR));

$("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.submitter ?? $("form").querySelector("button");
  button.disabled = true;
  $("error").textContent = "";
  $("result").hidden = true;
  $("map").hidden = true;
  $("status").textContent = "Checking the forecast along your route…";
  try {
    render(await check());
  } catch (error) {
    $("error").textContent = error.message;
  } finally {
    $("status").textContent = "";
    button.disabled = false;
  }
});

async function check() {
  const departAt = new Date($("depart").value);
  // A time that slipped by while the page was open means "now".
  const justPassed = departAt < Date.now() && Date.now() - departAt < QUARTER_HOUR;
  let response;
  try {
    response = await fetch("/api/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        link: $("link").value,
        departAt: justPassed ? undefined : departAt.toISOString(),
        timeZone,
      }),
    });
  } catch {
    throw new Error("Couldn't reach WeatherQuest. Reload the page and try again.");
  }
  if (response.status === 401) throw new Error("Your sign-in ran out. Reload the page to sign in again.");
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
}

function render(report) {
  $("headline").textContent = report.headline;
  $("summary").textContent = report.summary;

  const segments = report.segments.map((segment) => ({
    ...segment,
    ...KINDS[segment.kind ?? segment.outlook],
  }));
  $("strip").replaceChildren(
    ...segments.map(({ outlook, color, startSeconds, endSeconds }) => {
      const part = document.createElement("span");
      part.className = outlook;
      part.style.setProperty("--color", color);
      part.style.flex = `${endSeconds - startSeconds} 0 0`;
      return part;
    }),
  );
  const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
  $("strip-start").textContent = clock.format(new Date(report.departAt));
  $("strip-end").textContent = clock.format(new Date(report.arriveAt));

  const shown = new Map(segments.map((s) => [s.label, s]));
  $("legend").replaceChildren(
    ...[...shown.values()].map(({ label, color, outlook }) => {
      const item = document.createElement("li");
      item.className = outlook;
      item.style.setProperty("--color", color);
      item.textContent = label;
      return item;
    }),
  );
  $("stretches").replaceChildren(
    ...report.stretches.map(({ title, detail }) => {
      const item = document.createElement("li");
      const heading = document.createElement("strong");
      heading.textContent = title;
      const text = document.createElement("span");
      text.textContent = detail;
      item.append(heading, text);
      return item;
    }),
  );
  $("notes").replaceChildren(
    ...report.notes.map((note) => Object.assign(document.createElement("li"), { textContent: note })),
  );
  $("sources").replaceChildren(
    `Route from ${report.routeSource}. Weather from `,
    link("Open-Meteo", "https://open-meteo.com/"),
    ". Place names from ",
    link("GeoNames", "https://www.geonames.org/"),
    ".",
  );
  $("result").hidden = false;
  $("headline").focus();
  drawMap(segments);
}

async function drawMap(segments) {
  const { mapsBrowserKey } = await config;
  if (!mapsBrowserKey) return;
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const colored = segments.map((s) => (s.outlook === "dry" ? { ...s, color: dark ? "#b3bec7" : "#5b6873" } : s));
  $("map").hidden = false;
  try {
    await showMap($("map"), mapsBrowserKey, colored, () => {
      hideMap("Google refused the map key. Check that GOOGLE_MAPS_BROWSER_KEY allows this website.");
    });
  } catch (error) {
    console.error(error);
    hideMap("The map didn't load, but the forecast here is complete.");
  }
}

function hideMap(message) {
  $("map").hidden = true;
  $("error").textContent = message;
}

function link(text, href) {
  return Object.assign(document.createElement("a"), { textContent: text, href });
}

/** The format a datetime-local input needs, in this computer's time zone. */
function toLocalInput(date) {
  return new Date(date - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
