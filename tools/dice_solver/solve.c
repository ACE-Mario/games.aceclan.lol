/*
 * ACE Dice perfect-play table builder.
 *
 * Works out, for every point in a solo game of ACE Dice, how many more points perfect play scores on average
 * from there on. The games server (server/games/dice_solver.py) loads the table and uses it for the Coach,
 * the perfect bots and the end-of-game review.
 *
 * A "state" is what matters at the start of a turn:
 *   mask  13 bits, one per box (order: ones..sixes, three, four, house, small, large, ace, chance), 1 = filled
 *   up    top-half total so far, capped at 63 (past 63 only "bonus made" matters)
 *   y     1 if the ACE box holds 50 (so another five of a kind is worth the +100 extra ACE)
 * The rules are exactly server/games/dice.py's: 35 bonus at 63, ACE 50, extra ACE +100, forced joker rule.
 *
 * Build and run (about a minute):
 *   gcc -O2 -o solve tools/dice_solver/solve.c && ./solve server/games/dice_table.bin && gzip -9 -f server/games/dice_table.bin
 * Output: 8192 x 64 x 2 little-endian uint16 = points x 100 (so 25458 is 254.58), index (mask * 64 + up) * 2 + y.
 * Unreachable states are 0. Hundredths are plenty and the file gzips to well under half of float32's size.
 * Sanity check: the value of the empty card (mask 0, up 0, y 0) is about 254.59, the known best average.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define NCAT 13
#define ACE 11
static float V[8192][64][2];

/* Every multiset of 0..5 dice ("keeps"; the size-5 ones are rolls), stored as counts of each face. */
static int nk = 0, kc[462][7], ksize[462];
static int find_keep(const int *c) {
    for (int i = 0; i < nk; i++) if (!memcmp(kc[i], c, sizeof(int) * 7)) return i;
    return -1;
}
static void gen(int face, int left, int *c) {
    if (face == 7) { memcpy(kc[nk], c, sizeof(int) * 7); ksize[nk] = 0; for (int f = 1; f <= 6; f++) ksize[nk] += c[f]; nk++; return; }
    for (int n = 0; n <= left; n++) { c[face] = n; gen(face + 1, left - n, c); }
    c[face] = 0;
}
/* For each keep: the rolls it can become and how likely each is (roll the other dice). */
static int nto[462], to_roll[462][252]; static double to_p[462][252];
/* For each roll: the keeps you can pick from it (any subset of its dice). */
static int nsub[462], sub[462][32];
static int rolls[252], nr = 0;     /* keep indices of size 5 */
static double fact(int n) { double r = 1; for (int i = 2; i <= n; i++) r *= i; return r; }

static void add_outcomes(int k, int face, int left, int *c, double ways) {
    if (face == 7) {
        if (left) return;                                /* only outcomes that use every rolled die */
        int tot[7]; for (int f = 0; f < 7; f++) tot[f] = kc[k][f] + c[f];
        int r = find_keep(tot);
        int m = 5 - ksize[k];
        double p = fact(m); for (int f = 1; f <= 6; f++) p /= fact(c[f]);
        for (int i = 0; i < m; i++) p /= 6.0;
        to_roll[k][nto[k]] = r; to_p[k][nto[k]] = p; nto[k]++;
        return;
    }
    for (int n = 0; n <= left; n++) { c[face] = n; add_outcomes(k, face + 1, left - n, c, ways); }
    c[face] = 0;
}

/* Score of a roll in a box, with the joker rule. Returns -1 if the box can't be used. bonus gets +100 if earned. */
static int score(int cat, const int *c, int mask, int y, int *bonus) {
    int sum = 0, top = 0;
    for (int f = 1; f <= 6; f++) { sum += f * c[f]; if (c[f] > top) top = c[f]; }
    *bonus = 0;
    if (top == 5 && (mask >> ACE & 1)) {             /* joker */
        int face = 0; for (int f = 1; f <= 6; f++) if (c[f] == 5) face = f;
        if (y) *bonus = 100;
        if (!(mask >> (face - 1) & 1)) return cat == face - 1 ? 5 * face : -1;
        int lower_open = 0; for (int k = 6; k < NCAT; k++) if (!(mask >> k & 1)) lower_open = 1;
        if (lower_open) {
            if (cat < 6) return -1;
            if (cat == 8) return 25;
            if (cat == 9) return 30;
            if (cat == 10) return 40;
            return sum;                                  /* three, four, chance */
        }
        return cat < 6 ? 0 : -1;
    }
    if (cat < 6) return (cat + 1) * c[cat + 1];
    switch (cat) {
        case 6: return top >= 3 ? sum : 0;
        case 7: return top >= 4 ? sum : 0;
        case 8: { int t = 0, w = 0; for (int f = 1; f <= 6; f++) { if (c[f] == 3) t = 1; if (c[f] == 2) w = 1; } return t && w ? 25 : 0; }
        case 9: for (int a = 1; a <= 3; a++) if (c[a] && c[a + 1] && c[a + 2] && c[a + 3]) return 30; return 0;
        case 10: return (c[2] && c[3] && c[4] && c[5] && (c[1] || c[6]) && top == 1) ? 40 : 0;
        case 11: return top == 5 ? 50 : 0;
        case 12: return sum;
    }
    return 0;
}

static char reach[64][64];   /* reach[upper mask][up]: can the filled top boxes add up to up (capped)? */

static double solve_state(int mask, int up, int y) {
    static double E[462], EK[462];
    /* Last roll: best box for every roll */
    for (int i = 0; i < nr; i++) {
        int r = rolls[i]; double best = -1e9;
        for (int cat = 0; cat < NCAT; cat++) {
            if (mask >> cat & 1) continue;
            int b, s = score(cat, kc[r], mask, y, &b);
            if (s < 0) continue;
            int nup = up, ny = y;
            if (cat < 6) { nup = up + s; if (nup > 63) nup = 63; }
            double v = s + b + V[mask | 1 << cat][nup][ny || (cat == ACE && s == 50)];
            if (cat < 6 && up < 63 && nup >= 63) v += 35;
            if (v > best) best = v;
        }
        E[r] = best;
    }
    for (int level = 0; level < 2; level++) {
        for (int k = 0; k < nk; k++) { double v = 0; for (int j = 0; j < nto[k]; j++) v += to_p[k][j] * E[to_roll[k][j]]; EK[k] = v; }
        for (int i = 0; i < nr; i++) { int r = rolls[i]; double b = -1e9; for (int j = 0; j < nsub[r]; j++) if (EK[sub[r][j]] > b) b = EK[sub[r][j]]; E[r] = b; }
    }
    int empty[7] = {0}; int e = find_keep(empty);
    double v = 0; for (int j = 0; j < nto[e]; j++) v += to_p[e][j] * E[to_roll[e][j]];
    return v;
}

int main(int argc, char **argv) {
    if (argc < 2) { fprintf(stderr, "usage: solve out.bin\n"); return 1; }
    int c[7] = {0};
    gen(1, 5, c);                                     /* every multiset of 0..5 dice: 462 of them */
    if (nk != 462) { fprintf(stderr, "expected 462 keeps, got %d\n", nk); return 1; }
    for (int k = 0; k < nk; k++) { int z[7] = {0}; add_outcomes(k, 1, 5 - ksize[k], z, 1); if (ksize[k] == 5) rolls[nr++] = k; }
    for (int i = 0; i < nr; i++) {
        int r = rolls[i], d[5], n = 0;
        for (int f = 1; f <= 6; f++) for (int j = 0; j < kc[r][f]; j++) d[n++] = f;
        nsub[r] = 0;
        for (int m = 0; m < 32; m++) {
            int cc[7] = {0}; for (int j = 0; j < 5; j++) if (m >> j & 1) cc[d[j]]++;
            int k = find_keep(cc), dup = 0;
            for (int j = 0; j < nsub[r]; j++) if (sub[r][j] == k) dup = 1;
            if (!dup) sub[r][nsub[r]++] = k;
        }
    }
    /* Which top totals are possible for each set of filled top boxes */
    for (int um = 0; um < 64; um++) {
        char cur[64] = {0}; cur[0] = 1;
        for (int f = 0; f < 6; f++) if (um >> f & 1) {
            char nxt[64] = {0};
            for (int u = 0; u < 64; u++) if (cur[u]) for (int n = 0; n <= 5; n++) { int t = u + n * (f + 1); nxt[t > 63 ? 63 : t] = 1; }
            memcpy(cur, nxt, 64);
        }
        memcpy(reach[um], cur, 64);
    }
    memset(V, 0, sizeof V);
    int full = (1 << NCAT) - 1;
    for (int pc = NCAT - 1; pc >= 0; pc--) {
        for (int mask = 0; mask < full; mask++) {
            if (__builtin_popcount(mask) != pc) continue;
            for (int up = 0; up < 64; up++) {
                if (!reach[mask & 63][up]) continue;
                for (int y = 0; y < 2; y++) {
                    if (y && !(mask >> ACE & 1)) continue;
                    V[mask][up][y] = (float)solve_state(mask, up, y);
                }
            }
        }
        fprintf(stderr, "filled %d done\n", pc);
    }
    printf("empty card: %.4f\n", V[0][0][0]);
    static unsigned short out[8192][64][2];
    for (int m = 0; m < 8192; m++) for (int u = 0; u < 64; u++) for (int y = 0; y < 2; y++)
        out[m][u][y] = (unsigned short)(V[m][u][y] * 100 + 0.5);
    FILE *f = fopen(argv[1], "wb");
    fwrite(out, sizeof out, 1, f);
    fclose(f);
    return 0;
}
