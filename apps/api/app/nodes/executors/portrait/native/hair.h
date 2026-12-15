struct Tress {
  double pos = 0, speed = 0, offset = 0;
  double step(double root, double k, double drag, bool reset) {
    if (reset) {
      pos = root;
      speed = offset = 0;
    }
    const double dt = 1. / 120.;
    for (int i = 0; i < 4; i++) {
      speed += (k * (root - pos) - drag * speed) * dt;
      pos += speed * dt;
    }
    offset = pos - root;
    return pos;
  }
};
struct Locks {
  Tress left[3], right[3], fore[2];
  double l[3], r[3], bang;
  int last = -2;
  void solve(int n, double x, double tilt, double nod) {
    bool reset = last != n - 1;
    last = n;
    double headL = x - 1.41 * tilt - .4 * nod,
           headR = x - .88 * tilt - .68 * nod;
    double L = headL, R = headR;
    for (int i = 0; i < 3; i++) {
      L = left[i].step(L, 890. - i * 203., 42. - i * 5, reset);
      R = right[i].step(R, 1280. - i * 222., 47. - i * 5, reset);
      l[i] = 4.8 * tanh(.14 * (L - headL));
      r[i] = 4. * tanh(.17 * (R - headR));
    }
    double forebase = x + 1.21 * tilt;
    double ft = fore[0].step(forebase, 1550, 57, reset);
    bang = 1.8 * tanh((fore[1].step(ft, 1140, 41, reset) - forebase) / 5.);
  }
} locks;
