import { mapController } from "../map/HistoricalMap";

export default function Zoomer() {
  return (
    <div className="zoomer" role="group" aria-label="Zoom">
      <button onClick={() => mapController.map?.zoomIn()} aria-label="Zoom in">+</button>
      <button onClick={() => mapController.map?.zoomOut()} aria-label="Zoom out">−</button>
      <button className="zoomer__home" onClick={() => mapController.home()} title="Back to the whole world">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c5 5 5 13 0 18c-5-5-5-13 0-18" /></svg>
        <span>Whole world</span>
      </button>
    </div>
  );
}
