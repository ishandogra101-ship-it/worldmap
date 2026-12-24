import { store } from "../app/store";

export default function Find() {
  return (
    <button className="find" aria-label="Search" title="Search" onClick={() => store.set({ commandOpen: true })}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500" /><path d="m15.500 15.500 5 5" /></svg>
    </button>
  );
}
