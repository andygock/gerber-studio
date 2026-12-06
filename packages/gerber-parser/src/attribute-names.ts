const standardNames: ReadonlyMap<string, 'TF' | 'TA' | 'TO'> = new Map([
  ...'Part FileFunction FilePolarity SameCoordinates CreationDate GenerationSoftware ProjectId MD5'
    .split(' ')
    .map((name) => ['.' + name, 'TF'] as const),
  ...'AperFunction DrillTolerance FlashText'.split(' ').map((name) => ['.' + name, 'TA'] as const),
  ...'N P C CRot CMfr CMPN CVal CMnt CFtp CPgN CPgD CHgt CLbN CLbD CSup'
    .split(' ')
    .map((name) => ['.' + name, 'TO'] as const),
]);

/** The prescribed scope of a reserved Gerber attribute name (§3.5). */
export function standardAttributeScope(name: string): 'TF' | 'TA' | 'TO' | undefined {
  return standardNames.get(name);
}
