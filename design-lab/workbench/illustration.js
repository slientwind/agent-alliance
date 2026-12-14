// A print-style axonometric drawing for the packaging procurement task.
function packagingDrawing() {
  const point = (x, y, z) => [226 + (x - y) * 0.93, 199 + (x + y) * 0.4 - z];
  const pts = (c) =>
    c
      .map((p) =>
        point(...p)
          .map((n) => n.toFixed(1))
          .join(","),
      )
      .join(" ");
  const face = (p, color, edge = "#234b40") =>
    '<polygon points="' +
    pts(p) +
    '" fill="' +
    color +
    '" stroke="' +
    edge +
    '" stroke-width="1" stroke-linejoin="round"/>';
  const line = (a, b, color, width = 1) =>
    '<polyline fill="none" stroke="' +
    color +
    '" stroke-width="' +
    width +
    '" points="' +
    pts([a, b]) +
    '"/>';
  const cube = (x, y, z, w, d, h, c) =>
    face(
      [
        [x, y, z + h],
        [x + w, y, z + h],
        [x + w, y + d, z + h],
        [x, y + d, z + h],
      ],
      c[0],
    ) +
    face(
      [
        [x, y + d, z],
        [x + w, y + d, z],
        [x + w, y + d, z + h],
        [x, y + d, z + h],
      ],
      c[1],
    ) +
    face(
      [
        [x + w, y, z],
        [x + w, y + d, z],
        [x + w, y + d, z + h],
        [x + w, y, z + h],
      ],
      c[2],
    );
  const crate = (x, y, z, w, d, h, c) => {
    let s = cube(x, y, z, w, d, h, c),
      m = x + w * 0.42,
      n = x + w * 0.57;
    s +=
      face(
        [
          [m, y, z + h],
          [n, y, z + h],
          [n, y + d, z + h],
          [m, y + d, z + h],
        ],
        "#dfcda5",
      ) +
      face(
        [
          [m, y + d, z + h],
          [n, y + d, z + h],
          [n, y + d, z + h - 11],
          [m, y + d, z + h - 11],
        ],
        "#d3ba8b",
      );
    for (let i = 0; i < 12; i++)
      s += line(
        [x + 6 + i * 1.2, y + d, z + 5],
        [x + 6 + i * 1.2, y + d, z + 14],
        i % 3 ? "#345346" : c[1],
        i % 2 ? 1 : 0.7,
      );
    s += line([x + w, y + 4, z + 5], [x + w, y + d - 4, z + 5], "#597160", 0.7);
    return s;
  };
  let ground = "";
  for (let i = -280; i < 270; i += 18) {
    ground +=
      line([i, -220, -13], [i, 240, -13], "#6a8c74", 0.55) +
      line([-280, i, -13], [270, i, -13], "#6a8c74", 0.55);
  }
  let drawing = "";
  for (let x of [-68, -12, 47])
    drawing += cube(x, -58, -9, 18, 117, 8, ["#738977", "#516f5e", "#3e594d"]);
  for (let y = -59; y < 64; y += 16)
    drawing += cube(-73, y, 0, 146, 12, 5, ["#a6b599", "#839882", "#597665"]);
  const sage = ["#cdd2ae", "#aebd9b", "#8ba58c"],
    clay = ["#f3bd8c", "#daa47c", "#b58060"],
    ivory = ["#e0ddbd", "#c7ccac", "#a5b399"];
  drawing +=
    crate(-62, -51, 5, 65, 52, 48, sage) +
    crate(5, -51, 5, 59, 52, 48, ivory) +
    crate(-62, 4, 5, 65, 49, 48, ivory) +
    crate(5, 4, 5, 59, 49, 48, sage) +
    crate(-50, -38, 54, 66, 56, 55, clay);
  return (
    '<svg class="pack-art" viewBox="0 0 420 280" aria-hidden="true"><defs><linearGradient id="gridFade"><stop stop-color="white" stop-opacity="0"/><stop offset=".38" stop-color="white" stop-opacity=".52"/><stop offset="1" stop-color="white" stop-opacity=".8"/></linearGradient><mask id="ground"><rect width="420" height="280" fill="url(#gridFade)"/></mask></defs><g mask="url(#ground)">' +
    ground +
    '</g><g transform="translate(0 -10)">' +
    drawing +
    '</g><g fill="none" stroke="var(--line-strong)" stroke-width=".85"><path d="M222 75v-19l19-13h54M318 181l25-20h39"/><circle cx="222" cy="75" r="2.3"/><circle cx="318" cy="181" r="2.3"/></g><g fill="var(--muted)" font-family="monospace" font-size="7.5" letter-spacing="1"><text x="244" y="38">KRAFT / B-03</text><text x="344" y="155">LOT 12</text></g></svg>'
  );
}
