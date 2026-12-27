// The clouds over the bay, as heaps of real cloud: a body of droplets that sunlight wanders through.
//
//     g++ -O3 -march=native -fopenmp clouds.cpp -o clouds && ./clouds <out-prefix> [scale] [photons in millions] [which] [grain]
//
// which: -1 both strips, -2 only the single clouds, -3 only the bank, or the number of one cloud. grain: into how many layers
// a cloud is cut from foot to head.
//
// Every cloud is a volume. Its body is a pile of rounded masses on a flat foot, and its skin is broken up into curls of all
// sizes. Photons from the sun and from the sky are followed through it from droplet to droplet (that is what makes a cloud
// glow from inside and keep detail in its shade), and then the volume is looked at from the station. Two strips come out,
// floats, five to a pixel: light of the sun, light of the sky, how much is covered (and the two lights are per covered
// part): prefix-bank.f32, prefix-fair.f32. Across a strip runs the angle all the way round, up it the slope of the view.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <random>
#include <string>
#include <vector>
using std::vector;
const float PI = 3.14159265f;
int FINE = 420;
struct V {
  float x, y, z;
  V operator+(V b) const { return {x + b.x, y + b.y, z + b.z}; }
  V operator-(V b) const { return {x - b.x, y - b.y, z - b.z}; }
  V operator*(float k) const { return {x * k, y * k, z * k}; }
};
float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
float len(V a) { return std::sqrt(dot(a, a)); }
float ss(float a, float b, float x) { x = std::clamp((x - a) / (b - a), 0.f, 1.f); return x * x * (3 - 2 * x); }
struct Rnd {
  uint64_t s;
  uint32_t u() { s ^= s << 13; s ^= s >> 7; s ^= s << 17; return s * 2685821657736338717ull >> 32; }
  float f() { return (u() >> 8) * (1.f / 16777216.f); }
  float r(float a, float b) { return a + (b - a) * f(); }
};
// ---------------------------------------------------------------- billows: how far the nearest of many scattered points is
const int T = 128;
struct Billow {
  vector<float> d;
  Billow(int cells, int seed) : d(T * T * T) {
    std::mt19937 g(seed);
    vector<V> p(cells * cells * cells);
    for (auto &q : p) q = {g() / 4294967296.f, g() / 4294967296.f, g() / 4294967296.f};
#pragma omp parallel for
    for (int k = 0; k < T; k++) for (int j = 0; j < T; j++) for (int i = 0; i < T; i++) {
      V x = V{i + .5f, j + .5f, k + .5f} * (float(cells) / T);
      int a = x.x, b = x.y, c = x.z; float m = 9;
      for (int w = -1; w < 2; w++) for (int v = -1; v < 2; v++) for (int u = -1; u < 2; u++) {
        int A = (a + u + cells) % cells, B = (b + v + cells) % cells, C = (c + w + cells) % cells;
        V q = p[A + cells * (B + cells * C)] + V{float(a + u), float(b + v), float(c + w)} - x;
        m = std::min(m, dot(q, q));
      }
      d[i + T * (j + T * k)] = 1 - std::min(1.f, std::sqrt(m) * 1.05f);
    }
  }
  float at(V p) const {  // p in tiles
    p = p * T; float a = std::floor(p.x), b = std::floor(p.y), c = std::floor(p.z), x = p.x - a, y = p.y - b, z = p.z - c;
    int i = int(a) & (T - 1), j = int(b) & (T - 1), k = int(c) & (T - 1), I = (i + 1) & (T - 1), J = (j + 1) & (T - 1), K = (k + 1) & (T - 1);
    auto g = [&](int i, int j, int k) { return d[i + T * (j + T * k)]; };
    float q = (g(i, j, k) * (1 - x) + g(I, j, k) * x) * (1 - y) + (g(i, J, k) * (1 - x) + g(I, J, k) * x) * y,
          r = (g(i, j, K) * (1 - x) + g(I, j, K) * x) * (1 - y) + (g(i, J, K) * (1 - x) + g(I, J, K) * x) * y;
    return q * (1 - z) + r * z;
  }
};
// ---------------------------------------------------------------- one cloud
struct Ball { V c; float r; };
struct Cloud { float a, v, w, h, z, flat; int towers; };
struct Grid {
  int nx, ny, nz; V lo; float s; vector<float> d;
  float at(V p) const {
    p = (p - lo) * (1 / s) - V{.5f, .5f, .5f}; int i = std::floor(p.x), j = std::floor(p.y), k = std::floor(p.z);
    if (i < 0 || j < 0 || k < 0 || i >= nx - 1 || j >= ny - 1 || k >= nz - 1) return 0;
    float x = p.x - i, y = p.y - j, z = p.z - k; const float *q = &d[i + size_t(nx) * (j + size_t(ny) * k)]; size_t Y = nx, Z = size_t(nx) * ny;
    return ((q[0] * (1 - x) + q[1] * x) * (1 - y) + (q[Y] * (1 - x) + q[Y + 1] * x) * y) * (1 - z) + ((q[Z] * (1 - x) + q[Z + 1] * x) * (1 - y) + (q[Z + Y] * (1 - x) + q[Z + Y + 1] * x) * y) * z;
  }
};
struct Strip { int w, h; float lo, hi; vector<float> d; };
Billow *B1, *B2;

void draw(const Cloud &C, Strip &S, int seed, double photons) {
  Rnd R{uint64_t(seed) * 0x9E3779B97F4A7C15ull | 1}; for (int i = 0; i < 9; i++) R.u();
  vector<Ball> L; float w = C.w, h = C.h;
  // a heap: a few big masses, tallest where the tower stands, each carrying smaller ones on its back, and those smaller
  // ones again, the way a rising bubble of warm air breaks into bubbles
  auto grow = [&](auto &&self, V c, float r, int level) -> void {
    L.push_back({c, r}); if (level > 2 || r < h * .022f) return;
    int n = level ? 7 : 13;
    for (int i = 0; i < n; i++) {
      float y = R.r(-.25f, 1), a = R.r(0, 2 * PI), k = std::sqrt(std::max(0.f, 1 - y * y)), q = r * R.r(.34f, .56f) * (level ? .9f : 1);
      self(self, c + V{k * std::cos(a), y, k * std::sin(a)} * (r * R.r(.78f, .98f)), q, level + 1);
    }
  };
  // the foot: broad and low, thinner towards its ends
  int n = std::max(5, int(std::lround(w / h * 7)));
  for (int i = 0; i < n; i++) {
    float u = (i + R.r(.2f, .8f)) / n * 2 - 1, r = h * R.r(.11f, .19f) * (C.towers ? 1 : 1.7f) * (1 - .62f * u * u);
    grow(grow, {u * w * .95f, r * (.55f + .6f * C.flat) + (C.towers ? 0 : R.r(0, .16f) * h * (1 - u * u)), R.r(-.35f, .35f) * std::min(w, h * 1.6f) * .8f}, r, 0);
  }
  // the towers: one that has got highest, others on their way or already sinking. A tower swells towards its head.
  for (int t = 0; t < C.towers; t++) {
    float x = t ? R.r(-.78f, .78f) * w : R.r(-.3f, .3f) * w, z = R.r(-.22f, .22f) * h, H = h * (t ? R.r(.42f, .80f) * (1 - .35f * std::fabs(x / w)) : .97f), lean = R.r(-.05f, .22f) * H, fat = R.r(.9f, 1.2f) * (t ? .82f : 1);
    for (float y = .16f; y < .83f; y += .14f) {
      float r = h * fat * (.125f + .055f * std::sin(PI * std::pow(y, 1.3f))) * R.r(.82f, 1.2f) * (.55f + .45f * H / h);
      grow(grow, {x + lean * y * y + R.r(-.09f, .09f) * h, H * y, z + R.r(-.10f, .10f) * h}, r, 0);
    }
  }
  float px = 2 * PI / S.w, m = h * .14f, x0 = 9, x1 = -9, z0 = 9, z1 = -9, y1 = -9;
  for (auto &b : L) { x0 = std::min(x0, b.c.x - b.r); x1 = std::max(x1, b.c.x + b.r); z0 = std::min(z0, b.c.z - b.r); z1 = std::max(z1, b.c.z + b.r); y1 = std::max(y1, b.c.y + b.r); }
  Grid G; G.s = std::max(px * 1.25f, h / FINE); G.lo = {x0 - m, -h * .06f, z0 - m};
  G.nx = (x1 - x0 + 2 * m) / G.s; G.ny = (y1 + m + h * .06f) / G.s; G.nz = (z1 - z0 + 2 * m) / G.s; G.d.assign(size_t(G.nx) * G.ny * G.nz, 0);
  V o{R.f() * 7, R.f() * 7, R.f() * 7}; float wind = R.r(-.25f, .25f);
  // how far outside the heap every place is; where masses meet they run into each other a little
  vector<float> E0(G.d.size(), 0);
#pragma omp parallel for schedule(dynamic, 4)
  for (int k = 0; k < G.nz; k++) for (auto &b : L) {
    float o = b.r + h * .11f, z = G.lo.z + (k + .5f) * G.s - b.c.z; if (std::fabs(z) > o) continue;
    int j0 = std::max(0.f, (b.c.y - o - G.lo.y) / G.s), j1 = std::min(float(G.ny), (b.c.y + o - G.lo.y) / G.s + 1), i0 = std::max(0.f, (b.c.x - o - G.lo.x) / G.s), i1 = std::min(float(G.nx), (b.c.x + o - G.lo.x) / G.s + 1);
    for (int j = j0; j < j1; j++) for (int i = i0; i < i1; i++) {
      float x = G.lo.x + (i + .5f) * G.s - b.c.x, y = G.lo.y + (j + .5f) * G.s - b.c.y, d2 = x * x + y * y + z * z; if (d2 > o * o) continue;
      E0[i + size_t(G.nx) * (j + size_t(G.ny) * k)] += std::exp(-(std::sqrt(d2) - b.r) * (70 / h));
    }
  }
#pragma omp parallel for schedule(dynamic, 4)
  for (int k = 0; k < G.nz; k++) for (int j = 0; j < G.ny; j++) for (int i = 0; i < G.nx; i++) {
    float e = E0[i + size_t(G.nx) * (j + size_t(G.ny) * k)]; if (e < 1e-3f) continue;
    V p = G.lo + V{i + .5f, j + .5f, k + .5f} * G.s; float d = -std::log(e) * h / 70;
    float up = ss(0, .5f, p.y / h);
    if (d > -h * .13f) {
      // curls on curls on curls; high up they are hard and round, low down and on the lee side they fray
      V q = V{p.x + wind * p.y, p.y, p.z} * (1 / h) + o; float b = 0, a = .062f, f = .8f;
      for (int n = 0; n < 5; n++) { b += a * ((n & 1 ? B2 : B1)->at(q * f + V{n * .37f, n * .71f, n * .13f}) - .52f); a *= .52f; f *= 1.93f; }
      d -= b * h * (.75f + .5f * up);
    }
    float edge = h * ((C.towers ? .004f : .020f) + .030f * (1 - up) * (1 - up)), v = std::clamp(-d / edge, 0.f, 1.f);
    // the foot is flat: there the air is just cool enough
    v *= ss(-.012f, .035f, p.y / h + .012f * (B1->at(p * (2.1f / h) + o) - .5f) * 3);
    G.d[i + size_t(G.nx) * (j + size_t(G.ny) * k)] = v * (.55f + .45f * ss(0, .25f, -d / h));
  }
  // ---- light. A droplet throws light mostly forward; many such turns are like fewer turns in any direction, so the photons
  // walk through a thinner cloud and turn as they like.
  float c = std::cos(C.a), s = std::sin(C.a), q = 1 / std::sqrt(.62f * .62f + .74f * .74f + .27f * .27f); V sun0{-.62f * q, .74f * q, .27f * q};
  V sun{sun0.x * c + sun0.z * s, sun0.y, -sun0.x * s + sun0.z * c};
  // (the ones that stand towards the sun would be black silhouettes; seen from here every cloud gets some sun on its front)
  sun.z = std::clamp(sun.z, .15f, .5f); sun = sun * (1 / len(sun));
  const float thin = 24 / h, thick = 95 / h;
  Grid D; D.s = h / 90; D.lo = G.lo; D.nx = G.nx * G.s / D.s + 2; D.ny = G.ny * G.s / D.s + 2; D.nz = G.nz * G.s / D.s + 2; D.d.assign(size_t(D.nx) * D.ny * D.nz, 0);
  Grid E[2] = {D, D}; Grid F = D; for (size_t i = 0; i < F.d.size(); i++) { V p = F.lo + V{float(i % F.nx) + .5f, float(i / F.nx % F.ny) + .5f, float(i / (size_t(F.nx) * F.ny)) + .5f} * F.s; F.d[i] = G.at(p); }
  V hi = D.lo + V{D.nx * D.s, D.ny * D.s, D.nz * D.s}, mid = (D.lo + hi) * .5f; float rad = len(hi - mid);
  for (int kind = 0; kind < 2; kind++) {
    long N = photons * 1e6 * (kind ? .8 : 1);
#pragma omp parallel
    {
      vector<float> mine(D.d.size(), 0);
#pragma omp for schedule(dynamic, 1)
      for (int job = 0; job < 256; job++) {
        Rnd r{(uint64_t(seed) << 20 ^ uint64_t(job) << 3 ^ kind) * 0x9E3779B97F4A7C15ull | 1}; for (int i = 0; i < 9; i++) r.u();
        for (long n = 0; n < N / 256; n++) {
          V d = sun * -1;
          if (kind) {  // the sky all round, less from below, where the sea is
            do { float z = r.r(-1, 1), a = r.r(0, 2 * PI), k = std::sqrt(1 - z * z); d = {k * std::cos(a), z, k * std::sin(a)}; } while (d.y > 0 && r.f() > .30f);
          }
          V t = std::fabs(d.x) < .9f ? V{1, 0, 0} : V{0, 1, 0}, a = {d.y * t.z - d.z * t.y, d.z * t.x - d.x * t.z, d.x * t.y - d.y * t.x}; a = a * (1 / len(a)); V b{d.y * a.z - d.z * a.y, d.z * a.x - d.x * a.z, d.x * a.y - d.y * a.x};
          float u = std::sqrt(r.f()) * rad, g = r.r(0, 2 * PI); V p = mid + a * (u * std::cos(g)) + b * (u * std::sin(g)) - d * (rad * 1.01f);
          float run = 0, far = rad * 2.6f; 
          for (int turn = 0; turn < 120;) {
            float step = -std::log(1 - r.f()) / thin; run += step; p = p + d * step;
            if (run > far) break;
            float v = F.at(p); if (r.f() >= v) continue;
            // the first meeting is drawn sharply later on
            if (turn || kind) { V i = (p - D.lo) * (1 / D.s); mine[int(i.x) + size_t(D.nx) * (int(i.y) + size_t(D.ny) * int(i.z))] += 1; }
            turn++; float z = r.r(-1, 1), a = r.r(0, 2 * PI), k = std::sqrt(1 - z * z); d = {k * std::cos(a), z, k * std::sin(a)}; run = 0;
          }
        }
      }
#pragma omp critical
      for (size_t i = 0; i < mine.size(); i++) E[kind].d[i] += mine[i];
    }
    // meetings to brightness: how many there were in a cell against how many droplets are in it
    float per = PI * rad * rad / N / (D.s * D.s * D.s * thin) * (kind ? 1.f : 1.f);
    Grid Q = E[kind];
#pragma omp parallel for
    for (int k = 0; k < D.nz; k++) for (int j = 0; j < D.ny; j++) for (int i = 0; i < D.nx; i++) {
      double e = 0, v = 0;
      for (int c = -2; c < 3; c++) for (int b = -2; b < 3; b++) for (int a = -2; a < 3; a++) {
        int I = i + a, J = j + b, K = k + c; if (I < 0 || J < 0 || K < 0 || I >= D.nx || J >= D.ny || K >= D.nz) continue;
        size_t x = I + size_t(D.nx) * (J + size_t(D.ny) * K); float g = std::exp(-(a * a + b * b + c * c) * .42f); e += g * Q.d[x]; v += g * F.d[x];
      }
      E[kind].d[i + size_t(D.nx) * (j + size_t(D.ny) * k)] = v > .02 ? e / v * per : 0;
    }
  }
  // ---- how much sun gets to every place, at a middling thickness: this is what models the curls
  Grid U; U.s = G.s * 1.6f; U.lo = G.lo; U.nx = G.nx * G.s / U.s + 1; U.ny = G.ny * G.s / U.s + 1; U.nz = G.nz * G.s / U.s + 1; U.d.assign(size_t(U.nx) * U.ny * U.nz, 0);
#pragma omp parallel for schedule(dynamic, 2)
  for (int k = 0; k < U.nz; k++) for (int j = 0; j < U.ny; j++) for (int i = 0; i < U.nx; i++) {
    V p = U.lo + V{i + .5f, j + .5f, k + .5f} * U.s; float t = 0, st = U.s * .8f, x = st * .5f;
    while (x < h * 1.3f && t < 1.2f * h) { t += G.at(p + sun * x) * st; x += st; st *= 1.06f; }
    U.d[i + size_t(U.nx) * (j + size_t(U.ny) * k)] = t;
  }
  // ---- and the look at it, straight in, two by two rays to a pixel
  int X0 = std::floor((C.a + G.lo.x + PI) / px), X1 = std::ceil((C.a + G.lo.x + G.nx * G.s + PI) / px), Y0 = std::max(0, int((C.v + G.lo.y - S.lo) / px)), Y1 = std::min(S.h, int((C.v + G.lo.y + G.ny * G.s - S.lo) / px) + 1);
  float face = sun.z;  // scattering angle: towards the viewer
  float hg = .55f + .45f * face * face;
#pragma omp parallel for schedule(dynamic, 4)
  for (int Y = Y0; Y < Y1; Y++) for (int X = X0; X < X1; X++) {
    float so = 0, sk = 0, al = 0;
    for (int n = 0; n < 4; n++) {
      V p{(X + .25f + .5f * (n & 1)) * px - PI - C.a, (Y + .25f + .5f * (n >> 1)) * px + S.lo - C.v, G.lo.z + G.nz * G.s}; float t = 1, step = G.s * .7f, a = 0, b = 0;
      for (int i = 0; i < G.nz * G.s / step && t > .004f; i++, p.z -= step) {
        float v = G.at(p); if (v < .002f) continue;
        float k = 1 - std::exp(-v * thick * step), tau = U.at(p);
        float one = .7f * std::exp(-tau * thick * .34f) + .3f * std::exp(-tau * thick * .07f);
        a += t * k * (one * hg * 1.05f + E[0].at(p) * .92f); b += t * k * E[1].at(p); t *= 1 - k;
      }
      so += a; sk += b; al += 1 - t;
    }
    so /= 4; sk /= 4; al /= 4; if (al < .001f) continue;
    float *q = &S.d[3 * (((X % S.w) + S.w) % S.w + size_t(S.w) * Y)];
    q[0] = so + q[0] * (1 - al); q[1] = sk + q[1] * (1 - al); q[2] = al + q[2] * (1 - al);
  }
  printf("%.2f  %d x %d x %d\n", C.a, G.nx, G.ny, G.nz); fflush(stdout);
}
int main(int n, char **v) {
  std::string out = n > 1 ? v[1] : "clouds"; float scale = n > 2 ? atof(v[2]) : 1; double ph = n > 3 ? atof(v[3]) : 6; int only = n > 4 ? atoi(v[4]) : -1;
  if (n > 5) FINE = atoi(v[5]);
  B1 = new Billow(8, 5); B2 = new Billow(9, 6);
  // the bank along the horizon, cloud by cloud: angle in turns, half its width, its height, towers, how far behind the others
  struct Row { float u, v, w, h; int t; float z; };
  vector<Row> bank = {{.020, 0, .20, .30, 4, 0}, {.072, 0, .15, .37, 3, .1}, {.125, 0, .20, .22, 4, 0}, {.214, 0, .31, .50, 6, .2}, {.284, 0, .17, .24, 3, 0}, {.345, 0, .30, .48, 6, .2}, {.392, 0, .15, .24, 3, 0},
    {.440, 0, .27, .47, 5, .2}, {.507, 0, .17, .11, 3, 0}, {.556, 0, .19, .27, 4, 0}, {.612, 0, .34, .52, 7, .2}, {.672, 0, .20, .28, 4, 0}, {.722, 0, .24, .40, 4, .1}, {.772, 0, .15, .10, 2, 0}, {.818, 0, .27, .43, 5, .2}, {.866, 0, .22, .30, 4, 0},
    {.912, 0, .20, .40, 4, .1}, {.968, 0, .19, .26, 4, 0}},
  // single clouds in fair weather: flat below, a low heap above
    fair = {{.086, .63, .17, .075}, {.125, .47, .20, .07}, {.253, .66, .15, .085}, {.222, .4, .10, .05}, {.356, .61, .08, .05}, {.403, .54, .12, .06}, {.483, .43, .10, .045}, {.573, .58, .08, .05}, {.632, .57, .15, .075}, {.687, .53, .11, .055},
    {.766, .62, .13, .07}, {.802, .52, .09, .05}, {.835, .44, .09, .045}, {.915, .6, .17, .08}, {.958, .42, .07, .04}, {.01, .46, .09, .045}};
  for (int f = 0; f < 2; f++) {
    if (only == -2 - f) continue;
    float lo = f ? .20f : -.02f, hi = f ? .84f : .62f; int W = 8192 * scale; Strip S{W, int(std::lround(W * (hi - lo) / (2 * PI))), lo, hi, {}}; S.d.assign(size_t(S.w) * S.h * 3, 0);
    auto L = f ? fair : bank; std::stable_sort(L.begin(), L.end(), [](const Row &a, const Row &b) { return a.z > b.z; });
    int i = 0;
    for (auto &r : L) { i++; if (only >= 0 && only != i + 100 * f) continue; draw({(r.u - .5f) * 2 * PI, f ? r.v : -.015f, r.w, r.h, r.z, f ? .35f : .5f, f ? 0 : r.t}, S, i * 7 + f * 1000 + 3, ph * (f ? .4 : 1)); }
    std::string p = out + (f ? "-fair.f32" : "-bank.f32"); FILE *o = fopen(p.c_str(), "wb"); fwrite(S.d.data(), 4, S.d.size(), o); fclose(o); printf("%s %d x %d\n", p.c_str(), S.w, S.h);
  }
}
