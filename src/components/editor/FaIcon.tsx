import type { IconDefinition } from '@fortawesome/free-brands-svg-icons';

/** Font Awesome Free icon as inline SVG (CC BY 4.0). The button next to it carries the accessible name. */
export function FaIcon({ icon, size = 18 }: { icon: IconDefinition; size?: number }) {
  const [width, height, , , path] = icon.icon;
  return (
    <svg className="icon" viewBox={`0 0 ${width} ${height}`} width={size} height={size} aria-hidden="true" focusable="false">
      {(Array.isArray(path) ? path : [path]).map((d) => <path key={d} d={d} fill="currentColor" />)}
    </svg>
  );
}
