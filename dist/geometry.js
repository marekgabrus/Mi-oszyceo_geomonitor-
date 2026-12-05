/* Geometria płaska w metrach układu PL-2000/6. */
const G = (() => {
  const polys = (f) =>
    f.geometry.type === "Polygon"
      ? [f.geometry.coordinates]
      : f.geometry.coordinates;
  const rings = (f) => polys(f).flat();
  function bbox(f) {
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const r of rings(f))
      for (const [x, y] of r) {
        b = [
          Math.min(b[0], x),
          Math.min(b[1], y),
          Math.max(b[2], x),
          Math.max(b[3], y),
        ];
      }
    return b;
  }
  const near = (a, b) =>
    a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
  function inside(p, r) {
    let yes = false;
    for (let i = 1; i < r.length; i++) {
      let [a, b] = [r[i - 1], r[i]];
      if (
        a[1] > p[1] !== b[1] > p[1] &&
        p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
      )
        yes = !yes;
    }
    return yes;
  }
  const has = (f, p) =>
    near(f.b || bbox(f), [...p, ...p]) &&
    polys(f).some(
      (poly) => inside(p, poly[0]) && !poly.slice(1).some((r) => inside(p, r)),
    );
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]],
    dot = (a, b) => a[0] * b[0] + a[1] * b[1],
    cross = (a, b) => a[0] * b[1] - a[1] * b[0];
  function seg(p, a, b) {
    let d = sub(b, a),
      w = sub(p, a),
      t = Math.min(1, Math.max(0, dot(w, d) / (dot(d, d) || 1)));
    return Math.hypot(w[0] - t * d[0], w[1] - t * d[1]);
  }
  function boundary(f, p) {
    let m = Infinity;
    for (let r of rings(f))
      for (let i = 1; i < r.length; i++)
        m = Math.min(m, seg(p, r[i - 1], r[i]));
    return m;
  }
  function gap(f, h) {
    let m = Infinity;
    for (let r of rings(f))
      for (let s of rings(h))
        for (let i = 1; i < r.length; i++)
          for (let j = 1; j < s.length; j++) {
            let a = r[i - 1],
              b = r[i],
              c = s[j - 1],
              d = s[j],
              u = sub(b, a),
              v = sub(d, c),
              w = sub(c, a),
              z = cross(u, v);
            if (z) {
              let t = cross(w, v) / z,
                k = cross(w, u) / z;
              if (t >= 0 && t <= 1 && k >= 0 && k <= 1) return 0;
            }
            m = Math.min(
              m,
              seg(a, c, d),
              seg(b, c, d),
              seg(c, a, b),
              seg(d, a, b),
            );
            if (!m) return 0;
          }
    return m;
  }
  function area(r) {
    if (r.length < 3) return 0;
    let o = r[0];
    return (
      Math.abs(
        r.reduce(
          (n, p, i) => n + cross(sub(p, o), sub(r[(i + 1) % r.length], o)),
          0,
        ),
      ) / 2
    );
  }
  function diskEdge(a, b, R) {
    let d = sub(b, a),
      A = dot(d, d);
    if (!A) return 0;
    let B = 2 * dot(a, d),
      C = dot(a, a) - R * R,
      disc = B * B - 4 * A * C,
      t = [0, 1];
    if (disc > 0)
      for (let k of [-1, 1]) {
        let q = (-B + k * Math.sqrt(disc)) / (2 * A);
        if (q > 0 && q < 1) t.push(q);
      }
    t.sort((a, b) => a - b);
    let val = 0;
    for (let i = 1; i < t.length; i++) {
      let point = (k) => [a[0] + d[0] * k, a[1] + d[1] * k],
        p = point(t[i - 1]),
        q = point(t[i]),
        mid = point((t[i] + t[i - 1]) / 2);
      val +=
        dot(mid, mid) <= R * R
          ? cross(p, q) / 2
          : (R * R * Math.atan2(cross(p, q), dot(p, q))) / 2;
    }
    return val;
  }
  function disk(f, p, R) {
    return Math.max(
      0,
      polys(f).reduce(
        (sum, poly) =>
          sum +
          poly.reduce((n, r, k) => {
            let a = 0;
            for (let i = 1; i < r.length; i++)
              a += diskEdge(sub(r[i - 1], p), sub(r[i], p), R);
            return n + (k ? -1 : 1) * Math.abs(a);
          }, 0),
        0,
      ),
    );
  }
  return { bbox, near, has, rings, seg, boundary, gap, area, disk };
})();
if (typeof module !== "undefined") module.exports = G;
