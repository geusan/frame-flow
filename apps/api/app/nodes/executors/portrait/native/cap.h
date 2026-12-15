// Use the head's rigid transform, sampled at the forehead. The weak-perspective
// camera is shared across the crown, so the top and bottom of a lock have
// the same image scale. No vertex is pinned to the image boundary.
struct Cranium {
  double X, Y, C, S;
  static constexpr double ax = 510., ay = 190.;
  void pose(const Performance &p) {
    constexpr double f = 1040, cx = 540, cy = 316, px = 46, py = -14, pz = -146,
                     depth = 13;
    double x = (ax - cx) * (1 - depth / f) - px,
           y = (ay - cy) * (1 - depth / f) - py, z = depth - pz;
    double pitch = -deg * p.nod, yaw = deg * p.yaw, r = deg * p.roll;
    double x1 = x * cos(yaw) + z * sin(yaw), z1 = z * cos(yaw) - x * sin(yaw);
    double y2 = y * cos(pitch) - z1 * sin(pitch),
           z2 = y * sin(pitch) + z1 * cos(pitch);
    double m = f / (f - z2 - pz - p.forward);
    X = cx + (x1 * cos(r) - y2 * sin(r) + px) * m + 1.04 * p.yaw + body.neckx +
        body.sway;
    Y = cy + (x1 * sin(r) + y2 * cos(r) + py) * m + body.necky +
        .89 * body.lift;
    double k = m * (1 - depth / f);
    double theta = r + atan2(sin(pitch) * sin(yaw), cos(pitch) + cos(yaw));
    C = k * cos(theta);
    S = k * sin(theta);
  }
} skull;
