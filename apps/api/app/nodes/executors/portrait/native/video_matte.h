// The plate is always sampled in output-camera coordinates. Only foreground
// radiance and alpha are projected onto the animated head/body surface.
constexpr int np = W * H;
using Band = array<float, np>;
Band coverage, clean[3], dilated, buf, weight, lightness, known;
Img fixedCamera;
unsigned char vision[np];
inline int pos(int x, int y) {
  return clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1);
}
void blur(Band &a, int radius) {
  for (int step = 0; step < 3; step++) {
    for (int y = 0; y < H; y++) {
      double sum = 0;
      for (int x = -radius; x <= radius; x++)
        sum += a[pos(x, y)];
      for (int x = 0; x < W; x++) {
        buf[pos(x, y)] = sum / (2 * radius + 1);
        sum += a[pos(x + radius + 1, y)] - a[pos(x - radius, y)];
      }
    }
    for (int x = 0; x < W; x++) {
      double sum = 0;
      for (int y = -radius; y <= radius; y++)
        sum += buf[pos(x, y)];
      for (int y = 0; y < H; y++) {
        a[pos(x, y)] = sum / (2 * radius + 1);
        sum += buf[pos(x, y + radius + 1)] - buf[pos(x, y - radius)];
      }
    }
  }
}
inline unsigned char rgbByte(double v) {
  return (unsigned char)clamp(v + .5, 0., 255.);
}
void preparePlate(Img &raw) {
  for (int n = 0; n < np; n++) {
    int x = n % W, y = n / W;
    double alpha = vision[n] / 255.;
    if (x < 221 && y < 312)
      alpha = 0;

    coverage[n] = alpha;
    lightness[n] = (raw[3 * n] + raw[3 * n + 1] * 2. + raw[3 * n + 2]) * .25;
    dilated[n] = smooth(alpha / .19);
  }
  blur(dilated, 3);
  // Extrapolate visible surroundings into a safety margin behind the
  // silhouette. Exclude flyaways from the background sample set.
  for (int n = 0; n < np; n++) {
    weight[n] =
        (1 - smooth(dilated[n] / .09)) * (1 - smooth(coverage[n] / .045));
  }
  known.fill(0);
  for (int radius : {2, 6, 11, 19, 32, 56, 110, 173}) {
    static Band norm, channel;
    norm = weight;
    blur(norm, radius);
    for (int k = 0; k < 3; k++) {
      for (int n = 0; n < np; n++)
        channel[n] = raw[3 * n + k] * weight[n];
      blur(channel, radius);
      for (int n = 0; n < np; n++)
        if (norm[n] > .0002) {
          double f = (1 - known[n]) * smooth(norm[n] / .095);
          clean[k][n] += f * channel[n] / norm[n];
        }
    }
    for (int n = 0; n < np; n++)
      if (norm[n] > .0002)
        known[n] += (1 - known[n]) * smooth(norm[n] / .095);
  }
  for (int n = 0; n < np; n++) {
    int x = n % W, y = n / W;
    double v = coverage[n];
    double B = (clean[0][n] + clean[1][n] * 2. + clean[2][n]) * .25;
    double Y = lightness[n];
    bool hair =
        (x < 510 ? y < 460 : y < 416 || (y < 510 && x > 955 && Y < 135));
    double g = hair ? smooth((B - 52.) / 49.) : 0.;
    double model = clamp((B - Y) / (max(38., B - 45.)), 0., 1.);
    // Constrain hair transparency by both the portrait segmentation and
    // the local separation between the strands and the nearby background.
    double a = v;
    if (hair && v > .003 && v < .999) {
      a = v + .65 * g * smooth(v / .14) * smooth((1 - v) / .21) * (model - v);
      a = min(a, 2.25 * v);
      a = max(v * .38, a);
    }
    a = sat(a);
    for (int k = 0; k < 3; k++) {
      int c = 3 * n + k;
      double color = raw[c], bg = clean[k][n];
      double plate = bg;

      fixedCamera[c] = rgbByte(plate);
      if (a < .999) {
        double unscreen = (color - (1. - a) * bg) / max(.12, a);
        double strand =
            clamp(unscreen, 21. + (k == 2 ? 4. : 0.), 86. + (k == 2 ? 4. : 0.));
        double col = hair ? strand + (color - strand) * smooth((a - .67) / .33)
                          : color + (.38 * (1 - a)) * (color - bg);
        raw[c] = rgbByte(a * col);
      }
    }
    coverage[n] = a;
  }
}
inline void composite(int x, int y, double s, double t, double light) {
  s = clamp(s, 0., W - 1.002);
  t = clamp(t, 0., H - 1.002);
  int ix = s, iy = t, src = iy * W + ix, off = 3 * (y * W + x);
  double dx = s - ix, dy = t - iy;
  double a = (1 - dy) * ((1 - dx) * coverage[src] + dx * coverage[src + 1]) +
             dy * ((1 - dx) * coverage[src + W] + dx * coverage[src + W + 1]);
  auto &back = fixedCamera;
  if (a <= .0001) {
    for (int k = 0; k < 3; k++)
      out[off + k] = back[off + k];
    return;
  }
  for (int k = 0; k < 3; k++)
    out[off + k] =
        rgbByte(readch(base, s, t, k) * light + back[off + k] * (1. - a));
}
