import Std

/- Exact identities behind js/planar.js, js/planar-solver.js and js/light-rays.js. A row of a joint or a contact has the
   directions J and the inverse masses w. `mass` is 1/(J w Jᵀ), and a push p along the row changes a velocity by w J p. -/
namespace CMKit.Planar
open Lean.Grind
variable {K : Type} [Field K]

-- A push of −mass·(rate − wish) leaves the row with the rate that was wished for.
theorem push_hits (rate wish s : K) (ok : s ≠ 0) : rate + s*(-(1/s)*(rate - wish)) = wish := by
  have h := Field.mul_inv_cancel ok
  grind

-- An impact with bounce e: the contact opens with e times the speed with which it closed.
theorem impact_opens (rate e s : K) (ok : s ≠ 0) : rate + s*((1/s)*(1+e)*(-rate)) = -e*rate := by
  have h := Field.mul_inv_cancel ok
  grind

-- Equal and opposite pushes at one place keep momentum, and angular momentum about any point.
theorem push_keeps_momentum (m1 m2 u1 u2 p : K) (h1 : m1 ≠ 0) (h2 : m2 ≠ 0) :
    m1*(u1 + p/m1) + m2*(u2 - p/m2) = m1*u1 + m2*u2 := by grind

theorem push_keeps_spin (x y x1 y1 x2 y2 px py : K) :
    (x1*py - y1*px) + ((x-x1)*py - (y-y1)*px) - ((x2*py - y2*px) + ((x-x2)*py - (y-y2)*px)) = 0 := by grind

-- Energy lost in an impact, for one row: rate·p + s·p²/2 with p from `impact_opens`. Nothing is lost for e = 1.
theorem impact_energy (rate e s : K) (ok : s ≠ 0) (two : (2:K) ≠ 0) :
    let p := (1/s)*(1+e)*(-rate)
    2*(rate*p + s*p^2/2) = -(1-e^2)*rate^2/s := by
  have h := Field.mul_inv_cancel ok
  dsimp
  grind

-- One contact on a jointed body: answering with the joints held is the same as solving for both pushes at once.
-- a is the joint's own row, c the contact's, b what they share.
theorem joint_held (a b c p jr cr : K) (ha : a ≠ 0) (free : jr = 0) :
    let q := -(b*p)/a
    jr + a*q + b*p = 0 ∧ cr + b*q + c*p = cr + (c - b^2/a)*p := by
  dsimp
  constructor <;> grind

-- What the joint gives grows in proportion to the push, so its share can be added up afterwards (`shareOut`).
theorem share_adds (a b p1 p2 : K) : -(b*(p1+p2))/a = -(b*p1)/a + -(b*p2)/a := by grind

-- One row of S = L D Lᵀ after the first, and the solution that it gives.
theorem ldl_two (a b c : K) (ha : a ≠ 0) :
    let l := b/a
    a*l = b ∧ l*a*l + (c - b*l) = c := by
  dsimp
  constructor <;> grind

theorem ldl_solves (a b c x y : K) (ha : a ≠ 0) (hd : c - b*(b/a) ≠ 0) :
    let l := b/a
    let d := c - b*l
    let v := (y - l*x)/d
    let u := x/a - l*v
    a*u + b*v = x ∧ b*u + c*v = y := by
  dsimp
  constructor <;> grind

-- Wheels that mesh: pushes with the ratio of the radii keep the rims at the same speed, and the power that goes in comes out.
theorem gear_power (w1 w2 r1 r2 f : K) (mesh : r1*w1 + r2*w2 = 0) : (f*r1)*w1 + (f*r2)*w2 = 0 := by grind

-- Two pistons on one liquid: the volume stays, and so does the energy.
theorem press_power (v1 v2 a1 a2 p : K) (full : a1*v1 + a2*v2 = 0) : (p*a1)*v1 + (p*a2)*v2 = 0 := by grind

-- Velocity Verlet has no error for a constant force.
theorem free_fall (y v g h : K) (two : (2:K) ≠ 0) :
    let half := v - g*(h/2)
    y + h*half = y + v*h - g*h^2/2 ∧ half - g*(h/2) = v - g*h := by
  dsimp
  constructor <;> grind

-- On something that shakes with ω² = s it keeps this sum exactly. The sum bounds y and v only while s h² < 4, so longer steps can blow up.
theorem verlet_keeps (y v s k : K) : -- with h = 2k
    let half := v - k*(s*y)
    let y2 := y + 2*k*half
    let v2 := half - k*(s*y2)
    v2^2 + s*(1 - s*k^2)*y2^2 = v^2 + s*(1 - s*k^2)*y^2 := by
  dsimp
  grind

-- And it goes back the way that it came, whatever the force.
theorem reverses (y v f1 f2 h : K) :
    let half := v + h/2*f1
    let y2 := y + h*half
    let v2 := half + h/2*f2
    let back := v2 - h/2*f2
    y2 - h*back = y ∧ back - h/2*f1 = v := by
  dsimp
  constructor <;> grind

-- Two layers of water: a body that takes the area s out of a tank of width w lifts the level by s/w.
theorem level_rises (volume s w level : K) (ok : w ≠ 0) (full : w*level = volume + s) : level = volume/w + s/w := by grind

-- Fresnel's shares add up to all of the light, for both polarisations.
theorem fresnel_across (n1 n2 a b : K) (ok : n1*a + n2*b ≠ 0) (up : n1*a ≠ 0) :
    ((n1*a - n2*b)/(n1*a + n2*b))^2 + n2*b/(n1*a) * (2*n1*a/(n1*a + n2*b))^2 = 1 := by grind

theorem fresnel_along (n1 n2 a b : K) (ok : n1*b + n2*a ≠ 0) (up : n1*a ≠ 0) :
    ((n1*b - n2*a)/(n1*b + n2*a))^2 + n2*b/(n1*a) * (2*n1*a/(n1*b + n2*a))^2 = 1 := by grind

-- Small ball on a big one, as the two impacts in the sandbox make it.
theorem superball (M m v : K) (ok : M + m ≠ 0) :
    let u := v*(3*M - m)/(M + m)
    let U := v*(M - 3*m)/(M + m)
    M*U + m*u = M*v - m*v ∧ U - u = -(v + v) := by
  dsimp
  constructor <;> grind

end CMKit.Planar
