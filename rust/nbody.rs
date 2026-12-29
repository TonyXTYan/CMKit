//! Point masses in any Euclidean dimension. See docs/nbody.md for contracts and units.
use std::collections::HashSet;

pub type Rows = Vec<Vec<f64>>;
type Checked<T> = Result<T, &'static str>;

fn finite(x: f64) -> Checked<f64> {
    x.is_finite().then_some(x).ok_or("Expected a finite number")
}

fn check_rows(rows: &[Vec<f64>], n: usize, d: usize) -> Checked<()> {
    if n == 0
        || d == 0
        || rows.len() != n
        || rows
            .iter()
            .any(|row| row.len() != d || row.iter().any(|x| !x.is_finite()))
    {
        return Err("Expected one finite vector per body with a common positive dimension");
    }
    Ok(())
}

fn check_system(m: &[f64], q: &[Vec<f64>], v: &[Vec<f64>]) -> Checked<()> {
    let d = q.first().map_or(0, Vec::len);
    if m.iter().any(|x| !x.is_finite() || *x <= 0.0) {
        return Err("Masses must be positive and finite");
    }
    check_rows(q, m.len(), d)?;
    check_rows(v, m.len(), d)
}

/// Sum equal and opposite pair forces over all i < j, or the specified undirected edges.
/// The callback returns force on i given (i,j,q[j]−q[i],v[j]−v[i]). Velocities are optional.
pub fn pair_forces(
    q: &[Vec<f64>],
    v: Option<&[Vec<f64>]>,
    mut pair: impl FnMut(usize, usize, &[f64], Option<&[f64]>) -> Checked<Vec<f64>>,
    edges: Option<&[(usize, usize)]>,
) -> Checked<Rows> {
    let n = q.len();
    let d = q.first().map_or(0, Vec::len);
    check_rows(q, n, d)?;
    if let Some(vel) = v {
        check_rows(vel, n, d)?;
    }
    let mut total = vec![vec![0.0; d]; n];
    let mut dr = vec![0.0; d];
    let mut dv = vec![0.0; d];
    let mut add_pair = |i: usize, j: usize| -> Checked<()> {
        for k in 0..d {
            dr[k] = finite(q[j][k] - q[i][k])?;
            if let Some(vel) = v {
                dv[k] = finite(vel[j][k] - vel[i][k])?;
            }
        }
        let f = pair(i, j, &dr, v.map(|_| dv.as_slice()))?;
        if f.len() != d {
            return Err("Pair force dimension differs from the state");
        }
        for (k, x) in f.into_iter().enumerate() {
            total[i][k] = finite(total[i][k] + x)?;
            total[j][k] = finite(total[j][k] - x)?;
        }
        Ok(())
    };
    if let Some(edges) = edges {
        let mut seen = HashSet::new();
        for &(i, j) in edges {
            if i >= n || j >= n || i == j {
                return Err("Expected two distinct body indices");
            }
            if !seen.insert((i.min(j), i.max(j))) {
                return Err("Repeated undirected edge");
            }
            add_pair(i, j)?;
        }
    } else {
        for i in 0..n {
            for j in i + 1..n {
                add_pair(i, j)?;
            }
        }
    }
    Ok(total)
}

fn acceleration(m: &[f64], mut forces: Rows, d: usize) -> Checked<Rows> {
    check_rows(&forces, m.len(), d)?;
    for (row, mass) in forces.iter_mut().zip(m) {
        for x in row {
            *x = finite(*x / mass)?;
        }
    }
    Ok(forces)
}

fn combine(a: &[Vec<f64>], h: f64, b: &[Vec<f64>]) -> Checked<Rows> {
    a.iter()
        .zip(b)
        .map(|(x, y)| x.iter().zip(y).map(|(u, v)| finite(u + h * v)).collect())
        .collect()
}

/// Return (dq/dt,dv/dt) with the callback force(t,q,v) providing one force per body.
pub fn nbody_derivative(
    m: &[f64],
    q: &[Vec<f64>],
    v: &[Vec<f64>],
    t: f64,
    mut force: impl FnMut(f64, &[Vec<f64>], &[Vec<f64>]) -> Checked<Rows>,
) -> Checked<(Rows, Rows)> {
    check_system(m, q, v)?;
    Ok((
        v.to_vec(),
        acceleration(m, force(finite(t)?, q, v)?, q[0].len())?,
    ))
}

/// Classical fourth-order Runge–Kutta for a general force(t,q,v).
pub fn nbody_rk4(
    m: &[f64],
    q: &[Vec<f64>],
    v: &[Vec<f64>],
    t: f64,
    dt: f64,
    mut force: impl FnMut(f64, &[Vec<f64>], &[Vec<f64>]) -> Checked<Rows>,
) -> Checked<(Rows, Rows)> {
    finite(t)?;
    if finite(dt)? == 0.0 {
        check_system(m, q, v)?;
        return Ok((q.to_vec(), v.to_vec()));
    }
    let mid = t + dt / 2.0;
    let end = finite(t + dt)?;
    if mid == t || mid == end {
        return Err("Time step is too small to resolve its midpoint");
    }
    let a = nbody_derivative(m, q, v, t, &mut force)?;
    let mut stage = |k: &(Rows, Rows), h: f64| {
        nbody_derivative(
            m,
            &combine(q, h, &k.0)?,
            &combine(v, h, &k.1)?,
            t + h,
            &mut force,
        )
    };
    let b = stage(&a, dt / 2.0)?;
    let c = stage(&b, dt / 2.0)?;
    let d = stage(&c, dt)?;
    let advance = |base: &[Vec<f64>], a: &Rows, b: &Rows, c: &Rows, d: &Rows| -> Checked<Rows> {
        let mut result = base.to_vec();
        for (i, row) in result.iter_mut().enumerate() {
            for (j, x) in row.iter_mut().enumerate() {
                *x = finite(
                    *x + dt * (a[i][j] / 6.0 + b[i][j] / 3.0 + c[i][j] / 3.0 + d[i][j] / 6.0),
                )?;
            }
        }
        Ok(result)
    };
    Ok((
        advance(q, &a.0, &b.0, &c.0, &d.0)?,
        advance(v, &a.1, &b.1, &c.1, &d.1)?,
    ))
}

/// Velocity Verlet for position-only force(q), evaluated before and after the drift.
pub fn nbody_verlet(
    m: &[f64],
    q: &[Vec<f64>],
    v: &[Vec<f64>],
    dt: f64,
    mut force: impl FnMut(&[Vec<f64>]) -> Checked<Rows>,
) -> Checked<(Rows, Rows)> {
    check_system(m, q, v)?;
    if dt == 0.0 {
        return Ok((q.to_vec(), v.to_vec()));
    }
    let half = finite(dt)? / 2.0;
    let mid = combine(v, half, &acceleration(m, force(q)?, q[0].len())?)?;
    let next = combine(q, dt, &mid)?;
    let end = combine(&mid, half, &acceleration(m, force(&next)?, q[0].len())?)?;
    Ok((next, end))
}

#[derive(Debug, Clone)]
pub struct Totals {
    pub kinetic: f64,
    pub centre: Vec<f64>,
    pub momentum: Vec<f64>,
    pub angular: Rows,
}

/// Kinetic energy, centre of mass, momentum and angular momentum about the origin.
pub fn nbody_totals(m: &[f64], q: &[Vec<f64>], v: &[Vec<f64>]) -> Checked<Totals> {
    check_system(m, q, v)?;
    let d = q[0].len();
    let scale = m.iter().copied().fold(0.0, f64::max);
    let weight = m.iter().map(|x| x / scale).sum::<f64>();
    let mut kinetic = 0.0;
    let mut centre = vec![0.0; d];
    let mut momentum = vec![0.0; d];
    let mut angular = vec![vec![0.0; d]; d];
    let mut p = vec![0.0; d];
    for (i, &mass) in m.iter().enumerate() {
        let fraction = (mass / scale) / weight;
        for a in 0..d {
            p[a] = finite(mass * v[i][a])?;
            kinetic = finite(kinetic + p[a] * (v[i][a] / 2.0))?;
            centre[a] = finite(centre[a] + fraction * q[i][a])?;
            momentum[a] = finite(momentum[a] + p[a])?;
            for b in 0..a {
                angular[b][a] = finite(angular[b][a] + (q[i][b] * p[a] - q[i][a] * p[b]))?;
                angular[a][b] = -angular[b][a];
            }
        }
    }
    Ok(Totals {
        kinetic,
        centre,
        momentum,
        angular,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn totals() {
        let z = nbody_totals(
            &[2.0, 3.0],
            &[vec![1.0, 2.0, -1.0], vec![3.0, -1.0, 2.0]],
            &[vec![2.0, -1.0, 3.0], vec![-1.0, 4.0, 2.0]],
        )
        .unwrap();
        assert_eq!(z.kinetic, 45.5);
        for (x, expected) in z.centre.iter().zip([2.2, 0.2, 0.8]) {
            assert!((x - expected).abs() < 1e-13);
        }
        assert_eq!(z.momentum, [1.0, 10.0, 12.0]);
        assert_eq!(
            z.angular,
            [[0.0, 23.0, 34.0], [-23.0, 0.0, -20.0], [-34.0, 20.0, 0.0]]
        );
    }

    fn elastic(_: usize, _: usize, dr: &[f64], _: Option<&[f64]>) -> Checked<Vec<f64>> {
        Ok(dr.to_vec())
    }

    #[test]
    fn pair_sums_and_mass_division() {
        let q = vec![vec![0.0, 0.0], vec![2.0, 0.0], vec![0.0, 3.0]];
        let v = vec![vec![1.0, 2.0], vec![4.0, -1.0], vec![-1.0, 3.0]];
        // The sum at i is sum_j (q_j + v_j) − 3(q_i + v_i).
        let f = pair_forces(
            &q,
            Some(&v),
            |_, _, dr, dv| Ok(dr.iter().zip(dv.unwrap()).map(|(x, y)| x + y).collect()),
            None,
        )
        .unwrap();
        assert_eq!(f, [[3.0, 1.0], [-12.0, 10.0], [9.0, -11.0]]);
        let (dq, dv) =
            nbody_derivative(&[1.0, 2.0, 3.0], &q, &v, 0.0, |_, _, _| Ok(f.clone())).unwrap();
        assert_eq!(dq, v);
        assert_eq!(dv, [[3.0, 1.0], [-6.0, 5.0], [3.0, -11.0 / 3.0]]);
        let sparse = pair_forces(&q, None, elastic, Some(&[(1, 0), (2, 0)])).unwrap();
        assert_eq!(sparse, [[2.0, 3.0], [-2.0, 0.0], [0.0, -3.0]]);
        assert_eq!(
            pair_forces(&q, None, elastic, Some(&[])).unwrap(),
            [[0.0; 2]; 3]
        );
    }

    #[test]
    fn time_dependent_drag() {
        // q=t², v=2t solve q″=2+2t−v.
        let mut times = vec![];
        let (q, v) = nbody_rk4(&[2.0], &[vec![1.0]], &[vec![2.0]], 1.0, 0.5, |t, _, u| {
            times.push(t);
            Ok(vec![vec![2.0 * (2.0 + 2.0 * t - u[0][0])]])
        })
        .unwrap();
        assert_eq!(times, [1.0, 1.25, 1.25, 1.5]);
        assert!((q[0][0] - 2.25).abs() < 1e-13);
        assert!((v[0][0] - 3.0).abs() < 1e-13);
    }

    #[test]
    fn verlet_reversal() {
        let spring = |q: &[Vec<f64>]| Ok(vec![vec![-q[0][0]]]);
        let (q, v) = nbody_verlet(&[1.0], &[vec![1.0]], &[vec![0.0]], 0.1, spring).unwrap();
        assert!((q[0][0] - 0.995).abs() < 1e-13);
        assert!((v[0][0] + 0.09975).abs() < 1e-13);
        let (q, v) = nbody_verlet(&[1.0], &q, &v, -0.1, spring).unwrap();
        assert!((q[0][0] - 1.0).abs() < 1e-13);
        assert!(v[0][0].abs() < 1e-13);
    }

    #[test]
    fn invalid_inputs_and_zero_steps() {
        let q = vec![vec![1.0], vec![2.0]];
        let m = [1.0, 2.0];
        for edges in [vec![(0, 1), (1, 0)], vec![(1, 1)], vec![(0, 2)]] {
            assert!(pair_forces(&q, None, elastic, Some(&edges)).is_err());
        }
        assert!(pair_forces(&q, None, |_, _, _, _| Ok(vec![f64::INFINITY]), None).is_err());
        assert!(nbody_derivative(&m, &q, &q, 0.0, |_, _, _| Ok(vec![])).is_err());
        assert!(nbody_rk4(&m, &q, &q, 1e30, 1.0, |_, _, _| panic!()).is_err());
        assert!(nbody_verlet(&[0.0, 2.0], &q, &q, 0.0, |_| panic!()).is_err());
        assert_eq!(nbody_verlet(&m, &q, &q, 0.0, |_| panic!()).unwrap().0, q);
        assert_eq!(
            nbody_rk4(&m, &q, &q, 1.0, 0.0, |_, _, _| panic!())
                .unwrap()
                .1,
            q
        );
    }
}
