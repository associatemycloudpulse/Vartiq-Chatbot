// Tiny trend line for a KPI tile (inline SVG, no axes, no numbers: the tile's figure is the value, this only shows the shape).
// Styled by ./reports.css (.spark). Rendered by pages/admin/reports/Reports.jsx (StatTile).
import { sparkPoints } from './insightFormat'

const WIDTH = 84
const HEIGHT = 28

/**
 * Sparkline for `values` (one per day, null for a day without a value). Draws nothing for fewer than two values.
 * Hidden from screen readers: the same numbers are in the chart cards and their table views.
 * Used in: pages/admin/reports/Reports.jsx (StatTile).
 */
export default function Sparkline({ values }) {
  const points = sparkPoints(values, WIDTH, HEIGHT)
  if (!points) return null
  const [lastX, lastY] = points.split(' ').at(-1).split(',')
  return (
    <svg className="spark" width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      <polyline className="spark-line" points={points} />
      <circle className="spark-dot" cx={lastX} cy={lastY} r={3} />
    </svg>
  )
}
