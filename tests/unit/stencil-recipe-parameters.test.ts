// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it } from 'vitest';
import { defaultProfileSnapshot } from '../../apps/web/artwork/stencil-analysis';
import {
  radiusInvertedHomePlateShape,
  radiusInvertedHomePlateThreeArcShape,
} from '../../apps/web/artwork/stencil-directional';
import type { StencilTemplate } from '../../apps/web/artwork/stencil-templates';
import { StencilRecipeParameters } from '../../apps/web/library/StencilRecipeParameters';

afterEach(cleanup);

it.each([
  { shape: radiusInvertedHomePlateShape },
  { shape: radiusInvertedHomePlateThreeArcShape },
] as const)(
  'shows effective profile percentages for $shape with and without overrides',
  ({ shape }) => {
    const template = {
      version: 1,
      edit: {
        kind: 'shape',
        shape,
        widthMm: 100,
        heightMm: 100,
        radiusMm: 0,
        rotationDegrees: 0,
        anchor: 'centre',
        offset: { x: 0, y: 0 },
      },
      frame: { axes: 'world', angleDegrees: 0 },
      profile: defaultProfileSnapshot,
      customer: '',
      family: '',
    } satisfies StencilTemplate;
    const { rerender } = render(createElement(StencilRecipeParameters, { template }));
    const proportions = () =>
      ['First shoulder', 'Notch width', 'Second shoulder', 'Notch inset'].map(
        (label) => screen.getByText(label).nextElementSibling?.textContent,
      );
    expect(proportions()).toEqual(['20%', '60%', '20%', '33%']);
    expect(screen.getByText('Minimum metal between openings').nextElementSibling?.textContent).toBe(
      '0.15 mm',
    );

    rerender(
      createElement(StencilRecipeParameters, {
        template: {
          ...template,
          edit: {
            ...template.edit,
            radiusInverted: {
              firstShoulderPercent: 25,
              notchWidthPercent: 60,
              secondShoulderPercent: 15,
              insetPercent: 28,
            },
          },
        },
      }),
    );
    expect(proportions()).toEqual(['25%', '60%', '15%', '28%']);
  },
);
