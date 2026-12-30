import Std

-- Algorithm identities for the scaled arithmetic in oscillations.js and its ports.
-- The physical determinant and the Hurwitz inequalities are in physlib_ClassicalMechanics.
namespace CMKit.CoupledStability
open Lean.Grind
variable {K : Type} [Field K]

-- The damping rates have been put in order s ≥ t > 0. We use the
-- identities defining r = t/s and y = (v-u)/(1+r) after clearing denominators.
theorem shifts (s t u v r y : K) (ratio : s*r = t) (step : (1+r)*y = v-u) :
    y*(s+t) = s*(v-u) ∧ (r*y)*(s+t) = t*(v-u) := by
  rw [← ratio, ← step]
  constructor <;> grind

-- The weighted mean gives the squared angular frequency at the lower limit.
theorem frequency (s t u v r y : K) (ratio : s*r = t) (step : (1+r)*y = v-u) :
    (u+r*y)*(s+t) = s*u+t*v := by
  have h := (shifts s t u v r y ratio step).2
  grind

-- Splitting the difference before squaring gives the detuning term.
theorem detuning (s t u v r y : K) (ratio : s*r = t) (step : (1+r)*y = v-u) :
    (y*(r*y))*(s+t)^2 = s*t*(v-u)^2 := by
  have h := shifts s t u v r y ratio step
  calc
    _ = (y*(s+t))*((r*y)*(s+t)) := by grind
    _ = _ := by rw [h.1, h.2]; grind

-- The fallback applies a square root of the ratio twice.
theorem split (r y q : K) (root : q^2 = r) :
    y*q*q = r*y ∧ (y*q)^2 = y*(r*y) := by
  rw [← root]
  constructor <;> grind

-- Reassign the frequency scale k between the three factors. The scale
-- m multiplies both contributions to the lower limit before division.
theorem scaled_sum (s t w k m left right : K) (hk : k ≠ 0) (hm : m ≠ 0) :
    (left*m*right + (s/k*m*t)*(k*w)*4)/m = left*right + s*t*w*4 := by
  have hs : s/k*k = s := by grind
  have step : s/k*m*t*(k*w)*4 = s/k*k*m*t*w*4 := by grind
  rw [step, hs]
  grind

end CMKit.CoupledStability
