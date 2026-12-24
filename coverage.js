// The denominator is the AU roster × the years offered by this indicator.
// Never infer observations from a different year, indicator or geographic level.
export function coverage({ years, values }, countries, year) {
  if (!years.includes(year)) throw new RangeError('Year outside this series')
  const rows = countries.map(({ iso, name }) => {
    const observed = years.map(y => Number.isFinite(values[iso]?.[y]))
    const available = years.filter((_, i) => observed[i])
    return { iso, name, observed, latest: available.at(-1), count: available.length,
      present: observed[years.indexOf(year)] }
  })
  return {
    rows,
    reported: rows.filter(row => row.present).length,
    observations: rows.reduce((sum, row) => sum + row.count, 0),
    possible: countries.length * years.length
  }
}
