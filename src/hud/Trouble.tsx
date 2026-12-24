import { Component, useEffect, useState, type ReactNode } from "react";
import { store, useAtlas, type Fault } from "../app/store";

const SAY: Record<Fault, { title: string; body: string; full?: boolean }> = {
  "no-map": {
    title: "This browser can't draw the map",
    body: "The map needs WebGL, which is missing or turned off here. Try Chrome, Edge, Firefox or Safari, or update this browser. If it worked before, restart the browser.",
    full: true,
  },
  lost: { title: "The map stopped drawing", body: "This can happen when a device runs low on memory. Try again to bring it back.", full: true },
  crash: { title: "Something broke", body: "Try again to start from the opening view.", full: true },
  borders: { title: "The borders didn't load", body: "Check your internet connection, then try again." },
  people: { title: "Some people and events didn't load", body: "Check your internet connection, then try again." },
};

const reload = () => window.location.reload();

function Card({ fault }: { fault: Fault }) {
  const { title, body, full } = SAY[fault];
  return (
    <div className={`trouble ${full ? "trouble--full" : ""}`} role="alert">
      <div className="trouble__card">
        <h2 className="trouble__title">{title}</h2>
        <p className="trouble__body">{body}</p>
        <button className="btn" onClick={() => (full ? reload() : store.set((s) => ({ fault: null, attempt: s.attempt + 1 })))}>Try again</button>
      </div>
    </div>
  );
}

/** What went wrong, in plain words, with a way out. */
export function Trouble() {
  const fault = useAtlas((s) => s.fault);
  const loading = useAtlas((s) => s.loadingMap);
  const attempt = useAtlas((s) => s.attempt);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!loading) return;
    const t = window.setTimeout(() => setSlow(true), 12_000);
    return () => window.clearTimeout(t);
  }, [loading, attempt]);

  if (fault) return <Card fault={fault} />;
  if (!loading) return null;
  return (
    <div className="boot" role="status" aria-live="polite">
      <span className="boot__pulse" />
      <span className="boot__text">{slow ? "Still loading. The connection may be slow." : "Drawing the world"}</span>
      {slow && <button className="btn" onClick={reload}>Try again</button>}
    </div>
  );
}

/** Without this, one mistake anywhere leaves an empty page. */
export class Catch extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() { return this.state.broken ? <Card fault="crash" /> : this.props.children; }
}
