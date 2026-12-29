import Std

namespace CMKit.DoublePendulum
open Lean.Grind Std
variable {K : Type} [Field K]

-- s and c denote sin and cos of θ₁ − θ₂. The scaled accelerations
-- u = L₁α₁, v = L₂α₂ are found by elimination.
def pivot (m n s : K) := m + n * s^2

theorem pivot_pos [LE K] [LT K] [LawfulOrderLT K] [IsLinearOrder K] [OrderedRing K]
    (m n s : K) (hm : 0 < m) (hn : 0 ≤ n) : 0 < pivot m n s := by
  have h : 0 ≤ n * s^2 := OrderedRing.mul_nonneg hn OrderedRing.sq_nonneg
  unfold pivot
  grind

-- A, B are the right-hand sides of the two equations. No assumption about
-- a time integrator is needed for the acceleration solve.
theorem solve (m n s c A B : K) (circle : s^2 + c^2 = 1) (hp : pivot m n s ≠ 0) :
    let u := (A - n*c*B) / pivot m n s
    let v := B - c*u
    (m+n)*u + n*c*v = A ∧ c*u + v = B := by
  have p : m+n-n*c^2 = pivot m n s := by unfold pivot; grind
  have div : pivot m n s * ((A - n*c*B) / pivot m n s) = A - n*c*B := by grind
  dsimp
  constructor
  · grind
  · grind

-- α and β here are sine values, d is cos θ₂. This is the cancellation-
-- avoiding numerator used by the numerical kernels, with X,Y = Lᵢωᵢ².
theorem numerator (m n g s c α β d X Y : K) (angle : α - c*β = s*d) :
    (-(m+n)*g*α - n*Y*s) - n*c*(-g*β + X*s) =
      -m*g*α - n*s*(g*d + Y + c*X) := by grind

-- Sign reversal of both angles and velocities is a left/right reflection.
-- For an odd vector field, every stage of the classical step respects it.
abbrev State (K : Type) := Fin 4 → K
def reflect (x : State K) : State K := fun i => -(x i)
def shift (x k : State K) (a : K) : State K := fun i => x i + a*k i

def rk4 (f : State K → State K) (x : State K) (h : K) : State K :=
  let a := f x
  let b := f (shift x a (h/2))
  let c := f (shift x b (h/2))
  let d := f (shift x c h)
  fun i => x i + h/6*(a i + 2*b i + 2*c i + d i)

theorem reflect_shift (x k : State K) (a : K) :
    shift (reflect x) (reflect k) a = reflect (shift x k a) := by
  funext i
  unfold shift reflect
  grind

theorem reflect_rk4 (f : State K → State K) (odd : ∀ x, f (reflect x) = reflect (f x))
    (x : State K) (h : K) : rk4 f (reflect x) h = reflect (rk4 f x h) := by
  funext i
  simp only [rk4, odd, reflect_shift]
  unfold reflect
  grind

-- The field takes sine and cosine as arguments so the algebraic part
-- only depends on their parity. No axiom about a floating-point library.
def field (sin cos : K → K) (m n l r g : K) (x : State K) : State K :=
  let s := sin (x 0 - x 1)
  let c := cos (x 0 - x 1)
  let u := (-m*g*sin (x 0) - n*s*(g*cos (x 1) + r*x 3^2 + c*l*x 2^2)) / pivot m n s
  let v := -g*sin (x 1) + l*x 2^2*s - c*u
  fun i => if i = 0 then x 2 else if i = 1 then x 3 else if i = 2 then u/l else v/r

theorem mirror_step (sin cos : K → K) (hs : ∀ z, sin (-z) = -sin z)
    (hc : ∀ z, cos (-z) = cos z) (m n l r g : K) (x : State K) (h : K) :
    rk4 (field sin cos m n l r g) (reflect x) h =
    reflect (rk4 (field sin cos m n l r g) x h) := by
  apply reflect_rk4
  intro y
  have neg : -(y 0) - -(y 1) = -(y 0 - y 1) := by grind
  have same : ∀ s : K, pivot m n (-s) = pivot m n s := by
    intro s
    unfold pivot
    grind
  funext i
  simp only [field, reflect, neg, hs, hc, same]
  split
  · rfl
  split
  · rfl
  split <;> grind

-- The finite-time statistic is additive in log growth. Adjacent intervals
-- with the same intermediate distance combine by duration-weighted averaging.
def rate (logStart logEnd duration : K) := (logEnd - logStart) / duration

theorem combine_rates (a b c t u : K) (ht : t ≠ 0) (hu : u ≠ 0) :
    (t * rate a b t + u * rate b c u) / (t+u) = rate a c (t+u) := by
  unfold rate
  have h₁ : t*((b-a)/t) = b-a := by grind
  have h₂ : u*((c-b)/u) = c-b := by grind
  rw [h₁, h₂]
  grind

end CMKit.DoublePendulum
