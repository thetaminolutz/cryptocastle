// The things you can steer. Each is a rigid shape made of parts, with its own strengths.
//   parts: ['c', x, y, radius] or ['r', x, y, width, height, angle]
//   quick: free speed · power: how little weight slows it · carry: things it can hold · grab: reach for sparks · turn: spin speed
const LIGHTS = [
  { id: 'pearl', name: 'Pearl', perk: 'Good at everything', parts: [['c', 0, 0, 36]], quick: 1, power: 1, carry: 4, grab: 56, need: null },
  { id: 'oar', name: 'Old Oar', perk: 'Sweeps a wide path', parts: [['r', 0, 0, 150, 24, 0], ['c', -66, 0, 21], ['c', 66, 0, 21]], quick: .85, power: 1, carry: 3, grab: 80, need: ['sparks', 40] },
  { id: 'glass', name: 'Sea Glass', perk: 'Small and very quick', parts: [['c', 0, 0, 27]], quick: 1.5, power: 1.5, carry: 3, grab: 50, need: ['zone', 8] },
  { id: 'bell', name: 'Ship Bell', perk: 'Shoves heavy things with ease', parts: [['c', 0, 0, 46]], quick: .75, power: 3, carry: 4, grab: 66, need: ['sparks', 150] },
  { id: 'crescent', name: 'Crescent', perk: 'A scoop that carries six', parts: [['r', 0, 20, 74, 24, 0], ['r', -48, 0, 58, 22, 1.05], ['r', 48, 0, 58, 22, -1.05]], quick: .95, power: 1.2, carry: 6, grab: 66, need: ['drift', 500] },
  { id: 'twins', name: 'Twin Lanterns', perk: 'Two lights that circle', parts: [['c', -39, 0, 27], ['c', 39, 0, 27]], quick: 1, power: 1.2, carry: 4, grab: 84, turn: 4, need: ['zone', 15] },
  { id: 'moon', name: 'Little Moon', perk: 'Pulls in sparks, carries five', parts: [['c', 0, 0, 40]], quick: 1.15, power: 1.8, carry: 5, grab: 170, need: ['won', 1] }
];
const needText = ([kind, n]) => ({ sparks: `Collect ${n} sparks`, zone: `Reach zone ${n + 1}`, drift: `Drift ${n} m in endless`, won: 'Reach the moonlight' })[kind];
