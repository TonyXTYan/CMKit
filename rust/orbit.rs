// Relative motion of two point masses. State [x, y, vx, vy] in m and m/s,
// gravitational parameter mu = G(m1 + m2) in m³/s². See docs/orbit.md.

#[derive(Debug, Clone, Copy)]
pub struct Invariants {
    pub energy: f64,
    pub angular_momentum: f64,
    pub eccentricity: f64,
    pub kind: &'static str,
}

fn finite(value: f64) -> Result<f64, &'static str> {
    if value.is_finite() {
        Ok(value)
    } else {
        Err("Expected a finite number")
    }
}

fn positive(value: f64) -> Result<f64, &'static str> {
    if finite(value)? > 0.0 {
        Ok(value)
    } else {
        Err("Expected a positive number")
    }
}

fn check(state: [f64; 4], mu: f64) -> Result<f64, &'static str> {
    positive(mu)?;
    for value in state {
        finite(value)?;
    }
    positive(state[0].hypot(state[1]))
}

pub fn circular_speed(radius: f64, mu: f64) -> Result<f64, &'static str> {
    positive(positive(mu)?.sqrt() / positive(radius)?.sqrt())
}

pub fn escape_speed(radius: f64, mu: f64) -> Result<f64, &'static str> {
    finite(std::f64::consts::SQRT_2 * circular_speed(radius, mu)?)
}

/// Specific energy, signed specific angular momentum, eccentricity and orbit type.
pub fn orbit_invariants(state: [f64; 4], mu: f64) -> Result<Invariants, &'static str> {
    let r = check(state, mu)?;
    let [x, y, vx, vy] = state;
    let binding = positive(mu / r)?;
    let energy = finite(vx / 2.0 * vx + vy / 2.0 * vy - binding)?;
    let h = finite(x * vy - y * vx)?;
    // The eccentricity vector avoids loss of precision near a circle.
    let e = finite((vy * (h / mu) - x / r).hypot(-vx * (h / mu) - y / r))?;
    let tol = 64.0 * f64::EPSILON;
    let kind = if h == 0.0 {
        "radial"
    } else if e <= tol {
        "circular"
    } else if energy.abs() <= tol * binding {
        "parabolic"
    } else if energy < 0.0 {
        "elliptic"
    } else {
        "hyperbolic"
    };
    Ok(Invariants {
        energy,
        angular_momentum: h,
        eccentricity: e,
        kind,
    })
}

/// One velocity Verlet step of dt seconds.
pub fn orbit_step(state: [f64; 4], dt: f64, mu: f64) -> Result<[f64; 4], &'static str> {
    let r = check(state, mu)?;
    finite(dt)?;
    if dt == 0.0 {
        return Ok(state);
    }
    let [x, y, vx, vy] = state;
    let kick = dt / 2.0 * positive(mu / r / r)?;
    let u = vx - kick * (x / r);
    let v = vy - kick * (y / r);
    let x1 = x + dt * u;
    let y1 = y + dt * v;
    let r1 = positive(x1.hypot(y1))?;
    if x * vy == y * vx && (x / r) * x1 + (y / r) * y1 <= 0.0 {
        return Err("A radial step crosses the origin");
    }
    let final_kick = dt / 2.0 * positive(mu / r1 / r1)?;
    Ok([
        x1,
        y1,
        finite(u - final_kick * (x1 / r1))?,
        finite(v - final_kick * (y1 / r1))?,
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conics() {
        assert!((circular_speed(2., 8.).unwrap() - 2.).abs() < 1e-14);
        assert!((escape_speed(2., 8.).unwrap() - 8_f64.sqrt()).abs() < 1e-14);
        let circle = orbit_invariants([0., 2., 2., 0.], 8.).unwrap();
        assert_eq!(circle.kind, "circular");
        assert!((circle.energy + 2.).abs() < 1e-14);
        assert!((circle.angular_momentum + 4.).abs() < 1e-14);
        assert!(circle.eccentricity < 1e-14);
        for (v, kind) in [
            (0., "radial"),
            (1., "elliptic"),
            (8_f64.sqrt(), "parabolic"),
            (3., "hyperbolic"),
        ] {
            assert_eq!(orbit_invariants([2., 0., 0., v], 8.).unwrap().kind, kind);
        }
    }

    #[test]
    fn quarter_circle_convergence() {
        fn error(n: usize) -> f64 {
            let mut s = [1., 0., 0., 1.];
            for _ in 0..n {
                s = orbit_step(s, std::f64::consts::FRAC_PI_2 / n as f64, 1.).unwrap();
            }
            s[0].hypot(s[1] - 1.)
        }
        let fine = error(64);
        assert!(fine < 2e-4);
        assert!((error(32) / fine - 4.).abs() < 0.05);
    }

    #[test]
    fn scaling() {
        let base = orbit_step([1., 0., 0., 0.8], 0.1, 1.).unwrap();
        let doubled = orbit_step([2., 0., 0., 1.6], 0.1, 8.).unwrap();
        for (x, y) in base.iter().zip(doubled) {
            assert!((2. * x - y).abs() < 1e-14);
        }
    }

    #[test]
    fn ellipse() {
        let mut s = [1., 0., 0., 0.8];
        assert!((orbit_invariants(s, 1.).unwrap().eccentricity - 0.36).abs() < 1e-14);
        for _ in 0..2000 {
            s = orbit_step(s, 0.005, 1.).unwrap();
            let orbit = orbit_invariants(s, 1.).unwrap();
            assert!((orbit.angular_momentum - 0.8).abs() < 1e-12);
            assert!((orbit.energy + 0.68).abs() < 4e-5);
        }
    }

    #[test]
    fn invalid_states_and_parameters() {
        for s in [[0., 0., 1., 0.], [1., 0., f64::NAN, 0.]] {
            assert!(orbit_invariants(s, 1.).is_err());
            assert!(orbit_step(s, 1., 1.).is_err());
        }
        assert!(orbit_step([1., 0., -0.5, 0.], 1., 1.).is_err());
        assert!(orbit_step([1., 0., 0., 0.], 2., 1.).is_err());
        assert!(orbit_step([1., 0., 0., 1.], f64::INFINITY, 1.).is_err());
        assert!(circular_speed(-1., 1.).is_err());
        assert!(escape_speed(1., 0.).is_err());
    }
}
