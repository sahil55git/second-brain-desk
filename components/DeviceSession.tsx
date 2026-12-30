"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import { isIdle, minutes } from "@/lib/systemReview";
export default function DeviceSession() {
  const { data, status } = useSession();
  const signingIn = usePathname() === "/login";
  const login = (data?.user as { username?: string } | undefined)?.username;
  useEffect(() => {
    if (signingIn || !login || status !== "authenticated") return;
    let active = true,
      timeout = 0,
      last = Date.now(),
      closing = false;
    const stop = () => {
      if (closing || !active) return;
      closing = true;
      const lock = document.createElement("dialog");
      lock.style.cssText =
        "position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;background:#112b32;color:white;padding:10vw;z-index:9000";
      lock.oncancel = (e) => e.preventDefault();
      lock.textContent =
        "Session locked. Reconnect to sign in. / ಮತ್ತೆ ಲಾಗಿನ್ ಮಾಡಿ ";
      const retry = document.createElement("button");
      retry.textContent = "↻ Retry / ಮರುಪ್ರಯತ್ನಿಸಿ";
      const logout = () => {
        retry.disabled = true;
        void signOut({ callbackUrl: "/login" }).catch(() => {
          retry.disabled = false;
        });
      };
      retry.onclick = logout;
      lock.append(retry);
      document.body.append(lock);
      lock.showModal();
      window.addEventListener("online", logout, { once: true });
      logout();
    };
    const check = () => {
      if (isIdle(last, Date.now(), timeout)) stop();
    };
    const input = () => {
      check();
      last = Date.now();
    };
    const poll = async () => {
      check();
      if (document.hidden || !navigator.onLine || closing) return;
      try {
        const r = await fetch("/api/access/health", {
          cache: "no-store",
          redirect: "error",
        });
        if (!active) return;
        if (r.status === 401) {
          location.replace("/login?off=1");
          return;
        }
        if (r.ok) {
          timeout = minutes((await r.json()).timeout) ?? 0;
          check();
        }
      } catch {
        /* Network interruptions must not discard the local queue. */
      }
    };
    const sent = new Map<string, number>();
    const report = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const code = typeof detail === "string" ? detail : detail?.code;
      if (
        !navigator.onLine ||
        !code ||
        Date.now() - (sent.get(code) || 0) < 60000
      )
        return;
      sent.set(code, Date.now());
      void fetch("/api/access/health", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, duration: detail?.duration }),
      }).catch(() => {});
    };
    const idle = setInterval(check, 1000),
      timer = setInterval(poll, 60000);
    void poll();
    document.addEventListener("visibilitychange", poll);
    const fault=()=>report(new CustomEvent("desk-event",{detail:"App error"}));
    window.addEventListener("error",fault);
    window.addEventListener("unhandledrejection",fault);
    window.addEventListener("desk-event", report);
    window.addEventListener("pointerdown", input, true);
    window.addEventListener("keydown", input, true);
    return () => {
      active = false;
      clearInterval(idle);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
      window.removeEventListener("error",fault);
      window.removeEventListener("unhandledrejection",fault);
      window.removeEventListener("desk-event", report);
      window.removeEventListener("pointerdown", input, true);
      window.removeEventListener("keydown", input, true);
    };
  }, [login, status, signingIn]);
  return null;
}
