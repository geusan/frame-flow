#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
using namespace std;
namespace mouth {
#include "lips.h"
}
#include "face.h"
Img source;

// Binary input is a validated, fixed-size portrait followed by 25 doubles per
// frame. No filenames or user-supplied commands are interpreted by this
// process.
void readBlock(void *data, size_t n) {
  if (fread(data, 1, n, stdin) != n)
    exit(2);
}
int main() {
  readBlock(depth, sizeof(depth));
  readBlock(source.data(), N);
  readBlock(vision, np);
  readBlock(mouth::wide.data(), mouth::N);
  preparePlate(source);
  for (int y = 0; y < 580; ++y)
    memcpy(&mouth::base[3 * y * 570], &source[3 * ((y + 12) * 1080 + 240)],
           3 * 570);
  for (int j = 0; j < rows; j++)
    for (int i = 0; i < cols; i++)
      face[j][i].prepare(i, j);
  for (int n = 0;; n++) {
    double s[25];
    if (fread(s, sizeof(double), 25, stdin) != 25)
      return feof(stdin) ? 0 : 3;
    for (double v : s)
      if (!std::isfinite(v) || fabs(v) > 32)
        return 4;
    mouth::Key k{double(n), s[0], s[1], s[2], s[3]};
    Performance a{s[4],  s[5],  s[6],  s[7],  s[8], s[9],
                  s[10], s[11], s[12], s[13], s[14]};
    body = {s[15], s[16],      s[17],       s[18], s[19], s[20],
            s[21], s[0] / 17., s[2] - s[1], s[22], s[23]};
    hairGain = s[24];
    skull.pose(a);
    locks.solve(n, body.sway + body.neckx + 3. * a.yaw, a.roll, a.nod);
    mouth::render(k);

    wide = source;
    for (int y = 310; y < 572; y++)
      memcpy(&wide[3 * ((y + 12) * 1080 + 240 + 118)],
             &mouth::out[3 * (y * 570 + 118)], 3 * 360);
    renderEyes(a);
    out = fixedCamera;
    for (int j = 0; j < rows; j++)
      for (int i = 0; i < cols; i++) {
        auto &p = projected[j][i];
        p = face[j][i].project(a);

        if (!j || i == 0)
          continue;
        auto &q = projected[j - 1][i - 1];
        auto &l = projected[j][i - 1];
        auto &t = projected[j - 1][i];
        tri(q, t, p);
        tri(q, p, l);
      }

    if (fwrite(out.data(), 1, N, stdout) != N)
      return 5;
  }
}
