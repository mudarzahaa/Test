/**
 * Generic side-view car silhouette.
 *
 * Deliberately non-specific: a low, wedged retro-cyberpunk coupe that reads as
 * "a car" at any size without resembling any manufacturer's design. The whole
 * glyph is drawn in a fixed 470 x 150 viewBox where 100 units = 1 metre, so the
 * body is exactly 4.7 m wide in world units and the caller scales it with the
 * camera's world scale.
 */
import React, { useId } from 'react';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient as SvgLinearGradient,
  Path,
  Rect,
  Stop,
} from 'react-native-svg';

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

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  let h = match[1];
  if (h.length === 3) {
    h = h
      .split('')
      .map((c) => c + c)
      .join('');
  }
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mix(hex: string, target: Rgb, amount: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const t = Math.max(0, Math.min(1, amount));
  const out = rgb.map((v, i) => Math.round(v + (target[i] - v) * t));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

const lighten = (hex: string, amount: number): string => mix(hex, [255, 255, 255], amount);
const darken = (hex: string, amount: number): string => mix(hex, [4, 5, 8], amount);

function Wheel({
  cx,
  cy,
  uid,
  color,
}: {
  cx: number;
  cy: number;
  uid: string;
  color: string;
}): React.ReactElement {
  return (
    <G>
      {/* Dark wheel well seen through the fender cut-out. */}
      <Circle cx={cx} cy={cy} r={35} fill="#05070B" />
      {/* Brake / rim neon halo. */}
      <Circle cx={cx} cy={cy} r={22} stroke={color} strokeOpacity={0.4} strokeWidth={3} fill="none" />
      {/* Tyre. */}
      <Circle cx={cx} cy={cy} r={26} fill="#0B0D11" stroke="#242A33" strokeWidth={2} />
      {/* Alloy rim. */}
      <Circle
        cx={cx}
        cy={cy}
        r={16.5}
        fill={`url(#${uid}-rim)`}
        stroke="#46505E"
        strokeWidth={1}
      />
      <Circle cx={cx} cy={cy} r={11.5} fill="none" stroke="#090B0F" strokeWidth={2} opacity={0.8} />
      {/* Six-spoke turbine. */}
      {[0, 60, 120].map((angle) => (
        <G key={angle} rotation={angle} origin={`${cx}, ${cy}`}>
          <Rect
            x={cx - 1.2}
            y={cy - 15}
            width={2.4}
            height={30}
            rx={1.2}
            fill="#4F5A69"
            opacity={0.9}
          />
        </G>
      ))}
      {/* Rim lip highlight and glowing centre cap. */}
      <Path
        d={`M ${cx - 13} ${cy - 9} A 16 16 0 0 1 ${cx + 13} ${cy - 9}`}
        stroke={lighten(color, 0.3)}
        strokeWidth={1.6}
        strokeLinecap="round"
        fill="none"
        opacity={0.8}
      />
      <Circle cx={cx} cy={cy} r={4.4} fill={`url(#${uid}-rim)`} stroke={color} strokeWidth={1.4} />
    </G>
  );
}

function CarSilhouetteComponent({ color, width, facingLeft = false }: Props): React.ReactElement {
  const height = (width * CAR_VIEWBOX_HEIGHT) / CAR_VIEWBOX_WIDTH;
  const rawId = useId();
  // Gradients are referenced by id; keep ids unique per instance so two cars
  // with different colours never share a gradient on web.
  const uid = `cs${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const bodyId = `${uid}-body`;
  const glassId = `${uid}-glass`;
  const rimId = `${uid}-rim`;

  return (
    <Svg
      width={width}
      height={height}
      viewBox={`0 0 ${CAR_VIEWBOX_WIDTH} ${CAR_VIEWBOX_HEIGHT}`}
      // The glyph points right by default; mirroring keeps it symmetric about
      // its own centre, so the world position it is drawn at does not shift.
      style={facingLeft ? { transform: [{ scaleX: -1 }] } : undefined}
    >
      <Defs>
        <SvgLinearGradient id={bodyId} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor={lighten(color, 0.5)} />
          <Stop offset="28%" stopColor={lighten(color, 0.14)} />
          <Stop offset="58%" stopColor={color} />
          <Stop offset="100%" stopColor={darken(color, 0.62)} />
        </SvgLinearGradient>
        <SvgLinearGradient id={glassId} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor="#2B3B4D" />
          <Stop offset="45%" stopColor="#0E151E" />
          <Stop offset="100%" stopColor="#05070A" />
        </SvgLinearGradient>
        <SvgLinearGradient id={rimId} x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor="#D7DEE8" />
          <Stop offset="45%" stopColor="#7B8493" />
          <Stop offset="100%" stopColor="#2B313B" />
        </SvgLinearGradient>
      </Defs>

      {/* Ground shadow and neon underglow keep the car anchored to the road. */}
      <Ellipse cx={242} cy={143} rx={218} ry={5.5} fill="#000000" opacity={0.5} />
      <Ellipse cx={242} cy={144.5} rx={188} ry={2.4} fill={color} opacity={0.32} />

      {/* Wheels sit behind the body; the arches are cut out of the shell. */}
      <Wheel cx={112} cy={120} uid={uid} color={color} />
      <Wheel cx={358} cy={120} uid={uid} color={color} />

      {/* Wedge body with cut-out wheel arches; spans x = 18..466 (4.7 m). */}
      <Path
        d="M 18 111 C 16 101 22 91 36 87 L 68 81 C 92 76 116 68 144 55 C 162 46 186 34 216 31 C 250 28 282 30 308 40 L 348 61 C 380 67 414 75 442 84 C 454 88 463 94 466 102 C 468 108 464 113 456 115 L 446 119 L 391.27 127 A 34 34 0 0 0 324.73 127 L 145.27 127 A 34 34 0 0 0 78.73 127 L 28 126 C 21 123 18 117 18 111 Z"
        fill={`url(#${bodyId})`}
      />

      {/* Roof rail light strip along the upper shoulder. */}
      <Path
        d="M 68 81 C 92 76 116 68 144 55 C 162 46 186 34 216 31 C 250 28 282 30 308 40 L 348 61"
        stroke={lighten(color, 0.55)}
        strokeWidth={1.4}
        strokeLinecap="round"
        fill="none"
        opacity={0.85}
      />

      {/* Roof fin. */}
      <Path d="M 196 31 L 208 22 L 224 30 Z" fill={darken(color, 0.3)} />

      {/* Mirror-sleek greenhouse: dark glossy glass. */}
      <Path
        d="M 170 58 C 186 48 208 40 236 37 L 292 39 C 306 41 318 48 332 60 L 314 67 L 186 65 Z"
        fill={`url(#${glassId})`}
        stroke="rgba(190, 220, 255, 0.24)"
        strokeWidth={1}
      />
      {/* Glass reflections. */}
      <Path
        d="M 198 47 C 218 41 244 39 274 40"
        stroke="#BFE6FF"
        strokeOpacity={0.55}
        strokeWidth={1.6}
        strokeLinecap="round"
        fill="none"
      />
      <Path
        d="M 240 63 C 260 62 282 62 304 63"
        stroke="#BFE6FF"
        strokeOpacity={0.16}
        strokeWidth={1.4}
        strokeLinecap="round"
        fill="none"
      />
      {/* B-pillar. */}
      <Path d="M 252 39 L 258 66" stroke="#000000" strokeOpacity={0.4} strokeWidth={1.3} />

      {/* Rear intake behind the door. */}
      <Path d="M 146 82 L 188 76 L 200 91 L 158 97 Z" fill="#05070B" opacity={0.55} />
      <Path
        d="M 149 84 L 187 78"
        stroke={lighten(color, 0.25)}
        strokeWidth={1.2}
        strokeLinecap="round"
        opacity={0.6}
      />

      {/* Character crease running nose to haunch. */}
      <Path
        d="M 204 88 L 328 81 L 410 87"
        stroke={lighten(color, 0.35)}
        strokeOpacity={0.45}
        strokeWidth={1.2}
        strokeLinecap="round"
        fill="none"
      />
      {/* Door seam and flush handle. */}
      <Path
        d="M 258 44 C 254 70 256 98 262 123"
        stroke="#000000"
        strokeOpacity={0.32}
        strokeWidth={1.1}
        fill="none"
      />
      <Rect x={266} y={70} width={18} height={3} rx={1.5} fill={lighten(color, 0.5)} opacity={0.6} />

      {/* Rocker neon accent between the arches. */}
      <Path
        d="M 152 122 L 318 122"
        stroke={lighten(color, 0.45)}
        strokeWidth={1.2}
        strokeLinecap="round"
        opacity={0.55}
      />

      {/* Rear diffuser and front splitter in dark trim. */}
      <Path d="M 22 111 L 54 108 L 58 118 L 28 125 Z" fill="#05070B" opacity={0.5} />
      <Path d="M 444 119 L 464 108 L 465 113 L 452 119 Z" fill="#05070B" opacity={0.6} />

      {/* Rear light bar with soft red glow. */}
      <Path
        d="M 20 100 L 38 95"
        stroke="#FF3B4E"
        strokeOpacity={0.32}
        strokeWidth={6}
        strokeLinecap="round"
      />
      <Path d="M 20 100 L 38 95" stroke="#FF5566" strokeWidth={2.4} strokeLinecap="round" />

      {/* Slim LED headlight strip with warm glow. */}
      <Path
        d="M 445 89 L 464 99"
        stroke="#FFD27A"
        strokeOpacity={0.35}
        strokeWidth={6}
        strokeLinecap="round"
      />
      <Path d="M 446 90 L 463 99" stroke="#FFF7E0" strokeWidth={2.6} strokeLinecap="round" />
    </Svg>
  );
}

export const CarSilhouette = React.memo(CarSilhouetteComponent);
