// Freestanding WebAssembly port of the linked-cell 3D SPH and PBF kicks.
// SI units. Each factory uses one instance with private, reusable scratch space.
enum { limit = 2048, pairs = limit * (limit - 1) / 2, side = 16, stride = side + 3 };
double particles[6 * limit]; // Packed x, y, z, vx, vy, vz, each of length n.

static int head[stride * stride * stride], next[limit], end[limit];
static unsigned short neighbour[pairs];
static double factor[pairs], density[limit], pressure[limit];
static double dvx[limit], dvy[limit], dvz[limit];
static double lambda[limit], norm[limit], predicted[limit];
static const double sound = 6;
// 1 + 6 W(1/2) + 12 W(√2/2) + 8 W(√3/2) on the cubic lattice.
static const double rest = 2.4746008388768064;

// Coordinates are relative to the minimum. The outermost cell merges distant
// bins, with exact distance checks below. Clamp before the integer conversion.
static int cell(double distance, double radius) {
    double q = distance / radius;
    return q >= side ? side : (int)q;
}

// Linearise the density at predicted positions using the same frozen
// Jacobian and two relaxed Jacobi sweeps as the JavaScript implementation.
static void constrain(int n, double dt) {
    const double *x = particles, *y = x + n, *z = y + n;
    double *vx = particles + 3 * n, *vy = vx + n, *vz = vy + n;
    const double compliance = (rest / sound) * (rest / sound);
    for (int i = 0; i < n; i++) dvx[i] = dvy[i] = dvz[i] = norm[i] = lambda[i] = 0;
    for (int iteration = 0; iteration < 2; iteration++) {
        __builtin_memcpy(predicted, density, n * sizeof(double));
        int pair = 0;
        for (int i = 0; i < n; i++) {
            for (; pair < end[i]; pair++) {
                int j = neighbour[pair];
                double g = factor[pair];
                double a = g * (x[i] - x[j]), b = g * (y[i] - y[j]), c = g * (z[i] - z[j]);
                double change = dt * ((vx[i]-vx[j])*a + (vy[i]-vy[j])*b + (vz[i]-vz[j])*c);
                predicted[i] -= change;
                predicted[j] -= change;
                if (!iteration) {
                    double square = a*a + b*b + c*c;
                    norm[i] += square;
                    norm[j] += square;
                    dvx[i] += a;
                    dvy[i] += b;
                    dvz[i] += c;
                    dvx[j] -= a;
                    dvy[j] -= b;
                    dvz[j] -= c;
                }
            }
        }
        for (int i = 0; i < n; i++) {
            if (!iteration) norm[i] += dvx[i]*dvx[i] + dvy[i]*dvy[i] + dvz[i]*dvz[i];
            double error = predicted[i] - rest - compliance * lambda[i];
            double update = 0.35 * error / (dt * dt * norm[i] + compliance);
            double value = lambda[i] + update;
            if (value < 0) value = 0;
            pressure[i] = dt * (value - lambda[i]);
            lambda[i] = value;
        }
        pair = 0;
        for (int i = 0; i < n; i++) {
            for (; pair < end[i]; pair++) {
                int j = neighbour[pair];
                double s = factor[pair] * (pressure[i] + pressure[j]);
                double a = s * (x[i] - x[j]), b = s * (y[i] - y[j]), c = s * (z[i] - z[j]);
                vx[i] += a;
                vy[i] += b;
                vz[i] += c;
                vx[j] -= a;
                vy[j] -= b;
                vz[j] -= c;
            }
        }
    }
}

int kick(int n, double h, double dt, int project) {
    if (n < 0 || n > limit || !(h > 0) || !__builtin_isfinite(h) ||
        !(dt >= 0) || !__builtin_isfinite(dt)) return 0;
    const double *x = particles, *y = x + n, *z = y + n;
    double *vx = particles + 3 * n, *vy = vx + n, *vz = vy + n;
    const double radius = 2 * h, radius2 = radius * radius;
    const double gradient = 20 / radius2, softening = 0.01 * h * h;
    const double cap = 0.25 * h / sound;
    const double viscosity = 2 * 0.25 * sound * h * (project ? (dt < cap ? dt : cap) : 1);
    const double step_gradient = project ? gradient : dt * gradient;
    if (!__builtin_isfinite(radius2) || !__builtin_isfinite(gradient) || !(softening > 0)) return 0;
    if (!n) return 1;

    double left = x[0], bottom = y[0], back = z[0];
    for (int i = 0; i < n; i++) {
        if (!__builtin_isfinite(x[i]) || !__builtin_isfinite(y[i]) || !__builtin_isfinite(z[i]) ||
            !__builtin_isfinite(vx[i]) || !__builtin_isfinite(vy[i]) || !__builtin_isfinite(vz[i])) return 0;
        if (x[i] < left) left = x[i];
        if (y[i] < bottom) bottom = y[i];
        if (z[i] < back) back = z[i];
    }

    // One-based lists with zero as the sentinel. Insert after visiting all 27
    // adjacent cells so each unordered pair enters the cache at most once.
    __builtin_memset(head, 0, sizeof head);
    int used = 0;
    const int plane = stride * stride;
    for (int i = 0; i < n; i++) {
        int col = cell(x[i] - left, radius), row = cell(y[i] - bottom, radius);
        int layer = cell(z[i] - back, radius);
        int k = (layer + 1) * plane + (row + 1) * stride + col + 1;
        double sum = 1;
        for (int slab = k - plane; slab <= k + plane; slab += plane) {
            for (int line = slab - stride; line <= slab + stride; line += stride) {
                for (int bin = line - 1; bin <= line + 1; bin++) {
                    for (int j = head[bin] - 1; j >= 0; j = next[j] - 1) {
                        double dx = x[i] - x[j], dy = y[i] - y[j], dz = z[i] - z[j];
                        double r2 = dx * dx + dy * dy + dz * dz;
                        if (r2 >= radius2) continue;
                        double q = __builtin_sqrt(r2) / radius, t = 1 - q, cube = t * t * t;
                        double w = cube * t * (1 + 4 * q);
                        sum += w;
                        density[j] += w;
                        neighbour[used] = (unsigned short)j;
                        factor[used++] = step_gradient * cube;
                    }
                }
            }
        }
        density[i] = sum;
        end[i] = used;
        next[i] = head[k];
        head[k] = i + 1;
    }

    // All j < i already have pressure and a velocity increment. Apply both
    // ends of each pair using pre-kick velocities, in the JavaScript order.
    int pair = 0;
    for (int i = 0; i < n; i++) {
        double rho = density[i];
        pressure[i] = project ? 0 : sound * sound * (rho > rest ? rho - rest : 0) / (rho * rho);
        double ux = 0, uy = 0, uz = 0;
        for (; pair < end[i]; pair++) {
            int j = neighbour[pair];
            double dx = x[i] - x[j], dy = y[i] - y[j], dz = z[i] - z[j];
            double radial = (vx[i] - vx[j]) * dx + (vy[i] - vy[j]) * dy + (vz[i] - vz[j]) * dz;
            double drag = radial < 0 ? -viscosity * radial /
                ((dx * dx + dy * dy + dz * dz + softening) * (rho + density[j])) : 0;
            double scale = factor[pair] * (pressure[i] + pressure[j] + drag);
            ux += scale * dx;
            uy += scale * dy;
            uz += scale * dz;
            dvx[j] -= scale * dx;
            dvy[j] -= scale * dy;
            dvz[j] -= scale * dz;
        }
        dvx[i] = ux;
        dvy[i] = uy;
        dvz[i] = uz;
    }
    for (int i = 0; i < n; i++) {
        vx[i] += dvx[i];
        vy[i] += dvy[i];
        vz[i] += dvz[i];
    }
    if (project) constrain(n, dt);
    for (int i = 0; i < n; i++) {
        if (!__builtin_isfinite(vx[i]) || !__builtin_isfinite(vy[i]) || !__builtin_isfinite(vz[i])) return 0;
    }
    return 1;
}
