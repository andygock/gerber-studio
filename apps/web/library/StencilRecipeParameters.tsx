import { Fragment } from 'react';
import {
  defaultRadiusInvertedParameters,
  isRadiusInvertedHomePlateShape,
} from '../artwork/stencil-directional';
import type { ApertureEdit } from '../artwork/stencil-shapes';
import type { StencilTemplate } from '../artwork/stencil-templates';
import { stencilModificationLabel } from '../viewer/StencilModificationModes';
import { stencilShapeLabel } from '../viewer/StencilShapePicker';
import styles from './LibraryPanel.module.css';

type Fact = readonly [label: string, value: string | number | undefined];

const yesNo = (value: boolean | undefined) =>
  value === undefined ? undefined : value ? 'Yes' : 'No';
const quantity = (value: number | undefined, unit: string) =>
  value === undefined ? undefined : `${value}${unit === '%' || unit === '°' ? '' : ' '}${unit}`;
const stated = (value: number | null, unit: string) => quantity(value ?? undefined, unit) ?? 'Off';
// These are saved terms. Equivalent dimensions measured on the sample belong in the preview.
function length(primary: number, percent: boolean, secondary?: number) {
  const unit = percent ? '%' : 'mm';
  const otherUnit = percent ? 'mm' : '%';
  if (!primary && secondary) return quantity(secondary, otherUnit);
  return secondary
    ? `${quantity(primary, unit)} ${secondary < 0 ? '−' : '+'} ${quantity(Math.abs(secondary), otherUnit)}`
    : quantity(primary, unit);
}

function editFacts(edit: ApertureEdit): readonly Fact[] {
  switch (edit.kind) {
    case 'offset':
      return [['Edge offset', length(edit.distanceMm, false, edit.mixedUnits?.distance)]];
    case 'dimensions':
      return [
        ['Retained width', length(edit.widthPercent, true, edit.mixedUnits?.width)],
        ['Retained height', length(edit.heightPercent, true, edit.mixedUnits?.height)],
      ];
    case 'area':
      return [
        ['Area reduction', quantity(edit.reductionPercent, '%')],
        ['Shorter-side adjustment', quantity(edit.mixedUnits?.shortSide, 'mm')],
      ];
    case 'target':
      return [
        ['Target width', length(edit.widthMm, false, edit.mixedUnits?.width)],
        ['Target height', length(edit.heightMm, false, edit.mixedUnits?.height)],
      ];
    case 'panes':
      return [
        ['Rows', edit.rows],
        ['Columns', edit.columns],
        ['Bridge width', length(edit.webMm, false, edit.mixedUnits?.web)],
        ['Boundary inset', length(edit.insetMm, false, edit.mixedUnits?.inset)],
        ['Target coverage', stated(edit.coveragePercent, '%')],
        [
          'Coverage adjustment',
          edit.coveragePercent === null
            ? undefined
            : edit.coverageLock === 'inset'
              ? 'Lock boundary inset'
              : edit.coverageLock === 'bridge'
                ? 'Lock bridge width'
                : 'Shrink panes uniformly',
        ],
      ];
    case 'grid': {
      const percent = edit.dimensionUnits === 'percent';
      const labels = {
        webXmm: 'Horizontal web',
        webYmm: 'Vertical web',
        marginXmm: 'Horizontal margin',
        marginYmm: 'Vertical margin',
        radiusMm: 'Corner radius',
      } as const;
      return [
        ['Rows', edit.rows],
        ['Columns', edit.columns],
        ...Object.entries(labels).map(([field, label]) => {
          const key = field as keyof typeof labels;
          return [label, length(edit[key], percent, edit.mixedUnits?.[key])] as const;
        }),
        ['Grid rotation', quantity(edit.rotationDegrees, '°')],
        ['Target coverage', stated(edit.coveragePercent, '%')],
        [
          'Coverage reference',
          edit.coverageReference === 'copper' ? 'Paired copper' : 'Original opening',
        ],
        ['Calculated dimension', edit.coverageSolve ? labels[edit.coverageSolve] : undefined],
      ];
    }
    case 'shape': {
      const percent = edit.dimensionUnits === 'percent';
      const parameterPercent = edit.parameterUnits === 'percent';
      const special = isRadiusInvertedHomePlateShape(edit.shape);
      // Older and uncustomised recipes omit the tuple and use the shared profile defaults.
      const proportions = special
        ? (edit.radiusInverted ?? defaultRadiusInvertedParameters)
        : undefined;
      return [
        ['Shape', stencilShapeLabel(edit.shape)],
        [
          edit.shape === 'circle' ? 'Diameter' : 'Width',
          special ? undefined : length(edit.widthMm, percent, edit.mixedUnits?.width),
        ],
        [
          'Height',
          special || edit.shape === 'circle'
            ? undefined
            : length(edit.heightMm, percent, edit.mixedUnits?.height),
        ],
        [
          'Corner radius',
          special ? undefined : length(edit.radiusMm, percent, edit.mixedUnits?.radius),
        ],
        ['Reduction first', quantity(edit.reductionFirstPercent, '%') ?? 'Off'],
        ['Target coverage', quantity(edit.shapeCoverage?.percent, '%') ?? 'Off'],
        [
          'Coverage adjustment',
          edit.shapeCoverage &&
            {
              proportional: 'Scale proportionally',
              keepWidth: 'Keep width',
              keepHeight: 'Keep height',
            }[edit.shapeCoverage.adjust],
        ],
        [
          'Shoulder / notch depth',
          edit.depth === undefined
            ? undefined
            : length(edit.depth, parameterPercent, edit.mixedUnits?.depth),
        ],
        [
          'Nose / notch mouth',
          edit.mouth === undefined
            ? undefined
            : length(edit.mouth, parameterPercent, edit.mixedUnits?.mouth),
        ],
        [
          'Split gap',
          edit.splitGapMm === undefined
            ? undefined
            : length(edit.splitGapMm, percent, edit.mixedUnits?.split),
        ],
        ['First shoulder', quantity(proportions?.firstShoulderPercent, '%')],
        ['Notch width', quantity(proportions?.notchWidthPercent, '%')],
        ['Second shoulder', quantity(proportions?.secondShoulderPercent, '%')],
        ['Notch inset', quantity(proportions?.insetPercent, '%')],
        ['Rotation', quantity(edit.rotationDegrees, '°')],
        ['Mirror X', yesNo(edit.flipX)],
        ['Anchor', edit.anchor === 'centre' ? 'Bounds centre' : 'Source / frame origin'],
        ['Offset X', length(edit.offset.x, false, edit.mixedUnits?.offsetX)],
        ['Offset Y', length(edit.offset.y, false, edit.mixedUnits?.offsetY)],
        ['Fit custom shape', edit.pattern ? yesNo(edit.fit ?? false) : undefined],
        [
          'Custom shape anchor',
          edit.patternAnchor && `${edit.patternAnchor.x}, ${edit.patternAnchor.y} mm`,
        ],
        ['Custom shape area', quantity(edit.pattern?.areaMm2, 'mm²')],
        ['Custom shape revision', edit.patternPin?.revisionId],
      ];
    }
  }
}

function Facts({ facts }: { facts: readonly Fact[] }) {
  return (
    <dl className={styles.facts}>
      {facts.map(
        ([label, value]) =>
          value !== undefined &&
          value !== '' && (
            <Fragment key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </Fragment>
          ),
      )}
    </dl>
  );
}

export function StencilRecipeParameters({ template }: { template: StencilTemplate }) {
  const { edit, frame, facing, profile, customer, family } = template;
  const limits = profile.limits;
  return (
    <section aria-label="Saved stencil parameters">
      <h4>Saved stencil parameters</h4>
      <Facts
        facts={[
          ['Operation', stencilModificationLabel(edit.kind)],
          ...editFacts(edit),
          ['Facing', facing === 'inward' ? 'Inward' : facing === 'outward' ? 'Outward' : undefined],
          ['Axes', frame.axes === 'world' ? 'World' : 'Local'],
          ['Frame angle', quantity(frame.angleDegrees, '°')],
          ['Customer', customer],
          ['Package family', family],
          ['Custom shape entry', template.customRevision?.entryId],
        ]}
      />
      <h4>Saved manufacturing checks</h4>
      <Facts
        facts={[
          ['Profile', `${profile.name} · revision ${profile.revision}`],
          ['Foil thickness', quantity(limits.thicknessMm, 'mm')],
          ['Minimum area ratio', limits.minimumAreaRatio],
          ['Minimum metal between openings', quantity(limits.minimumWebMm, 'mm')],
          ['Automatic metal spacing limit', yesNo(limits.automaticWeb)],
          ['Minimum opening', quantity(limits.minimumOpeningMm, 'mm')],
          ['Automatic opening limit', yesNo(limits.automaticOpening)],
          ['Minimum opening area', quantity(limits.minimumAreaMm2, 'mm²')],
          ['Minimum corner angle', quantity(limits.minimumCornerDegrees, '°')],
          ['Minimum blank clearance', quantity(limits.minimumEdgeMm, 'mm')],
          [
            'Blank bounds',
            limits.blank
              ? `${limits.blank.min.x}, ${limits.blank.min.y} to ${limits.blank.max.x}, ${limits.blank.max.y} mm`
              : 'Off',
          ],
        ]}
      />
    </section>
  );
}
