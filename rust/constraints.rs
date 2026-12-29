//! Fixed distances in Cartesian coordinates. See docs/constraints.md.
use std::collections::HashSet;
type Checked<T> = Result<T, &'static str>;
pub type Rows = Vec<Vec<f64>>;
pub type Bond = (usize, usize, f64);
type Link = (usize, usize, f64, Vec<f64>, f64, f64);

fn finite(x: f64) -> Checked<f64> {
    x.is_finite().then_some(x).ok_or("Expected a finite number")
}
fn check(x: &[Vec<f64>], n: usize, d: usize) -> Checked<()> {
    if n == 0
        || d == 0
        || x.len() != n
        || x.iter()
            .any(|row| row.len() != d || row.iter().any(|v| !v.is_finite()))
    {
        return Err("Expected a finite nonempty matrix of the specified shape");
    }
    Ok(())
}
fn dot(a: &[f64], b: &[f64]) -> Checked<f64> {
    finite(a.iter().zip(b).map(|(x, y)| x * y).sum())
}
fn direction(q: &[Vec<f64>], i: usize, j: usize, l: f64) -> Checked<Vec<f64>> {
    q[i].iter()
        .zip(&q[j])
        .map(|(x, y)| finite((x - y) / l))
        .collect()
}
fn prepare(m: &[f64], q: &[Vec<f64>], bonds: &[Bond]) -> Checked<Vec<Link>> {
    check(q, m.len(), q.first().map_or(0, Vec::len))?;
    if m.iter().any(|x| !x.is_finite() || *x <= 0.0) {
        return Err("Expected positive masses");
    }
    let mut seen = HashSet::new();
    let mut links = vec![];
    for &(i, j, l) in bonds {
        if i == j
            || i >= m.len()
            || j >= m.len()
            || !seen.insert((i.min(j), i.max(j)))
            || finite(l)? <= 0.0
        {
            return Err("Invalid or duplicate bond");
        }
        let d = direction(q, i, j, l)?;
        if (dot(&d, &d)? - 1.0).abs() > 1e-10 {
            return Err("Initial bond length violated");
        }
        let scale = m[i].max(m[j]);
        let (a, b) = (m[j] / scale, m[i] / scale);
        links.push((i, j, l, d, a / (a + b), b / (a + b)));
    }
    Ok(links)
}

// Sequential mass-weighted corrections. A complete sweep must pass without changes.
fn project(x: &mut Rows, links: &[Link], velocity: bool, check_only: bool) -> Checked<()> {
    for _ in 0..128 {
        let mut done = true;
        for &(i, j, l, ref d, a, b) in links {
            let r = direction(x, i, j, if velocity { 1.0 } else { l })?;
            let along = dot(&r, d)?;
            if !velocity && along <= 1e-12 {
                return Err("Bond rotated too far. Reduce the step");
            }
            let err = if velocity { -along } else { 1.0 - dot(&r, &r)? };
            let scale = if velocity {
                r.iter().fold(1.0_f64, |s, x| s.max(x.abs()))
            } else {
                1.0
            };
            if err.abs() <= (if check_only { 1e-10 } else { 1e-12 }) * scale {
                continue;
            }
            if check_only {
                return Err("Initial velocities must be tangent to the bonds");
            }
            done = false;
            let factor = if velocity {
                err / dot(d, d)?
            } else {
                l * err / (2.0 * along)
            };
            for (k, y) in d.iter().enumerate() {
                let delta = factor * y;
                x[i][k] = finite(x[i][k] + a * delta)?;
                x[j][k] = finite(x[j][k] - b * delta)?;
            }
        }
        if done {
            return Ok(());
        }
    }
    Err("Constraint projection did not converge")
}

/// Correct trial positions along the mass-weighted bond directions at q.
pub fn shake(m: &[f64], q: &[Vec<f64>], trial: &[Vec<f64>], bonds: &[Bond]) -> Checked<Rows> {
    let links = prepare(m, q, bonds)?;
    check(trial, m.len(), q[0].len())?;
    let mut result = trial.to_vec();
    project(&mut result, &links, false, false)?;
    Ok(result)
}

/// Constrained Verlet step for position-only force(q), one body per row.
pub fn rattle(
    m: &[f64],
    q: &[Vec<f64>],
    v: &[Vec<f64>],
    h: f64,
    mut force: impl FnMut(&[Vec<f64>]) -> Checked<Rows>,
    bonds: &[Bond],
) -> Checked<(Rows, Rows)> {
    let links = prepare(m, q, bonds)?;
    let d = q[0].len();
    check(v, m.len(), d)?;
    let mut mid = v.to_vec();
    project(&mut mid, &links, true, true)?;
    if finite(h)? == 0.0 {
        return Ok((q.to_vec(), mid));
    }
    let mut kick = |x: &[Vec<f64>], u: &mut Rows| -> Checked<()> {
        let f = force(x)?;
        check(&f, m.len(), d)?;
        for i in 0..m.len() {
            for k in 0..d {
                u[i][k] = finite(u[i][k] + h / 2.0 * (f[i][k] / m[i]))?;
            }
        }
        Ok(())
    };
    kick(q, &mut mid)?;
    let mut trial = q.to_vec();
    for i in 0..m.len() {
        for k in 0..d {
            trial[i][k] = finite(q[i][k] + h * mid[i][k])?;
        }
    }
    let mut next = trial.clone();
    project(&mut next, &links, false, false)?;
    for i in 0..m.len() {
        for k in 0..d {
            mid[i][k] = finite(mid[i][k] + (next[i][k] - trial[i][k]) / h)?;
        }
    }
    kick(&next, &mut mid)?;
    project(&mut mid, &prepare(m, &next, bonds)?, true, false)?;
    Ok((next, mid))
}

#[cfg(test)]
mod tests {
    use super::*;
    const BONDS: [Bond; 1] = [(0, 1, 1.0)];
    const M: [f64; 2] = [1.0, 1.0];
    fn zero(_: &[Vec<f64>]) -> Checked<Rows> {
        Ok(vec![vec![0.0; 2]; 2])
    }
    fn near(a: f64, b: f64) {
        assert!((a - b).abs() < 1e-11);
    }
    #[test]
    fn weighted_and_coupled() {
        let x = shake(
            &[1.0, 2.0],
            &[vec![0.0], vec![1.0]],
            &[vec![0.0], vec![1.3]],
            &BONDS,
        )
        .unwrap();
        near(x[0][0], 0.2);
        near(x[1][0], 1.2);
        let y = shake(
            &[1.0; 3],
            &[vec![0.0], vec![1.0], vec![2.0]],
            &[vec![0.0], vec![1.0], vec![3.0]],
            &[(0, 1, 1.0), (1, 2, 1.0)],
        )
        .unwrap();
        for (i, row) in y.iter().enumerate() {
            near(row[0], i as f64 + 1.0 / 3.0);
        }
    }
    #[test]
    fn rotation_and_reversal() {
        let q = [vec![-0.5, 0.0], vec![0.5, 0.0]];
        let v = [vec![0.0, -0.5], vec![0.0, 0.5]];
        let (x, u) = rattle(&M, &q, &v, 0.2, zero, &BONDS).unwrap();
        near(x[1][0], 0.96_f64.sqrt() / 2.0);
        near(u[1][0], -0.1);
        near(u[1][1], 0.96_f64.sqrt() / 2.0);
        let (x, u) = rattle(&M, &x, &u, -0.2, zero, &BONDS).unwrap();
        for i in 0..2 {
            for k in 0..2 {
                near(x[i][k], q[i][k]);
                near(u[i][k], v[i][k]);
            }
        }
    }
    #[test]
    fn rejects_invalid_data() {
        let q = [vec![-0.5, 0.0], vec![0.5, 0.0]];
        let v = [vec![0.0, -0.5], vec![0.0, 0.5]];
        assert!(rattle(&M, &q, &q, 0.1, zero, &BONDS).is_err());
        assert!(rattle(&M, &q, &v, 2.0, zero, &BONDS).is_err());
        assert!(shake(&M, &q, &q, &[(0, 1, 1.0), (1, 0, 1.0)]).is_err());
        assert!(shake(&M, &q, &q, &[(0, 1, 2.0)]).is_err());
    }
}
