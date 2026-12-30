import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const START = { center: [11.0, 77.6], zoom: 7 }; // Tamil Nadu, until a point is set
const pin = L.divIcon({
  className: '',
  iconSize: [34, 42],
  iconAnchor: [17, 41],
  html: '<svg viewBox="0 0 34 42" width="34" height="42" style="filter:drop-shadow(0 2px 3px rgba(15,23,42,.35))"><path d="M17 41C17 41 32 26 32 16A15 15 0 0 0 2 16C2 26 17 41 17 41Z" fill="#dc2626" stroke="#fff" stroke-width="2"/><circle cx="17" cy="16" r="5.5" fill="#fff"/></svg>',
});

// Map (OpenStreetMap) with one point: click to place it, drag it to move it. value = { lat, lng } or null.
export default function MapPicker({ value, onChange, className = '' }) {
  const box = useRef(null);
  const map = useRef(null);
  const marker = useRef(null);
  const change = useRef(onChange);
  change.current = onChange;
  const byHand = useRef(false); // the last point was clicked or dragged on the map itself
  const pick = (latlng) => { byHand.current = true; change.current(latlng.wrap()); };

  useEffect(() => {
    const m = L.map(box.current, value ? { center: value, zoom: 16 } : START);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(m);
    m.on('click', (e) => pick(e.latlng));
    map.current = m;
    // The box changes size with the window, and is 0 while its wizard step is hidden.
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(box.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; marker.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!value) { marker.current?.remove(); marker.current = null; return; }
    if (!marker.current) {
      marker.current = L.marker(value, { icon: pin, draggable: true, keyboard: false, title: 'Drag to move' }).addTo(m);
      marker.current.on('dragend', (e) => pick(e.target.getLatLng()));
    } else marker.current.setLatLng(value);
    // Go to a point found by search, link or device; leave the view alone when it was set by hand.
    if (!byHand.current) m.setView(value, Math.max(m.getZoom(), 16), { animate: false });
    byHand.current = false;
  }, [value?.lat, value?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  // isolate: keeps the map's own layers under the menus.
  return <div ref={box} aria-label="Branch location map" className={`relative isolate z-0 overflow-hidden rounded-lg border border-ink-200 ${className}`} />;
}
