let loading;
let map;
let lines = [];

function loadGoogleMaps(key) {
  loading ??= new Promise((resolve, reject) => {
    window.onGoogleMapsReady = resolve;
    const script = document.createElement("script");
    const params = new URLSearchParams({ key, loading: "async", callback: "onGoogleMapsReady", v: "weekly" });
    script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
    script.onerror = () => {
      loading = undefined;
      reject(new Error("Google Maps failed to load."));
    };
    document.head.append(script);
  });
  return loading;
}

/** Draws the route, colored by what you'd meet on each part. */
export async function showMap(element, key, segments, onKeyRejected) {
  // Google calls this by name when it refuses the key, which can be after the map appears.
  window.gm_authFailure = onKeyRejected;
  await loadGoogleMaps(key);
  const { Map, Polyline } = await google.maps.importLibrary("maps");
  const { LatLngBounds, SymbolPath } = await google.maps.importLibrary("core");

  map ??= new Map(element, {
    colorScheme: "FOLLOW_SYSTEM",
    streetViewControl: false,
    mapTypeControl: false,
  });
  for (const line of lines) line.setMap(null);

  const route = segments.flatMap((s) => s.path);
  const end = { path: SymbolPath.CIRCLE, scale: 7, fillColor: "#fff", fillOpacity: 1, strokeColor: "#17212b", strokeOpacity: 1, strokeWeight: 3 };
  const dash = { path: "M 0,-1 0,1", strokeOpacity: 1, scale: 4 };
  lines = [
    new Polyline({ map, path: route, strokeColor: "#fff", strokeWeight: 10, zIndex: 0 }),
    ...segments.map(({ path, color, outlook }) =>
      outlook === "possible"
        ? new Polyline({ map, path, strokeColor: color, strokeOpacity: 0, icons: [{ icon: dash, repeat: "16px" }], zIndex: 2 })
        : new Polyline({ map, path, strokeColor: color, strokeWeight: outlook === "dry" ? 5 : 7, zIndex: outlook === "dry" ? 1 : 2 }),
    ),
    // The start and end circles.
    new Polyline({ map, path: route, strokeOpacity: 0, icons: [{ icon: end, offset: "0%" }, { icon: end, offset: "100%" }], zIndex: 3 }),
  ];

  const bounds = new LatLngBounds();
  for (const point of route) bounds.extend(point);
  map.fitBounds(bounds, 48);
}
