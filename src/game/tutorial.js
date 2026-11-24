// This separate training map teaches the same capacity and timing decision as a ranked shift.
export const tutorial = {
  start: 'Depot',
  H: 42,
  nodes: ['Depot', 'Market', 'Exchange', 'Library', 'Bridge', 'Shelter', 'Harbor'],
  edges: [
    {src: 'Depot', dst: 'Market', cost: 5, windows: []},
    {src: 'Market', dst: 'Exchange', cost: 9, windows: []},
    {src: 'Exchange', dst: 'Library', cost: 13, windows: []},
    {src: 'Exchange', dst: 'Bridge', cost: 8, windows: []},
    {src: 'Bridge', dst: 'Harbor', cost: 13, windows: [[0, 27]]},
    {src: 'Bridge', dst: 'Shelter', cost: 11, windows: []},
  ],
  parcels: [
    {id: 'A', origin: 'Depot', drop: 'Exchange', value: 100, recovery: null, partial: 0},
    {id: 'B', origin: 'Market', drop: 'Library', value: 100, recovery: null, partial: 0},
    {id: 'C', origin: 'Exchange', drop: 'Harbor', value: 100, recovery: 'Shelter', partial: 40},
    {id: 'D', origin: 'Exchange', drop: 'Harbor', value: 100, recovery: 'Shelter', partial: 40},
  ],
};

export default tutorial;
