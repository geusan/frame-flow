using namespace std;
constexpr int W = 1080, H = 750, N = W * H * 3;
using Img = array<unsigned char, N>;
Img base, wide, out;
inline double sat(double x) { return max(0., min(1., x)); }
inline double smooth(double x) {
  x = sat(x);
  return x * x * (3 - 2 * x);
}
inline double b(double x) { return exp(-x * x); }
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
struct V {
  double x, y, u, v, lit;
};
inline double readch(const Img &src, double x, double y, int c) {
  int ix = x, iy = y;
  double dx = x - ix, dy = y - iy;
  int j = 3 * (iy * W + ix) + c;
  return (1 - dy) * ((1 - dx) * src[j] + dx * src[j + 3]) +
         dy * ((1 - dx) * src[j + W * 3] + dx * src[j + W * 3 + 3]);
}

#include "hair.h"
#include "video_matte.h"
void tri(const V &a, const V &b, const V &c) {
  double bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y,
         d = bx * cy - by * cx;
  if (fabs(d) < 1e-10)
    return;
  int x0 = ceil(min({a.x, b.x, c.x}) - .0001),
      x1 = floor(max({a.x, b.x, c.x}) + .0001);
  int y0 = ceil(min({a.y, b.y, c.y}) - .0001),
      y1 = floor(max({a.y, b.y, c.y}) + .0001);
  x0 = max(0, x0);
  x1 = min(W - 1, x1);
  y0 = max(0, y0);
  y1 = min(H - 1, y1);
  for (int y = y0; y <= y1; y++)
    for (int x = x0; x <= x1; x++) {
      double u = ((x - a.x) * cy - (y - a.y) * cx) / d,
             v = (bx * (y - a.y) - by * (x - a.x)) / d;
      if (u < -.0001 || v < -.0001 || u + v > 1.0001)
        continue;
      double z = 1 - u - v, s = a.u * z + b.u * u + c.u * v,
             t = a.v * z + b.v * u + c.v * v,
             light = a.lit * z + b.lit * u + c.lit * v;
      composite(x, y, s, t, light);
    }
}
struct Performance {
  double rise, knit, warm, blink, gx, gy, nod, yaw, roll, forward, breath;
};
double hairGain;
struct Lid {
  Curve t, b;
  double ix, iy;
};
Lid eyes[2] = {{{{50, 129},
                 {55, 123},
                 {63, 118.2},
                 {71, 115.3},
                 {78, 114.7},
                 {86, 115.8},
                 {94, 118.2},
                 {100, 122.4},
                 {105, 127.9},
                 {109, 134}},
                {{50, 129},
                 {55, 136.7},
                 {63, 141.9},
                 {70, 142.9},
                 {79, 142.4},
                 {86, 140.9},
                 {97, 138.4},
                 {109, 134}},
                90,
                123},
               {{{176, 122},
                 {179, 113},
                 {183, 106},
                 {189, 99},
                 {195, 94.5},
                 {202, 91.6},
                 {209, 89.8},
                 {217, 88.7},
                 {225, 88.1},
                 {236, 89.6},
                 {244, 91.7},
                 {252, 93.8},
                 {258, 96}},
                {{176, 122},
                 {184, 119.6},
                 {198, 118.1},
                 {210, 115.7},
                 {222, 112.9},
                 {232, 109.3},
                 {244, 103.6},
                 {255, 96.6},
                 {258, 96}},
                223,
                98}};
void renderEyes(const Performance &a) {
  base = wide;
  for (const auto &eye : eyes)
    for (int i = eye.t.front().first; i <= eye.t.back().first; i++) {
      int x = i + 350;
      double T = 136 + at(eye.t, i), B = 136 + at(eye.b, i), h = B - T;
      if (h < .3)
        continue;
      double cover = a.blink, frown = .075 * a.knit, smile = max(0., a.warm);
      double top =
          T + h * ((.036 * smile + frown - .108 * a.rise + .016 * a.gy) *
                       (1 - cover) +
                   .875 * cover);
      double bot =
          B - h * ((.144 * smile + .052 * a.knit) * (1 - cover) + .125 * cover);
      double iris = 1. - smooth((abs(i - eye.ix) - 14.) / 9.);
      double ext = smooth(h / 7);
      for (int y = int(T - 37); y < B + 26; y++) {
        // The upper lid slides over the corneal surface; preserve the lash
        // line, stretch only the skin.
        double u = (y - (T - 32.)) / (top - 6 - (T - 32));
        double upper = y - (top - T) * smooth(u);
        double lower =
            y - (bot - B) * smooth((B + 22 - y) / (B + 22 - (bot + 3.)));
        double tu = smooth((top + 1.1 - y) / 1.7),
               bl = smooth((y - bot + 1.35) / 2.);
        double field =
            ext * iris * smooth((y - T + 3) / 6) * smooth((B + 3 - y) / 6);
        double glaze = 1 + cover * (.107 * b((y - top + 8) / 6) -
                                    .085 * b((y - top + 1) / 2.4));
        for (int c = 0; c < 3; c++) {
          auto src = [&](double sx, double sy) {
            return readch(wide, sx, sy, c);
          };
          double globe = src(x - field * a.gx, y - field * a.gy);
          double lash = src(x, upper) * glaze;
          double low = src(x, lower);
          double val = tu * lash + (1 - tu) * (bl * low + (1 - bl) * globe);
          if (cover > 0) {
            double dl = y - top;
            double lid = smooth((cover - .32) / .64) * smooth((h - 2.) / 9.);
            double fil = sin((i - .34 * dl) * 1.75) +
                         .64 * sin((i - .49 * dl) * 2.82) +
                         .68 * sin((i - .225 * dl) * .66);
            double stroke = sat((fil - .42) * .97);
            val *= 1. - lid * (.12 * b((dl - 1.) / 1.6) +
                               .35 * stroke * smooth(dl / 1.7) *
                                   smooth((8. - dl) / 6.));
          }
          int j = 3 * (y * W + x) + c;
          base[j] = min(255., .5 + wide[j] + ext * (val - wide[j]));
        }
      }
    }
}
constexpr int cols = 360, rows = 249;
float depth[rows][283];
V projected[rows][cols];
constexpr double deg = 0.01745329252;
struct Body {
  double sway, lift, tilt, neckx, necky, swing, engage, open, wide, inhale, rot;
};
Body body;
#include "cap.h"
struct Mesh {
  double scalp, browSkin, r1, r2, r3, q1, q2, q3, temple;
  double neck, side, fg, edge, fringe, throat, cheekJaw, cornerT, shoulder,
      shirtmask, cheekOuter, chinbone, wing;
  double x, y, z, mask, hair, shirt, leftBrow, rightBrow, innerL, innerR,
      cheekL, cheekR, smileL, smileR, nose, lip, shade;
  void prepare(int i, int j) {
    x = i == 0 ? 0 : i == cols - 1 ? 1079 : 1 + 3 * i;
    y = j == 0 ? 0 : 2 + 3 * j;
    z = depth[j][clamp(i - 61, 0, 282)];
    auto g = [&](double X, double Y, double rx, double ry) {
      return b((x - X) / rx) * b((y - Y) / ry);
    };
    // Soft tissue, hair and upper body have separate attachment points and
    // depth.
    edge = 1. * smooth((746 - y) / 62.) * smooth((x - 1) / 75.) *
           smooth((1078 - x) / 70.);
    static const Curve hairL = {{0, 300},   {122, 268}, {278, 286}, {360, 286},
                                {450, 307}, {490, 242}, {600, 199}};
    static const Curve hairR = {{0, 794},   {105, 831}, {192, 872}, {320, 901},
                                {418, 947}, {535, 989}, {640, 1038}};
    static const Curve shoulderY = {
        {0, 636},   {68, 611},  {140, 548}, {210, 501},  {328, 450}, {489, 472},
        {704, 465}, {815, 388}, {951, 424}, {1018, 592}, {1080, 617}};
    double hg = smooth((x - at(hairL, y) + 55) / 96) *
                smooth((at(hairR, y) + 58 - x) / 97);
    shirtmask = smooth((y - at(shoulderY, x) + 49) / 86);
    fg = max(hg, shirtmask);
    double chin = 514 - .00255 * (x - 544) * (x - 544);
    neck = smooth((chin + 98 - y) / 104) * smooth((x - 360) / 48) *
           smooth((785 - x) / 83);
    hair = 1. - smooth((x - 329) / 91) * smooth((824 - x) / 135);
    double rear = clamp((x - 587) / 238., 0., 1.);
    double cascade = smooth((y - 247) / 411);
    fringe = hair * cascade;
    double hR = smooth((446. - y) / 162);
    double hL = smooth((737. - y) / 306);
    mask = max(neck, (1 - rear) * hL + rear * hR);
    if (x > 705)
      mask *= 1. - .78 * smooth((x - 705) / 106.) * smooth((y - 336) / 110.) *
                       shirtmask;
    double left = smooth((438. - x) / 83.) * smooth((x - 195.) / 119.) *
                  smooth((y - 86.) / 180.) *
                  (1 - .93 * shirtmask * smooth((387. - x) / 103.));
    double right = smooth((x - 751.) / 94.) * smooth((y - 121.) / 157.) *
                   (1 - .84 * shirtmask);
    double l1 = smooth((y - 120) / 229), l2 = smooth((y - 327) / 203);
    double rr1 = smooth((y - 165) / 114), rr2 = smooth((y - 271) / 127);
    r1 = left * (1 - l1);
    r2 = left * l1 * (1 - l2);
    r3 = left * l1 * l2;
    q1 = right * (1 - rr1);
    q2 = right * rr1 * (1 - rr2);
    q3 = right * rr1 * rr2;
    temple = g(641 + .68 * (y - 224), 224, 36, 120) * smooth((y - 83) / 194.) *
             smooth((x - 592) / 44.);
    // The surface of the hair near the ear stays with the skull.
    double boundary = smooth((x - 715.) / 115.) + smooth((391. - x) / 114.);
    z = z * (1 - boundary) +
        boundary * (-115. - .00015 * (y - 190) * (y - 190));
    throat = g(633, 520, 72, 88);
    cheekJaw = g(625, 381, 79, 79) + .65 * g(438, 375, 43, 69);
    cheekOuter = g(662, 322, 58, 54) + .72 * g(417, 329, 29, 46);
    cornerT = g(571, 409, 59, 52) + .61 * g(481, 423, 33, 49);
    chinbone = g(543, 475, 96, 44);
    wing = g(524, 354, 16, 16) + .63 * g(471, 361, 12, 13);
    side = clamp((x - 554) / 305., -1., 1.);
    shoulder = shirtmask * (1 - .77 * mask);
    // Skin anchors along the arc between the forehead and the overlapping
    // bangs.
    const static Curve margin = {{69, 481},  {115, 506}, {149, 527}, {180, 545},
                                 {205, 567}, {243, 602}, {280, 653}};
    double softTissue =
        smooth((at(margin, y) - x + 18) / 31.) * smooth((x - 365) / 39.);
    browSkin = softTissue * smooth((y - 122) / 62.);
    double sideSkull = 1. - smooth((x - 368) / 69.) * smooth((633 - x) / 84.);
    scalp = 1. - smooth((y - 155. - 28 * sideSkull) / (139. + 46. * sideSkull));
    leftBrow = g(411, 213, 46, 26);
    rightBrow = g(533, 189 - .31 * (x - 533), 51, 25);
    innerL = g(435, 216, 29, 24);
    innerR = g(505, 197, 30, 26);
    cheekL = g(433, 317, 38, 39);
    cheekR = g(623, 303, 59, 46);
    smileL = g(483, 422, 26, 33);
    smileR = g(578, 411, 30, 33);
    nose = g(487, 360, 37, 32);
    lip = g(532, 435, 74, 60);
    shade = g(542, 302, 189, 227);
  }
  V project(const Performance &a) const {
    double liftL = 7.3 * a.rise - 2 * a.knit,
           liftR = 10 * a.rise - 1.7 * a.knit;
    double cheeks = .8 * cheekL + cheekR, grin = .76 * smileL + smileR;
    double dx =
        (innerL - innerR) * (3.9 * a.knit - 1.3 * a.rise) +
        a.warm * (5.5 * smileR - 3.3 * smileL + 2.2 * cheekR - 1.4 * cheekL);
    double dy = -liftL * leftBrow - liftR * rightBrow +
                (3.6 * a.knit - 1.6 * a.rise) * (innerL + innerR) -
                a.warm * (6.6 * cheeks + 8.4 * grin + 1.35 * nose + 1.4 * lip) +
                .77 * a.knit * grin + 1.7 * a.blink * (leftBrow + rightBrow);
    double dz = 3.6 * a.warm * cheeks - 3.8 * a.warm * grin +
                1.9 * a.knit * (innerL + innerR);
    // Keep the brow's range of influence on skin; no pull on the fringe.
    double browVert = -liftL * leftBrow - liftR * rightBrow +
                      (3.6 * a.knit - 1.6 * a.rise) * (innerL + innerR) +
                      1.7 * a.blink * (leftBrow + rightBrow);
    double browHoriz = (innerL - innerR) * (3.9 * a.knit - 1.3 * a.rise);
    double browZ = 1.9 * a.knit * (innerL + innerR);
    dx -= browHoriz;
    dy -= browVert;
    dz -= browZ;
    // The visible jaw is pulled by the temporomandibular joint. Follow-through
    // reaches buccal tissue and the neck rather than ending at the lip
    // boundary.
    double effort = body.engage, gape = body.open, spread = body.wide;
    double sideLip = (x < 520 ? -.72 : 1.);
    dx += sideLip * (cheekJaw * (1.62 * spread - 1.25 * gape) +
                     cheekOuter * (1.76 * spread - .79 * gape) +
                     wing * effort * .69) +
          .88 * gape * chinbone + .8 * wing * spread;
    dy += cheekJaw * (4.25 * gape - 2.1 * spread) +
          cheekOuter * (1.49 * gape - 2.21 * spread - .79 * effort) -
          1.13 * wing * (effort + spread) + 1.97 * throat * gape +
          .75 * cornerT * gape - .79 * nose * effort - .57 * chinbone * gape;
    dz += 1.91 * cheekJaw * (spread - gape) + .97 * cheekOuter * effort -
          1.03 * throat * gape;

    // Unproject the texture into camera coordinates, rotate around an
    // atlanto-occipital pivot.
    constexpr double focal = 1040, cx = 540, cy = 316, px = 46, py = -14,
                     pz = -146;
    double X = (x + dx - cx) * (1 - z / focal) - px,
           Y = (y + dy - cy) * (1 - z / focal) - py, Z = z + dz - pz;
    double pitch = -deg * a.nod, yaw = deg * a.yaw, r = deg * a.roll;
    double X1 = X * cos(yaw) + Z * sin(yaw), Z1 = Z * cos(yaw) - X * sin(yaw);
    double Y2 = Y * cos(pitch) - Z1 * sin(pitch),
           Z2 = Y * sin(pitch) + Z1 * cos(pitch);
    double magnify = focal / (focal - (Z2 + pz + a.forward));
    double xx = cx + (X1 * cos(r) - Y2 * sin(r) + px) * magnify;
    double yy = cy + (X1 * sin(r) + Y2 * cos(r) + py) * magnify;
    // Rib cage pivots below the sternum. Each shoulder follows the collarbone.
    double zChest = -57 + 98 * std::abs(side) + .28 * (y - 542);
    double chestAngle = body.rot * deg;
    double d = (x - cx) * (1. - zChest / focal);
    double chZ = (zChest + 91) * cos(chestAngle) - d * sin(chestAngle) - 91. +
                 .53 * a.forward + body.inhale;
    double vF = focal / (focal - chZ);
    double dxChest =
        cx +
        (d * cos(chestAngle) + (zChest + 91) * sin(chestAngle) + body.sway) *
            vF -
        x;
    double dyChest =
        cy +
        ((y - cy) * (1 - zChest / focal) + body.lift + side * body.tilt -
         shoulder * (.31 + .13 * side) * body.inhale) *
            vF -
        y;
    double faceX = xx - x + 1.04 * a.yaw + body.neckx + body.sway;
    double faceY = yy - y + body.necky + .89 * body.lift;
    // Integrate the hair roots with the skull instead of compressing movement
    // at the silhouette. The three overlapping lengths are connected by damped
    // springs.
    double L = locks.l[0] * r1 + locks.l[1] * r2 + locks.l[2] * r3;
    double R = locks.r[0] * q1 + locks.r[1] * q2 + locks.r[2] * q3;
    double curl = locks.bang * temple;
    L *= hairGain;
    R *= hairGain;
    curl *= hairGain;
    double xd = dxChest + (faceX - dxChest) * mask + L + R + .66 * curl;
    double yd =
        dyChest + (faceY - dyChest) * mask + .20 * L - .22 * R - .29 * curl;
    // Shared projected orbit of the rigid head. The face joins it gradually
    // below the forehead, without transferring the eyebrow deformation to the
    // hair.
    double crownX =
        skull.X + (x - skull.ax) * skull.C - (y - skull.ay) * skull.S - x;
    double crownY =
        skull.Y + (x - skull.ax) * skull.S + (y - skull.ay) * skull.C - y;
    xd += scalp * (crownX - xd) + browSkin * (.78 * browHoriz - .07 * browZ);
    yd += scalp * (crownY - yd) + browSkin * (.68 * browVert - .07 * browZ);
    double ambient = 1 + .021 * a.warm * cheeks -
                     .018 * a.knit * (innerL + innerR) - .006 * a.nod * shade +
                     .006 * a.yaw * shade - .013 * cheekJaw * gape +
                     .014 * throat * a.nod + .015 * wing * spread;
    double vx = x + edge * xd, vy = y + edge * yd;
    double over = .025 * (1. - smooth((y - 555.) / 174.));
    return {vx + over * (vx - 540), vy + over * (vy - 728), x, y, ambient};
  }
};
Mesh face[rows][cols];
