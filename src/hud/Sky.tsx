import { useEffect, useState } from "react";
import { lookYear, useAtlas } from "../app/store";
import { ageOf, skyPicture, type Age } from "../look/ages";

/** The night sky as people of this age painted it. A new age fades in over the last one. */
export default function Sky() {
  const age = useAtlas((s) => ageOf(lookYear(s)));
  const [shown, setShown] = useState<Age[]>([age]);
  useEffect(() => {
    setShown((a) => (a[a.length - 1] === age ? a : [a[a.length - 1], age]));
    document.documentElement.dataset.age = age.id;
  }, [age]);
  return (
    <div className="sky" aria-hidden="true">
      {shown.map((a) => <div key={a.id} className="sky__night" style={skyPicture(a)} />)}
    </div>
  );
}

export function SkyCredit() {
  const { sky } = useAtlas((s) => ageOf(s.year));
  return <a className="sky__credit" href={sky.link} target="_blank" rel="noopener noreferrer" title={sky.by}>Sky: {sky.what}</a>;
}
