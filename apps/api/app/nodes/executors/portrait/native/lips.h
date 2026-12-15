using namespace std;
constexpr int W = 570, H = 580, N = W * H * 3;
using Img = array<unsigned char, N>;
Img base, wide, out;
inline double sat(double x) { return max(0., min(1., x)); }
inline double smooth(double x) {
  x = sat(x);
  return x * x * (3 - 2 * x);
}
inline double b(double x) { return exp(-x * x); }
struct Key {
  double f, sep, round = 0, spread = 0, press = 0;
};
using Curve = vector<pair<double, double>>;
double at(const Curve &a, double x) {
  if (x <= a.front().first)
    return a.front().second;
  for (size_t i = 1; i < a.size(); ++i)
    if (x <= a[i].first) {
      auto p = a[i - 1], q = a[i];
      double u = (x - p.first) / (q.first - p.first);
      return p.second + (q.second - p.second) * u;
    }
  return a.back().second;
}
Curve seam = {{0, 59},    {30, 59},    {38, 59},    {46, 56.3},  {51, 54.8},
              {55, 55.4}, {61, 55.6},  {67, 55.2},  {73, 53.7},  {82, 52.1},
              {92, 51.3}, {103, 50.8}, {112, 49.5}, {124, 47.2}, {128, 47.5},
              {133, 50},  {158, 52}};

struct V {
  double x, y, u, v, lit;
};
struct Rig {
  double aperture, round, spread, press, theta;
  double cs, sn;
  Rig(Key a)
      : aperture(a.sep), round(a.round), spread(a.spread), press(a.press) {
    // The jaw swings about a transverse axis behind the mouth.
    theta = (.67 * aperture + 1.65 * round) / 244.;
    cs = cos(theta);
    sn = sin(theta);
  }
  V project(double x, double y, bool lower) {
    double u = x - 210, mid = 352 + at(seam, u), h = y - mid,
           dx = (u - 76) / 53;
    double z = -47 * pow((x - 300) / 158, 2) - 22 * pow((y - 397) / 145, 2) +
               8 * b((x - 268) / 45) * b(h / 21);
    double bound = smooth((x - 128) / 102) * smooth((470 - x) / 84) *
                   smooth((y - 319) / 56) * smooth((568 - y) / 63);
    double radius = 40 - 16 * round + 1.6 * spread,
           lat = (u - (78 - 3 * round)) / radius;
    double inside = pow(max(0., 1 - lat * lat), 1.15 + .14 * round);
    double ring = exp(-pow(abs(dx) / 1.05, 4)), mus = b(h / 34) * ring,
           soft = b(h / 55) * b(dx / 1.35);
    // Surface attached to the mandible from below the lower lip through the
    // chin.
    double mass = bound * (.32 * b(h / 42) + .68 * smooth((h + 17) / 62) +
                           .29 * smooth(h / 64));
    double dy = y - 272, dz = z + 244;
    double yd = mass * ((cs - 1) * dy + sn * dz),
           zd = mass * (-sn * dy + (cs - 1) * dz);
    double xd = -zd * .33;
    double width = 1.0 - .205 * round + .085 * spread;
    double LipX = (u - 75) * (width - 1) * b(dx / 1.58) * b(h / 38);
    double pucker = round * (12 * mus + 4 * soft) - spread * 2.7 * mus;
    double lift = aperture * (.29 + .19 * spread - .22 * round);
    double corner = (aperture * .23 + 2.65 * round - 2.1 * spread) * b(h / 43) *
                    b(dx / 1.3);
    double lips =
        (lower ? (aperture - lift) : -lift) * inside * b(h / (lower ? 47 : 29));
    lips += ring * (lower ? -1. : 1.) *
            (.078 * aperture + 1.68 * spread - .2 * round) *
            smooth(abs(h) / 16) * b(h / 28);
    double compression =
        (lower ? -1. : 1.) * press * 1.7 * mus * smooth(abs(h) / 11);
    double seamfix = smooth(abs(h) / 68);
    yd = yd * seamfix + corner + lips + compression;
    zd += pucker;
    xd += LipX - pucker * .36;
    // Pinhole projection in the original selfie camera.
    double factor = (820 - z) / (820 - z - zd * bound);
    double xx = 280 + (x - 280 + xd * bound) * factor;
    double yy = 270 + (y - 270 + yd * bound) * factor;
    double light = 1 + mus * (.023 * spread - .035 * round) +
                   .025 * aperture / 20 * b((h - 20) / 15) * ring;
    return {xx, yy, x, y, light};
  }
};
inline double readch(const Img &src, double x, double y, int c) {
  int ix = x, iy = y;
  double dx = x - ix, dy = y - iy;
  int j = 3 * (iy * W + ix) + c;
  return (1 - dy) * ((1 - dx) * src[j] + dx * src[j + 3]) +
         dy * ((1 - dx) * src[j + W * 3] + dx * src[j + W * 3 + 3]);
}
void tri(const V &a, const V &b, const V &c) {
  double bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y,
         d = bx * cy - by * cx;
  if (fabs(d) < 1e-10)
    return;
  int x0 = ceil(min({a.x, b.x, c.x}) - .0001),
      x1 = floor(max({a.x, b.x, c.x}) + .0001);
  int y0 = ceil(min({a.y, b.y, c.y}) - .0001),
      y1 = floor(max({a.y, b.y, c.y}) + .0001);
  for (int y = y0; y <= y1; y++)
    for (int x = x0; x <= x1; x++) {
      double u = ((x - a.x) * cy - (y - a.y) * cx) / d,
             v = (bx * (y - a.y) - by * (x - a.x)) / d;
      if (u < -.0001 || v < -.0001 || u + v > 1.0001)
        continue;
      double z = 1 - u - v, s = a.u * z + b.u * u + c.u * v,
             t = a.v * z + b.v * u + c.v * v,
             light = a.lit * z + b.lit * u + c.lit * v;
      for (int k = 0; k < 3; k++)
        out[(y * W + x) * 3 + k] =
            (unsigned char)min(255., .5 + readch(base, s, t, k) * light);
    }
}
Curve top = {{39, 60},    {49, 55},    {57, 53},   {66, 53.5},
             {74, 51.5},  {83, 51.2},  {93, 52.3}, {101, 55.7},
             {112, 57.6}, {120, 60.4}, {125, 64}};
Curve floorline = {{39, 60},  {49, 68},  {57, 76}, {66, 82},
                   {74, 84},  {83, 83},  {93, 81}, {101, 78},
                   {112, 73}, {120, 69}, {125, 64}};
void render(Key a) {
  out = base;
  if (a.sep + a.round + a.spread + a.press < 1e-5)
    return;
  Rig rig(a);
  // Independent upper and lower attachment lines; teeth stay at the maxilla,
  // lower oral cavity follows the jaw.
  vector<V> prev[2];
  for (int x = 126; x <= 472; x += 2) {
    double center = 352 + at(seam, x - 210);
    for (int h = 0; h <= 1; h++) {
      vector<V> curr;
      for (int j = 0; j <= 34; j++) {
        double w = j / 34.;
        w = w * (.52 + .48 * w);
        curr.push_back(
            rig.project(x, center + w * ((h ? 569 : 317) - center), h));
      }
      if (!prev[h].empty()) {
        for (size_t j = 1; j < curr.size(); j++) {
          tri(prev[h][j - 1], prev[h][j], curr[j]);
          tri(prev[h][j - 1], curr[j - 1], curr[j]);
        }
      }
      prev[h].swap(curr);
    }
  }
  if (a.sep < .03)
    return;
  V p = rig.project(229, 352 + at(seam, 19), false), q = p;
  for (int i = 230; i <= 356; i++) {
    V r = rig.project(i, 352 + at(seam, i - 210), false),
      s = rig.project(i, 352 + at(seam, i - 210), true);
    for (int x = ceil(p.x); x < r.x; ++x) {
      double u = (x - p.x) / (r.x - p.x);
      double t = p.y + (r.y - p.y) * u, lo = q.y + (s.y - q.y) * u;
      if (lo - t < .05)
        continue;
      double pos = ((i - 1 + u - 210) - (78 - 3 * a.round)) /
                   (40 - 16 * a.round + 1.6 * a.spread);
      double sx = 81 + pos * (36 - 16 * a.round);
      double high = at(top, sx) + 1, low = at(floorline, sx) - 1;
      double dental =
          high + 5.0 - .24 * a.sep - 3.3 * a.spread + 6.75 * a.round;
      for (int y = ceil(t - .48); y < lo + .49; ++y) {
        double mix = sat(min(y - t, lo - y) + .5), v = sat((y - t) / (lo - t));
        if (mix < .99 && y > t && y < lo)
          for (int k = 0; k < 3; k++)
            out[(y * W + x) * 3 + k] =
                readch(base, i - 1 + u, (352 + at(seam, i - 1 + u - 210)), k);
        double sy = dental + 1.18 * (y - t);
        sy = sy * (1 - .35 * smooth((v - .52) * 2)) +
             (low - 4) * (.35 * smooth((v - .52) * 2));
        sy = max(high, min(low, sy));
        double lum = (.74 + .26 * smooth((lo - t) / 9)) *
                     (.76 + .24 * smooth(min(y - t, lo - y) / 2.7)) *
                     (1 - .38 * pow(abs(pos), 3)) * (1 - .40 * a.round);
        for (int c = 0; c < 3; ++c) {
          double value = readch(wide, sx + 210, 352 + sy, c) * lum;
          double edge = smooth((min(y - t, lo - y) + .2) / 2.3) *
                        smooth((lo - t) / 4.5) *
                        (1 - .62 * smooth((abs(pos) - .61) / .38));
          double lip = readch(
              base, i - 1 + u,
              352 + at(seam, i - 1 + u - 210) + (v > .5 ? 1.2 : -1.2), c);
          value = (value + (c == 0 ? 6 : 2)) * (.18 + .82 * edge) +
                  (.82 - .82 * edge) * lip * .9;
          int j = (y * W + x) * 3 + c;
          out[j] = round(out[j] * (1 - mix) + mix * value);
        }
      }
    }
    p = r;
    q = s;
  }
  // Subpixel camera sampling on the lip rim.
  Img sample = out;
  for (int y = 388; y < 446; y++)
    for (int x = 226; x < 350; x++) {
      double local =
          smooth(a.sep / 5) * .59 * b((y - 410) / 22.) * b((x - 290) / 52.);
      for (int c = 0; c < 3; c++) {
        int idx = 3 * (y * W + x) + c;
        double blur = (sample[idx - 3] + sample[idx + 3] + sample[idx - W * 3] +
                       sample[idx + W * 3]) *
                      .25;
        out[idx] = round(sample[idx] + local * (blur - sample[idx]));
      }
    }
}
