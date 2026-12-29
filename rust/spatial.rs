//! Barnes–Hut, cutoff neighbour pairs and a direct Hermite step. See docs/spatial.md.
use std::collections::HashMap;
#[path = "forces.rs"]
pub mod forces;
#[path = "nbody.rs"]
pub mod nbody;
use self::nbody::Rows;
type Checked<T> = Result<T, &'static str>;

fn finite(x: f64) -> Checked<f64> {
    x.is_finite().then_some(x).ok_or("Expected a finite number")
}

fn dimension(q: &[Vec<f64>]) -> Checked<usize> {
    let d = q.first().map_or(0, Vec::len);
    if !(1..=3).contains(&d)
        || q.iter()
            .any(|x| x.len() != d || x.iter().any(|z| !z.is_finite()))
    {
        return Err("Expected one to three finite coordinates per body");
    }
    Ok(d)
}

fn system(m: &[f64], q: &[Vec<f64>], g: f64, eps: f64) -> Checked<usize> {
    if m.len() != q.len()
        || m.iter().any(|x| !x.is_finite() || *x <= 0.)
        || finite(g)? <= 0.
        || finite(eps)? < 0.
    {
        return Err("Expected positive masses and G and non-negative softening");
    }
    dimension(q)
}
fn difference(x: &[f64], y: &[f64]) -> Vec<f64> {
    x.iter().zip(y).map(|(a, b)| a - b).collect()
}
fn norm(x: &[f64]) -> f64 {
    x.iter().copied().fold(0., f64::hypot)
}

enum Node {
    Leaf(Vec<usize>),
    Branch {
        lo: Vec<f64>,
        hi: Vec<f64>,
        width: f64,
        mass: f64,
        centre: Vec<f64>,
        children: Vec<Node>,
    },
}

struct Tree<'a> {
    q: &'a [Vec<f64>],
    m: &'a [f64],
    g: f64,
    eps: f64,
    theta: f64,
}

impl Tree<'_> {
    fn build(&self, ids: Vec<usize>, depth: usize) -> Checked<Node> {
        let mut lo = self.q[ids[0]].clone();
        let mut hi = lo.clone();
        for &i in &ids {
            for (k, &x) in self.q[i].iter().enumerate() {
                lo[k] = lo[k].min(x);
                hi[k] = hi[k].max(x);
            }
        }
        let span = difference(&hi, &lo);
        let width = finite(span.iter().copied().fold(0., f64::max))?;
        if width == 0. || depth == 64 {
            return Ok(Node::Leaf(ids));
        }
        let mut bins = vec![Vec::new(); 1 << lo.len()];
        for &i in &ids {
            let mut code = 0;
            for (k, &x) in self.q[i].iter().enumerate() {
                if x >= lo[k] + span[k] / 2. {
                    code |= 1 << k;
                }
            }
            bins[code].push(i);
        }
        if bins.iter().any(|b| b.len() == ids.len()) {
            return Ok(Node::Leaf(ids));
        }
        let mass = finite(ids.iter().map(|&i| self.m[i]).sum())?;
        let centre = (0..lo.len())
            .map(|k| finite(ids.iter().map(|&i| self.m[i] / mass * self.q[i][k]).sum()))
            .collect::<Checked<_>>()?;
        let children = bins
            .into_iter()
            .filter(|b| !b.is_empty())
            .map(|b| self.build(b, depth + 1))
            .collect::<Checked<_>>()?;
        Ok(Node::Branch {
            lo,
            hi,
            width,
            mass,
            centre,
            children,
        })
    }

    fn visit(&self, node: &Node, i: usize, total: &mut [f64]) -> Checked<()> {
        let x = &self.q[i];
        let mut add = |dr: &[f64], mass: f64| -> Checked<()> {
            let force = forces::gravity(dr, self.g, self.m[i], mass, self.eps)?.force;
            for (v, f) in total.iter_mut().zip(force) {
                *v = finite(*v + f)?;
            }
            Ok(())
        };
        match node {
            Node::Leaf(ids) => {
                for &j in ids {
                    if i != j {
                        add(&difference(&self.q[j], x), self.m[j])?;
                    }
                }
            }
            Node::Branch {
                lo,
                hi,
                width,
                mass,
                centre,
                children,
            } => {
                let inside = (0..x.len()).all(|k| lo[k] <= x[k] && x[k] <= hi[k]);
                let dr = difference(centre, x);
                if !inside && *width < self.theta * norm(&dr) {
                    add(&dr, *mass)?;
                } else {
                    for child in children {
                        self.visit(child, i, total)?;
                    }
                }
            }
        }
        Ok(())
    }
}

/// Monopole force rows. The exact limit theta=0 uses the direct pair sum.
pub fn barnes_hut_forces(m: &[f64], q: &[Vec<f64>], g: f64, eps: f64, theta: f64) -> Checked<Rows> {
    let d = system(m, q, g, eps)?;
    if finite(theta)? < 0. {
        return Err("Expected non-negative opening angle");
    }
    if theta == 0. {
        return nbody::pair_forces(
            q,
            None,
            |i, j, dr, _| Ok(forces::gravity(dr, g, m[i], m[j], eps)?.force),
            None,
        );
    }
    let tree = Tree {
        q,
        m,
        g,
        eps,
        theta,
    };
    let root = tree.build((0..q.len()).collect(), 0)?;
    let mut result = vec![vec![0.; d]; q.len()];
    for (i, row) in result.iter_mut().enumerate() {
        tree.visit(&root, i, row)?;
    }
    Ok(result)
}

/// Unique i < j edges inside or on the cutoff sphere, for pair_forces.
pub fn cutoff_pairs(q: &[Vec<f64>], cutoff: f64) -> Checked<Vec<(usize, usize)>> {
    let d = dimension(q)?;
    if finite(cutoff)? <= 0. {
        return Err("Expected a positive cutoff");
    }
    let mut grid: HashMap<[i64; 3], Vec<usize>> = HashMap::new();
    let mut pairs = Vec::new();
    for (j, x) in q.iter().enumerate() {
        let mut cell = [0; 3];
        for k in 0..d {
            let index = (x[k] / cutoff / 2.).floor();
            if index.abs() >= 2_f64.powi(51) {
                return Err("Re-centre coordinates before binning");
            }
            cell[k] = index as i64;
        }
        for mut offset in 0..3_usize.pow(d as u32) {
            let mut key = cell;
            for index in &mut key[..d] {
                *index += (offset % 3) as i64 - 1;
                offset /= 3;
            }
            if let Some(group) = grid.get(&key) {
                for &i in group {
                    if norm(&difference(x, &q[i])) <= cutoff {
                        pairs.push((i, j));
                    }
                }
            }
        }
        grid.entry(cell).or_default().push(j);
    }
    pairs.sort_unstable();
    Ok(pairs)
}

fn rates(m: &[f64], q: &[Vec<f64>], v: &[Vec<f64>], g: f64, eps: f64) -> Checked<(Rows, Rows)> {
    let mut a = vec![vec![0.; q[0].len()]; q.len()];
    let mut jerk = a.clone();
    for i in 0..q.len() {
        for j in i + 1..q.len() {
            let dr = difference(&q[j], &q[i]);
            let dv = difference(&v[j], &v[i]);
            let r = finite(norm(&dr).hypot(eps))?;
            if r == 0. {
                return Err("Unsoftened coincidence");
            }
            let slope = 3. * dr.iter().zip(&dv).map(|(x, y)| (x / r) * y).sum::<f64>();
            for (body, scale) in [(i, m[j]), (j, -m[i])] {
                let factor = g / r * scale / r;
                for k in 0..dr.len() {
                    let u = dr[k] / r;
                    a[body][k] = finite(a[body][k] + factor * u)?;
                    jerk[body][k] = finite(jerk[body][k] + factor * ((dv[k] - u * slope) / r))?;
                }
            }
        }
    }
    Ok((a, jerk))
}

/// Return (positions, velocities) after a direct fourth-order gravitational Hermite step.
pub fn gravity_hermite_step(
    m: &[f64],
    q: &[Vec<f64>],
    v: &[Vec<f64>],
    h: f64,
    g: f64,
    eps: f64,
) -> Checked<(Rows, Rows)> {
    let d = system(m, q, g, eps)?;
    if v.len() != q.len() || dimension(v)? != d {
        return Err("Velocity dimensions must match positions");
    }
    if finite(h)? == 0. {
        return Ok((q.to_vec(), v.to_vec()));
    }
    let rows = |f: &dyn Fn(usize, usize) -> f64| -> Checked<Rows> {
        (0..q.len())
            .map(|i| (0..d).map(|k| finite(f(i, k))).collect())
            .collect()
    };
    let (a, j) = rates(m, q, v, g, eps)?;
    let qp = rows(&|i, k| q[i][k] + h * (v[i][k] + h * (a[i][k] / 2. + h * j[i][k] / 6.)))?;
    let vp = rows(&|i, k| v[i][k] + h * (a[i][k] + h * j[i][k] / 2.))?;
    let (b, l) = rates(m, &qp, &vp, g, eps)?;
    let after =
        rows(&|i, k| v[i][k] + h * ((a[i][k] + b[i][k]) / 2. + h * (j[i][k] - l[i][k]) / 12.))?;
    let position =
        rows(&|i, k| q[i][k] + h * ((v[i][k] + after[i][k]) / 2. + h * (a[i][k] - b[i][k]) / 12.))?;
    Ok((position, after))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tree() {
        let m = [1., 2., 3., 4.];
        let q: Rows = [0., 1., 10., 11.].iter().map(|&x| vec![x, 0.]).collect();
        let reference = nbody::pair_forces(
            &q,
            None,
            |i, j, dr, _| Ok(forces::gravity(dr, 1., m[i], m[j], 1.)?.force),
            None,
        )
        .unwrap();
        assert_eq!(barnes_hut_forces(&m, &q, 1., 1., 0.).unwrap(), reference);
        let opened = barnes_hut_forces(&m, &q, 1., 1., 0.01).unwrap();
        for (x, y) in opened.iter().zip(reference) {
            assert!(norm(&difference(x, &y)) < 1e-13);
        }
        let f = barnes_hut_forces(&m, &q, 1., 0., 100.).unwrap();
        assert!((f[0][0] - (2. + 7. / (74_f64 / 7.).powi(2))).abs() < 1e-13);
        assert_eq!(
            barnes_hut_forces(&[1.], &[vec![2., 3., 4.]], 1., 0., 0.5).unwrap(),
            [vec![0.; 3]]
        );
        let same = vec![vec![0.]; 2];
        assert_eq!(
            barnes_hut_forces(&[1., 1.], &same, 1., 1., 0.5).unwrap(),
            same
        );
        assert!(barnes_hut_forces(&[1., 1.], &same, 1., 0., 0.5).is_err());
        assert!(barnes_hut_forces(&m, &q, 1., 0., -1.).is_err());
    }

    #[test]
    fn cutoff_grid() {
        for d in 1..=3 {
            let q: Rows = (0..40)
                .map(|i| {
                    [
                        (i % 13) as f64 - 6.,
                        (i * 3 % 9) as f64 - 4.,
                        (i % 2) as f64,
                    ][..d]
                        .to_vec()
                })
                .collect();
            let mut direct = vec![];
            for i in 0..40 {
                for j in i + 1..40 {
                    if norm(&difference(&q[i], &q[j])) <= 1. {
                        direct.push((i, j));
                    }
                }
            }
            assert_eq!(cutoff_pairs(&q, 1.).unwrap(), direct);
            assert!(cutoff_pairs(&q, 0.).is_err());
        }
    }

    #[test]
    fn hermite_orbits() {
        fn error(n: usize, eps: f64) -> f64 {
            let w = (1. + eps * eps).powf(-0.75);
            let mut state = (
                vec![vec![0.5, 0.], vec![-0.5, 0.]],
                vec![vec![0., w / 2.], vec![0., -w / 2.]],
            );
            for _ in 0..n {
                state =
                    gravity_hermite_step(&[0.5, 0.5], &state.0, &state.1, 1. / n as f64, 1., eps)
                        .unwrap();
            }
            norm(&difference(&state.0[0], &[w.cos() / 2., w.sin() / 2.]))
        }
        for eps in [0., 0.5] {
            let fine = error(40, eps);
            assert!(fine < 1.5e-9);
            assert!((error(20, eps) / fine - 16.).abs() < 1.);
        }
        let same = vec![vec![0.]; 2];
        assert!(gravity_hermite_step(&[1., 1.], &same, &same, 0.1, 1., 0.).is_err());
    }
}
