import type { CSSProperties } from "react";
import { asset } from "../util";

/** A quiet night. The same one in every year, so that nothing changes but the map. */
const picture = (): CSSProperties => {
  const big = Math.max(window.innerWidth, window.innerHeight) * Math.min(window.devicePixelRatio, 2) > 1300 && window.innerWidth > 700;
  return { backgroundImage: `url("${asset(`sky/night-${big ? "l" : "s"}.webp`)}")` };
};

export default function Sky() {
  return <div className="sky" aria-hidden="true" style={picture()} />;
}
