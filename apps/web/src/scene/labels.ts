export type Marker = {
  index: number;
  name: string;
  x: number;
  y: number;
  radius: number;
  massKg: number;
  generated: boolean;
  minor: boolean; // moon or small body (wasm-v1.3 kind): lighter, smaller label
};

/** Markers closer than this (or inside the larger marker) share one label. */
const MERGE_PX = 6;

/**
 * Groups markers whose centres lie within MERGE_PX, or inside the heaviest member's marker,
 * so an unresolved pair such as Earth and the Moon gets one label. The heaviest body is the
 * group's primary and comes first. Groups are listed heaviest first.
 */
export function group(markers: readonly Marker[]) {
  const order = [...markers].sort((a, b) => b.massKg - a.massKg || a.index - b.index);
  const taken = new Set<Marker>();
  const groups: Marker[][] = [];
  for (const primary of order) {
    if (taken.has(primary)) continue;
    taken.add(primary);
    const members = [primary];
    const reach = Math.max(MERGE_PX, primary.radius);
    for (const other of order) {
      if (taken.has(other)) continue;
      if (Math.hypot(other.x - primary.x, other.y - primary.y) < reach) {
        taken.add(other);
        members.push(other);
      }
    }
    groups.push(members);
  }
  return groups;
}

function title(members: readonly Marker[]) {
  const names = members.map((m) => (m.generated ? `${m.name} (generated)` : m.name));
  if (names.length <= 3) return names.join(" + ");
  return `${names[0]} + ${names.length - 1} more`;
}

/**
 * Canvas text scale: the root font size over the 16 px default, so canvas labels follow the
 * user's text size like the DOM does (WCAG 1.4.4, HCI-M1a F6). Clamped to 1 to 3.
 */
export function textScale(rootPx: number) {
  return Number.isFinite(rootPx) && rootPx > 0 ? Math.min(3, Math.max(1, rootPx / 16)) : 1;
}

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
  groups: readonly (readonly Marker[])[],
  selected: number,
  scale = 1,
) {
  ctx.clearRect(0, 0, width, height);
  const bounds = markers.map(({ x, y, radius: r }) => ({
    left: x - r - 4,
    top: y - r - 4,
    width: 2 * r + 8,
    height: 2 * r + 8,
  }));
  // Primary of each marker's group: picking a merged label or a hidden member selects it.
  const primaryOf = new Map<number, number>();
  for (const members of groups)
    for (const m of members) primaryOf.set(m.index, (members[0] as Marker).index);

  for (const { x, y, index, radius, generated } of markers) {
    if (x < -64 || x > width + 64 || y < -64 || y > height + 64) continue;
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
  }

  const labels: { box: Box; index: number }[] = [];
  // The selected body's group is labelled first so it wins any placement conflict.
  const ordered = [...groups].sort(
    (a, b) =>
      Number(b.some((m) => m.index === selected)) - Number(a.some((m) => m.index === selected)),
  );
  for (const members of ordered) {
    const { x, y, index, radius, minor } = members[0] as Marker;
    if (x < 0 || x > width || y < 0 || y > height) continue;
    const active = members.some((m) => m.index === selected);
    const r = radius + (index === selected ? 7 : 0);
    const name = title(members);
    // Moons and small bodies get a lighter, smaller label than planets and stars.
    const weight = active ? 650 : minor ? 400 : 500;
    const size = ((width < 480 ? 12 : 14) - (minor ? 2 : 0)) * scale;
    ctx.font = `${weight} ${size}px system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const w = ctx.measureText(name).width + 12 * scale;
    // Label box: 22 px tall at default text, growing with the text scale.
    const lh = 22 * scale;
    const vertical = (dy: number) => ({
      left: Math.max(0, Math.min(width - w, x - w / 2)),
      top: y + dy * (r + 5 + lh / 2) - lh / 2,
      width: w,
      height: lh,
    });
    const side = (dx: number) => ({
      left: x + dx * (r + 6 + w / 2) - w / 2,
      top: y - lh / 2,
      width: w,
      height: lh,
    });
    const candidates = [vertical(1), vertical(-1), side(1), side(-1)];
    const box = candidates.find(
      (b) =>
        b.left >= 0 &&
        b.left + w <= width &&
        b.top > 0 &&
        b.top + lh < height &&
        !bounds.some((a) => overlaps(a, b)),
    );
    if (!box) continue;
    bounds.push(box);
    labels.push({ box, index });
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#080b12c0";
    ctx.lineJoin = "round";
    ctx.strokeText(name, box.left + w / 2, box.top + lh / 2);
    ctx.fillStyle = active ? "#ffc36b" : "#e6ebf3";
    ctx.fillText(name, box.left + w / 2, box.top + lh / 2);
  }
  const pick = (x: number, y: number) => {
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
    return closest === undefined ? undefined : (primaryOf.get(closest) ?? closest);
  };
  const merged = groups.some(
    (members) =>
      members.length > 1 &&
      members.some((m) => m.x >= 0 && m.x <= width && m.y >= 0 && m.y <= height),
  );
  return { pick, merged };
}
