export type ChartKind = "bar" | "line";

export interface ChartPoint {
  label: string;
  value: number;
}

export interface ChartSpec {
  title: string;
  unit: string;
  points: readonly ChartPoint[];
  kind?: ChartKind;
  description?: string;
}

const WIDTH = 760;
const HEIGHT = 468;
const MARGIN = { top: 92, right: 28, bottom: 76, left: 72 };
const PLOT_WIDTH = WIDTH - MARGIN.left - MARGIN.right;
const PLOT_HEIGHT = HEIGHT - MARGIN.top - MARGIN.bottom;
const PLOT_BOTTOM = MARGIN.top + PLOT_HEIGHT;
const FONT =
  "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

export class ChartError extends Error {
  override readonly name = "ChartError";
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function truncate(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

function formatNumber(value: number): string {
  const magnitude = Math.abs(value);
  if (magnitude >= 1_000_000) {
    return `${trimDecimal(value / 1_000_000)}M`;
  }
  if (magnitude >= 10_000) {
    return `${trimDecimal(value / 1_000)}k`;
  }
  if (Number.isInteger(value)) return String(value);
  return trimDecimal(value);
}

function trimDecimal(value: number): string {
  return value.toFixed(2).replace(/\.?0+$/, "");
}

function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const exponent = Math.floor(Math.log10(raw));
  const magnitude = 10 ** exponent;
  const fraction = raw / magnitude;
  const nice =
    fraction <= 1
      ? 1
      : fraction <= 2
        ? 2
        : fraction <= 2.5
          ? 2.5
          : fraction <= 5
            ? 5
            : 10;
  return nice * magnitude;
}

function stableId(input: string): string {
  let hash = 2_166_136_261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(36);
}

function validate(spec: ChartSpec): void {
  if (!spec.title.trim()) throw new ChartError("Chart title is required");
  if (!spec.unit.trim()) throw new ChartError("Chart unit is required");
  if (spec.points.length === 0) {
    throw new ChartError("Chart needs at least one point");
  }
  if (spec.points.length > 24) {
    throw new ChartError("Chart supports at most 24 points");
  }
  for (const point of spec.points) {
    if (!point.label.trim()) throw new ChartError("Every point needs a label");
    if (!Number.isFinite(point.value)) {
      throw new ChartError(`Point "${point.label}" has a non-finite value`);
    }
  }
}

export function chartAltText(spec: ChartSpec): string {
  const kind = spec.kind === "line" ? "Line" : "Bar";
  const values = spec.points
    .map((point) => `${point.label}: ${formatNumber(point.value)}`)
    .join("; ");
  return `${kind} chart titled "${spec.title}" in ${spec.unit}. ${values}.`;
}

/**
 * Render a self-contained, accessible SVG chart. All labels and values are
 * XML-escaped; the result contains no scripts or external references.
 */
export function renderChartSvg(spec: ChartSpec): string {
  validate(spec);

  const kind: ChartKind = spec.kind ?? "bar";
  const id = stableId(
    `${spec.title}|${spec.unit}|${kind}|${spec.points
      .map((point) => `${point.label}:${point.value}`)
      .join(",")}`,
  );
  const titleId = `bridge-chart-title-${id}`;
  const descId = `bridge-chart-desc-${id}`;

  const values = spec.points.map((point) => point.value);
  const rawMax = Math.max(0, ...values);
  const rawMin = Math.min(0, ...values);
  const rawSpan = rawMax - rawMin || 1;
  const step = niceStep(rawSpan / 4);
  const min = Math.floor(rawMin / step) * step;
  const max = Math.ceil(rawMax / step) * step || min + step;
  const span = max - min;
  const ticks = Math.max(1, Math.round(span / step));
  const yFor = (value: number): number =>
    MARGIN.top + ((max - value) / span) * PLOT_HEIGHT;

  const baseline = yFor(0);
  const slot = PLOT_WIDTH / spec.points.length;
  const barWidth = Math.min(52, slot * 0.62);
  const xFor = (index: number): number =>
    MARGIN.left + slot * (index + 0.5);

  const grid: string[] = [];
  for (let tick = 0; tick <= ticks; tick += 1) {
    const value = min + (span * tick) / ticks;
    const y = yFor(value);
    grid.push(
      `    <line x1="${MARGIN.left}" y1="${y.toFixed(2)}" x2="${
        MARGIN.left + PLOT_WIDTH
      }" y2="${y.toFixed(2)}" stroke="#e2e8f0" stroke-width="1" />`,
      `    <text x="${MARGIN.left - 12}" y="${y.toFixed(
        2,
      )}" text-anchor="end" dominant-baseline="middle" font-size="11" fill="#64748b">${escapeXml(
        formatNumber(value),
      )}</text>`,
    );
  }

  const labels: string[] = spec.points.map((point, index) => {
    const x = xFor(index);
    const rotate = spec.points.length > 6;
    const transform = rotate ? ` transform="rotate(-28 ${x} ${PLOT_BOTTOM + 22})"` : "";
    const anchor = rotate ? "end" : "middle";
    return `    <text x="${x.toFixed(2)}" y="${
      PLOT_BOTTOM + 22
    }" text-anchor="${anchor}" font-size="11" fill="#475569"${transform}>${escapeXml(
      truncate(point.label, 18),
    )}</text>`;
  });

  let marks: string[];
  if (kind === "line") {
    const coordinates = spec.points.map((point, index) => {
      const x = xFor(index);
      const y = yFor(point.value);
      return { x, y, point };
    });
    const path = coordinates
      .map(({ x, y }, index) => `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`)
      .join(" ");
    marks = [
      `    <path d="${path}" fill="none" stroke="#0f766e" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />`,
      ...coordinates.map(({ x, y, point }) => {
        const label =
          spec.points.length <= 12
            ? `\n      <text x="${x.toFixed(2)}" y="${(y - 12).toFixed(
                2,
              )}" text-anchor="middle" font-size="10" fill="#0f172a">${escapeXml(
                formatNumber(point.value),
              )}</text>`
            : "";
        return `    <g>\n      <circle cx="${x.toFixed(2)}" cy="${y.toFixed(
          2,
        )}" r="4" fill="#0f766e" stroke="#ffffff" stroke-width="2" />${label}\n    </g>`;
      }),
    ];
  } else {
    marks = spec.points.map((point, index) => {
      const x = xFor(index);
      const valueY = yFor(point.value);
      const top = Math.min(valueY, baseline);
      const height = Math.abs(valueY - baseline);
      const color = point.value < 0 ? "#b91c1c" : "#0f766e";
      const labelY =
        point.value >= 0 ? Math.max(MARGIN.top + 10, valueY - 8) : valueY + 16;
      return `    <g>\n      <rect x="${(x - barWidth / 2).toFixed(2)}" y="${top.toFixed(
        2,
      )}" width="${barWidth.toFixed(2)}" height="${height.toFixed(
        2,
      )}" rx="4" fill="${color}" />\n      <text x="${x.toFixed(
        2,
      )}" y="${labelY.toFixed(2)}" text-anchor="middle" font-size="10.5" fill="#0f172a">${escapeXml(
        formatNumber(point.value),
      )}</text>\n    </g>`;
    });
  }

  const description =
    spec.description?.trim() || chartAltText(spec);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-labelledby="${titleId} ${descId}" font-family="${FONT}">`,
    `  <title id="${titleId}">${escapeXml(spec.title)}</title>`,
    `  <desc id="${descId}">${escapeXml(description)}</desc>`,
    `  <rect x="0" y="0" width="${WIDTH}" height="${HEIGHT}" rx="14" fill="#ffffff" stroke="#e2e8f0" />`,
    `  <text x="${MARGIN.left}" y="34" font-size="20" font-weight="600" fill="#0f172a">${escapeXml(
      spec.title,
    )}</text>`,
    `  <text x="${MARGIN.left}" y="56" font-size="12" fill="#64748b">${escapeXml(
      spec.unit,
    )}</text>`,
    `  <line x1="${MARGIN.left}" y1="${baseline.toFixed(2)}" x2="${
      MARGIN.left + PLOT_WIDTH
    }" y2="${baseline.toFixed(2)}" stroke="#94a3b8" stroke-width="1.5" />`,
    ...grid,
    ...marks,
    ...labels,
    "</svg>",
  ].join("\n");
}
