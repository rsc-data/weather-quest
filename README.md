# weather-quest

Give it a Google Maps directions link and a departure time, and it tells you
when and where you'd hit rain or snow.

It runs on your own computer, or on Netlify with a sign-in that lets in one person.

## Try it

You need Node 22.18 or later.

```sh
npm start
```

Then open http://localhost:3000, paste a directions link, and pick when you're
leaving. There's also a command-line version:

```sh
npm run check-route -- "https://maps.app.goo.gl/..." --depart "2026-12-24 08:00"
```

## Google keys

Both are optional, and go in a file named `.env`:

```
GOOGLE_MAPS_API_KEY=your-routes-key
GOOGLE_MAPS_BROWSER_KEY=your-map-key
```

- `GOOGLE_MAPS_API_KEY` needs the Routes API and gives times that include traffic.
  It stays on the server. Without it, routes come from the OSRM demo server, which
  ignores traffic and only works when the link contains coordinates.
- `GOOGLE_MAPS_BROWSER_KEY` needs the Maps JavaScript API and shows the map. Anyone
  who opens the page can see this key, so use a separate one and restrict it to
  your website's address.

## Put it online

`netlify.toml` holds the settings, so importing the repository in
[Netlify](https://app.netlify.com/start) is enough. Leave the build command empty,
and add these environment variables for the Production context:

- `ALLOWED_EMAIL`: the email of the Netlify account that may use the site. Until
  it's set, the site turns everyone away.
- `GOOGLE_MAPS_API_KEY` and `GOOGLE_MAPS_BROWSER_KEY`, as above. Add the site's
  `netlify.app` address to the browser key's allowed websites.

Deploy again after changing any of them. Every page and address needs a
[Netlify sign-in](https://docs.netlify.com/manage/security/secure-access-to-sites/team-login-for-routes/),
which lasts an hour. As a second lock, set the project to private under
Project configuration > General > Visitor access.

## How it works

1. `src/maps-link.ts` reads the stops from the link.
2. A route provider (`src/google-routes.ts` or `src/osrm-routes.ts`) works out
   where you'd be at each moment.
3. A weather provider (`src/open-meteo.ts`) gives the forecast for each place at
   the time you'd be there.
4. `src/check-route.ts` joins them into wet stretches, and
   `src/describe-report.ts` puts those into words.
5. `src/server.ts` serves the page in `public/` and the `/api/check` address behind it.
6. Online, `functions/site.ts` runs the same code, and `src/sign-in.ts` decides who
   gets in.

The forecast amount and the chance of precipitation come from different weather
models. A stretch counts as wet when both agree, and as "possible" when only one
is high.

Providers share the interfaces in `src/types.ts`, so either can be swapped.

## Limits

- Google works out the route again from the stops, so it can differ from the one
  you picked if you chose an alternative route.
- The time you spend at stops isn't counted.
- Place names cover the US only.
- Open-Meteo's free service is for non-commercial use only. It limits requests per
  internet address, and Netlify's addresses are shared with other sites, so the
  online copy may be refused even when you've barely used it.

## Development

```sh
npm install
npm test
npm run typecheck
```

Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0). Place names
in `data/us-places.json` from [GeoNames](https://www.geonames.org/) (CC BY 4.0),
limited to US places with at least 5,000 people.
