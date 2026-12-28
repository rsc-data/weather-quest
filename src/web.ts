import { optionsFromEnv } from "./options.ts";
import { createApp } from "./server.ts";

const port = Number(process.env.PORT ?? 3000);

// Only this computer can reach it, so there's no sign-in here. The online copy has one.
createApp(optionsFromEnv()).listen(port, "127.0.0.1", () => {
  console.log(`WeatherQuest is running at http://localhost:${port}`);
  if (!process.env.GOOGLE_MAPS_API_KEY) console.log("No GOOGLE_MAPS_API_KEY set, so times ignore traffic.");
  if (!process.env.GOOGLE_MAPS_BROWSER_KEY) console.log("No GOOGLE_MAPS_BROWSER_KEY set, so there's no map.");
});
