import Std

/- Algorithm properties of the fixed-pivot pendulum. The crossing predicate
   refers to a trial RK4 step, independently of the exact physical swing. -/
namespace CMKit.Pendulum
open Lean.Grind
variable {K : Type} [Field K]

def advance (f : K → K) (x v h : K) : K × K :=
  let a := f x
  let u := v + h/2*a
  let b := f (x + h/2*v)
  let w := v + h/2*b
  let c := f (x + h/2*u)
  let z := v + h*c
  let d := f (x + h*w)
  (x + h/6*(v+2*u+2*w+z), v + h/6*(a+2*b+2*c+d))

-- In units of √(L/g), change from angle θ to displacement A − θ.
-- The numerical period code uses g(x) = sin(A)cos(x) − cos(A)sin(x).
theorem displacement (f g : K → K) (A x v h : K)
    (relation : ∀ q, g (A-q) = -f q) :
    advance g (A-x) (-v) h = (A - (advance f x v h).1, -(advance f x v h).2) := by
  have change (q u dt : K) : A-q + dt*(-u) = A-(q+dt*u) := by grind
  have push (w a dt : K) : -w + dt*(-a) = -(w+dt*a) := by grind
  simp only [advance, relation, change, push]
  congr 1 <;> grind

theorem rest (f : K → K) (h : K) (zero : f 0 = 0) :
    advance f 0 0 h = (0,0) := by
  simp only [advance, zero, Semiring.mul_zero, Semiring.add_zero]

-- True means the trial has reached or passed the bottom. On equality
-- the upper endpoint moves, just as in the numerical period routine.
def refine (reached : K → Bool) (p : K × K) : K × K :=
  let mid := (p.1+p.2)/2
  if reached mid then (p.1,mid) else (mid,p.2)

def bracket (reached : K → Bool) : Nat → K × K
  | 0 => (0,1)
  | n+1 => refine reached (bracket reached n)

theorem brackets (reached : K → Bool) (lo : reached 0 = false)
    (hi : reached 1 = true) (n : Nat) :
    reached (bracket reached n).1 = false ∧ reached (bracket reached n).2 = true := by
  induction n with
  | zero => exact ⟨lo, hi⟩
  | succ n ih =>
    rw [bracket]
    unfold refine
    dsimp only
    split <;> grind

theorem width [IsCharP K 0] (reached : K → Bool) (n : Nat) :
    ((bracket reached n).2 - (bracket reached n).1) * 2^n = 1 := by
  induction n with
  | zero => rw [bracket, Semiring.pow_zero]; grind
  | succ n ih =>
    rw [bracket, Semiring.pow_succ]
    unfold refine
    dsimp only
    split <;> grind

-- Relative to one small-angle period, the time interval inherited by
-- the full period is four times the final fractional step interval.
theorem period_span [IsCharP K 0] (reached : K → Bool) (n : Nat)
    (t h : K) :
    ((4*(t+h*(bracket reached n).2)) - (4*(t+h*(bracket reached n).1))) * 2^n = 4*h := by
  have := width reached n
  grind

end CMKit.Pendulum
