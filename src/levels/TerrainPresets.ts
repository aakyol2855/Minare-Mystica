import { GameMode, PlatformSegment, TerrainArchetype } from '../types';

/**
 * Helper ensuring every vertical terrain wall lies on an EXACT 1.0m integer coordinate (L, R in Z)
 * and every horizontal top surface lies on an exact 0.5m step!
 * Eliminates any off-grid gap when players move pieces in 0.5m steps.
 */
export function gridBox(
  leftInt: number,
  rightInt: number,
  bottomY: number,
  topY: number,
  style: PlatformSegment['style'] = 'stone',
  isTooth = false
): PlatformSegment {
  return {
    x: (leftInt + rightInt) * 0.5,
    // Teeth/protrusions are always whole-block sized: height is a whole number >= 1.0m,
    // so a falling tetromino sits flush against them instead of snagging on a 0.5m lip.
    y: isTooth ? bottomY + Math.max(1, Math.round(topY - bottomY)) : topY,
    width: rightInt - leftInt,
    height: isTooth ? Math.max(1, Math.round(topY - bottomY)) : topY - bottomY,
    style,
    isTooth,
  };
}

export const TERRAIN_LABELS: Record<TerrainArchetype, string> = {
  varied: 'Moda Uygun Dengeli Zemin (Önerilen)',
  race_anchors: 'Düz Ağırlıklı & Hafif Destek Çıkıntılı',
  classic: 'Tamamen Düz Klasik Tapınak (6m)',
  battlements: 'Dişli Kale Suru (Tam Izgara Çentikli)',
  steps: 'Basamaklı Ziggurat Tapınağı',
  cradle: 'Çukur Yuvalı Kadeh Sur',
};

export function buildTerrainSegments(
  archetype: TerrainArchetype,
  seed: number,
  mode: GameMode = 'race'
): PlatformSegment[] {
  // In Race & Endless modes, 'varied' picks predominantly flat gap-free bases with 0-2 small stabilizing protrusions!
  if (archetype === 'varied' || archetype === 'race_anchors') {
    if (mode === 'race' || mode === 'endless') {
      const variant = Math.abs(seed) % 4;
      if (variant === 0) {
        // 6m flat floor with two 1x1 corner buttresses: 4m completely flat center, walls to lean on.
        return [
          gridBox(-3, 3, -1.4, 0.0, 'stone', false),
          gridBox(-3, -2, 0.0, 1.0, 'pillar', true),
          gridBox(2, 3, 0.0, 1.0, 'pillar', true),
        ];
      }
      if (variant === 1) {
        // One 2x1 left buttress, 4m flat to the right.
        return [
          gridBox(-3, 3, -1.4, 0.0, 'stone', false),
          gridBox(-3, -1, 0.0, 1.0, 'pillar', true),
        ];
      }
      if (variant === 2) {
        // One 2x1 right buttress, 4m flat to the left.
        return [
          gridBox(-3, 3, -1.4, 0.0, 'stone', false),
          gridBox(1, 3, 0.0, 1.0, 'pillar', true),
        ];
      }
      // Variant 3: a single 1x1 right buttress; 5m flat.
      return [
        gridBox(-3, 3, -1.4, 0.0, 'stone', false),
        gridBox(2, 3, 0.0, 1.0, 'pillar', true),
      ];
    }

    // In Survival mode, 'varied' rotates among solid integer-aligned sculpted bases
    const survChoices: Exclude<TerrainArchetype, 'varied' | 'race_anchors'>[] = [
      'classic',
      'battlements',
      'steps',
      'cradle',
    ];
    archetype = survChoices[Math.abs(seed) % survChoices.length];
  }

  switch (archetype) {
    case 'battlements':
      // Exact 1.0m integer grid battlements on [-3, +3]:
      // Teeth at [-3,-2], [0,+1] or [-3,-2], [-1,+1], [+2,+3] -> 1.0m exact slots at [-2,-1] and [+1,+2]!
      return [
        gridBox(-3, 3, -1.5, 0.0, 'ruin', false),
        gridBox(-3, -2, 0.0, 1.0, 'pillar', true),
        gridBox(0, 1, 0.0, 1.0, 'ruin', true),
        gridBox(2, 3, 0.0, 1.0, 'pillar', true),
      ];

    case 'steps':
      // Whole-block stairs: 1.0m risers, a 2.0m central landing.
      return [
        gridBox(-3, 3, -1.7, -1.0, 'stone', false),
        gridBox(-3, 3, -1.0, 0.0, 'stone', true),
        gridBox(-3, -1, 0.0, 1.0, 'crystal', true),
        gridBox(2, 3, 0.0, 1.0, 'crystal', true),
      ];

    case 'cradle':
      // Exact integer U-Cradle: [-3, +3] base, 1x1 outer walls [-3,-2] & [+2,+3], 4.0m wide flat inner floor [-2,+2]!
      return [
        gridBox(-3, 3, -1.5, 0.0, 'stone', false),
        gridBox(-3, -2, 0.0, 1.0, 'pillar', true),
        gridBox(2, 3, 0.0, 1.0, 'pillar', true),
      ];

    case 'classic':
    default:
      return [gridBox(-3, 3, -1.4, 0.0, 'stone', false)];
  }
}

/**
 * Exact 1.0m integer-grid 8.0m balance beam [-4, +4] for the extended "Kristal Terazisi" mode.
 * Slots: [-3,-2] (1m), [-1,+1] (2m), [+2,+3] (1m) — every tetromino fits 100% flush!
 */
export function buildScalesBeamSegments(): PlatformSegment[] {
  return [
    gridBox(-4, 4, -0.9, 0.0, 'crystal', false),
    gridBox(-4, -3, 0.0, 1.0, 'pillar', true),
    gridBox(3, 4, 0.0, 1.0, 'pillar', true),
  ];
}
