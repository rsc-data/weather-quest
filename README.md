# weather-quest

Give it a Google Maps directions link and a departure time, and it tells you
when and where you'd hit rain or snow.

This is an early command-line version, made to prove the idea before building
the website.

## Try it

You need Node 22.18 or later.

```sh
npm run check-route -- "https://maps.app.goo.gl/..." --depart "2026-12-24 08:00"
```

For times that include traffic, create a file named `.env` containing
`GOOGLE_MAPS_API_KEY=your-key`, using a key with the Routes API enabled. Without a key it uses the OSRM demo server, which ignores
traffic and only works when the link contains coordinates.

## How it works

1. `src/maps-link.ts` reads the stops from the link.
2. A route provider (`src/google-routes.ts` or `src/osrm-routes.ts`) works out
   where you'd be at each moment.
3. A weather provider (`src/open-meteo.ts`) gives the forecast for each place at
   the time you'd be there.
4. `src/check-route.ts` joins them into wet stretches.

Providers share the interfaces in `src/types.ts`, so either can be swapped.

## Limits

- Google works out the route again from the stops, so it can differ from the one
  you picked if you chose an alternative route.
- The time you spend at stops isn't counted.
- Open-Meteo's free service is for non-commercial use only.

## Development

```sh
npm install
npm test
npm run typecheck
```

Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0).
