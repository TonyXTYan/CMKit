// Fixed pivot, state [angle from vertically down, angular velocity]. SI units, radians.
use std::f64::consts::{PI, TAU};

pub type State = [f64; 2];
type Checked<T> = Result<T, &'static str>;

fn finite(x: f64) -> Checked<f64> {
    if x.is_finite() {
        Ok(x)
    } else {
        Err("Expected a finite number")
    }
}

fn check(length: f64, gravity: f64) -> Checked<()> {
    if finite(length)? <= 0.0 || finite(gravity)? <= 0.0 {
        return Err("Length and gravity must be positive");
    }
    Ok(())
}

fn release(amplitude: f64) -> Checked<f64> {
    if finite(amplitude)?.abs() >= PI {
        return Err("Libration requires an amplitude strictly between −π and π");
    }
    Ok(amplitude.abs())
}

fn acceleration(angle: f64, length: f64, gravity: f64) -> f64 {
    let ratio = gravity / length;
    let s = -angle.sin();
    if ratio.is_finite() {
        s * ratio
    } else {
        s * gravity / length
    }
}

/// Angular acceleration in rad/s².
pub fn pendulum_acceleration(angle: f64, length: f64, gravity: f64) -> Checked<f64> {
    check(length, gravity)?;
    finite(acceleration(finite(angle)?, length, gravity))
}

/// Energy per mass in J/kg, with zero potential at the bottom.
pub fn specific_energy([angle, rate]: State, length: f64, gravity: f64) -> Checked<f64> {
    check(length, gravity)?;
    let speed = length * finite(rate)?;
    let u = (finite(angle)? / 2.0).sin() * gravity.sqrt() * length.sqrt();
    finite(speed * (speed / 2.0) + 2.0 * u * u)
}

fn advance([q, v1]: State, h: f64, accel: impl Fn(f64) -> f64) -> Checked<State> {
    let a1 = accel(q);
    let v2 = v1 + h / 2.0 * a1;
    let a2 = accel(q + h / 2.0 * v1);
    let v3 = v1 + h / 2.0 * a2;
    let a3 = accel(q + h / 2.0 * v2);
    let v4 = v1 + h * a3;
    let a4 = accel(q + h * v3);
    Ok([
        finite(q + h / 6.0 * (v1 + 2.0 * v2 + 2.0 * v3 + v4))?,
        finite(v1 + h / 6.0 * (a1 + 2.0 * a2 + 2.0 * a3 + a4))?,
    ])
}

/// One classical RK4 step, leaving the angle unwrapped.
pub fn pendulum_step(state: State, dt: f64, length: f64, gravity: f64) -> Checked<State> {
    check(length, gravity)?;
    finite(state[0])?;
    finite(state[1])?;
    if finite(dt)? == 0.0 {
        return Ok(state);
    }
    advance(state, dt, |q| acceleration(q, length, gravity))
}

fn scale(length: f64, gravity: f64) -> Checked<f64> {
    check(length, gravity)?;
    Ok(length.sqrt() / gravity.sqrt())
}

/// Limiting period in seconds.
pub fn small_angle_period(length: f64, gravity: f64) -> Checked<f64> {
    finite(TAU * scale(length, gravity)?)
}

/// Exact period formula using K as a function of complementary modulus.
pub fn analytical_period(
    amplitude: f64,
    length: f64,
    gravity: f64,
    elliptic_k_from_complement: impl FnOnce(f64) -> Checked<f64>,
) -> Checked<f64> {
    let a = release(amplitude)?;
    let scale = scale(length, gravity)?;
    let k = finite(elliptic_k_from_complement((a / 2.0).cos())?)?;
    if k <= 0.0 {
        return Err("K must be positive");
    }
    finite(4.0 * scale * k)
}

/// Period from the first bottom crossing. Use 1024 steps per small-angle period for the standard grid.
pub fn numerical_period(
    amplitude: f64,
    length: f64,
    gravity: f64,
    steps_per_period: usize,
) -> Checked<f64> {
    let a = release(amplitude)?;
    let n = steps_per_period;
    if !(16..=1 << 20).contains(&n) {
        return Err("Use 16 to 1048576 steps per small-angle period");
    }
    let period = small_angle_period(length, gravity)?;
    if a < f64::EPSILON.sqrt() {
        return Ok(period);
    }

    // Displacement from release in time units √(L/g). Expanding sin(a − x)
    // retains tiny initial displacements even near the upright.
    let (s, c) = a.sin_cos();
    let accel = |x: f64| s * x.cos() - c * x.sin();
    let h = TAU / n as f64;
    let mut state = [0.0, 0.0];
    for i in 0..8 * n {
        let after = advance(state, h, accel)?;
        if after[0] >= a {
            let (mut lo, mut hi) = (0.0, 1.0);
            for _ in 0..48 {
                let mid = (lo + hi) / 2.0;
                if advance(state, mid * h, accel)?[0] < a {
                    lo = mid;
                } else {
                    hi = mid;
                }
            }
            return finite(period * (4.0 * (i as f64 + hi) / n as f64));
        }
        state = after;
    }
    Err("Failed to locate the first bottom crossing")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dynamics() {
        assert_eq!(pendulum_acceleration(PI / 2.0, 2.0, 3.0).unwrap(), -1.5);
        assert!((specific_energy([PI / 2.0, -4.0], 2.0, 3.0).unwrap() - 38.0).abs() < 1e-13);
        // For g/L = 4 the exact separatrix is θ(t) = 2 atan(sinh(2t)).
        let mut x = [0.0, 4.0];
        for _ in 0..50 {
            x = pendulum_step(x, 0.01, 2.0, 8.0).unwrap();
        }
        assert!((x[0] - 2.0 * 1.0_f64.sinh().atan()).abs() < 3e-9);
        assert!((x[1] - 4.0 / 1.0_f64.cosh()).abs() < 3e-9);
        assert!((specific_energy(x, 2.0, 8.0).unwrap() - 32.0).abs() < 1e-7);
    }

    #[test]
    fn periods() {
        assert!((small_angle_period(2.0, 8.0).unwrap() - PI).abs() < 1e-15);
        assert_eq!(
            numerical_period(0.0, 2.0, 8.0, 1024),
            small_angle_period(2.0, 8.0)
        );
        // Independent quadratures from tests/compare-periods.mjs.
        let upright = f64::from_bits(PI.to_bits() - 1);
        for (a, reference) in [
            (-PI / 2.0, 7.4162987092054875),
            (179.0 * PI / 180.0, 24.51111529810688),
            (upright, 148.7456040482612),
        ] {
            assert!((numerical_period(a, 1.0, 1.0, 1024).unwrap() / reference - 1.0).abs() < 2e-11);
        }
        let error =
            |n| (numerical_period(PI / 2.0, 1.0, 1.0, n).unwrap() - 7.4162987092054875).abs();
        assert!((error(64) / error(128) - 16.0).abs() < 1.0);
        // K ~ log(4/k′) near the upright, with error O(k′² log(4/k′)).
        let t = analytical_period(upright, 1.0, 1.0, |k| Ok((4.0 / k).ln())).unwrap();
        assert!((t - 148.7456040482612).abs() < 1e-12);
    }

    #[test]
    fn invalid_inputs() {
        for a in [PI, -PI, f64::NAN] {
            assert!(numerical_period(a, 1.0, 1.0, 1024).is_err());
        }
        for n in [15, (1 << 20) + 1] {
            assert!(numerical_period(1.0, 1.0, 1.0, n).is_err());
        }
        assert!(analytical_period(0.0, 1.0, 1.0, |_| Ok(0.0)).is_err());
        assert!(pendulum_step([0.0; 2], 0.1, 0.0, 1.0).is_err());
        assert!(specific_energy([0.0, 1e300], 1.0, 1.0).is_err());
    }
}
