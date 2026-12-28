import { redirectToSignIn } from "@netlify/access";

/**
 * Returns the response that turns a visitor away, or null when they may come in.
 * Netlify checks the sign-in itself, so `user` can be trusted.
 */
export function turnAway(user: { email?: string } | undefined, allowedEmail: string | undefined): Response | null {
  const allowed = normalize(allowedEmail);
  // With no address set, nobody gets in.
  if (!allowed) return refuse("WeatherQuest is locked. Set ALLOWED_EMAIL in Netlify, then deploy again.");
  if (!user) return redirectToSignIn();
  if (normalize(user.email) !== allowed) return refuse("This Netlify account can't use WeatherQuest.");
  return null;
}

const normalize = (email = "") => email.trim().toLowerCase();

function refuse(message: string): Response {
  return new Response(message, {
    status: 403,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
