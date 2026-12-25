/**
 * RACEGAP brand mark — a night-strip badge: three accelerating chevrons
 * (cyan → violet → magenta) clipped inside a dark rounded aperture, with a
 * timing-strip underline. Pure vector; scales from favicon to hero size.
 */
import React, { useId } from 'react';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

export function BrandMark({ size = 40 }: { size?: number }): React.ReactElement {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const grad = `bm-grad-${uid}`;
  const gloss = `bm-gloss-${uid}`;

  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Defs>
        <LinearGradient id={grad} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#3BE8FF" />
          <Stop offset="0.52" stopColor="#7A8BFF" />
          <Stop offset="1" stopColor="#FF5AD9" />
        </LinearGradient>
        <LinearGradient id={gloss} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.14" />
          <Stop offset="0.55" stopColor="#FFFFFF" stopOpacity="0.02" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </LinearGradient>
      </Defs>

      {/* Badge body */}
      <Rect x="1.5" y="1.5" width="45" height="45" rx="13" fill="#0A0F1E" />
      <Rect x="1.5" y="1.5" width="45" height="45" rx="13" fill={`url(#${gloss})`} />
      <Rect
        x="1.5"
        y="1.5"
        width="45"
        height="45"
        rx="13"
        fill="none"
        stroke={`url(#${grad})`}
        strokeWidth="1.8"
      />

      {/* Speed chevrons: the trailing mark is a ghost, the gap between marks is the story */}
      <Path
        d="M10 15.5 L17.5 23 L10 30.5"
        fill="none"
        stroke="#3BE8FF"
        strokeOpacity="0.5"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M19.5 15.5 L27 23 L19.5 30.5"
        fill="none"
        stroke={`url(#${grad})`}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M29 15.5 L36.5 23 L29 30.5"
        fill="none"
        stroke="#FF5AD9"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Timing strip */}
      <Rect x="10" y="36" width="17" height="1.8" rx="0.9" fill="#3BE8FF" opacity="0.85" />
      <Rect x="29" y="36" width="9" height="1.8" rx="0.9" fill="#FF5AD9" opacity="0.85" />
    </Svg>
  );
}
