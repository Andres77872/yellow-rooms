// Parameterise the fabric by distance from the fastened edge (u). A
// folded sheet needs the same wind at a common edge on adjacent panels.
export function fabric(b, mat, rows, columns, sample) {
  const rings = Array.from({ length: rows + 1 }, (_, i) =>
    Array.from({ length: columns + 1 }, (_, j) => sample(i / rows, j / columns)),
  )
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < columns; j++) {
      const [a, c] = [rings[i], rings[i + 1]]
      b.quad(mat, a[j], a[j + 1], c[j + 1], c[j], 'detail', [
        [i / rows, j / columns],
        [i / rows, (j + 1) / columns],
        [(i + 1) / rows, (j + 1) / columns],
        [(i + 1) / rows, j / columns],
      ])
    }
}
