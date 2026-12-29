//! Body angular velocity, scalar-first body-to-world quaternion, and Boris steps.
type Checked<T> = Result<T, &'static str>;
pub type Vector = [f64; 3];
pub type State = [f64; 7];

#[derive(Debug)]
pub struct Invariants {
    pub energy: f64,
    pub angular_momentum: Vector,
}
#[derive(Debug)]
pub struct Particle {
    pub x: Vector,
    pub v: Vector,
}

fn valid<const N: usize>(a: [f64; N]) -> Checked<[f64; N]> {
    if a.iter().all(|x| x.is_finite()) {
        Ok(a)
    } else {
        Err("Expected finite values")
    }
}
fn cross([a, b, c]: Vector, [u, v, w]: Vector) -> Vector {
    [b * w - c * v, c * u - a * w, a * v - b * u]
}
fn dot(a: Vector, b: Vector) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}
fn add<const N: usize>(a: [f64; N], h: f64, b: [f64; N]) -> [f64; N] {
    std::array::from_fn(|i| a[i] + h * b[i])
}
fn checked(mut s: State, inertia: Vector, normalise: bool) -> Checked<State> {
    valid(s)?;
    if valid(inertia)?.iter().any(|&x| x <= 0.) {
        return Err("Expected positive principal moments");
    }
    let norm = s[3..].iter().copied().fold(0., f64::hypot);
    if norm == 0. || !norm.is_finite() {
        return Err("Invalid quaternion norm");
    }
    if normalise {
        for z in &mut s[3..] {
            *z /= norm;
        }
    }
    Ok(s)
}
fn derivative([x, y, z, a, b, c, d]: State, inertia: Vector, torque: Vector) -> Checked<State> {
    let w = [x, y, z];
    let u = [b, c, d];
    let gyro = cross(w, std::array::from_fn(|i| inertia[i] * w[i]));
    let [r, s, t]: Vector = std::array::from_fn(|i| (torque[i] - gyro[i]) / inertia[i]);
    let [l, m, n] = add(cross(u, w), a, w);
    valid([r, s, t, -dot(u, w) / 2., l / 2., m / 2., n / 2.])
}

/// Euler equations and quaternion kinematics. Torque is in body axes.
pub fn rigid_derivative(state: State, inertia: Vector, torque: Vector) -> Checked<State> {
    derivative(checked(state, inertia, false)?, inertia, valid(torque)?)
}
/// One RK4 step with constant body torque and endpoint normalisation.
pub fn rigid_step(state: State, dt: f64, inertia: Vector, torque: Vector) -> Checked<State> {
    let s = checked(state, inertia, true)?;
    valid(torque)?;
    valid([dt])?;
    if dt == 0. {
        return Ok(s);
    }
    let f = |x| derivative(x, inertia, torque);
    let a = f(s)?;
    let b = f(add(s, dt / 2., a))?;
    let c = f(add(s, dt / 2., b))?;
    let d = f(add(s, dt, c))?;
    let rate = std::array::from_fn(|i| a[i] / 6. + b[i] / 3. + c[i] / 3. + d[i] / 6.);
    checked(add(s, dt, rate), inertia, true)
}
/// Rotational kinetic energy and inertial angular momentum about the centre of mass.
pub fn rigid_invariants(state: State, inertia: Vector) -> Checked<Invariants> {
    let [x, y, z, a, b, c, d] = checked(state, inertia, true)?;
    let w = [x, y, z];
    let u = [b, c, d];
    let body = std::array::from_fn(|i| inertia[i] * w[i]);
    let world = add(body, 2., cross(u, add(cross(u, body), a, body)));
    let [energy] = valid([dot(w, body) / 2.])?;
    Ok(Invariants {
        energy,
        angular_momentum: valid(world)?,
    })
}
/// Time-centred nonrelativistic Boris step with uniform fields.
pub fn boris_step(
    x: Vector,
    v: Vector,
    dt: f64,
    charge_to_mass: f64,
    electric: Vector,
    magnetic: Vector,
) -> Checked<Particle> {
    let [a] = valid([dt / 2. * charge_to_mass])?;
    let t = magnetic.map(|b| a * b);
    let [norm] = valid([1. + dot(t, t)])?;
    let s = t.map(|b| b * (2. / norm));
    let minus = add(v, a, electric);
    let prime = add(minus, 1., cross(minus, t));
    let after = valid(add(add(minus, 1., cross(prime, s)), a, electric))?;
    Ok(Particle {
        x: valid(add(add(x, dt / 2., v), dt / 2., after))?,
        v: after,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    const MOM: Vector = [2., 3., 4.];
    const ZERO: Vector = [0.; 3];
    const AXIS: Vector = [0., 0., 1.];

    #[test]
    fn euler_and_orientation() {
        let s = [1., 2., 3., 1., 0., 0., 0.];
        assert_eq!(
            rigid_derivative(s, MOM, ZERO).unwrap(),
            [-3., 2., -0.5, 0., 0.5, 1., 1.5]
        );
        assert_eq!(rigid_derivative(s, MOM, [6., -6., 2.]).unwrap()[..3], ZERO);
        let world = rigid_invariants([1., 0., 0., 1., 0., 0., 1.], MOM)
            .unwrap()
            .angular_momentum;
        assert!((world[1] - 2.).abs() < 1e-12 && world[0].abs() < 1e-12);
        let forced = rigid_step([0., 0., 0., 1., 0., 0., 0.], 0.5, MOM, [0., 0., 8.]).unwrap();
        assert!((forced[2] - 1.).abs() < 1e-12);
    }

    #[test]
    fn free_rotation() {
        let mut s = [0.5, 1., -0.7, 1., 0., 0., 0.];
        for _ in 0..100 {
            s = rigid_step(s, 0.01, MOM, ZERO).unwrap();
        }
        let result = rigid_invariants(s, MOM).unwrap();
        assert!((result.energy - 2.73).abs() < 1e-10);
        let err = add(result.angular_momentum, -1., [1., 3., -2.8]);
        assert!(dot(err, err).sqrt() < 3e-10);
        assert!((s[3..].iter().copied().fold(0., f64::hypot) - 1.).abs() < 1e-12);
    }

    #[test]
    fn axial_and_cyclotron_motion() {
        fn errors(n: usize) -> (f64, f64) {
            let h = 1. / n as f64;
            let mut s = [0., 0., 2., 1., 0., 0., 0.];
            let mut p = Particle {
                x: ZERO,
                v: [1., 0., 0.],
            };
            for _ in 0..n {
                s = rigid_step(s, h, MOM, ZERO).unwrap();
                p = boris_step(p.x, p.v, h, 1., ZERO, AXIS).unwrap();
            }
            assert!((dot(p.v, p.v) - 1.).abs() < 1e-12);
            let (sn, cs) = 1_f64.sin_cos();
            (
                (s[3] - cs).hypot(s[6] - sn),
                (p.v[0] - cs).hypot(p.v[1] + sn),
            )
        }
        let (a, b) = errors(10);
        let (c, d) = errors(20);
        assert!(c < 6e-8 && d < 2.1e-4);
        assert!((a / c - 16.).abs() < 0.1);
        assert!((b / d - 4.).abs() < 0.01);
        let s = boris_step(ZERO, ZERO, 2., -1., AXIS, ZERO).unwrap();
        assert_eq!(s.v, [0., 0., -2.]);
        assert_eq!(s.x, s.v);
    }

    #[test]
    fn invalid() {
        assert!(rigid_step([0.; 7], 1., MOM, ZERO).is_err());
        assert!(rigid_derivative([1.; 7], [1., 1., 0.], ZERO).is_err());
        assert!(boris_step(ZERO, ZERO, f64::INFINITY, 1., ZERO, AXIS).is_err());
    }
}
