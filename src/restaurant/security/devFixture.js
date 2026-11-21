/** Local demo sign-in. A production build or hosted deploy cannot turn this on. */

export function devFixtureAllowed(env = process.env) {
  if (env.NODE_ENV === "production") return false;
  if (env.CONTEXT === "production") return false;
  if (env.NETLIFY === "true") return false;
  if (env.RESTAURANT_AUTH_MODE === "supabase") return false;
  return env.LOCAL_RESTAURANT_DEMO === "1";
}
