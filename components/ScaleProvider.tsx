"use client";

import {recordEvent} from "@/lib/deviceLog";
import { bridgeNeedsRestart } from "@/lib/deviceChecks";
import { retryDelay, DEAD_MS } from "@/lib/scaleLink";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useBtScale, type BtScaleApi } from "@/components/scale/useBtScale";

export type ScaleReading = {
  scale_source: string;
  weight: number;
  unit?: string;
  stable?: boolean;
  /** checked by a person and live: a weight may be taken by hand even while moving */
  trusted?: boolean;
  receivedAt: number;
};

export type ScaleStatus = { state: string; detail: string; receivedAt: number };

type ScaleContextValue = {
  readings: Record<string, ScaleReading>;
  statuses: Record<string, ScaleStatus>;
  /** a scale is reachable: the Windows bridge, or this device's own Bluetooth scale */
  connected: boolean;
  /** the Windows bridge alone (Live Scales page) */
  bridgeConnected: boolean;
  /** the Bluetooth scale on this phone / computer */
  bt: BtScaleApi;
  socketUrl: string;
  selectedScale: string;
  selectedReading: ScaleReading | null;
  setSocketUrl: (url: string) => void;
  setSelectedScale: (source: string) => void;
  reconnect: () => void;
};

const ScaleContext = createContext<ScaleContextValue | null>(null);
const DEFAULT_URL = "ws://127.0.0.1:8765";
const TANK_SOURCE = "SI850-KARADI";

export function ScaleProvider({ children }: { children: React.ReactNode }) {
  const [readings, setReadings] = useState<Record<string, ScaleReading>>({});
  const [statuses, setStatuses] = useState<Record<string, ScaleStatus>>({});
  const [bridgeConnected, setConnected] = useState(false);
  const bt = useBtScale();
  const [socketUrl, setSocketUrlState] = useState(DEFAULT_URL);
  const [selectedScale, setSelectedScaleState] = useState("");
  const [generation, setGeneration] = useState(0);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTankSample = useRef(0);

  useEffect(() => {
    const savedUrl = window.localStorage.getItem("scaleBridgeUrl");
    const savedScale = window.localStorage.getItem("selectedScaleSource");
    if (savedUrl) setSocketUrlState(savedUrl);
    if (savedScale) setSelectedScaleState(savedScale);
  }, []);

  useEffect(() => {
    let wasOpen=false, interrupted=false;
    let closed = false, attempt=0,lastPacket=Date.now();
    const retry=()=>{
      if(closed)return;
      if(wasOpen){recordEvent("Bridge interrupted");interrupted=true;wasOpen=false}
      setConnected(false);
      setReadings(prev=>Object.keys(prev).length?{}:prev);
      setStatuses(prev=>Object.keys(prev).length?{}:prev);
      if(retryRef.current)clearTimeout(retryRef.current);
      retryRef.current=setTimeout(connect,retryDelay(++attempt,Math.random()));
    };
    let ws: WebSocket | null = null;
    const connect = () => {
      if (closed) return;
      try {
        const socket=new WebSocket(socketUrl);
        ws=socket;
        lastPacket=Date.now();
        ws.onopen = () => { if(!closed&&socket===ws){if(interrupted)recordEvent("Bridge restored");interrupted=false;wasOpen=true;lastPacket=Date.now();setConnected(true)} };
        ws.onmessage = (event) => {
          if(closed||socket!==ws)return;
          try {
            const packet = JSON.parse(String(event.data));
            lastPacket=Date.now();attempt=0;
            const source = String(packet.scale_source || "").trim();
            if (packet.event === "scale_status") {
              if (source) setStatuses(prev => ({ ...prev, [source]: {
                state: String(packet.state || "unknown"), detail: String(packet.detail || "").slice(0, 200), receivedAt: Date.now(),
              } }));
              return;
            }
            const weight = Number(packet.weight);
            if (!source || !["number","string"].includes(typeof packet.weight) || !String(packet.weight).trim() || !Number.isFinite(weight)) return;
            const reading: ScaleReading = {
              scale_source: source,
              weight,
              unit: typeof packet.unit === "string" ? packet.unit : "kg",
              stable: packet.stable !== false,
              receivedAt: Date.now(),
            };
            setReadings((prev) => ({ ...prev, [source]: reading }));
            if (source === TANK_SOURCE && Date.now() - lastTankSample.current >= 60000) {
              lastTankSample.current = Date.now();
              void fetch("/api/tank", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ type: "reading", source, weightKg: weight }),
              }).then((response) => { if (!response.ok) lastTankSample.current = 0; })
                .catch(() => { lastTankSample.current = 0; });
            }
            setSelectedScaleState((current) => {
              if (current) return current;
              window.localStorage.setItem("selectedScaleSource", source);
              return source;
            });
          } catch {
            // Ignore malformed bridge packets; never push them into money/stock fields.
          }
        };
        ws.onerror = () => {if(!closed&&socket===ws)socket.close()};
        ws.onclose = () => {if(!closed&&socket===ws){ws=null;retry()}};
      } catch {retry()}
    };
    const resume=()=>{
      if(closed||document.hidden)return;
      if(ws?.readyState===WebSocket.CONNECTING && Date.now()-lastPacket<=DEAD_MS)return;
      if(!bridgeNeedsRestart(ws?.readyState===WebSocket.OPEN,lastPacket,Date.now()))return;
      if(retryRef.current)clearTimeout(retryRef.current);
      const old=ws;ws=null;old?.close();
      setReadings({});setStatuses({});setConnected(false);
      connect();
    };
    document.addEventListener("visibilitychange",resume);
    window.addEventListener("online",resume);
    const watchdog=window.setInterval(()=>{
      if(ws?.readyState===WebSocket.CONNECTING&&Date.now()-lastPacket>DEAD_MS)ws.close();
    },DEAD_MS);
    setConnected(false);setReadings({});setStatuses({});
    connect();
    return () => {
      closed = true;
      document.removeEventListener("visibilitychange",resume);
      window.removeEventListener("online",resume);
      clearInterval(watchdog);
      if (retryRef.current) clearTimeout(retryRef.current);
      ws?.close();
    };
  }, [socketUrl, generation]);

  const setSocketUrl = useCallback((url: string) => {
    const clean = url.trim() || DEFAULT_URL;
    window.localStorage.setItem("scaleBridgeUrl", clean);
    setSocketUrlState(clean);
  }, []);
  const setSelectedScale = useCallback((source: string) => {
    window.localStorage.setItem("selectedScaleSource", source);
    setSelectedScaleState(source);
  }, []);
  // The Bluetooth scale joins the same list as the bridge's scales, so every desk that fills a
  // weight from "the selected scale" works with it unchanged. Until the owner has checked it
  // against the scale's own display it is monitoring only (stable: false = no automatic entry).
  const btSource = bt.source;
  const btLive = bt.live;
  const btChecked = bt.checked;
  const btOn = bt.state.status === "live";
  const allReadings = useMemo(() => {
    if (!btSource || !btLive) return readings;
    const r: ScaleReading = { scale_source: btSource, weight: btLive.weightKg, unit: "kg", stable: btOn && btChecked && btLive.steady, trusted: btOn && btChecked, receivedAt: btLive.at };
    return { ...readings, [btSource]: r };
  }, [readings, btSource, btLive, btChecked, btOn]);
  useEffect(() => {
    // the first scale seen on a device becomes the selected one (same rule as the bridge's)
    if (btSource && btLive && !selectedScale) {
      window.localStorage.setItem("selectedScaleSource", btSource);
      setSelectedScaleState(btSource);
    }
  }, [btSource, btLive, selectedScale]);
  const connected = bridgeConnected || btOn;
  const selectedReading = selectedScale ? allReadings[selectedScale] || null : null;
  const value = useMemo(
    () => ({ readings: allReadings, statuses, connected, bridgeConnected, bt, socketUrl, selectedScale, selectedReading, setSocketUrl, setSelectedScale, reconnect: () => setGeneration((v) => v + 1) }),
    [allReadings, statuses, connected, bridgeConnected, bt, socketUrl, selectedScale, selectedReading, setSocketUrl, setSelectedScale]
  );
  return <ScaleContext.Provider value={value}>{children}</ScaleContext.Provider>;
}

export function useScale() {
  const value = useContext(ScaleContext);
  if (!value) throw new Error("useScale must be used inside ScaleProvider");
  return value;
}
