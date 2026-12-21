// Lays out a flowchart: which step goes in which row, and how the lines run.
// The model names the steps and what leads to what. The places come from
// here, so boxes, lines and the words on lines never cover each other.
// Used by the layer page (app/annotate-view.js) and by tests.
(() => {
  const GAP = { across: 34, row: 22 };
  const LANE = 14; // room for a line that passes a row

  // boxes: [{ id, width, height, shape }]. links: [{ from, to, label }],
  // label: { width, height } when the line carries words. Rows run down.
  function rows(boxes, links) {
    const items = new Map(
      boxes.map((b) => [b.id, { ...b, next: [], row: 0, real: true }]),
    );
    const edges = links.map((link) => ({ link, a: link.from, b: link.to }));
    for (const e of edges) items.get(e.a).next.push(e);
    // A link back to an earlier step is turned round while placing rows.
    const seen = new Map();
    const order = [];
    const visit = (id) => {
      seen.set(id, 1);
      for (const e of items.get(id).next) {
        if (seen.get(e.b) === 1) e.back = true;
        else if (!seen.has(e.b)) visit(e.b);
      }
      seen.set(id, 2);
      order.unshift(id);
    };
    for (const b of boxes) if (!seen.has(b.id)) visit(b.id);
    for (const e of edges) if (e.back) [e.a, e.b] = [e.b, e.a];
    for (const id of order)
      for (const e of edges)
        if (e.a === id)
          items.get(e.b).row = Math.max(
            items.get(e.b).row,
            items.get(id).row + 2,
          );
    // Every second row holds the words on lines, or nothing.
    const table = [];
    const put = (item) => (table[item.row] ||= []).push(item);
    for (const id of order) put(items.get(id));
    for (const [i, e] of edges.entries()) {
      const top = items.get(e.a),
        bottom = items.get(e.b);
      const words = e.back ? bottom.row - 1 : top.row + 1;
      e.path = [top];
      for (let row = top.row + 1; row < bottom.row; row++) {
        const label = row === words && e.link.label;
        const lane = {
          id: "lane-" + i + "-" + row,
          row,
          width: label ? label.width : LANE,
          height: label ? label.height : 0,
          label: !!label,
        };
        if (label) e.words = lane;
        put(lane);
        e.path.push(lane);
      }
      e.path.push(bottom);
    }
    for (let i = 0; i < table.length; i++) table[i] ||= [];
    return { items, edges, table };
  }

  // Centres as close as possible to where each item wants to be, in order
  // and without overlaps.
  function spread(row, wanted) {
    const groups = [];
    let offset = 0;
    row.forEach((item, i) => {
      if (i) offset += (row[i - 1].width + item.width) / 2 + GAP.across;
      item.offset = offset;
      groups.push({ sum: wanted[i] - offset, n: 1 });
      while (groups.length > 1) {
        const [p, q] = groups.slice(-2);
        if (p.sum / p.n <= q.sum / q.n) break;
        groups.splice(-2, 2, { sum: p.sum + q.sum, n: p.n + q.n });
      }
    });
    let i = 0;
    for (const g of groups)
      for (let k = 0; k < g.n; k++, i++) row[i].x = g.sum / g.n + row[i].offset;
  }

  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

  function down(boxes, links) {
    const { items, edges, table } = rows(boxes, links);
    const near = new Map();
    const neighbours = (item, up) => near.get(item)?.[up ? "up" : "down"] ?? [];
    for (const row of table)
      for (const item of row) near.set(item, { up: [], down: [] });
    for (const { path } of edges)
      for (let i = 1; i < path.length; i++) {
        near.get(path[i - 1]).down.push(path[i]);
        near.get(path[i]).up.push(path[i - 1]);
      }
    // Fewer crossings: sort each row by where its neighbours are.
    const crossings = () => {
      let n = 0;
      for (const row of table) {
        const pairs = row.flatMap((a, i) =>
          neighbours(a).map((b) => [i, table[b.row].indexOf(b)]),
        );
        for (let i = 0; i < pairs.length; i++)
          for (let k = i + 1; k < pairs.length; k++)
            if ((pairs[i][0] - pairs[k][0]) * (pairs[i][1] - pairs[k][1]) < 0)
              n++;
      }
      return n;
    };
    let best = { n: crossings(), rows: table.map((r) => [...r]) };
    for (let turn = 0; turn < 8 && best.n; turn++) {
      const up = turn % 2 === 0;
      for (const row of up ? table : [...table].reverse()) {
        const at = new Map(
          row.map((item, i) => {
            const list = neighbours(item, up);
            return [
              item,
              list.length
                ? mean(
                    list.map(
                      (o) =>
                        (table[o.row].indexOf(o) + 0.5) / table[o.row].length,
                    ),
                  )
                : (i + 0.5) / row.length,
            ];
          }),
        );
        row.sort((a, b) => at.get(a) - at.get(b));
      }
      const n = crossings();
      if (n < best.n) best = { n, rows: table.map((r) => [...r]) };
    }
    best.rows.forEach((row, i) => (table[i] = row));

    for (const row of table)
      spread(
        row,
        row.map(() => 0),
      );
    for (let turn = 0; turn < 24; turn++) {
      const up = turn % 2 === 0;
      for (const row of up ? table : [...table].reverse())
        spread(
          row,
          row.map((item) => {
            const list =
              turn < 20
                ? neighbours(item, up)
                : [...neighbours(item, true), ...neighbours(item, false)];
            return list.length ? mean(list.map((o) => o.x)) : item.x;
          }),
        );
    }
    let y = 0;
    for (const row of table) {
      const height = Math.max(0, ...row.map((item) => item.height));
      for (const item of row) {
        item.top = y;
        item.bottom = y + height;
        item.y = y + height / 2;
      }
      y += height + GAP.row;
    }

    // Lines that share a side of a box start side by side.
    const ends = new Map();
    for (const e of edges)
      for (const [item, other, side] of [
        [e.path[0], e.path[1], 1],
        [e.path.at(-1), e.path.at(-2), -1],
      ]) {
        const key = item.id + side;
        if (!ends.has(key)) ends.set(key, { item, side, list: [] });
        ends.get(key).list.push({ e, x: other.x });
      }
    for (const { item, side, list } of ends.values()) {
      list.sort((a, b) => a.x - b.x);
      const step = Math.min(26, (item.width * 0.6) / list.length);
      list.forEach(({ e }, i) => {
        const dx = (i - (list.length - 1) / 2) * step;
        const slope =
          item.shape === "diamond"
            ? 1 - Math.abs(dx) / (item.width / 2)
            : item.shape === "circle"
              ? Math.sqrt(1 - (dx / (item.width / 2)) ** 2)
              : 1;
        const p = {
          x: item.x + dx,
          y: item.y + side * (item.height / 2) * slope,
        };
        if (side > 0) e.start = p;
        else e.end = p;
      });
    }
    const lines = edges.map((e) => {
      const points = [e.start];
      // Rows between boxes are empty: a line bends only where it passes a
      // box or carries words.
      for (const lane of e.path
        .slice(1, -1)
        .filter((l) => l.label || !(l.row % 2)))
        points.push({ x: lane.x, y: lane.top }, { x: lane.x, y: lane.bottom });
      points.push(e.end);
      if (e.back) points.reverse();
      return {
        points: points.filter(
          (p, i) => !i || p.x !== points[i - 1].x || p.y !== points[i - 1].y,
        ),
        words: e.words && { x: e.words.x, y: e.words.y },
      };
    });
    return { boxes: boxes.map((b) => items.get(b.id)), lines };
  }

  // Places every box and line. Positions start at 0,0. "right" is the same
  // plan on its side.
  function layout(boxes, links, direction = "down") {
    const side = direction === "right";
    const turn = ({ width, height, ...rest }) => ({
      ...rest,
      width: height,
      height: width,
    });
    const plan = side
      ? down(
          boxes.map(turn),
          links.map((l) => ({ ...l, label: l.label && turn(l.label) })),
        )
      : down(boxes, links);
    const flip = (p) => (side ? { x: p.y, y: p.x } : { x: p.x, y: p.y });
    const placed = boxes.map((b, i) => {
      const c = flip(plan.boxes[i]);
      return {
        id: b.id,
        x: c.x - b.width / 2,
        y: c.y - b.height / 2,
        width: b.width,
        height: b.height,
      };
    });
    const lines = plan.lines.map((l) => ({
      points: l.points.map(flip),
      words: l.words && flip(l.words),
    }));
    const size = links.map((l) => l.label || { width: 0, height: 0 });
    const xs = [
      ...placed.flatMap((b) => [b.x, b.x + b.width]),
      ...lines.flatMap((l) => l.points.map((p) => p.x)),
      ...lines.flatMap((l, i) =>
        l.words
          ? [l.words.x - size[i].width / 2, l.words.x + size[i].width / 2]
          : [],
      ),
    ];
    const ys = [
      ...placed.flatMap((b) => [b.y, b.y + b.height]),
      ...lines.flatMap((l) => l.points.map((p) => p.y)),
      ...lines.flatMap((l, i) =>
        l.words
          ? [l.words.y - size[i].height / 2, l.words.y + size[i].height / 2]
          : [],
      ),
    ];
    const left = Math.min(...xs),
      top = Math.min(...ys);
    const move = (p) => ({ ...p, x: p.x - left, y: p.y - top });
    return {
      side,
      width: Math.max(...xs) - left,
      height: Math.max(...ys) - top,
      boxes: placed.map(move),
      lines: lines.map((l) => ({
        points: l.points.map(move),
        words: l.words && move(l.words),
      })),
    };
  }

  // How large the plan is drawn, and where. Words stay readable: when the
  // place asked for is too small, the plan takes more of the screen.
  function fit(plan, box, screen, { font = 15, small = 12, margin = 16 } = {}) {
    const within = (w, h) => Math.min(w / plan.width, h / plan.height);
    const most = within(screen.width - 2 * margin, screen.height - 2 * margin);
    const scale = Math.min(
      most,
      Math.max(small / font, Math.min(1.3, within(box.width, box.height))),
    );
    const width = plan.width * scale,
      height = plan.height * scale;
    const clamp = (v, size, all) =>
      Math.max(margin, Math.min(v, all - margin - size));
    return {
      scale,
      width,
      height,
      x: clamp(box.x + (box.width - width) / 2, width, screen.width),
      y: clamp(box.y + (box.height - height) / 2, height, screen.height),
    };
  }

  const n = (v) => Math.round(v * 10) / 10;
  // Smooth, leaving and arriving straight on.
  function route(points, side) {
    let d = `M${n(points[0].x)} ${n(points[0].y)}`;
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1],
        q = points[i];
      const mx = n((p.x + q.x) / 2),
        my = n((p.y + q.y) / 2);
      d += side
        ? `C${mx} ${n(p.y)} ${mx} ${n(q.y)} ${n(q.x)} ${n(q.y)}`
        : `C${n(p.x)} ${my} ${n(q.x)} ${my} ${n(q.x)} ${n(q.y)}`;
    }
    return d;
  }

  const api = { layout, fit, route };
  if (typeof module !== "undefined") module.exports = api;
  else globalThis.diagram = api;
})();
