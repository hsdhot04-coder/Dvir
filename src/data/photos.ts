/**
 * Sample "photos" for the demo, generated as inline SVG data URIs so the
 * demo needs no binary assets. In production these come from AssetVault
 * (/api/v1/assets) uploads.
 */
const svg = (body: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">${body}</svg>`,
  )}`;

const tirePhoto = svg(`
  <rect width="320" height="240" fill="#3f4652"/>
  <rect y="190" width="320" height="50" fill="#2b3038"/>
  <circle cx="160" cy="130" r="95" fill="#14171c"/>
  <circle cx="160" cy="130" r="60" fill="#22262d"/>
  <circle cx="160" cy="130" r="28" fill="#5c6472"/>
  <circle cx="160" cy="130" r="10" fill="#3a404b"/>
  <g stroke="#000" stroke-width="6" opacity="0.55">
    <line x1="160" y1="35" x2="160" y2="60"/><line x1="160" y1="200" x2="160" y2="225"/>
    <line x1="65" y1="130" x2="90" y2="130"/><line x1="230" y1="130" x2="255" y2="130"/>
    <line x1="93" y1="63" x2="111" y2="81"/><line x1="209" y1="179" x2="227" y2="197"/>
    <line x1="227" y1="63" x2="209" y2="81"/><line x1="111" y1="179" x2="93" y2="197"/>
  </g>
  <text x="12" y="228" fill="#9aa3b0" font-family="sans-serif" font-size="13">SAMPLE PHOTO — Front driver-side tire</text>
`);

const brakePhoto = svg(`
  <rect width="320" height="240" fill="#4a4038"/>
  <circle cx="160" cy="120" r="85" fill="#7a6a55"/>
  <circle cx="160" cy="120" r="62" fill="#8f7d63"/>
  <circle cx="160" cy="120" r="24" fill="#4a4038"/>
  <rect x="200" y="70" width="46" height="90" rx="10" fill="#b0413e"/>
  <text x="12" y="228" fill="#d8cfc2" font-family="sans-serif" font-size="13">SAMPLE PHOTO — Brake assembly</text>
`);

const lightsPhoto = svg(`
  <rect width="320" height="240" fill="#232a36"/>
  <rect x="30" y="80" width="260" height="80" rx="14" fill="#39424f"/>
  <circle cx="90" cy="120" r="30" fill="#ffe9a8"/>
  <circle cx="160" cy="120" r="30" fill="#ffd257"/>
  <circle cx="230" cy="120" r="30" fill="#e8524a"/>
  <text x="12" y="228" fill="#9aa3b0" font-family="sans-serif" font-size="13">SAMPLE PHOTO — Rear light bar</text>
`);

const repairPhoto = svg(`
  <rect width="320" height="240" fill="#39424f"/>
  <circle cx="160" cy="120" r="80" fill="#14171c"/>
  <circle cx="160" cy="120" r="52" fill="#22262d"/>
  <circle cx="160" cy="120" r="24" fill="#8a93a3"/>
  <g stroke="#111" stroke-width="5" opacity="0.6">
    <line x1="160" y1="42" x2="160" y2="62"/><line x1="160" y1="178" x2="160" y2="198"/>
    <line x1="82" y1="120" x2="102" y2="120"/><line x1="218" y1="120" x2="238" y2="120"/>
  </g>
  <rect x="18" y="20" width="120" height="26" rx="6" fill="#16a34a"/>
  <text x="30" y="38" fill="#fff" font-family="sans-serif" font-size="14">NEW TIRE</text>
  <text x="12" y="228" fill="#c3cad4" font-family="sans-serif" font-size="13">SAMPLE PHOTO — Replacement completed</text>
`);

export interface SamplePhoto {
  id: string;
  label: string;
  src: string;
}

export const SAMPLE_PHOTOS: SamplePhoto[] = [
  { id: 'tire', label: 'Tire photo', src: tirePhoto },
  { id: 'brake', label: 'Brake photo', src: brakePhoto },
  { id: 'lights', label: 'Lights photo', src: lightsPhoto },
  { id: 'repair', label: 'Completed repair', src: repairPhoto },
];

export const TIRE_PHOTO = tirePhoto;
export const REPAIR_PHOTO = repairPhoto;
