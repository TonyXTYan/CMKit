//! Unit-mass inverted oscillator in SI units. The applied force is minus F.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Recoverable,
    Boundary,
    Escaping,
}

#[derive(Debug, Clone, Copy)]
pub struct Motion {
    pub status: Status,
    pub bound: f64,
    pub capture_time: f64,
    pub x: f64,
    pub v: f64,
    pub growing: f64,
    pub force: f64,
}

/// Sample x'' = rate² x − F at t ≥ 0 under fastest opposition then release.
pub fn inverted_oscillator(
    x: f64,
    v: f64,
    rate: f64,
    max_force: f64,
    t: f64,
) -> Result<Motion, &'static str> {
    if ![x, v, rate, max_force, t].iter().all(|n| n.is_finite())
        || rate <= 0.
        || max_force <= 0.
        || t < 0.
    {
        return Err("Expected finite inputs, positive rate and force limit and non-negative time");
    }
    let bound = if rate < 1. {
        max_force / (2. * rate) / rate
    } else {
        max_force / rate / rate / 2.
    };
    let mut g = (x + v / rate) / 2.;
    let mut d = (x - v / rate) / 2.;
    if !bound.is_finite() || bound == 0. || !g.is_finite() || !d.is_finite() {
        return Err("Unrepresentable bound or normal coordinate");
    }
    let a = g.abs();
    let (status, capture_time) = if a < bound {
        let time = if a / bound < 1e-16 {
            // The ratio a/bound can underflow before division by rate.
            a / (bound * rate)
        } else if a <= bound / 2. {
            -(-a / bound).ln_1p() / rate
        } else {
            (bound / (bound - a)).ln() / rate
        };
        if !time.is_finite() || (a > 0. && time == 0.) {
            return Err("Unrepresentable capture time");
        }
        (Status::Recoverable, time)
    } else if a == bound {
        (Status::Boundary, f64::INFINITY)
    } else {
        (Status::Escaping, f64::INFINITY)
    };
    let force = if t >= capture_time {
        0.
    } else {
        max_force.copysign(g)
    };
    let (mut x, mut v) = (x, v);
    if t > 0. {
        let target = if g == 0. { 0. } else { bound.copysign(g) };
        let pulse = t.min(capture_time);
        let u = rate * pulse;
        if u < 1e-8 {
            // Keep the physical impulse even if rate * pulse underflows.
            let free = if rate <= 1. && pulse <= 1. {
                (rate * x) * rate * pulse
            } else if rate <= 1. {
                (rate * x) * u
            } else {
                (rate * u) * x
            };
            let impulse = free - max_force.copysign(g) * pulse;
            x += pulse * (v + impulse / 2.);
            if t >= capture_time {
                x *= (-rate * (t - capture_time)).exp();
                v = -rate * x;
                g = 0.;
            } else {
                v += impulse;
                g += if u < 1e-16 && status != Status::Boundary {
                    -(target * rate) * t
                } else {
                    (g - target) * u.exp_m1()
                };
            }
        } else {
            d = d * (-u).exp() - target * (-u).exp_m1();
            if t >= capture_time {
                g = 0.;
                d *= (-rate * (t - capture_time)).exp();
            } else if status != Status::Boundary {
                g += (g - target) * u.exp_m1();
            }
            x = g + d;
            v = rate * (g - d);
        }
        if !x.is_finite() || !v.is_finite() {
            return Err("Unrepresentable trajectory");
        }
    }
    Ok(Motion {
        status,
        bound,
        capture_time,
        x,
        v,
        growing: g,
        force,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn capture_and_release() {
        for s in [-1., 1.] {
            let t = 2f64.ln() / 2.;
            let state = inverted_oscillator(0.5 * s, 0., 2., 4., t).unwrap();
            assert_eq!(state.status, Status::Recoverable);
            assert_eq!(state.capture_time, t);
            assert_eq!(state.force, 0.);
            assert!((state.x - 0.375 * s).abs() < 1e-12);
            assert_eq!(state.v, -2. * state.x);
            let coast = inverted_oscillator(0.5 * s, 0., 2., 4., t + 1.).unwrap();
            assert!((coast.x - state.x * (-2f64).exp()).abs() < 1e-12);
        }
    }
    #[test]
    fn edge_and_limits() {
        let edge = inverted_oscillator(0.5, 0.5, 1., 1., 1000.).unwrap();
        assert_eq!(edge.status, Status::Boundary);
        assert_eq!(edge.growing, 0.5);
        assert!(edge.capture_time.is_infinite());
        let out = inverted_oscillator(2., 0., 1., 1., 1.).unwrap();
        assert_eq!(out.status, Status::Escaping);
        assert!((out.x - 1. - 1f64.cosh()).abs() < 1e-12);
        assert!(inverted_oscillator(2., 0., 1., 1., 1000.).is_err());
        assert!(inverted_oscillator(1., 0., 0., 1., 0.).is_err());
        assert!(inverted_oscillator(1., 0., 1., 1., -1.).is_err());
    }

    #[test]
    fn dimensionless_underflow() {
        for s in [-1., 1.] {
            let sample = |t| inverted_oscillator(s * 2e-100, 0., 1e-150, 1., t).unwrap();
            let start = sample(0.);
            assert!((start.capture_time / 2e-250 - 1.).abs() < 1e-12);
            assert_eq!(start.force, s);
            let pulse = sample(1e-251);
            assert!((pulse.x / 2e-100 - s).abs() < 1e-12);
            assert!((pulse.v / 1e-251 + s).abs() < 1e-12);
            assert!((pulse.growing / 9.5e-101 - s).abs() < 1e-12);
            let end = sample(start.capture_time);
            assert_eq!(end.force, 0.);
            assert_eq!(end.growing, 0.);
            assert!((end.x / 2e-100 - s).abs() < 1e-12);
            assert!((end.v / 2e-250 + s).abs() < 1e-12);
        }
        let speed = inverted_oscillator(0., 1., 1., 1e20, 2e-20).unwrap();
        assert!((speed.x / 5e-21 - 1.).abs() < 1e-12);
        assert!(inverted_oscillator(2e-100, 0., 1., 1e300, 0.).is_err());
    }
}
