import { useEffect, useState } from "react";
import { useAtlas } from "../app/store";
import { formatYear } from "../util";

export default function Said() {
  const said = useAtlas((s) => s.said);
  return <div className="said" role="status">{said && <span>{said}</span>}</div>;
}

/** Says the new year out loud to a screen reader, once it stands still. */
export function Spoken() {
  const year = useAtlas((s) => s.year), other = useAtlas((s) => s.compareYear);
  const quiet = useAtlas((s) => s.playing || s.story !== null || s.opening || (s.game !== null && !s.game.done));
  const [text, setText] = useState("");
  useEffect(() => {
    if (quiet) return;
    const t = window.setTimeout(() => setText(other === null ? formatYear(year) : `${formatYear(year)} and ${formatYear(other)}`), 700);
    return () => window.clearTimeout(t);
  }, [year, other, quiet]);
  return <div className="unseen" role="status">{text}</div>;
}
