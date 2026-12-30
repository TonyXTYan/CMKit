//! Equal masses between springs and independent pendulum waves. SI units.
#[path = "pendulum.rs"]
pub mod pendulum;

#[derive(Debug, Clone, Copy)]
pub struct Motion {
    pub state: [f64; 4],
    pub energy1: f64,
    pub energy2: f64,
    pub coupling_energy: f64,
}

#[derive(Debug, Clone, Copy)]
pub struct Bob {
    pub cycles: u64,
    pub period: f64,
    pub length: f64,
}

fn positive(x: f64) -> Result<f64, &'static str> {
    if x.is_finite() && x > 0.0 {
        Ok(x)
    } else {
        Err("Expected a finite positive number")
    }
}

/// Propagate [x1, x2, v1, v2] with [mass, spring, coupling] over t seconds.
pub fn coupled_motion(system: [f64; 3], state: [f64; 4], t: f64) -> Result<Motion, &'static str> {
    let [m, k, c] = system;
    positive(m)?;
    positive(k)?;
    if !c.is_finite() || c < 0.0 || !t.is_finite() || !state.iter().all(|x| x.is_finite()) {
        return Err("Expected finite inputs and non-negative coupling");
    }
    let [x1, x2, v1, v2] = state;
    let mode = |sign: f64, stiffness: f64| -> Result<(f64, f64), &'static str> {
        let omega = positive(stiffness / m)?.sqrt();
        let (x, v) = ((x1 + sign * x2) / 2.0, (v1 + sign * v2) / 2.0);
        let (si, co) = (omega * t).sin_cos();
        Ok((x * co + v * si / omega, v * co - x * omega * si))
    };
    let (a, u) = mode(1.0, k)?;
    let (b, v) = mode(-1.0, k + 2.0 * c)?;
    let [left, right, p, q] = [a + b, a - b, u + v, u - v];
    let energy = |x: f64, speed: f64| (m * speed * speed + k * x * x) / 2.0;
    let energy1 = energy(left, p);
    let energy2 = energy(right, q);
    let coupling_energy = c * (right - left) * (right - left) / 2.0;
    if ![energy1, energy2, coupling_energy]
        .iter()
        .all(|x| x.is_finite())
    {
        return Err("Non-finite motion or energy");
    }
    Ok(Motion {
        state: [left, right, p, q],
        energy1,
        energy2,
        coupling_energy,
    })
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CoupledStability {
    pub product: f64,
    pub lower: f64,
    pub upper: f64,
    pub omega2: f64,
    pub stable: bool,
}

/// Strict decay for stiffness [[a,b],[c,d]] in s⁻² and damping 2 diag(g,h) in s⁻¹.
pub fn coupled_stability(
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    g: f64,
    h: f64,
) -> Result<CoupledStability, &'static str> {
    for x in [a, d, g, h] {
        positive(x)?;
    }
    let upper = positive(a * d)?;
    let product = b * c;
    if !product.is_finite() || (product == 0.0 && b != 0.0 && c != 0.0) {
        return Err("Unrepresentable coupling product");
    }
    let (s, t, u, v) = if g >= h { (g, h, d, a) } else { (h, g, a, d) };
    let r = t / s;
    let y = (v - u) / (1.0 + r);
    let (shift, left, right) = if r < f64::MIN_POSITIVE {
        let z = 2.0 * (y * (t.sqrt() / 2.0) / s.sqrt());
        (z * t.sqrt() / s.sqrt(), z, z)
    } else {
        let shift = y * r;
        (shift, y, shift)
    };
    let (k, weighted) = if u + shift < f64::MIN_POSITIVE {
        let k = 2.0_f64.powi(54);
        let shifted = if r < f64::MIN_POSITIVE {
            left * k * t.sqrt() / s.sqrt()
        } else {
            left * k * r
        };
        (k, shifted)
    } else {
        (1.0, shift)
    };
    let w = u * k + weighted;
    let omega2 = positive(w / k)?;
    let mut factors = [s / k, t, w];
    factors.sort_by(f64::total_cmp);
    let [lo, mid, hi] = factors;
    let outer = lo * hi;
    let scale = if left * right < 1.0 && outer.min(outer * mid) < f64::MIN_POSITIVE {
        2.0_f64.powi(54)
    } else {
        1.0
    };
    let lower = -positive((left * scale * right + (lo * scale * hi) * mid * 4.0) / scale)?;
    Ok(CoupledStability {
        product,
        lower,
        upper,
        omega2,
        stable: lower < product && product < upper,
    })
}

/// Tune lengths for consecutive cycle counts using the nonlinear one-metre period.
pub fn pendulum_wave(
    count: usize,
    first_cycles: u64,
    duration: f64,
    amplitude: f64,
    gravity: f64,
) -> Result<Vec<Bob>, &'static str> {
    if !(1..=10000).contains(&count)
        || first_cycles == 0
        || first_cycles > (1_u64 << 53) - count as u64
    {
        return Err("Expected 1 to 10000 bobs and positive safe integer cycle counts");
    }
    positive(duration)?;
    if amplitude == 0.0 {
        return Err("A stationary bob cannot complete a cycle");
    }
    let unit = pendulum::numerical_period(amplitude, 1.0, gravity, 1024)?;
    (first_cycles..first_cycles + count as u64)
        .map(|cycles| {
            let period = duration / cycles as f64;
            let length = positive((period / unit).powi(2))?;
            Ok(Bob {
                cycles,
                period,
                length,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::PI;

    #[test]
    fn transfer_and_energy() {
        let system = [1., 1., 1.5];
        let initial = [1., 0., 0., 0.];
        let s = coupled_motion(system, initial, PI).unwrap();
        assert!(s.state[0].abs() < 1e-12 && (s.state[1] + 1.).abs() < 1e-12);
        for t in [0.4, 3., -10.] {
            let s = coupled_motion(system, initial, t).unwrap();
            assert!((s.energy1 + s.energy2 + s.coupling_energy - 1.25).abs() < 1e-12);
            let back = coupled_motion(system, s.state, -t).unwrap();
            for i in 0..4 {
                assert!((back.state[i] - initial[i]).abs() < 1e-12);
            }
        }
    }

    #[test]
    fn nonlinear_lengths() {
        let bobs = pendulum_wave(5, 8, 12., PI / 2., 9.81).unwrap();
        assert_eq!(bobs.len(), 5);
        for (i, bob) in bobs.iter().enumerate() {
            assert_eq!(bob.cycles, 8 + i as u64);
            assert!((bob.period * bob.cycles as f64 - 12.).abs() < 1e-12);
            // The analytical period at 90 degrees is 4 K(1/sqrt(2)) sqrt(L/g).
            assert!((7.416298709205488 * (bob.length / 9.81).sqrt() - bob.period).abs() < 1e-10);
        }
    }

    #[test]
    fn stability_boundaries() {
        for c in [-6.1, -6., -5.9, -3., -2.25, 0., 3.9, 4., 4.1] {
            let s = coupled_stability(1., 1., c, 4., 0.5, 1.).unwrap();
            assert_eq!((s.lower, s.upper, s.omega2, s.product), (-6., 4., 2., c));
            assert_eq!(s.stable, -6. < c && c < 4.);
            assert_eq!(s, coupled_stability(4., c, 1., 1., 1., 0.5).unwrap());
        }
        assert!(coupled_stability(1., 1., 1., 1., 0., 1.).is_err());
        assert!(coupled_stability(1., 1e-200, 1e-200, 1., 1., 1.).is_err());
        assert!(coupled_stability(1., f64::NAN, 1., 1., 1., 1.).is_err());
    }

    #[test]
    fn stability_scaling() {
        for (a, g, lower) in [(1e-150, 1e200, -4e250), (1e150, 1e-200, -4e-250)] {
            let s = coupled_stability(a, 0., 0., a, g, g).unwrap();
            assert!((s.lower / lower - 1.).abs() < 2e-14);
        }
        for (g, units) in [(2.0_f64.powi(-283), 1), (2.0_f64.powf(-282.5), 2)] {
            let a = 2.0_f64.powi(-510);
            let s = coupled_stability(a, 1., 0., a, g, g).unwrap();
            assert_eq!(s.lower, -f64::from_bits(units));
        }
        let s = coupled_stability(
            2.0_f64.powi(150),
            1.,
            0.,
            f64::from_bits(1),
            2.0_f64.powi(800),
            2.0_f64.powi(-426),
        )
        .unwrap();
        assert!((s.lower / (-1.25 * 2.0_f64.powi(-698)) - 1.).abs() < 2e-14);
        let s = coupled_stability(1e300, 1., -0.5, 1e-300, 1e300, 1e-300).unwrap();
        assert!((s.omega2 / 2e-300 - 1.).abs() < 2e-14 && (s.lower + 1.).abs() < 2e-14);
    }

    #[test]
    fn invalid_parameters() {
        assert!(coupled_motion([1., 1., -1.], [0.; 4], 1.).is_err());
        assert!(pendulum_wave(2, u64::MAX, 12., 1., 1.).is_err());
        assert!(pendulum_wave(2, 8, 12., 0., 1.).is_err());
        assert!(pendulum_wave(2, 8, 12., PI, 1.).is_err());
    }
}
