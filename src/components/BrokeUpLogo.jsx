import React from 'react';

/**
 * Custom 3D-textured metallic gold "B%" crest logo for BrokeUp.
 * Designed Capital B followed by a sculpted % symbol with multi-layer 3D extrusion & bevel highlights.
 */
export default function BrokeUpLogo({ className = 'w-12 h-11' }) {
  return (
    <svg
      viewBox="0 0 88 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="BrokeUp B% Logo"
    >
      <defs>
        {/* Brushed 3D metallic gold surface gradient */}
        <linearGradient id="goldFace" x1="8" y1="6" x2="78" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF5C4" />
          <stop offset="22%" stopColor="#F0CE69" />
          <stop offset="50%" stopColor="#D4AF37" />
          <stop offset="76%" stopColor="#9A7317" />
          <stop offset="100%" stopColor="#F5DC86" />
        </linearGradient>

        {/* Deep 3D extruded bevel shadow gradient */}
        <linearGradient id="goldDepth" x1="0" y1="0" x2="88" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5C4007" />
          <stop offset="55%" stopColor="#3B2703" />
          <stop offset="100%" stopColor="#7A5610" />
        </linearGradient>

        {/* Specular top rim highlight */}
        <linearGradient id="goldRim" x1="10" y1="4" x2="76" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFBE0" stopOpacity="0.95" />
          <stop offset="45%" stopColor="#D4AF37" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#FFEFA8" stopOpacity="0.85" />
        </linearGradient>

        {/* Brushed dark obsidian plaque */}
        <linearGradient id="plaqueBg" x1="0" y1="0" x2="88" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E1E1E" />
          <stop offset="50%" stopColor="#0D0D0D" />
          <stop offset="100%" stopColor="#18150D" />
        </linearGradient>

        {/* Subtle 3D brushed-metal texture filter */}
        <filter id="bevel3D" x="-10%" y="-10%" width="125%" height="125%">
          <feDropShadow dx="0" dy="2.2" stdDeviation="1.4" floodColor="#000000" floodOpacity="0.85" />
        </filter>
      </defs>

      {/* Outer 3D Chamfered Plaque */}
      <rect x="2" y="2" width="84" height="60" rx="13" fill="url(#goldDepth)" />
      <rect x="3" y="3" width="82" height="58" rx="12" fill="url(#plaqueBg)" stroke="url(#goldRim)" strokeWidth="1.4" />
      <rect x="6" y="6" width="76" height="52" rx="9" fill="none" stroke="#D4AF37" strokeOpacity="0.22" strokeWidth="0.75" />

      {/* 3D Extrusion Depth Layer (offset +2.2, +2.4) */}
      <g transform="translate(2.2, 2.4)" opacity="0.95">
        {/* Capital B extrusion */}
        <path
          d="M15 14 H31.5 C38.5 14 43 17.6 43 23.2 C43 26.8 40.8 29.4 37.2 30.8 C41.6 32.1 44.5 35.3 44.5 39.8 C44.5 46 39.4 50 31.8 50 H15 V14 Z M23.2 20.2 V28.4 H30.4 C33.5 28.4 35.3 26.8 35.3 24.3 C35.3 21.8 33.5 20.2 30.4 20.2 H23.2 Z M23.2 34.4 V43.8 H31.2 C34.8 43.8 36.8 42 36.8 39.1 C36.8 36.2 34.8 34.4 31.2 34.4 H23.2 Z"
          fill="url(#goldDepth)"
        />
        {/* Designed % extrusion */}
        <circle cx="53.5" cy="22.5" r="4.8" fill="none" stroke="url(#goldDepth)" strokeWidth="3.4" />
        <path d="M49.5 46.5 L70.5 17.5" stroke="url(#goldDepth)" strokeWidth="4.2" strokeLinecap="round" />
        <circle cx="66.5" cy="41.5" r="4.8" fill="none" stroke="url(#goldDepth)" strokeWidth="3.4" />
      </g>

      {/* Main 3D Sculpted Gold Foreground */}
      <g filter="url(#bevel3D)">
        {/* Designed Capital B with architectural serif notches */}
        <path
          d="M14 14 H31.5 C38.5 14 43 17.6 43 23.2 C43 26.8 40.8 29.4 37.2 30.8 C41.6 32.1 44.5 35.3 44.5 39.8 C44.5 46 39.4 50 31.8 50 H14 L15.8 45.2 V18.8 L14 14 Z M23.2 20.2 V28.4 H30.4 C33.5 28.4 35.3 26.8 35.3 24.3 C35.3 21.8 33.5 20.2 30.4 20.2 H23.2 Z M23.2 34.4 V43.8 H31.2 C34.8 43.8 36.8 42 36.8 39.1 C36.8 36.2 34.8 34.4 31.2 34.4 H23.2 Z"
          fill="url(#goldFace)"
          stroke="#FFF5C8"
          strokeOpacity="0.65"
          strokeWidth="0.6"
        />

        {/* Designed % Sign: diamond-accented rings + sweeping metallic slash */}
        <circle cx="53.5" cy="22.5" r="4.8" fill="#0B0B0B" stroke="url(#goldFace)" strokeWidth="3.3" />
        <circle cx="53.5" cy="22.5" r="1.4" fill="#FFF3B8" />

        <path d="M49.5 46.5 L70.5 17.5" stroke="url(#goldFace)" strokeWidth="4.0" strokeLinecap="round" />
        <path d="M49.8 45.6 L70.0 17.8" stroke="#FFF9D6" strokeOpacity="0.55" strokeWidth="1.0" strokeLinecap="round" />

        <circle cx="66.5" cy="41.5" r="4.8" fill="#0B0B0B" stroke="url(#goldFace)" strokeWidth="3.3" />
        <circle cx="66.5" cy="41.5" r="1.4" fill="#FFF3B8" />
      </g>
    </svg>
  );
}
