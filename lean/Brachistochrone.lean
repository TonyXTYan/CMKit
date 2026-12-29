import Std

/- Algebra of the frictionless race, in exact arithmetic. The cycloid's
   rolling angle is 2p. Write s = sin p, c = cos p, and R for the radius. -/
namespace CMKit.Brachistochrone
open Lean.Grind
variable {K : Type} [Field K]

def run (R p s c : K) := 2*R*(p-s*c)
def drop (R s : K) := 2*R*s^2

-- Both branches bisect an increasing function, using either the angle
-- or its distance from 2π. The width law is independent of the comparison.
def refine (below : K → Bool) (p : K × K) : K × K :=
  let mid := (p.1 + p.2)/2
  if below mid then (mid, p.2) else (p.1, mid)

def bracket (below : K → Bool) (upper : K) : Nat → K × K
  | 0 => (0, upper)
  | n+1 => refine below (bracket below upper n)

theorem width [IsCharP K 0] (below : K → Bool) (upper : K) (n : Nat) :
    ((bracket below upper n).2 - (bracket below upper n).1) * 2^n = upper := by
  induction n with
  | zero => rw [bracket, Semiring.pow_zero]; grind
  | succ n ih =>
    rw [bracket, Semiring.pow_succ]
    unfold refine
    dsimp only
    split <;> grind

-- Solve X sin²p = Y(p - sin p cos p), then recover the scale from Y.
theorem endpoint (X Y p s c : K) (fit : X*s^2 = Y*(p-s*c)) (nz : 2*s^2 ≠ 0) :
    let R := Y/(2*s^2)
    run R p s c = X ∧ drop R s = Y := by
  have h := Field.div_mul_cancel (x := Y) nz
  dsimp [run, drop]
  grind

-- θ = 2p advances at constant angular rate w = √(g/R).
-- Differentiating the cycloid gives the two velocity components below.
theorem cycloid_speed (R s c w g : K) (unit : s^2+c^2 = 1) (rate : R*w^2 = g) :
    (2*R*w*s^2)^2 + (2*R*w*s*c)^2 = 2*g*drop R s := by
  unfold drop
  grind

-- On the straight ramp, fraction travelled is (t/T)².
theorem ramp_speed (X Y g T t : K) (time : g*Y*T^2 = 2*(X^2+Y^2)) (nz : T ≠ 0) :
    (2*X*t/T^2)^2 + (2*Y*t/T^2)^2 = 2*g*Y*(t/T)^2 := by
  grind

-- Clearing the common positive factor gY avoids division near a vertical launch.
theorem time_gap (R p s c g ramp cycloid : K) (unit : s^2+c^2 = 1)
    (line : g*drop R s*ramp^2 = 2*((run R p s c)^2+(drop R s)^2))
    (arc : g*cycloid^2 = 4*R*p^2) :
    g*drop R s*(ramp^2 - cycloid^2) = 8*(R*(s-p*c))^2 := by
  unfold run drop at *
  grind

section Ordered
variable [LE K] [LT K] [Std.LawfulOrderLT K] [Std.IsLinearOrder K] [OrderedRing K]

theorem encloses (below : K → Bool) (upper root : K) (n : Nat)
    (lo : 0 ≤ root) (hi : root ≤ upper)
    (comparison : ∀ x, below x = true ↔ x < root) :
    (bracket below upper n).1 ≤ root ∧ root ≤ (bracket below upper n).2 := by
  induction n with
  | zero => exact ⟨lo, hi⟩
  | succ n ih =>
    rw [bracket]
    unfold refine
    dsimp only
    split <;> grind

theorem race_order (R p s c g ramp cycloid : K) (unit : s^2+c^2 = 1)
    (line : g*drop R s*ramp^2 = 2*((run R p s c)^2+(drop R s)^2))
    (arc : g*cycloid^2 = 4*R*p^2) (weight : 0 < g*drop R s)
    (forward : 0 ≤ ramp) : cycloid ≤ ramp := by
  have gap := time_gap R p s c g ramp cycloid unit line arc
  have nn : 0 ≤ (R*(s-p*c))^2 := OrderedRing.sq_nonneg
  by_cases h : cycloid ≤ ramp
  · exact h
  have diff : 0 < cycloid^2 - ramp^2 := by
    have pos := OrderedRing.mul_pos (show 0 < cycloid - ramp by grind)
      (show 0 < cycloid + ramp by grind)
    grind
  have := OrderedRing.mul_pos weight diff
  grind

end Ordered

end CMKit.Brachistochrone
