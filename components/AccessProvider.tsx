"use client";

// The signed-in user's profile on the screen: which pages, Quick Register
// functions and windows they get, and which data is hidden. The server
// enforces pages, functions, other-users' entries and rates; hiding totals,
// profit and udhaar is on-screen only (see lib/access.ts).
import {setOperator} from "@/lib/operatorQueue";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { BUILTIN_PROFILES, MASK, OWNER_PERMS, effectivePerms, type FnKey, type HideKey, type PageKey, type Perms, type WinKey } from "@/lib/access";

interface AccessCtx {
  ready: boolean;
  isOwner: boolean;
  profileName: string;
  perms: Perms;
  page: (k: PageKey) => boolean;
  fn: (k: FnKey) => boolean;
  win: (k: WinKey) => boolean;
  hidden: (k: HideKey) => boolean;
  /** Shows `value`, or •••• when the profile hides this kind of data. */
  mask: (k: HideKey, value: string) => string;
}


const STRICT = effectivePerms(false, BUILTIN_PROFILES.find((p) => p.id === "counter")!.perms);

function build(ready: boolean, isOwner: boolean, profileName: string, perms: Perms): AccessCtx {
  return {
    ready, isOwner, profileName, perms,
    page: (k) => !!perms.pg[k],
    fn: (k) => !!perms.fn[k],
    win: (k) => !!perms.win[k],
    hidden: (k) => !!perms.hide[k],
    mask: (k, v) => (perms.hide[k] ? MASK : v),
  };
}

const Ctx = createContext<AccessCtx>(build(false, false, "", STRICT));
export const useAccess = () => useContext(Ctx);

export default function AccessProvider({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sessionOwner = (session?.user as any)?.role === "OWNER";
  const login = (session?.user as { username?: string } | undefined)?.username;
  useEffect(()=>{
    setOperator(login||"");
    window.dispatchEvent(new Event("outbox-change"));
    window.dispatchEvent(new Event("qr-queue"));
    return ()=>setOperator("");
  },[login]);
  const [live, setLive] = useState<AccessCtx & { login: string } | null>(null);

  useEffect(() => {
    if (status !== "authenticated" || !login || sessionOwner) { setLive(null); return; }
    let off = false;
    let revision = 0;
    const refresh = async () => {
      const id = ++revision;
      try {
        const r = await fetch("/api/access/me", { cache: "no-store" });
        const j = r.ok ? await r.json() : null;
        if (!off && revision === id) setLive(j?.data && !j.data.isOwner ? {
          ...build(true, false, j.data.profileName, j.data.perms), login,
        } : null);
      } catch { if (!off && revision === id) setLive(null); }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { off = true; window.removeEventListener("focus", refresh); };
  }, [status, login, sessionOwner]);

  const value = useMemo(() => {
    if (sessionOwner) return build(true, true, "Owner", OWNER_PERMS);
    if (login && live?.login === login) return live;
    return build(false, false, "", STRICT);
  }, [live, sessionOwner, login]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
