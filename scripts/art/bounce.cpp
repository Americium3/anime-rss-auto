// The light that things on the station throw at each other. Everything that stands still is given as triangles; from a
// lattice of places all over the station light is followed backwards, from surface to surface, until it comes to the sun or
// to the sky. What arrives at a place is kept as one colour for all round and one arrow for each of its three colours: enough
// to tell the blue from above from the warmth of the paving below. static/station/bounce.js looks it up for every surface.
//
//     g++ -O3 -march=native -fopenmp bounce.cpp -o bounce && ./bounce <triangles.bin> <out.bin> [rays per place]
//
// triangles.bin (bounce_export.js reads it out of the running page): 15 floats each: three corners, colour, how much of it is there at all
// (blossom has holes), how much of the light goes through, how rough (unused).
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <vector>
using std::vector;
const float PI = 3.14159265f;
// the lattice: bounce.js knows the same numbers
const int NX = 56, NY = 18, NZ = 60;
const float X0 = -22, X1 = 14, YM = 9, Z0 = 3, Z1 = 62;
struct V { float x, y, z; };
V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
V operator*(V a, V b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
V operator*(V a, float k) { return {a.x * k, a.y * k, a.z * k}; }
float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
V norm(V a) { return a * (1 / std::sqrt(std::max(1e-20f, dot(a, a)))); }
V mix(V a, V b, float k) { return a * (1 - k) + b * k; }
float ss(float a, float b, float x) { x = std::clamp((x - a) / (b - a), 0.f, 1.f); return x * x * (3 - 2 * x); }
struct Rnd {
  uint64_t s;
  uint32_t u() { s ^= s << 13; s ^= s >> 7; s ^= s << 17; return s * 2685821657736338717ull >> 32; }
  float f() { return (u() >> 8) * (1.f / 16777216.f); }
};
struct Tri { V a, e, f, c; float is, through; V n; };
struct Raw { V p[3], c; float is, through, rough; };
struct Node { V lo; int l; V hi; int n; };  // n > 0: n triangles from l on; else children at l, l + 1
vector<Tri> T; vector<Node> N;

void build(vector<Raw> &R) {
  int m = R.size(); vector<int> I(m); vector<V> C(m), L(m), H(m);
  for (int i = 0; i < m; i++) {
    I[i] = i; auto &q = R[i].p; L[i] = {std::min({q[0].x, q[1].x, q[2].x}), std::min({q[0].y, q[1].y, q[2].y}), std::min({q[0].z, q[1].z, q[2].z})};
    H[i] = {std::max({q[0].x, q[1].x, q[2].x}), std::max({q[0].y, q[1].y, q[2].y}), std::max({q[0].z, q[1].z, q[2].z})}; C[i] = (L[i] + H[i]) * .5f;
  }
  auto up = [](V &lo, V &hi, V a, V b) { lo = {std::min(lo.x, a.x), std::min(lo.y, a.y), std::min(lo.z, a.z)}; hi = {std::max(hi.x, b.x), std::max(hi.y, b.y), std::max(hi.z, b.z)}; };
  auto area = [](V lo, V hi) { V d = hi - lo; return d.x * d.y + d.y * d.z + d.z * d.x; };
  const V INF{1e9f, 1e9f, 1e9f};
  struct Job { int node, a, b; }; vector<Job> S; N.reserve(m); N.push_back({}); S.push_back({0, 0, m});
  while (!S.empty()) {
    auto [k, a, b] = S.back(); S.pop_back(); V lo = INF, hi = INF * -1, cl = INF, ch = INF * -1;
    for (int i = a; i < b; i++) { up(lo, hi, L[I[i]], H[I[i]]); up(cl, ch, C[I[i]], C[I[i]]); }
    N[k].lo = lo; N[k].hi = hi; int best = -1, cut = 0; float cost = (b - a) * area(lo, hi);
    if (b - a > 3) for (int ax = 0; ax < 3; ax++) {
      float o = (&cl.x)[ax], w = (&ch.x)[ax] - o; if (w < 1e-6f) continue;
      const int B = 16; V l[B], h[B]; int n[B] = {}; for (int i = 0; i < B; i++) l[i] = INF, h[i] = INF * -1;
      for (int i = a; i < b; i++) { int q = std::min(B - 1, int(((&C[I[i]].x)[ax] - o) / w * B)); n[q]++; up(l[q], h[q], L[I[i]], H[I[i]]); }
      float right[B]; V p = INF, q = INF * -1; int c = 0; for (int i = B - 1; i; i--) { up(p, q, l[i], h[i]); c += n[i]; right[i] = c ? c * area(p, q) : 0; }
      p = INF; q = INF * -1; c = 0; for (int i = 0; i < B - 1; i++) { up(p, q, l[i], h[i]); c += n[i]; float s = (c ? c * area(p, q) : 0) + right[i + 1] + area(lo, hi) * 1.2f; if (c && c < b - a && s < cost) cost = s, best = ax, cut = i; }
    }
    if (best < 0 && b - a > 12) { best = 3; }
    if (best < 0) { N[k].l = a; N[k].n = b - a; continue; }
    int mid;
    if (best == 3) mid = (a + b) / 2;
    else { float o = (&cl.x)[best], w = (&ch.x)[best] - o; mid = std::partition(I.begin() + a, I.begin() + b, [&](int i) { return std::min(15, int(((&C[i].x)[best] - o) / w * 16)) <= cut; }) - I.begin(); }
    int l = N.size(); N.push_back({}); N.push_back({}); N[k].l = l; N[k].n = 0; S.push_back({l, a, mid}); S.push_back({l + 1, mid, b});
  }
  T.resize(m); for (int i = 0; i < m; i++) { Raw &r = R[I[i]]; V e = r.p[1] - r.p[0], f = r.p[2] - r.p[0]; T[i] = {r.p[0], e, f, r.c, r.is, r.through, norm(cross(e, f))}; }
}
// the nearest thing along a ray, or, with `any`, whether there is one
int hit(V o, V d, float &t, Rnd &r, bool any = false) {
  V q{1 / d.x, 1 / d.y, 1 / d.z}; int S[64], n = 0, best = -1; S[n++] = 0;
  auto box = [&](const Node &b) {
    float a = (b.lo.x - o.x) * q.x, c = (b.hi.x - o.x) * q.x, e = (b.lo.y - o.y) * q.y, f = (b.hi.y - o.y) * q.y, g = (b.lo.z - o.z) * q.z, h = (b.hi.z - o.z) * q.z;
    float i = std::max({std::min(a, c), std::min(e, f), std::min(g, h), 0.f}), j = std::min({std::max(a, c), std::max(e, f), std::max(g, h), t}); return i <= j ? i : 1e9f;
  };
  while (n) {
    const Node &k = N[S[--n]]; 
    if (k.n) {
      for (int i = k.l; i < k.l + k.n; i++) {
        const Tri &w = T[i]; V p = cross(d, w.f); float D = dot(w.e, p); if (std::fabs(D) < 1e-12f) continue; D = 1 / D;
        V s = o - w.a; float u = dot(s, p) * D; if (u < 0 || u > 1) continue; V x = cross(s, w.e); float v = dot(d, x) * D; if (v < 0 || u + v > 1) continue;
        float z = dot(w.f, x) * D; if (z < 1e-4f || z >= t) continue; if (w.is < 1 && r.f() > w.is) continue;
        t = z; best = i; if (any) return i;
      }
      continue;
    }
    float a = box(N[k.l]), b = box(N[k.l + 1]); int l = k.l, m = k.l + 1; if (a > b) std::swap(a, b), std::swap(l, m);
    if (b < 1e8f) S[n++] = m; if (a < 1e8f) S[n++] = l;
  }
  return best;
}
const V SUN = norm({-.62f, .74f, .27f}), LAMP{7.6f, 7.6f * .871f, 7.6f * .672f};
V lin(float a, float b, float c) { return {std::pow(a, 2.2f), std::pow(b, 2.2f), std::pow(c, 2.2f)}; }
// the sky as light.js paints it, a little simpler: the gradient, clouds along the horizon with their sunny side towards the
// viewer behind, hills below them
V sky(V d) {
  float e = std::clamp(d.y / std::max(1e-3f, std::sqrt(d.x * d.x + d.z * d.z)), 0.f, 2.f);
  static const V a = lin(.80, .95, 1), b = lin(.47, .80, 1), c = lin(.20, .60, .98), f = lin(.09, .42, .90);
  V o = mix(a, b, ss(0, .17, e)); o = mix(o, c, ss(.10, .46, e)); o = mix(o, f, ss(.38, 1.15, e));
  float th = std::atan2(d.x, -d.z), bank = .5f + .5f * std::sin(th * 5 + 1) * std::sin(th * 11 + 2);
  o = mix(o, V{.98f, .99f, 1.02f}, .75f * ss(.62f, .30f, e + .25f * (1 - bank))); 
  o = mix(o, V{1.50f, 1.47f, 1.44f}, ss(-.25f, .9f, d.z) * ss(-.05f, .35f, d.y) * ss(1, .55f, d.y) * .6f);
  o = mix(o, V{.13f, .20f, .13f}, ss(.13f, .10f, e) * .8f);
  return o;
}
// light coming from direction d to o
V look(V o, V d, Rnd &r, float &open, float &back) {
  V got{0, 0, 0}, k{1, 1, 1}; open = 0; back = 0;
  for (int i = 0; i < 6; i++) {
    float t = 1e8f; int h = hit(o, d, t, r); float w = d.y < 0 ? -o.y / d.y : 1e9f;
    if (w > 1e-4f && w < t && o.y > 0) {  // the sea
      V p = o + d * w; float c = -d.y, fr = .035f + .965f * std::pow(1 - std::min(1.f, c * .9f + .08f), 4.3f), x = 1e8f; Rnd q = r; bool lit = hit(p + V{0, .002f, 0}, SUN, x, q, true) < 0;
      if (r.f() < fr) { V n = norm(V{(r.f() - .5f) * .16f, 1, (r.f() - .5f) * .16f}); d = d - n * (2 * dot(d, n)); if (d.y < .01f) d.y = .01f; d = norm(d); o = p + V{0, .002f, 0}; continue; }
      float near = ss(26, 8, std::sqrt(p.x * p.x + p.z * p.z));
      got = got + k * mix(V{.020f, .30f, .42f}, V{.17f, .38f, .36f}, near) * (lit ? 1.f : .55f); return got;
    }
    if (h < 0) { if (!i) open = 1; if (d.y > -.02f) got = got + k * sky(d); return got; }
    const Tri &q = T[h]; V n = q.n; if (dot(n, d) > 0) { n = n * -1; if (!i && q.is >= 1) back = 1; }
    V p = o + d * t; bool pass = q.through > 0 && r.f() < q.through; V c = q.c;
    // the sun, straight from this place
    { float s = dot(n, SUN); bool on = s > 0; V e = p + (on ? n : n * -1) * .004f; float x = 1e8f;
      if ((on || q.through > 0) && hit(e, SUN, x, r, true) < 0) got = got + k * c * LAMP * (std::fabs(s) / PI * (on ? 1 - q.through : q.through)); }
    k = k * c; float a = std::max({k.x, k.y, k.z}); if (i > 1) { if (r.f() > a) return got; k = k * (1 / a); }
    if (pass) n = n * -1;
    float z = r.f(), f = r.f() * 2 * PI, s = std::sqrt(z); V u = std::fabs(n.x) > .5f ? V{0, 1, 0} : V{1, 0, 0}; u = norm(cross(u, n)); V v = cross(n, u);
    d = norm(u * (s * std::cos(f)) + v * (s * std::sin(f)) + n * std::sqrt(1 - z)); o = p + n * .004f;
  }
  return got;
}
int main(int n, char **v) {
  FILE *f = fopen(v[1], "rb"); fseek(f, 0, SEEK_END); size_t m = ftell(f) / sizeof(Raw); rewind(f); vector<Raw> R(m); if (fread(R.data(), sizeof(Raw), m, f) != m) return 1; fclose(f);
  build(R); vector<Raw>().swap(R); printf("%zu triangles, %zu nodes\n", m, N.size()); fflush(stdout); int rays = n > 3 ? atoi(v[3]) : 512, all = NX * NY * NZ;
  struct P { float a[16]; bool in; }; vector<P> G(all);
#pragma omp parallel for schedule(dynamic, 16)
  for (int i = 0; i < all; i++) {
    int x = i % NX, y = i / NX % NY, z = i / (NX * NY); V o{X0 + (X1 - X0) * x / (NX - 1), .03f + YM * std::pow(y / float(NY - 1), 1.5f), -Z0 * std::pow(Z1 / Z0, z / float(NZ - 1))};
    Rnd r{(uint64_t(i) + 1) * 0x9E3779B97F4A7C15ull}; for (int k = 0; k < 6; k++) r.u();
    P &p = G[i]; for (float &a : p.a) a = 0; float in = 0, spin = r.f();
    for (int k = 0; k < rays; k++) {
      float c = 1 - 2 * (k + r.f()) / rays, a = 2 * PI * (k * .61803399f + spin), s = std::sqrt(std::max(0.f, 1 - c * c)), open, back; V d{s * std::cos(a), c, s * std::sin(a)};
      if (std::fabs(d.x) < 1e-6f) d.x = 1e-6f; if (std::fabs(d.z) < 1e-6f) d.z = 1e-6f;
      V l = look(o, d, r, open, back); l = {std::min(l.x, 6.f), std::min(l.y, 6.f), std::min(l.z, 6.f)}; in += back;
      const float w[4] = {1, 3 * d.x, 3 * d.y, 3 * d.z}, c4[4] = {l.x, l.y, l.z, open};
      for (int q = 0; q < 4; q++) for (int e = 0; e < 4; e++) p.a[q * 4 + e] += w[q] * c4[e] / rays;
    }
    p.in = in > rays * .22f;
  }
  // places inside a wall know nothing; they take the word of their neighbours
  int left = 0; for (auto &p : G) left += p.in; printf("%d of %d inside\n", left, all);
  for (int go = 0; go < 60; go++) {
    auto H = G; int still = 0;
    for (int i = 0; i < all; i++) if (G[i].in) {
      int x = i % NX, y = i / NX % NY, z = i / (NX * NY); float w = 0, a[16] = {};
      for (int c = -1; c < 2; c++) for (int b = -1; b < 2; b++) for (int e = -1; e < 2; e++) {
        int A = x + e, B = y + b, C = z + c; if (A < 0 || B < 0 || C < 0 || A >= NX || B >= NY || C >= NZ) continue; auto &q = G[A + NX * (B + NY * C)]; if (q.in) continue;
        float g = 1.f / (1 + 3 * (e * e + b * b + c * c)); w += g; for (int j = 0; j < 16; j++) a[j] += g * q.a[j];
      }
      if (w > 0) { for (int j = 0; j < 16; j++) H[i].a[j] = a[j] / w; H[i].in = false; } else still++;
    }
    G = H; if (!still) break;
  }
  // bytes: the colour all round as the root of a third of it, the arrows against it from -2 to 2
  vector<uint8_t> O(all * 16); double mean[4] = {};
  for (int i = 0; i < all; i++) for (int q = 0; q < 4; q++) for (int e = 0; e < 4; e++) {
    float a = G[i].a[q * 4 + e], b = std::max(1e-3f, G[i].a[e]); if (!q) mean[e] += a / all;
    O[(q * all + i) * 4 + e] = std::lround(255 * std::clamp(q ? a / b / 4 + .5f : e < 3 ? std::sqrt(a / 3) : a, 0.f, 1.f));
  }
  printf("mean %.3f %.3f %.3f open %.3f\n", mean[0], mean[1], mean[2], mean[3]); f = fopen(v[2], "wb"); fwrite(O.data(), 1, O.size(), f); fclose(f);
}
