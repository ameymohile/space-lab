export type Marker = {
  index: number;
  name: string;
  x: number;
  y: number;
  radius: number;
  generated: boolean;
};

type Box = { left: number; top: number; width: number; height: number };
function overlaps(a: Box, b: Box) {
  return (
    a.left < b.left + b.width &&
    a.left + a.width > b.left &&
    a.top < b.top + b.height &&
    a.top + a.height > b.top
  );
}

export function annotate(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  markers: readonly Marker[],
  selected: number,
) {
  ctx.clearRect(0, 0, width, height);
  const bounds = markers.map(({ x, y, radius: r }) => ({
    left: x - r - 4,
    top: y - r - 4,
    width: 2 * r + 8,
    height: 2 * r + 8,
  }));
  const labels: { box: Box; index: number }[] = [];
  const ordered = [...markers].sort(
    (a, b) => Number(b.index === selected) - Number(a.index === selected),
  );
  for (const { x, y, name: bodyName, index, radius, generated } of ordered) {
    if (x < 0 || x > width || y < 0 || y > height) continue;
    const active = index === selected;
    const r = radius + (active ? 7 : 0);
    if (active) {
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#ffc36b";
      for (let corner = 0; corner < 4; corner++) {
        ctx.beginPath();
        const a = (corner * Math.PI) / 2;
        ctx.arc(x, y, r, a + 0.26, a + Math.PI / 2 - 0.26);
        ctx.stroke();
      }
    }
    if (generated) {
      // Diamond outline: generated bodies are marked by shape and text, not only by color.
      const d = r + 6;
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = active ? "#ffc36b" : "#c9b8ff";
      ctx.beginPath();
      ctx.moveTo(x, y - d);
      ctx.lineTo(x + d, y);
      ctx.lineTo(x, y + d);
      ctx.lineTo(x - d, y);
      ctx.closePath();
      ctx.stroke();
    }
    if (radius < 1) {
      // A locator mark remains visible for bodies smaller than one CSS pixel.
      ctx.fillStyle = "#eef5ff";
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
    const name = generated ? `${bodyName} (generated)` : bodyName;
    ctx.font = `${active ? 650 : 500} ${width < 480 ? 12 : 14}px system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const w = ctx.measureText(name).width + 12;
    const vertical = (dy: number) => ({
      left: Math.max(0, Math.min(width - w, x - w / 2)),
      top: y + dy * (r + 16) - 11,
      width: w,
      height: 22,
    });
    const side = (dx: number) => ({
      left: x + dx * (r + 6 + w / 2) - w / 2,
      top: y - 11,
      width: w,
      height: 22,
    });
    const candidates = [vertical(1), vertical(-1), side(1), side(-1)];
    const box = candidates.find(
      (b) =>
        b.left >= 0 &&
        b.left + w <= width &&
        b.top > 0 &&
        b.top + 22 < height &&
        !bounds.some((a) => overlaps(a, b)),
    );
    if (!box) continue;
    bounds.push(box);
    labels.push({ box, index });
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#080b12c0";
    ctx.lineJoin = "round";
    ctx.strokeText(name, box.left + w / 2, box.top + 11);
    ctx.fillStyle = active ? "#ffc36b" : "#e6ebf3";
    ctx.fillText(name, box.left + w / 2, box.top + 11);
  }
  return (x: number, y: number) => {
    const label = labels.find(({ box }) => overlaps(box, { left: x, top: y, width: 1, height: 1 }));
    if (label) return label.index;
    let closest: number | undefined;
    let best = Infinity;
    for (const marker of markers) {
      const d = Math.hypot(x - marker.x, y - marker.y);
      if (d < Math.max(22, marker.radius) && d < best) {
        closest = marker.index;
        best = d;
      }
    }
    return closest;
  };
}
