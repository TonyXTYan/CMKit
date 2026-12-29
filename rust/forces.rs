// Pair force on i for dr = q[j] - q[i]. See docs/forces.md.
type Checked<T> = Result<T, &'static str>;

#[derive(Debug)]
pub struct Interaction {
    pub force: Vec<f64>,
    pub energy: f64,
}

fn finite(x: f64) -> Checked<f64> {
    if x.is_finite() {
        Ok(x)
    } else {
        Err("Expected a finite number")
    }
}

fn positive(x: f64) -> Checked<f64> {
    if finite(x)? > 0.0 {
        Ok(x)
    } else {
        Err("Expected a positive number")
    }
}

fn nonnegative(x: f64) -> Checked<f64> {
    if finite(x)? >= 0.0 {
        Ok(x)
    } else {
        Err("Expected a non-negative number")
    }
}

fn norm(x: &[f64]) -> Checked<f64> {
    if x.is_empty() {
        return Err("Expected a non-empty vector");
    }
    finite(x.iter().copied().fold(0.0, f64::hypot))
}

fn radial(x: &[f64], r: f64, slope: f64, energy: f64) -> Checked<Interaction> {
    finite(slope)?;
    if r == 0.0 && slope != 0.0 {
        return Err("Undefined force direction at coincidence");
    }
    let force = x
        .iter()
        .map(|u| finite(if r == 0.0 { 0.0 } else { (u / r) * slope }))
        .collect::<Checked<_>>()?;
    Ok(Interaction {
        force,
        energy: finite(energy)?,
    })
}

/// Newtonian gravity. Use eps = 0 for the unsoftened force.
pub fn gravity(dr: &[f64], g: f64, mi: f64, mj: f64, eps: f64) -> Checked<Interaction> {
    let r = positive(norm(dr)?.hypot(nonnegative(eps)?))?;
    let energy = -(positive(g)? / r) * positive(mi)? * positive(mj)?;
    radial(dr, r, -energy / r, energy)
}

pub fn coulomb(dr: &[f64], k: f64, qi: f64, qj: f64) -> Checked<Interaction> {
    let r = positive(norm(dr)?)?;
    let energy = positive(k)? * finite(qi)? * finite(qj)? / r;
    radial(dr, r, -energy / r, energy)
}

/// Linear and cubic tension at extension r - rest.
pub fn spring(dr: &[f64], k: f64, rest: f64, cubic: f64) -> Checked<Interaction> {
    let r = norm(dr)?;
    let d = r - nonnegative(rest)?;
    let extra = nonnegative(cubic)? * d * d;
    radial(
        dr,
        r,
        (positive(k)? + extra) * d,
        (k / 2.0 + extra / 4.0) * d * d,
    )
}

pub fn lennard_jones(dr: &[f64], epsilon: f64, sigma: f64) -> Checked<Interaction> {
    let r = positive(norm(dr)?)?;
    let z = (positive(sigma)? / r).powi(6);
    let c = 4.0 * positive(epsilon)? * z;
    radial(dr, r, 6.0 * c * (1.0 - 2.0 * z) / r, c * (z - 1.0))
}

pub fn morse(dr: &[f64], depth: f64, width: f64, rest: f64) -> Checked<Interaction> {
    let r = positive(norm(dr)?)?;
    let z = (-positive(width)? * (r - positive(rest)?)).exp();
    let c = positive(depth)? * z;
    radial(dr, r, 2.0 * width * c * (1.0 - z), c * (z - 2.0))
}

pub fn uniform_force(mass: f64, acceleration: &[f64]) -> Checked<Vec<f64>> {
    positive(mass)?;
    if acceleration.is_empty() {
        return Err("Expected a non-empty acceleration");
    }
    acceleration.iter().map(|a| finite(mass * a)).collect()
}

/// v is relative to the medium.
pub fn drag(v: &[f64], linear: f64, quadratic: f64) -> Checked<Vec<f64>> {
    let c = -nonnegative(linear)? - nonnegative(quadratic)? * norm(v)?;
    v.iter().map(|u| finite(c * u)).collect()
}

pub fn lorentz(v: &[f64], charge: f64, electric: &[f64], magnetic: &[f64]) -> Checked<Vec<f64>> {
    match (v, electric, magnetic) {
        ([a, b, c], [x, y, z], [u, w, s]) => {
            [x + b * s - c * w, y + c * u - a * s, z + a * w - b * u]
                .iter()
                .map(|f| finite(charge * f))
                .collect()
        }
        _ => Err("Expected three-dimensional vectors"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn close(a: f64, b: f64) {
        assert!((a - b).abs() < 1e-12, "{} versus {}", a, b);
    }
    #[test]
    fn signed_radial_laws() {
        let g = gravity(&[3., 4.], 2., 3., 5., 0.).unwrap();
        close(g.force[0], 0.72);
        close(g.force[1], 0.96);
        close(g.energy, -6.);
        let e = coulomb(&[3., 4.], 2., 3., 5.).unwrap();
        close(e.force[0], -g.force[0]);
        close(e.energy, 6.);
        let s = spring(&[-3., 4.], 2., 3., 1.).unwrap();
        close(s.force[0], -7.2);
        close(s.energy, 8.);
        close(gravity(&[0.], 2., 3., 5., 2.).unwrap().energy, -15.);
    }
    #[test]
    fn molecular_and_external() {
        let lj = lennard_jones(&[2.], 3., 2.).unwrap();
        close(lj.force[0], -36.);
        close(lj.energy, 0.);
        let well = morse(&[2.], 3., 4., 2.).unwrap();
        close(well.force[0], 0.);
        close(well.energy, -3.);
        assert_eq!(drag(&[3., 4.], 2., 1.).unwrap(), vec![-21., -28.]);
        assert_eq!(uniform_force(2., &[-3., 1.]).unwrap(), vec![-6., 2.]);
        assert_eq!(
            lorentz(&[1., 0., 0.], -2., &[1., 0., 0.], &[0., 0., 3.]).unwrap(),
            vec![-2., 6., 0.]
        );
    }
    #[test]
    fn singular_and_invalid() {
        assert!(gravity(&[0.], 1., 1., 1., 0.).is_err());
        assert!(gravity(&[], 1., 1., 1., 1.).is_err());
        assert!(spring(&[0.], 1., 1., 0.).is_err());
        assert!(coulomb(&[1.], 1., f64::NAN, 2.).is_err());
        assert!(lorentz(&[1.], 1., &[0.], &[0.]).is_err());
        assert!(drag(&[1.], 0., -1.).is_err());
    }
}
