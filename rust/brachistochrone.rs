//! Frictionless beads at rest at (0, 0). Metres right and down, seconds, m/s².
use std::f64::consts::{PI, SQRT_2, TAU};

#[derive(Debug, Clone, Copy)]
pub struct Race {
    pub cycloid_time: f64,
    pub straight_time: f64,
    pub cycloid: [f64; 2],
    pub straight: [f64; 2],
}

// (a − sin a)/a³ retains small displacements via a series at the cusp.
fn horizontal(a: f64) -> f64 {
    let z = a * a;
    if a >= 0.25 {
        return (a - a.sin()) / (a * z);
    }
    1.0 / 6.0
        - z * (1.0 / 120.0
            - z * (1.0 / 5040.0 - z * (1.0 / 362880.0 - z * (1.0 / 39916800.0 - z / 6227020800.0))))
}

fn sinc(x: f64) -> f64 {
    if x == 0.0 {
        1.0
    } else {
        x.sin() / x
    }
}

// Bisect the end angle or its distance from 2π, whichever is smaller.
fn endpoint(x: f64, y: f64) -> (f64, f64, f64, f64) {
    let steep = x / y <= PI / 2.0;
    let ratio = if steep { x / y } else { y.sqrt() / x.sqrt() };
    let mut lo = 0.0;
    let mut hi = PI.min(if steep { 3.0 * ratio } else { 6.0 * ratio });
    for _ in 0..56 {
        let a = (lo + hi) / 2.0;
        let value = if steep {
            2.0 * a * horizontal(a) / sinc(a / 2.0).powi(2)
        } else {
            (a / 2.0).sin() / (PI - (a - a.sin()) / 2.0).sqrt()
        };
        if value < ratio {
            lo = a;
        } else {
            hi = a;
        }
    }
    let angle = if steep { hi } else { TAU - hi };
    // R angle² = scale / norm avoids forming a large radius.
    let norm = if steep {
        sinc(angle / 2.0).powi(2) / 2.0
    } else {
        angle * horizontal(angle)
    };
    (angle, hi, if steep { y } else { x }, norm)
}

/// Arrival times and positions on a cycloid and its chord, held at arrival.
pub fn brachistochrone_race(
    run: f64,
    drop: f64,
    gravity: f64,
    elapsed: f64,
) -> Result<Race, &'static str> {
    let (x, y, g, t) = (run, drop, gravity, elapsed);
    if ![x, y, g, t].iter().all(|z| z.is_finite()) || x < 0.0 || y <= 0.0 || g <= 0.0 || t < 0.0 {
        return Err("Expected finite non-negative run and time, positive drop and gravity");
    }
    let m = x.max(y);
    let ts = m.sqrt() / g.sqrt() * (m.sqrt() / y.sqrt()) * (SQRT_2 * (x / m).hypot(y / m));
    if !ts.is_finite() {
        return Err("Arrival time exceeds the numerical range");
    }
    let v = if t >= ts { 1.0 } else { t / ts };
    let straight = [x * v * v, y * v * v];
    let result = |tc, cycloid| {
        Ok(Race {
            cycloid_time: tc,
            straight_time: ts,
            cycloid,
            straight,
        })
    };
    if x == 0.0 {
        return result(ts, straight);
    }

    let (angle, tail, scale, norm) = endpoint(x, y);
    let tc = scale.sqrt() / norm.sqrt() / g.sqrt();
    if t >= tc {
        return result(tc, [x, y]);
    }
    let u = t / tc;
    let a = u * angle;
    let px = x * u * u * u * (horizontal(a) / horizontal(angle));
    let s = if a <= PI {
        u * sinc(a / 2.0)
    } else {
        2.0 * ((tail + angle * ((tc - t) / tc)) / 2.0).sin() / angle
    };
    result(tc, [x.min(px), scale * s * s / (2.0 * norm)])
}

#[cfg(test)]
mod tests {
    use super::{brachistochrone_race as race, PI, SQRT_2, TAU};

    fn near(x: f64, y: f64) {
        assert!((x - y).abs() <= 1e-13 * y.abs(), "{} differs from {}", x, y);
    }

    #[test]
    fn unit_cycloid_and_chord() {
        let r = race(PI, 2.0, 1.0, PI / 2.0).unwrap();
        near(r.cycloid_time, PI);
        near(r.straight_time, (PI * PI + 4.0).sqrt());
        near(r.cycloid[0], PI / 2.0 - 1.0);
        near(r.cycloid[1], 1.0);
        let fraction = PI * PI / (4.0 * (PI * PI + 4.0));
        near(r.straight[0], PI * fraction);
        near(r.straight[1], 2.0 * fraction);
    }

    #[test]
    fn rising_finish() {
        let x = 3.0 * PI / 2.0 + 1.0;
        let r = race(x, 1.0, 1.0, PI).unwrap();
        near(r.cycloid_time, 3.0 * PI / 2.0);
        near(r.cycloid[0], PI);
        near(r.cycloid[1], 2.0);
        let first = race(x, 1.0, 1.0, 5.0).unwrap();
        assert_eq!(first.cycloid, [x, 1.0]);
        assert!(first.straight[0] < x);
        assert_eq!(race(x, 1.0, 1.0, 10.0).unwrap().straight, [x, 1.0]);
    }

    #[test]
    fn extreme_slopes() {
        let v = race(0.0, 4.0, 2.0, 1.0).unwrap();
        near(v.cycloid_time, 2.0);
        near(v.cycloid[1], 1.0);
        assert_eq!(v.straight, v.cycloid);
        let steep = race(1e-12, 1.0, 2.0, 0.5).unwrap();
        near(steep.cycloid[0], 1e-12 / 8.0);
        near(steep.cycloid[1], 0.25);
        let shallow = race(1.0, 1e-20, 1.0, (PI / 2.0).sqrt()).unwrap();
        near(shallow.cycloid_time, TAU.sqrt() - SQRT_2 * 1e-10);
        near(shallow.cycloid[0], 0.5);
        near(shallow.cycloid[1], 1.0 / PI);
    }

    #[test]
    fn invalid_data() {
        for [x, y, g, t] in [
            [-1.0, 1.0, 1.0, 0.0],
            [1.0, 0.0, 1.0, 0.0],
            [1.0, 1.0, 0.0, 0.0],
            [1.0, 1.0, 1.0, -1.0],
            [f64::NAN, 1.0, 1.0, 0.0],
            [1.0, f64::INFINITY, 1.0, 0.0],
            [1e300, 1e-100, 1.0, 1.0],
        ] {
            assert!(race(x, y, g, t).is_err());
        }
    }
}
