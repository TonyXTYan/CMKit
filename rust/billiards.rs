// Point particle in [−1,1]² with a central circular obstacle. SI units.
pub type State = [f64; 4];
const TOL: f64 = 64.0 * f64::EPSILON;

#[derive(Debug, Clone, Copy)]
pub struct Collision {
    pub time: f64,
    pub state: State,
    pub kind: &'static str,
}

fn finite(x: f64) -> Result<f64, &'static str> {
    if x.is_finite() {
        Ok(x)
    } else {
        Err("Expected a finite number")
    }
}

fn check([x, y, u, v]: State, radius: f64) -> Result<f64, &'static str> {
    let speed = finite(finite(u)?.hypot(finite(v)?))?;
    let q = finite(x)?.hypot(finite(y)?);
    if !(0.0..1.0).contains(&radius) || speed == 0.0 {
        return Err("Invalid radius or speed");
    }
    if x.abs() > 1.0 || y.abs() > 1.0 || q < radius * (1.0 - TOL) {
        return Err("Position outside the table");
    }
    if (x.abs() == 1.0 && x * u > 0.0)
        || (y.abs() == 1.0 && y * v > 0.0)
        || (q <= radius && x * (u / speed) + y * (v / speed) < -TOL * radius)
    {
        return Err("Boundary states must point into free space");
    }
    Ok(speed)
}

fn event(
    distance: f64,
    speed: f64,
    state: State,
    kind: &'static str,
) -> Result<Collision, &'static str> {
    let time = finite(distance / speed)?;
    if time <= 0.0 || !state.iter().all(|x| x.is_finite()) {
        return Err("Unresolvable collision");
    }
    Ok(Collision { time, state, kind })
}

/// First positive collision time, outgoing state and kind (disc, x, y, corner).
pub fn next_collision(state: State, radius: f64) -> Result<Collision, &'static str> {
    let speed = check(state, radius)?;
    let [x, y, u, v] = state;
    let (a, b) = (u / speed, v / speed);
    let dx = if a == 0.0 {
        f64::INFINITY
    } else {
        (a.signum() - x) / a
    };
    let dy = if b == 0.0 {
        f64::INFINITY
    } else {
        (b.signum() - y) / b
    };
    let wall = dx.min(dy);
    // Project the centre onto the ray. A tangent causes no impulse.
    let (p, offset) = (-x * a - y * b, y * a - x * b);
    if p > 0.0 && offset.abs() < radius * (1.0 - TOL) {
        let z = offset / radius;
        let c = ((1.0 - z) * (1.0 + z)).sqrt();
        let q = x.hypot(y);
        let distance = (q - radius) * ((q + radius) / (p + radius * c));
        if distance < wall {
            let (nx, ny) = (-c * a - z * b, -c * b + z * a);
            return event(
                distance,
                speed,
                [
                    radius * nx,
                    radius * ny,
                    speed * (a + 2.0 * c * nx),
                    speed * (b + 2.0 * c * ny),
                ],
                "disc",
            );
        }
    }
    let corner = (dx - dy).abs() <= TOL * wall.max(1.0);
    let (hx, hy) = (dx == wall || corner, dy == wall || corner);
    let outgoing = [
        if hx { a.signum() } else { x + wall * a },
        if hy { b.signum() } else { y + wall * b },
        if hx { -u } else { u },
        if hy { -v } else { v },
    ];
    event(
        wall,
        speed,
        outgoing,
        if corner {
            "corner"
        } else if hx {
            "x"
        } else {
            "y"
        },
    )
}

/// State after non-negative time, including impacts at the endpoint.
pub fn billiard_at(mut state: State, mut time: f64, radius: f64) -> Result<State, &'static str> {
    check(state, radius)?;
    if finite(time)? < 0.0 {
        return Err("Time must be non-negative");
    }
    let mut count = 0;
    while time > 0.0 {
        let hit = next_collision(state, radius)?;
        if time < hit.time * (1.0 - TOL) {
            let [x, y, u, v] = state;
            return Ok([x + time * u, y + time * v, u, v]);
        }
        if count >= 100000 || time - hit.time == time {
            return Err("Reduce the time interval");
        }
        state = hit.state;
        time -= hit.time;
        count += 1;
    }
    Ok(state)
}

/// Finite-time log separation growth in s⁻¹ at equal physical times.
pub fn billiard_sensitivity(
    state: State,
    nearby: State,
    time: f64,
    radius: f64,
) -> Result<f64, &'static str> {
    check(state, radius)?;
    check(nearby, radius)?;
    let distance = |x: State, y: State| {
        (x[0] - y[0])
            .hypot(x[1] - y[1])
            .hypot((x[2] - y[2]).hypot(x[3] - y[3]))
    };
    let initial = finite(distance(state, nearby))?;
    if initial == 0.0 || finite(time)? <= 0.0 {
        return Err("Need distinct states and positive time");
    }
    let end = distance(
        billiard_at(state, time, radius)?,
        billiard_at(nearby, time, radius)?,
    );
    finite((end.ln() - initial.ln()) / time)
}

#[cfg(test)]
mod tests {
    use super::*;
    const START: State = [-0.75, 0.3, 1.0, 0.0];
    const NEARBY: State = [-0.75, 0.3 + 1e-7, 1.0, 0.0];

    fn close(a: State, b: State) {
        for i in 0..4 {
            assert!((a[i] - b[i]).abs() < 1e-13);
        }
    }

    #[test]
    fn exact_trajectory() {
        // Normal (−4/5, 3/5), then top, left and bottom walls. See symbolic/billiards.py.
        let hit = next_collision(START, 0.5).unwrap();
        assert_eq!(hit.kind, "disc");
        assert!((hit.time - 0.35).abs() < 1e-13);
        close(hit.state, [-0.4, 0.3, -0.28, 0.96]);
        close(
            billiard_at(START, 4.0, 0.5).unwrap(),
            [-0.578, -0.196, 0.28, 0.96],
        );
    }

    #[test]
    fn boundaries() {
        assert_eq!(
            next_collision([-1.0, 0.5, 1.0, 0.0], 0.5).unwrap().kind,
            "x"
        );
        assert_eq!(next_collision([0.5, 0.0, 1.0, 0.0], 0.5).unwrap().time, 0.5);
        let x = [0.0, 0.0, 1.0, 1.0];
        assert_eq!(next_collision(x, 0.0).unwrap().kind, "corner");
        assert_eq!(billiard_at(x, 1.0, 0.0).unwrap(), [1.0, 1.0, -1.0, -1.0]);
    }

    #[test]
    fn speed_and_sensitivity() {
        let mut x = START;
        for _ in 0..1000 {
            x = next_collision(x, 0.5).unwrap().state;
            assert!((x[2].hypot(x[3]) - 1.0).abs() < 2e-12);
        }
        assert!(billiard_sensitivity(START, NEARBY, 8.0, 0.0).unwrap().abs() < 1e-13);
        assert!((billiard_sensitivity(START, NEARBY, 8.0, 0.5).unwrap() - 0.89429204).abs() < 1e-6);
    }

    #[test]
    fn invalid_inputs() {
        for z in [
            [0.0, 0.0, 1.0, 0.0],
            [1.0, 0.0, 1.0, 0.0],
            [0.5, 0.0, -1.0, 0.0],
            [1.0, 0.0, 0.0, 0.0],
            [1.0, 0.0, f64::INFINITY, 0.0],
        ] {
            assert!(next_collision(z, 0.5).is_err());
        }
        assert!(next_collision(START, 1.0).is_err());
        assert!(billiard_at(START, -1.0, 0.5).is_err());
        assert!(billiard_sensitivity(START, START, 8.0, 0.5).is_err());
    }
}
