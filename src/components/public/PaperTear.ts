export type Point = readonly [number, number];

// Nine irregular pieces that tile the unit square (y points down). Neighbours
// share the exact same tear, so the assembled sheet has no holes or overlaps.
const NODES: Point[][] = [
  [
    [0, 0],
    [0.29, 0],
    [0.77, 0],
    [1, 0],
  ],
  [
    [0, 0.29],
    [0.33, 0.25],
    [0.72, 0.31],
    [1, 0.28],
  ],
  [
    [0, 0.7],
    [0.3, 0.73],
    [0.75, 0.68],
    [1, 0.74],
  ],
  [
    [0, 1],
    [0.36, 1],
    [0.69, 1],
    [1, 1],
  ],
];

export function tornPieces(detail: number): Point[][] {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  const tear = ([ax, ay]: Point, [bx, by]: Point): Point[] => {
    // The outer edges stay straight: they are the edges of the page.
    if ((ax === bx && ax % 1 === 0) || (ay === by && ay % 1 === 0))
      return [
        [ax, ay],
        [bx, by],
      ];
    const dx = bx - ax,
      dy = by - ay;
    const bend = random() * 0.09;
    return Array.from({ length: detail + 1 }, (_, i): Point => {
      const t = i / detail;
      if (i === 0) return [ax, ay];
      if (i === detail) return [bx, by];
      const offset = Math.sin(t * Math.PI) * bend + random() * 0.022;
      return [ax + dx * t - dy * offset, ay + dy * t + dx * offset];
    });
  };
  const across = NODES.map((row) =>
    row.slice(1).map((point, i) => tear(row[i], point)),
  );
  const down = NODES.slice(1).map((row, y) =>
    row.map((point, x) => tear(NODES[y][x], point)),
  );
  return Array.from({ length: 9 }, (_, i) => {
    const x = i % 3,
      y = Math.floor(i / 3);
    return [
      ...across[y][x].slice(0, -1),
      ...down[y][x + 1].slice(0, -1),
      ...across[y + 1][x].toReversed().slice(0, -1),
      ...down[y][x].toReversed().slice(0, -1),
    ];
  });
}

export function pieceCenter(piece: Point[]): Point {
  const xs = piece.map((p) => p[0]),
    ys = piece.map((p) => p[1]);
  return [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...ys) + Math.max(...ys)) / 2,
  ];
}
