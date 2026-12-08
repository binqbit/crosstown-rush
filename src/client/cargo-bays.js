// Rebuild the two physical places from confirmed actions. A parcel keeps its
// original place when its neighbour is delivered or the shift is reopened.
export function cargoBays(board, actions) {
  const bays = [board.parcels[0], null];
  for (const [kind, ...ids] of actions) {
    if (kind === 'pick') {
      const free = bays.indexOf(null);
      bays[free] = board.parcels.find(parcel => parcel.id === ids[0]);
    } else if (kind === 'drop') {
      for (const [index, parcel] of bays.entries()) {
        if (parcel && ids.includes(parcel.id)) bays[index] = null;
      }
    }
  }
  return bays;
}
