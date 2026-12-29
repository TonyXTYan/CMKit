//! Equal masses with equal springs between fixed walls, in SI units. See docs/chain.md.
use std::f64::consts::PI;

#[derive(Debug, Clone)]
pub struct Mode {
    pub omega: f64,
    pub shape: Vec<f64>,
}

#[derive(Debug, Clone, Copy)]
pub struct Projection {
    pub omega: f64,
    pub q: f64,
    pub u: f64,
    pub energy: f64,
}

#[derive(Debug, Clone)]
pub struct Motion {
    pub x: Vec<f64>,
    pub v: Vec<f64>,
}

fn finite(x: f64) -> Result<f64, &'static str> {
    x.is_finite().then_some(x).ok_or("Expected a finite number")
}

fn positive(x: f64) -> Result<f64, &'static str> {
    if finite(x)? > 0.0 {
        Ok(x)
    } else {
        Err("Expected a positive number")
    }
}

fn shape(n: usize, j: usize) -> impl Iterator<Item = f64> {
    let span = n + 1;
    let scale = (2.0 / span as f64).sqrt();
    (1..=n).map(move |i| {
        // Reduce in integer half-turns to keep nodes exact and mirror pairs symmetric.
        let index = i * j % (2 * span);
        let r = index % span;
        let value = scale * (PI * r.min(span - r) as f64 / span as f64).sin();
        if index < span {
            value
        } else {
            -value
        }
    })
}

/// Angular frequency (rad/s) and unit Euclidean mode shape, numbered j = 1 to n.
pub fn chain_mode(n: usize, j: usize, mass: f64, spring: f64) -> Result<Mode, &'static str> {
    if j == 0 || j > n || n > 10000 {
        return Err("Expected mode and mass counts with 1 <= j <= n <= 10000");
    }
    let factor = 2.0 * (PI * j as f64 / (2 * (n + 1)) as f64).sin();
    let omega = positive(factor * positive(spring)?.sqrt() / positive(mass)?.sqrt())?;
    Ok(Mode {
        omega,
        shape: shape(n, j).collect(),
    })
}

/// Project onto all modes in increasing frequency order, with energies in joules.
pub fn chain_projection(
    x: &[f64],
    v: &[f64],
    mass: f64,
    spring: f64,
) -> Result<Vec<Projection>, &'static str> {
    let n = x.len();
    if n != v.len() || !(1..=10000).contains(&n) {
        return Err("Expected equal length vectors of 1 to 10000 components");
    }
    for &value in x.iter().chain(v) {
        finite(value)?;
    }
    let root = positive(mass)?.sqrt();
    (1..=n)
        .map(|j| {
            let Mode { omega, shape } = chain_mode(n, j, mass, spring)?;
            let dot = |values: &[f64]| finite(shape.iter().zip(values).map(|(a, b)| a * b).sum());
            let q = dot(x)?;
            let u = dot(v)?;
            let (p, r) = (root * u, root * omega * q);
            Ok(Projection {
                omega,
                q,
                u,
                energy: finite(p / 2.0 * p + r / 2.0 * r)?,
            })
        })
        .collect()
}

/// Propagate the initial displacements and velocities for t seconds by superposition.
pub fn chain_motion(
    x: &[f64],
    v: &[f64],
    t: f64,
    mass: f64,
    spring: f64,
) -> Result<Motion, &'static str> {
    finite(t)?;
    let modes = chain_projection(x, v, mass, spring)?;
    if t == 0.0 {
        return Ok(Motion {
            x: x.to_vec(),
            v: v.to_vec(),
        });
    }
    let n = x.len();
    let mut positions = vec![0.0; n];
    let mut speeds = vec![0.0; n];
    for (j, mode) in modes.iter().enumerate() {
        let Projection { omega, q, u, .. } = *mode;
        let (s, c) = finite(omega * t)?.sin_cos();
        let position = q * c + u * (s / omega);
        let speed = u * c - q * (omega * s);
        for (i, a) in shape(n, j + 1).enumerate() {
            positions[i] += a * position;
            speeds[i] += a * speed;
        }
    }
    for &value in positions.iter().chain(&speeds) {
        finite(value)?;
    }
    Ok(Motion {
        x: positions,
        v: speeds,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn near(x: f64, y: f64) {
        assert!((x - y).abs() < 1e-12);
    }

    #[test]
    fn orthonormal_modes_satisfy_the_spring_equations() {
        let modes: Vec<_> = (1..=6).map(|j| chain_mode(6, j, 2., 3.).unwrap()).collect();
        for (j, mode) in modes.iter().enumerate() {
            if j > 0 {
                assert!(mode.omega > modes[j - 1].omega);
            }
            for (k, other) in modes.iter().enumerate() {
                let dot = mode
                    .shape
                    .iter()
                    .zip(&other.shape)
                    .map(|(a, b)| a * b)
                    .sum();
                near(dot, if j == k { 1. } else { 0. });
            }
            let mut z = [0.; 8];
            z[1..=6].copy_from_slice(&mode.shape);
            for (i, &a) in mode.shape.iter().enumerate() {
                near(3. * (2. * a - z[i] - z[i + 2]), 2. * mode.omega.powi(2) * a);
            }
        }
    }

    #[test]
    fn single_mass_and_central_node() {
        let single = chain_motion(&[2.], &[3.], PI / 4., 1., 2.).unwrap();
        near(single.x[0], 1.5);
        near(single.v[0], -4.);
        let x = [1., 0., -1.];
        let rows = chain_projection(&x, &[0.; 3], 2., 1.).unwrap();
        near(rows[1].omega, 1.);
        near(rows[1].q, 2_f64.sqrt());
        let after = chain_motion(&x, &[0.; 3], PI / 2., 2., 1.).unwrap();
        for i in 0..3 {
            near(rows[i].energy, if i == 1 { 2. } else { 0. });
            near(after.x[i], 0.);
            near(after.v[i], -x[i]);
        }
    }

    #[test]
    fn energy_and_reversibility() {
        let x = [0.2, -0.4, 0.1, 0.9, -0.3];
        let v = [0.3, 0.4, -0.7, -0.6, 0.9];
        let modes = chain_projection(&x, &v, 2., 3.).unwrap();
        let mut z = [0.; 7];
        z[1..=5].copy_from_slice(&x);
        let kinetic = v.iter().map(|u| u * u).sum::<f64>();
        let potential = z
            .windows(2)
            .map(|p| 1.5 * (p[0] - p[1]).powi(2))
            .sum::<f64>();
        near(modes.iter().map(|a| a.energy).sum(), kinetic + potential);
        let state = chain_motion(&x, &v, 1.7, 2., 3.).unwrap();
        let after = chain_projection(&state.x, &state.v, 2., 3.).unwrap();
        let back = chain_motion(&state.x, &state.v, -1.7, 2., 3.).unwrap();
        for i in 0..5 {
            near(after[i].energy, modes[i].energy);
            near(back.x[i], x[i]);
            near(back.v[i], v[i]);
        }
    }

    #[test]
    fn invalid_inputs() {
        for j in [0, 4] {
            assert!(chain_mode(3, j, 1., 1.).is_err());
        }
        assert!(chain_mode(10001, 1, 1., 1.).is_err());
        assert!(chain_projection(&[], &[], 1., 1.).is_err());
        assert!(chain_projection(&[1.], &[0., 0.], 1., 1.).is_err());
        assert!(chain_projection(&[1.], &[f64::NAN], 1., 1.).is_err());
        assert!(chain_projection(&[1e308], &[0.], 1., 1.).is_err());
        assert!(chain_mode(1, 1, 0., 1.).is_err());
        assert!(chain_motion(&[1.], &[0.], 1., 1., -1.).is_err());
        assert!(chain_motion(&[1.], &[0.], f64::INFINITY, 1., 1.).is_err());
    }
}
