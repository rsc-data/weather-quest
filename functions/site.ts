import type { Config, Context } from "@netlify/functions";
import { optionsFromEnv } from "../src/options.ts";
import { handleRequest } from "../src/server.ts";
import { turnAway } from "../src/sign-in.ts";

const options = optionsFromEnv();

export default async (req: Request, context: Context) =>
  turnAway(context.user, process.env.ALLOWED_EMAIL) ?? handleRequest(req, options);

// Every address goes through here, pages included, so nothing skips the sign-in.
export const config: Config = { path: "/*" };
