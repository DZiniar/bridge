import { describe, expect, it } from "vitest";
import {
  ChartError,
  chartAltText,
  renderChartSvg,
  type ChartSpec,
} from "../src/charts.js";

const spec: ChartSpec = {
  title: "Tickets by status",
  unit: "tickets",
  points: [
    { label: "open", value: 12 },
    { label: "resolved", value: 27 },
  ],
};

describe("renderChartSvg", () => {
  it("renders an accessible inline SVG with a title and description", () => {
    const svg = renderChartSvg(spec);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('role="img"');
    expect(svg).toContain("aria-labelledby=");
    expect(svg).toContain("<title");
    expect(svg).toContain("<desc");
    expect(svg).toContain("Tickets by status");
    expect(svg).toContain("tickets");
    expect(svg).toContain("<rect");
    expect(svg).toContain(">27<");
    expect(svg).not.toContain("<script");
  });

  it("is deterministic for the same spec", () => {
    expect(renderChartSvg(spec)).toBe(renderChartSvg(spec));
  });

  it("escapes XML in titles, units, descriptions and labels", () => {
    const svg = renderChartSvg({
      title: 'Revenue <script>alert("x")</script>',
      unit: "USD & cents",
      description: "A <desc> & test",
      points: [{ label: '<open & "shut">', value: 3 }],
    });
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("USD &amp; cents");
    expect(svg).toContain("&lt;open &amp; &quot;shut&quot;&gt;");
    expect(svg).toContain("A &lt;desc&gt; &amp; test");
  });

  it("renders line charts with a path and point markers", () => {
    const svg = renderChartSvg({ ...spec, kind: "line" });
    expect(svg).toContain("<path");
    expect(svg).toContain("<circle");
    expect(svg).not.toContain('fill="#0f766e" />\n      <text');
  });

  it("handles negative values and all-zero data", () => {
    const negative = renderChartSvg({
      title: "Delta",
      unit: "USD",
      points: [
        { label: "jan", value: -10 },
        { label: "feb", value: 15 },
      ],
    });
    expect(negative).toContain("#b91c1c");
    expect(() =>
      renderChartSvg({
        title: "Flat",
        unit: "units",
        points: [{ label: "only", value: 0 }],
      }),
    ).not.toThrow();
  });

  it("uses a custom description when supplied", () => {
    const svg = renderChartSvg({ ...spec, description: "Custom summary." });
    expect(svg).toContain("Custom summary.");
  });

  it("rejects empty, oversized and non-finite data", () => {
    expect(() => renderChartSvg({ ...spec, title: " " })).toThrow(ChartError);
    expect(() => renderChartSvg({ ...spec, unit: " " })).toThrow(ChartError);
    expect(() => renderChartSvg({ ...spec, points: [] })).toThrow(ChartError);
    expect(() =>
      renderChartSvg({
        ...spec,
        points: Array.from({ length: 25 }, (_, index) => ({
          label: `p${index}`,
          value: index,
        })),
      }),
    ).toThrow(/at most 24/);
    expect(() =>
      renderChartSvg({
        ...spec,
        points: [{ label: "nan", value: Number.NaN }],
      }),
    ).toThrow(/non-finite/);
    expect(() =>
      renderChartSvg({ ...spec, points: [{ label: " ", value: 1 }] }),
    ).toThrow(/label/);
  });

  it("builds a useful alt text", () => {
    expect(chartAltText(spec)).toBe(
      'Bar chart titled "Tickets by status" in tickets. open: 12; resolved: 27.',
    );
  });
});
