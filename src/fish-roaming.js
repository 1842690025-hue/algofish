/** A slow, uneven route around one page, independent of its word branches. */
export function createFishRoute(pagePosition, schoolIndex, pageIndex, lane) {
  const seed = schoolIndex * .73 + pageIndex * .91 + lane * 1.7;
  const direction = lane ? -1 : 1;
  const speed = .105 + ((schoolIndex + pageIndex * 2 + lane) % 4) * .008;
  const start = (lane ? 1.85 : .72) * Math.PI + schoolIndex * .25 + pageIndex * .4;
  return (age, target = { x: 0, y: 0, z: 0 }) => {
    const phase = start + age * speed * direction;
    const angle = phase + Math.sin(phase * .61 + seed) * .28;
    const radiusX = 14.7 + Math.sin(phase * .77 + seed) * 2.1;
    const radiusY = 9 + Math.cos(phase * .67 + seed) * 1.3;
    target.x = pagePosition[0] + Math.cos(angle) * radiusX + Math.sin(phase * 1.87 + seed) * 1.1;
    target.y = pagePosition[1] + Math.sin(angle) * radiusY + Math.sin(phase * 1.43 + seed) * .75;
    // Distinct depth bands keep the two viewpoint shoals apart as they pass.
    target.z = pagePosition[2] + (lane ? 7.5 : 3.5) + Math.sin(phase * .59 + seed) * 1.2;
    return target;
  };
}
