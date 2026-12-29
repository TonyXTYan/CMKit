import Std

/- Algebra used by the tree, cell list and direct Hermite implementations. -/
namespace CMKit.Spatial
open Lean.Grind
variable {K : Type} [Field K]

-- Monopole reduction preserves each first moment. weights = (mass,coordinate).
def mass (weights : List (K × K)) := (weights.map Prod.fst).sum
def moment (weights : List (K × K)) := (weights.map fun p => p.1*p.2).sum
def centre (weights : List (K × K)) (m : K) :=
  (weights.map fun p => p.1/m*p.2).sum

theorem weighted_centre (weights : List (K × K)) (m : K) (nz : m ≠ 0) :
    m * centre weights m = moment weights := by
  unfold centre moment
  induction weights with
  | nil => simp only [List.map_nil, List.sum_nil]; grind
  | cons p ps ih => simp only [List.map_cons, List.sum_cons]; grind

theorem dipole (weights : List (K × K)) (nz : mass weights ≠ 0) :
    moment weights - mass weights * centre weights (mass weights) = 0 := by
  rw [weighted_centre weights _ nz]
  grind

section Ordered
variable [LE K] [LT K] [Std.LawfulOrderLT K] [Std.IsLinearOrder K] [OrderedRing K]

def accept (inside : Bool) (width theta distance : K) : Prop :=
  inside = false ∧ width < theta * distance

omit [LE K] [Std.LawfulOrderLT K] [Std.IsLinearOrder K] [OrderedRing K] in
theorem containing_cell (width theta distance : K) :
    ¬accept true width theta distance := by simp [accept]

theorem direct_limit (inside : Bool) (width distance : K) (nonneg : 0 ≤ width) :
    ¬accept inside width 0 distance := by unfold accept; grind

-- A cell is 2r wide. If cells differ by at least two along any axis
-- then their points are separated by more than the cutoff on that axis.
theorem cell_exclusion (x y lo hi r : K) (radius : 0 < r)
    (first : x < lo+2*r) (second : hi ≤ y) (gap : lo+4*r ≤ hi) :
    r < y-x := by grind
end Ordered

-- Pair acceleration and jerk rescale to opposite forces and derivatives.
theorem pair_balance (mi mj common : K) :
    mi*(mj*common) + mj*(-mi*common) = 0 := by grind

-- u = dr/r and slope = 3 u·dv. Here x,v are matching components
-- and rv is the full dot product dr·dv.
theorem jerk (r x v rv : K) (nz : r ≠ 0) :
    (v - x/r*(3*rv/r))/r/r/r = v/r^3 - 3*x*rv/r^5 := by grind

-- The Hermite corrector integrates a cubic exactly if supplied with
-- exact endpoint values and derivatives. The prediction has its own error.
theorem hermite_cubic [IsCharP K 0] (a b c d h : K) :
    let f := fun t => a+b*t+c*t^2+d*t^3
    let df := fun t => b+2*c*t+3*d*t^2
    h*((f 0 + f h)/2+h*(df 0-df h)/12) =
      a*h + b*h^2/2 + c*h^3/3 + d*h^4/4 := by
  dsimp
  grind

theorem predictor_corrector [IsCharP K 0] (x v a j h : K) :
    let xp := x+h*(v+h*(a/2+h*j/6))
    let vp := v+h*(a+h*j/2)
    let b := a+h*j
    let next := v+h*((a+b)/2+h*(j-j)/12)
    next = vp ∧ x+h*((v+next)/2+h*(a-b)/12) = xp := by
  dsimp
  grind

end CMKit.Spatial
