//! Local equations for smooth L(t,q,v) and H(t,q,p). See docs/mechanics.md.
type Checked<T> = Result<T, &'static str>;
type Scalar<'a> = dyn Fn(f64, &[f64], &[f64]) -> Checked<f64> + 'a;

#[derive(Debug)]
pub struct EulerSystem {
    pub mass: Vec<Vec<f64>>,
    pub rhs: Vec<f64>,
    pub acceleration: Vec<f64>,
}
#[derive(Debug)]
pub struct Legendre {
    pub v: Vec<f64>,
    pub energy: f64,
}

fn finite(x: f64) -> Checked<f64> {
    x.is_finite().then_some(x).ok_or("Expected a finite number")
}
fn check(x: &[f64], n: usize) -> Checked<()> {
    if n == 0 || x.len() != n || x.iter().any(|v| !v.is_finite()) {
        return Err("Expected finite nonempty vectors of equal length");
    }
    Ok(())
}

// Fourth-order central differences in (t,q,u).
struct Point<'a> {
    f: &'a Scalar<'a>,
    x: Vec<f64>,
    value: f64,
}
impl<'a> Point<'a> {
    fn new(f: &'a Scalar<'a>, t: f64, q: &[f64], u: &[f64]) -> Checked<Self> {
        check(q, q.len())?;
        check(u, q.len())?;
        let value = finite(f(finite(t)?, q, u)?)?;
        Ok(Self {
            f,
            x: [&[t], q, u].concat(),
            value,
        })
    }
    fn at(&self, changes: &[(usize, f64)]) -> Checked<f64> {
        let mut x = self.x.clone();
        for &(i, h) in changes {
            x[i] = finite(x[i] + h)?;
        }
        let split = 1 + x.len() / 2;
        finite((self.f)(x[0], &x[1..split], &x[split..])?)
    }
    // Elapsed time only adds up, so its step stays put until |t| nears 2^20 and spacing matters.
    fn scale(&self, i: usize) -> f64 {
        let unit = if i == 0 { 1048576.0 } else { 1.0 };
        (self.x[i].abs() / unit).max(1.0)
    }
    fn first(&self, i: usize) -> Checked<f64> {
        let h = self.scale(i) / 2048.0;
        let delta = |s: f64| -> Checked<f64> { Ok(self.at(&[(i, s)])? - self.at(&[(i, -s)])?) };
        finite((8.0 * delta(h)? - delta(2.0 * h)?) / (12.0 * h))
    }
    fn second(&self, i: usize, j: usize) -> Checked<f64> {
        let h = self.scale(i) / 512.0;
        let k = self.scale(j) / 512.0;
        if i == j {
            let delta = |s: f64| -> Checked<f64> {
                Ok((self.at(&[(i, s)])? - self.value) + (self.at(&[(i, -s)])? - self.value))
            };
            return finite((16.0 * delta(h)? - delta(2.0 * h)?) / finite(12.0 * h * h)?);
        }
        let at = |s, r| self.at(&[(i, s), (j, r)]);
        let cross = |s: f64, r: f64| -> Checked<f64> {
            Ok((at(s, r)? - at(-s, r)?) - (at(s, -r)? - at(-s, -r)?))
        };
        finite((16.0 * cross(h, k)? - cross(2.0 * h, 2.0 * k)?) / finite(48.0 * h * k)?)
    }
}

fn solve(mut a: Vec<Vec<f64>>, mut b: Vec<f64>) -> Checked<Vec<f64>> {
    let n = b.len();
    let threshold = 1e-9 * a.iter().flatten().fold(1.0_f64, |s, x| s.max(x.abs()));
    for i in 0..n {
        let mut k = i;
        for j in i + 1..n {
            if a[j][i].abs() > a[k][i].abs() {
                k = j;
            }
        }
        if a[k][i].abs() <= threshold {
            return Err("Singular or poorly scaled system");
        }
        a.swap(i, k);
        b.swap(i, k);
        for j in i + 1..n {
            let r = a[j][i] / a[i][i];
            for col in i + 1..n {
                a[j][col] = finite(a[j][col] - r * a[i][col])?;
            }
            b[j] = finite(b[j] - r * b[i])?;
        }
    }
    for i in (0..n).rev() {
        for j in i + 1..n {
            b[i] -= a[i][j] * b[j];
        }
        b[i] = finite(b[i] / a[i][i])?;
    }
    Ok(b)
}

/// Solve L_vv a = L_q + Q − L_vt − L_vq v.
pub fn euler_lagrange(
    l: impl Fn(f64, &[f64], &[f64]) -> Checked<f64>,
    t: f64,
    q: &[f64],
    v: &[f64],
    force: Option<&[f64]>,
) -> Checked<EulerSystem> {
    let n = q.len();
    if let Some(f) = force {
        check(f, n)?;
    }
    let d = Point::new(&l, t, q, v)?;
    let mut mass = vec![vec![0.0; n]; n];
    let mut rhs = vec![0.0; n];
    for i in 0..n {
        let a = n + i + 1;
        let mut r = d.first(i + 1)? + force.map_or(0.0, |f| f[i]) - d.second(a, 0)?;
        for j in 0..n {
            mass[i][j] = d.second(a, n + j + 1)?;
            r -= d.second(a, j + 1)? * v[j];
        }
        rhs[i] = finite(r)?;
    }
    let acceleration = solve(mass.clone(), rhs.clone())?;
    Ok(EulerSystem {
        mass,
        rhs,
        acceleration,
    })
}

/// Canonical Hamiltonian vector field (H_p, −H_q).
pub fn hamiltonian_field(
    h: impl Fn(f64, &[f64], &[f64]) -> Checked<f64>,
    t: f64,
    q: &[f64],
    p: &[f64],
) -> Checked<(Vec<f64>, Vec<f64>)> {
    let d = Point::new(&h, t, q, p)?;
    let mut dq = vec![];
    let mut dp = vec![];
    for i in 1..=q.len() {
        dq.push(d.first(q.len() + i)?);
        dp.push(-d.first(i)?);
    }
    Ok((dq, dp))
}

// Solve p = L_v − s L_q at (t+s,q+s v,v), with s = 0 for the Legendre transform.
fn invert(
    l: &Scalar<'_>,
    t: f64,
    q: &[f64],
    p: &[f64],
    s: f64,
    guess: &[f64],
) -> Checked<(f64, Vec<f64>, Vec<f64>)> {
    let n = q.len();
    check(q, n)?;
    check(p, n)?;
    check(guess, n)?;
    let mut v = guess.to_vec();
    let tol = 1e-10 * p.iter().fold(1.0_f64, |u, y| u.max(y.abs()));
    for _ in 0..20 {
        let x: Vec<_> = q.iter().zip(&v).map(|(y, u)| y + s * u).collect();
        let d = Point::new(l, t + s, &x, &v)?;
        let mut grad = vec![0.0; n];
        let mut residual = vec![0.0; n];
        let mut jac = vec![vec![0.0; n]; n];
        for i in 0..n {
            let a = i + 1;
            if s != 0.0 {
                grad[i] = d.first(a)?;
            }
            residual[i] = finite(p[i] + s * grad[i] - d.first(n + a)?)?;
            for j in 0..n {
                let b = j + 1;
                let mass = d.second(n + a, n + b)?;
                jac[i][j] = if s == 0.0 {
                    mass
                } else {
                    finite(
                        mass + s * (d.second(n + a, b)? - d.second(a, n + b)?)
                            - s * s * d.second(a, b)?,
                    )?
                };
            }
        }
        let converged = residual.iter().all(|x| x.abs() <= tol);
        let step = solve(jac, residual)?;
        if converged {
            return Ok((d.value, v, grad));
        }
        for i in 0..n {
            v[i] = finite(v[i] + step[i])?;
        }
    }
    Err("Momentum inversion did not converge")
}

/// Local inverse of p = L_v and energy p·v − L.
pub fn legendre_transform(
    l: impl Fn(f64, &[f64], &[f64]) -> Checked<f64>,
    t: f64,
    q: &[f64],
    p: &[f64],
    guess: &[f64],
) -> Checked<Legendre> {
    let (value, v, _) = invert(&l, t, q, p, 0.0, guess)?;
    let energy = finite(p.iter().zip(&v).map(|(a, b)| a * b).sum::<f64>() - value)?;
    Ok(Legendre { v, energy })
}

/// Implicit midpoint discrete Lagrangian step using a velocity guess.
pub fn variational_step(
    l: impl Fn(f64, &[f64], &[f64]) -> Checked<f64>,
    t: f64,
    q: &[f64],
    p: &[f64],
    h: f64,
    guess: &[f64],
) -> Checked<(Vec<f64>, Vec<f64>)> {
    finite(t)?;
    if finite(h)? == 0.0 {
        check(q, q.len())?;
        check(p, q.len())?;
        check(guess, q.len())?;
        return Ok((q.to_vec(), p.to_vec()));
    }
    if t + h / 2.0 == t || t + h / 2.0 == finite(t + h)? {
        return Err("Unresolvable midpoint");
    }
    let (_, v, grad) = invert(&l, t, q, p, h / 2.0, guess)?;
    let advance = |x: &[f64], y: &[f64]| -> Checked<Vec<f64>> {
        x.iter().zip(y).map(|(a, b)| finite(a + h * b)).collect()
    };
    Ok((advance(q, &v)?, advance(p, &grad)?))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn driven(t: f64, q: &[f64], v: &[f64]) -> Checked<f64> {
        Ok(((1.0 + t) * v[0] * v[0] - 3.0 * q[0] * q[0]) / 2.0)
    }
    fn oscillator(_: f64, q: &[f64], v: &[f64]) -> Checked<f64> {
        Ok((v[0] * v[0] - q[0] * q[0]) / 2.0)
    }
    fn magnetic(_: f64, q: &[f64], v: &[f64]) -> Checked<f64> {
        Ok((v[0] * v[0] + v[1] * v[1]) / 2.0 + q[0] * v[1])
    }
    fn near(a: f64, b: f64) {
        assert!((a - b).abs() < 1e-8);
    }
    #[test]
    fn time_and_force() {
        let z = euler_lagrange(driven, 1.0, &[2.0], &[3.0], Some(&[1.0])).unwrap();
        near(z.mass[0][0], 2.0);
        near(z.rhs[0], -8.0);
        near(z.acceleration[0], -4.0);
        let dual = legendre_transform(driven, 1.0, &[2.0], &[6.0], &[1.0]).unwrap();
        near(dual.v[0], 3.0);
        near(dual.energy, 15.0);
        let (dq, dp) = hamiltonian_field(
            |t, q, p| Ok(p[0] * p[0] / (2.0 * (1.0 + t)) + 1.5 * q[0] * q[0]),
            1.0,
            &[2.0],
            &[6.0],
        )
        .unwrap();
        near(dq[0], 3.0);
        near(dp[0], -6.0);
    }
    #[test]
    fn time_derivative_long_after_the_start() {
        let inertia = |t: f64| 1.0 + 0.2 * t.sin();
        for t in [0.0, 100.0, 1000.0, -1000.0] {
            let z = euler_lagrange(
                |t, _, v| Ok(inertia(t) * v[0] * v[0] / 2.0),
                t,
                &[0.0],
                &[1.0],
                None,
            )
            .unwrap();
            near(z.acceleration[0], -0.2 * t.cos() / inertia(t));
        }
    }
    #[test]
    fn mixed_and_nonlinear() {
        let z = euler_lagrange(magnetic, 0.0, &[1.0, 2.0], &[3.0, 4.0], None).unwrap();
        near(z.acceleration[0], 4.0);
        near(z.acceleration[1], -3.0);
        let (q, p) =
            variational_step(magnetic, 0.0, &[0.0, 0.0], &[1.0, 0.0], 0.2, &[1.0, 0.0]).unwrap();
        near(q[1], -2.0 / 101.0);
        near(p[1], 0.0);
        let dual = legendre_transform(
            |_, _, v| Ok(v[0].powi(4) / 4.0),
            0.0,
            &[0.0],
            &[8.0],
            &[1.0],
        )
        .unwrap();
        near(dual.v[0], 2.0);
        near(dual.energy, 12.0);
    }
    #[test]
    fn midpoint_reversal() {
        let (q, p) = variational_step(oscillator, 0.0, &[1.0], &[0.0], 0.2, &[0.0]).unwrap();
        near(q[0], 99.0 / 101.0);
        near(p[0], -20.0 / 101.0);
        let (q, p) = variational_step(oscillator, 0.2, &q, &p, -0.2, &p).unwrap();
        near(q[0], 1.0);
        near(p[0], 0.0);
    }
    #[test]
    fn rejects_invalid_data() {
        let flat = |_: f64, _: &[f64], v: &[f64]| Ok(v[0]);
        assert!(euler_lagrange(flat, 0.0, &[0.0], &[0.0], None).is_err());
        assert!(legendre_transform(flat, 0.0, &[0.0], &[1.0], &[0.0]).is_err());
        assert!(variational_step(oscillator, 1e30, &[0.0], &[0.0], 1.0, &[0.0]).is_err());
        assert!(hamiltonian_field(|_, _, _| Ok(f64::NAN), 0.0, &[0.0], &[0.0]).is_err());
    }
}
