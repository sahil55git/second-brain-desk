// Route protection (erp-architecture-plan.md, Phase 1). Runs on every
// request except the excluded matcher paths below. Unauthenticated
// requests are redirected to /login; unauthenticated + no users yet is
// redirected to /setup instead (first-run bootstrap). STAFF sessions are
// redirected away from Owner-only pages (Settings) — this is a UX
// convenience only, NOT the real access boundary: every Owner-only API
// route must also check the session's role server-side, since middleware
// can't be trusted as the sole gate (see lib/auth.ts's header comment).
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { pathAllowed, type Perms } from "@/lib/access";
import { internalKey } from "@/lib/accessKey";

const OWNER_ONLY_PATHS = ["/api/reports/system","/api/reports/command","/api/reports/operations","/owner-offline/", "/settings", "/reports", "/records", "/insights", "/command", "/ask", "/rules", "/api/audit", "/gst", "/api/gst"];

// Profiles live in the database, which the edge cannot reach, so we ask a small
// internal route and remember the answer for a few seconds per login.
type Entry = { at: number; v: { active: boolean; isOwner: boolean; perms: Perms } | null };
const cache = new Map<string, Entry>();
const TTL_MS = 15_000;

async function lookup(req: NextRequest, username: string, sessionId:string): Promise<Entry["v"]> {
  const cacheKey=JSON.stringify([username,sessionId]);
  const hit = cache.get(cacheKey);
  if (req.method === "GET" && hit && Date.now() - hit.at < TTL_MS) return hit.v;
  let v: Entry["v"] = null;
  try {
    const key = await internalKey();
    if (!key) return null;
    const res = await fetch(new URL(`/api/access/internal?u=${encodeURIComponent(username)}`, req.url), { cache: "no-store", headers: { "x-access-key": key,"x-desk-login":sessionId } });
    if (res.ok) v = ((await res.json()) as { data: Entry["v"] }).data;
  } catch {
    v = null;
  }
  if (v) cache.set(cacheKey, { at: Date.now(), v });
  return v;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // The internal check route is called by this very middleware (without a login):
  // it guards itself with a secret header, so let it through before anything else.
  if (pathname.startsWith("/api/access/internal")) return NextResponse.next();

  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });

  if (!token) {
    if(pathname.startsWith("/api/"))return NextResponse.json({error:"Sign in again."},{status:401});
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("callbackUrl", pathname + req.nextUrl.search); // keep ?query so old barrel QR links still land on the barrel
    return NextResponse.redirect(loginUrl);
  }

  const isApi = pathname.startsWith("/api/");
  const deny = (msg: string) =>
    isApi ? NextResponse.json({ error: msg }, { status: 403 }) : NextResponse.redirect(new URL("/", req.url));

  const operator=req.headers.get("x-desk-operator");
  if(operator&&operator!==encodeURIComponent(String(token.username||"")))return NextResponse.json({error:"Sign in as the original operator."},{status:401});
  if (token.role === "OWNER") return NextResponse.next();

  if (OWNER_ONLY_PATHS.some((p) => pathname.startsWith(p))) return deny("Owner access required.");

  // Staff: their profile decides which pages (and the APIs behind them) they may open.
  const a = await lookup(req, String(token.username || token.name || ""),String(token.deskLogin||""));
  if (a && !a.active) {
    return isApi
      ? NextResponse.json({ error: "Session closed or waiting for owner approval." }, { status: 401 })
      : NextResponse.redirect(new URL("/login?off=1", req.url));
  }
  if (!a || a.isOwner) {
    return isApi ? NextResponse.json({ error: "Access unavailable. Please retry." }, { status: 503 })
      : new NextResponse("Unable to confirm your access. Please refresh.", { status: 503 });
  }
  if (!pathAllowed(a.perms, pathname)) return deny("Your profile does not include this page.");
  return NextResponse.next();
}

export const config = {
  // Everything except: NextAuth's own API routes, the login/setup pages
  // and their APIs, and Next.js internals/static assets.
  matcher: [
    "/((?!api/auth|api/setup|api/scale-ticks/ingest|api/print-jobs/agent|api/device/summary|api/bot/telegram|api/bot/discord|api/bot/cron|api/wa|login|setup|_next/static|_next/image|favicon.ico|manifest.webmanifest|counter.webmanifest|mill.webmanifest|mill-counter.webmanifest|icons/|print-helper/).*)",
  ],
};
