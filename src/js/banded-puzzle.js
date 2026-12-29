// The reordering puzzle of the banded systems tutorial: two joints, A and B, at four moments.
/** In an order that gives a narrow band. */
export const UNKNOWNS = ['A1', 'B1', 'A2', 'B2', 'A3', 'B3', 'A4', 'B4'];
/** Unknowns that share a cost: the same joint a moment later, or the other joint at that moment. */
export const LINKS = [
  ['A1', 'A2'],
  ['A2', 'A3'],
  ['A3', 'A4'],
  ['B1', 'B2'],
  ['B2', 'B3'],
  ['B3', 'B4'],
  ['A1', 'B1'],
  ['A2', 'B2'],
  ['A3', 'B3'],
  ['A4', 'B4'],
];
export const START_ORDER = ['A1', 'B3', 'A4', 'B1', 'A3', 'B4', 'B2', 'A2'];
