/**
 * Generic side-view car silhouette.
 *
 * Deliberately non-specific: a plain three-box coupe profile that reads as "a
 * car" at any size without resembling any manufacturer's design. The whole
 * glyph is drawn in a fixed 470 x 150 viewBox where 100 units = 1 metre, so the
 * body is exactly 4.7 m wide in world units and the caller scales it with the
 * camera's world scale.
 */
import React from 'react';
import Svg, { Ellipse, G, Path, Rect } from 'react-native-svg';

/** viewBox width; 470 units = 4.7 m at 100 units per metre. */
export const CAR_VIEWBOX_WIDTH = 470;
export const CAR_VIEWBOX_HEIGHT = 150;

interface Props {
  color: string;
  /** Rendered width in points. Height follows the aspect ratio. */
  width: number;
  /** Mirror the glyph so the car faces left. */
  facingLeft?: boolean;
}

function CarSilhouetteComponent({ color, width, facingLeft = false }: Props): React.ReactElement {
  const height = (width * CAR_VIEWBOX_HEIGHT) / CAR_VIEWBOX_WIDTH;
  return (
    <Svg
      width={width}
      height={height}
      viewBox={`0 0 ${CAR_VIEWBOX_WIDTH} ${CAR_VIEWBOX_HEIGHT}`}
      // The glyph points right by default; mirroring keeps it symmetric about
      // its own centre, so the world position it is drawn at does not shift.
      style={facingLeft ? { transform: [{ scaleX: -1 }] } : undefined}
    >
      {/* Lower body and sill. */}
      <Path
        d="M14 108 C14 96 22 88 36 86 L96 80 L150 46 C162 37 176 32 192 31 L300 27 C322 26 342 32 358 45 L398 77 L438 85 C452 88 458 95 458 107 L458 116 C458 122 453 126 446 126 L26 126 C18 126 14 122 14 116 Z"
        fill={color}
      />
      {/* Greenhouse, darkened so the silhouette reads at small sizes. */}
      <Path
        d="M168 62 L206 41 C214 37 223 35 233 35 L292 33 C306 33 318 37 328 45 L358 68 Z"
        fill="#0A0B0D"
        opacity={0.55}
      />
      {/* Wheel arches cut into the body. */}
      <Ellipse cx={128} cy={118} rx={44} ry={30} fill="#0A0B0D" opacity={0.9} />
      <Ellipse cx={356} cy={118} rx={44} ry={30} fill="#0A0B0D" opacity={0.9} />
      {/* Wheels. */}
      <G>
        <Ellipse cx={128} cy={120} rx={30} ry={30} fill="#16181C" />
        <Ellipse cx={128} cy={120} rx={13} ry={13} fill="#3A404A" />
        <Ellipse cx={356} cy={120} rx={30} ry={30} fill="#16181C" />
        <Ellipse cx={356} cy={120} rx={13} ry={13} fill="#3A404A" />
      </G>
      {/* Ground shadow keeps the car anchored to the road surface. */}
      <Rect x={20} y={146} width={430} height={4} rx={2} fill="#000000" opacity={0.45} />
    </Svg>
  );
}

export const CarSilhouette = React.memo(CarSilhouetteComponent);
