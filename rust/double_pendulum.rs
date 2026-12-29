// Two point masses on massless rods. Both angles are measured from vertically down.
// State [θ1, θ2, ω1, ω2] in rad and rad/s, parameters [m1, m2, L1, L2, g] in SI.
use std::f64::consts::{PI, TAU};

pub type State = [f64; 4];
pub type Parameters = [f64; 5];

fn check(state: State, params: Parameters) -> Result<(), &'static str> {
    if !state.iter().all(|x| x.is_finite()) {
        return Err("Expected finite angles and angular velocities");
    }
    if !params.iter().all(|x| x.is_finite() && *x > 0.0) {
        return Err("Masses, lengths and gravity must be positive and finite");
    }
    Ok(())
}

fn finite(x: f64) -> Result<f64, &'static str> {
    if x.is_finite() {
        Ok(x)
    } else {
        Err("Non-finite step or result")
    }
}

/// Return [ω1, ω2, α1, α2] from the equations in docs/double-pendulum.md.
pub fn double_pendulum_derivative(state: State, params: Parameters) -> Result<State, &'static str> {
    check(state, params)?;
    let [a, b, w1, w2] = state;
    let [m1, m2, l1, l2, g] = params;
    let (s, c) = (a - b).sin_cos();
    let u = (-m1 * g * a.sin() - m2 * s * (g * b.cos() + l2 * w2 * w2 + c * l1 * w1 * w1))
        / (m1 + m2 * s * s);
    let v = -g * b.sin() + l1 * w1 * w1 * s - c * u;
    Ok([w1, w2, finite(u / l1)?, finite(v / l2)?])
}

/// One classical RK4 step of dt seconds, keeping the angles unwrapped.
pub fn double_pendulum_step(
    state: State,
    dt: f64,
    params: Parameters,
) -> Result<State, &'static str> {
    finite(dt)?;
    let shift = |k: State, h: f64| std::array::from_fn(|i| state[i] + h * k[i]);
    let k1 = double_pendulum_derivative(state, params)?;
    let k2 = double_pendulum_derivative(shift(k1, dt / 2.0), params)?;
    let k3 = double_pendulum_derivative(shift(k2, dt / 2.0), params)?;
    let k4 = double_pendulum_derivative(shift(k3, dt), params)?;
    let mut result = state;
    for i in 0..4 {
        result[i] = finite(state[i] + dt / 6.0 * (k1[i] + 2.0 * k2[i] + 2.0 * k3[i] + k4[i]))?;
    }
    Ok(result)
}

/// Total energy in joules with zero potential at the lowest configuration.
pub fn double_pendulum_energy(state: State, params: Parameters) -> Result<f64, &'static str> {
    check(state, params)?;
    let [a, b, w1, w2] = state;
    let [m1, m2, l1, l2, g] = params;
    let (v1, v2) = (l1 * w1, l2 * w2);
    let speed2 = (v1 + v2 * (a - b).cos()).hypot(v2 * (a - b).sin());
    let kinetic = (m1 * v1 * v1 + m2 * speed2 * speed2) / 2.0;
    let potential =
        2.0 * g * ((m1 + m2) * l1 * (a / 2.0).sin().powi(2) + m2 * l2 * (b / 2.0).sin().powi(2));
    finite(kinetic + potential)
}

fn wrap(angle: f64) -> f64 {
    let r = angle % TAU;
    if r.abs() <= PI {
        r
    } else {
        r - r.signum() * TAU
    }
}

/// Natural log growth rate of a finite perturbation in s⁻¹.
pub fn double_pendulum_sensitivity(
    mut state: State,
    mut nearby: State,
    dt: f64,
    steps: usize,
    params: Parameters,
) -> Result<f64, &'static str> {
    check(state, params)?;
    check(nearby, params)?;
    if finite(dt)? <= 0.0 || steps == 0 {
        return Err("Expected positive dt and a positive integer step count");
    }
    let duration = finite(dt * steps as f64)?;
    let [_, _, l1, l2, g] = params;
    let distance = |x: State, y: State| {
        let angles = wrap(x[0] - y[0]).hypot(wrap(x[1] - y[1]));
        let rates = ((l1 / g).sqrt() * (x[2] - y[2])).hypot((l2 / g).sqrt() * (x[3] - y[3]));
        finite(angles.hypot(rates))
    };
    let initial = distance(state, nearby)?;
    if initial == 0.0 {
        return Err("The initial states must be distinct modulo full turns");
    }
    for _ in 0..steps {
        state = double_pendulum_step(state, dt, params)?;
        nearby = double_pendulum_step(nearby, dt, params)?;
    }
    finite((distance(state, nearby)?.ln() - initial.ln()) / duration)
}

#[cfg(test)]
mod tests {
    use super::{
        double_pendulum_derivative as derivative, double_pendulum_energy as energy,
        double_pendulum_sensitivity as sensitivity, double_pendulum_step as step, Parameters,
        State, PI, TAU,
    };

    const P: Parameters = [1.0, 2.0, 1.0, 0.75, 9.81];
    const START: State = [2.0, 1.0, 0.3, -0.2];
    const NEARBY: State = [2.0 + 1e-7, 1.0, 0.3, -0.2];

    #[test]
    fn right_angle() {
        // The cross term vanishes in both inertia and kinetic energy.
        let x = [PI / 2.0, 0.0, 2.0, -1.0];
        let [w1, w2, a1, a2] = derivative(x, P).unwrap();
        assert_eq!([w1, w2], [2.0, -1.0]);
        assert!((a1 + 9.81 + 2.0 * 0.75 / 3.0).abs() < 1e-13);
        assert!((a2 - 4.0 / 0.75).abs() < 1e-13);
        assert!((energy(x, P).unwrap() - (6.0 + 0.75 * 0.75 + 3.0 * 9.81)).abs() < 1e-13);
    }

    #[test]
    fn energy_drift() {
        let mut x = START;
        let initial = energy(x, P).unwrap();
        for _ in 0..3200 {
            x = step(x, 0.0025, P).unwrap();
            assert!((energy(x, P).unwrap() / initial - 1.0).abs() < 1e-6);
        }
    }

    #[test]
    fn growth_and_step_halving() {
        let rate = sensitivity(START, NEARBY, 0.0025, 3200, P).unwrap();
        let fine = sensitivity(START, NEARBY, 0.00125, 6400, P).unwrap();
        assert!((rate - fine).abs() < 1e-6);
        assert!((fine - 1.028111).abs() < 1e-6);
    }

    #[test]
    fn wrapping_and_invalid_inputs() {
        let x = [0.0; 4];
        let a = sensitivity(x, [-0.001, 0.0, 0.0, 0.0], 0.01, 20, P).unwrap();
        let b = sensitivity(x, [TAU - 0.001, 0.0, 0.0, 0.0], 0.01, 20, P).unwrap();
        assert!((a - b).abs() < 1e-9);
        assert!(sensitivity(x, [TAU, 0.0, 0.0, 0.0], 0.01, 20, P).is_err());
        assert!(sensitivity(START, NEARBY, 0.01, 0, P).is_err());
        assert!(step(START, f64::NAN, P).is_err());
        assert!(derivative(START, [1.0, 1.0, 0.0, 1.0, 1.0]).is_err());
    }
}
