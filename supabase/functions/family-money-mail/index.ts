// Lets the daily email check put a password-protected statement in the private folder.
// Not for the app: it checks its own key from family_money_secret, so JWT checking is off here.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const same = async (a: string, b: string) => {
  const [x, y] = [await digest(a), await digest(b)];
  return x.reduce((d, v, i) => d | (v ^ y[i]), 0) === 0;
};

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("no", { status: 405 });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data } = await db.from("family_money_secret").select("key").single();
  if (!data?.key || !(await same(req.headers.get("x-family-money-key") ?? "", data.key))) return new Response("no", { status: 403 });
  const path = new URL(req.url).searchParams.get("path") ?? "";
  if (!/^[a-z0-9-]{1,100}\.pdf$/.test(path)) return new Response("bad path", { status: 400 });
  const body = new Uint8Array(await req.arrayBuffer());
  if (body.length > 12 * 1024 * 1024 || new TextDecoder().decode(body.slice(0, 5)) !== "%PDF-") return new Response("not a pdf", { status: 400 });
  const { error } = await db.storage.from("family-money").upload(path, body, { contentType: "application/pdf", upsert: true });
  return new Response(error ? "failed" : "ok", { status: error ? 500 : 200 });
});
