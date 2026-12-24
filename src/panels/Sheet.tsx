import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../design/icons";

/** The one place where words about the map are read: beside the globe, or under it on a phone. */
export default function Sheet({ label, onClose, children, id, tone }: { label: string; onClose: () => void; children: ReactNode; id: string; tone?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = 0;
    const check = () => setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 2);
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => { el.removeEventListener("scroll", check); ro.disconnect(); };
  }, [id]);
  return (
    <aside className={`sheet ${tone ? `sheet--${tone}` : ""} ${more ? "has-more" : ""}`} aria-label={label}>
      <button className="sheet__close" onClick={onClose} aria-label="Close"><Icon name="close" size={20} /></button>
      <div className="sheet__scroll" ref={ref}>{children}</div>
    </aside>
  );
}
