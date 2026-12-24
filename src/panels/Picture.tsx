import { useState } from "react";
import { useCredit, type Pic } from "../data/picture";

/** A big picture with who made it. Falls back to the small one if the big one will not come. */
export default function Picture({ pic, children, face }: { pic: Pic; children?: React.ReactNode; face?: boolean }) {
  const [src, setSrc] = useState(pic.big);
  const [gone, setGone] = useState(false);
  const c = useCredit(pic.file);
  if (gone) return <div className="hero hero--none">{children}</div>;
  return (
    <figure className={`hero ${face ? "hero--face" : ""}`}>
      <img src={src} alt="" onError={() => (src === pic.src ? setGone(true) : setSrc(pic.src))} />
      <figcaption>
        {children}
        {c && <a className="hero__by" href={c.link} target="_blank" rel="noopener noreferrer">Picture{c.by && `: ${c.by}`}{c.licence && `, ${c.licence}`}</a>}
      </figcaption>
    </figure>
  );
}
