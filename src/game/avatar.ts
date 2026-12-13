/**
 * The stick-figure runner. Arms and legs are separate groups so CSS can pose and animate them
 * (game.css: .pose-*), and the power-ups are layers that CSS shows or hides (.has-flame,
 * .has-freeze, .has-shield, .shield-pop).
 * Coordinates: viewBox 0 0 160 240; head at (80, 62), shoulders (80, 96), hips (80, 146).
 */

const FLAME_HEAD = `
<g class="fx fx-flame" aria-hidden="true">
  <g class="flame-scale">
    <path class="fl" d="M80 6 C90 18 102 24 98 38 C96 46 90 50 80 50 C70 50 62 46 61 38 C59 28 68 26 70 16 C74 24 76 26 78 26 C78 18 76 12 80 6Z" fill="#e63946"/>
    <path class="fl fl2" d="M80 16 C87 24 94 30 91 39 C89 45 85 48 80 48 C74 48 69 45 69 39 C68 32 74 30 75 24 C77 29 79 30 80 30 C80 24 78 20 80 16Z" fill="#f0b65a"/>
    <path class="fl fl3" d="M80 28 C84 33 87 37 85 42 C84 45 82 46 80 46 C77 46 75 45 75 42 C74 38 78 35 80 28Z" fill="#fff3d6"/>
    <circle class="ember" cx="68" cy="24" r="2.5" fill="#f0b65a"/>
    <circle class="ember e2" cx="92" cy="20" r="2" fill="#ff6b78"/>
    <circle class="ember e3" cx="82" cy="14" r="2.5" fill="#fff3d6"/>
  </g>
</g>`;

/** A small flame at the end of a limb, pointing away from the joint. */
const limbFlame = (x: number, y: number, color: string, cls = '') => `
<path class="fx fx-flame fl ${cls}" d="M${x} ${y + 16} C${x - 8} ${y + 8} ${x - 6} ${y + 2} ${x - 2} ${y - 4} C${x} ${y + 2} ${x + 4} ${y + 2} ${x + 6} ${y - 2} C${x + 9} ${y + 6} ${x + 6} ${y + 12} ${x} ${y + 16}Z" fill="${color}" stroke="none" aria-hidden="true"/>`;

export const AVATAR_SVG = `
<svg class="avatar pose-idle" viewBox="0 0 160 240" role="img" aria-label="Your runner">
  <g class="fx fx-ice" aria-hidden="true">
    <rect x="22" y="30" width="116" height="204" rx="22" fill="rgba(207,226,247,0.22)" stroke="rgba(207,226,247,0.7)" stroke-width="3"/>
    <path d="M34 50 L46 42 M122 46 L130 58 M30 190 L42 182 M118 214 L128 204" stroke="#e8f1fb" stroke-width="3" stroke-linecap="round"/>
  </g>
  <g class="body">
    ${FLAME_HEAD}
    <circle class="head-fill" cx="80" cy="62" r="18"/>
    <g class="lines" fill="none" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
      <g class="limb arm arm-l"><line x1="80" y1="96" x2="80" y2="140"/>${limbFlame(80, 144, '#f0b65a', 'fl2')}</g>
      <g class="limb arm arm-r"><line x1="80" y1="96" x2="80" y2="140"/>${limbFlame(80, 144, '#f0b65a', 'fl3')}</g>
      <g class="limb leg leg-l"><line x1="80" y1="146" x2="80" y2="214"/>${limbFlame(80, 218, '#ff6b78')}</g>
      <g class="limb leg leg-r"><line x1="80" y1="146" x2="80" y2="214"/>${limbFlame(80, 218, '#ff6b78', 'fl2')}</g>
      <line class="torso" x1="80" y1="80" x2="80" y2="146"/>
      <circle class="head" cx="80" cy="62" r="18"/>
    </g>
    <g class="face" fill="none" stroke-width="3" stroke-linecap="round">
      <path class="mouth-smile" d="M73 66 Q80 72 87 66"/>
      <path class="mouth-o" d="M77 68 Q80 64 83 68 Q80 72 77 68"/>
      <path class="mouth-chatter" d="M72 68 L76 66 L80 68 L84 66 L88 68"/>
    </g>
    <circle class="breath" cx="104" cy="60" r="6" fill="#e8f1fb" aria-hidden="true"/>
  </g>
  <g class="fx fx-bubble" aria-hidden="true">
    <g class="bubble">
      <ellipse cx="80" cy="132" rx="76" ry="106" fill="rgba(76,195,179,0.14)" stroke="#4cc3b3" stroke-width="3"/>
      <g class="shine"><path d="M30 70 A64 90 0 0 1 80 30" fill="none" stroke="#e8fbf8" stroke-width="5" stroke-linecap="round" opacity="0.8"/></g>
    </g>
    <g class="cracks" fill="none" stroke="#e8fbf8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M150 100 L132 112 L140 126 L124 136"/>
      <path d="M12 170 L28 158 L22 146"/>
      <path d="M92 28 L88 46 L100 56"/>
    </g>
    <path class="shard" style="--dx:44px;--dy:-34px" d="M148 80 l10 6 -8 6z" fill="#4cc3b3"/>
    <path class="shard" style="--dx:-44px;--dy:-26px" d="M10 96 l10 -6 2 10z" fill="#4cc3b3"/>
    <path class="shard" style="--dx:40px;--dy:34px" d="M146 186 l8 8 -10 2z" fill="#4cc3b3"/>
    <path class="shard" style="--dx:-38px;--dy:38px" d="M16 186 l-6 10 10 0z" fill="#4cc3b3"/>
    <path class="shard" style="--dx:0px;--dy:-48px" d="M76 24 l10 0 -5 -9z" fill="#4cc3b3"/>
  </g>
</svg>`;

export type Pose = 'idle' | 'run' | 'ready' | 'cheer' | 'stumble';

export function setPose(svg: Element, pose: Pose): void {
  for (const c of [...svg.classList]) if (c.startsWith('pose-')) svg.classList.remove(c);
  svg.classList.add(`pose-${pose}`);
}

/** Show or hide a power-up layer on the runner. */
export function setEffect(svg: Element, fx: 'flame' | 'freeze' | 'shield', on: boolean): void {
  svg.classList.toggle(`has-${fx}`, on);
}

/** The Shield cracks and pops (about 0.9 s). */
export function popShield(svg: Element): void {
  svg.classList.remove('shield-pop');
  void (svg as SVGElement).getBoundingClientRect();
  svg.classList.add('shield-pop');
  setTimeout(() => svg.classList.remove('shield-pop'), 900);
}

/** Small icons used in badges and banners. */
export const ICON = {
  flame: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z"/></svg>',
  freeze: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17"/></svg>',
  shield: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  trophy: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M7 3h10v3h3v2a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V18h3v3H8v-3h3v-3.1A5 5 0 0 1 8.3 12H8a4 4 0 0 1-4-4V6h3zm-1 5a2 2 0 0 0 1 1.7V8zm12 1.7A2 2 0 0 0 19 8h-1z"/></svg>',
};
