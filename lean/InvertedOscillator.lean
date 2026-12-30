import Std

/- Exact identities used by the trajectory sampler. The sharp capture time for
   bounded forcing is proved in physlib_ClassicalMechanics. -/
namespace CMKit.InvertedOscillator
open Lean.Grind
variable {K : Type} [Field K]

-- A signed offset b is held fixed for one segment. The numerical update
-- evaluates forward - 1 and backward - 1 directly for short steps.
def step (g d b forward backward : K) : K × K :=
  (g + (g-b)*(forward-1), d*backward - b*(backward-1))

theorem compose (g d b p q r s : K) :
    let y := step g d b p q
    step y.1 y.2 b r s = step g d b (p*r) (q*s) := by
  dsimp [step]
  congr 1 <;> grind

-- The conserved product is proportional to the energy about the shifted equilibrium.
theorem invariant (g d b p q : K) (inverse : p*q = 1) :
    let y := step g d b p q
    (y.1-b)*(y.2-b) = (g-b)*(d-b) := by
  dsimp only [step]
  calc
    _ = (g-b)*(d-b)*(p*q) := by grind
    _ = _ := by rw [inverse]; grind

-- At release, exp(-λT) = 1 - g/b. Subsequent coasting remains on the stable line.
theorem release (g d b p q r s : K) (gap : b-g = b*q) (inverse : p*q = 1) :
    let y := step g d b p q
    step y.1 y.2 0 r s = (0, y.2*s) := by
  have hit : (step g d b p q).1 = 0 := by
    calc
      _ = b - (b-g)*p := by unfold step; grind
      _ = b - b*(p*q) := by rw [gap]; grind
      _ = 0 := by rw [inverse]; grind
  dsimp only
  rw [hit]
  dsimp [step]
  congr 1 <;> grind

end CMKit.InvertedOscillator
