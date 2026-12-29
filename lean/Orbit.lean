import Std

/- A velocity Verlet step written as three shears. The coefficient f x y
   is −μ/r³ in the orbital backend. The identities hold for any central
   coefficient, on steps for which both force evaluations are defined. -/
namespace CMKit.Orbit
open Lean.Grind

structure State (K : Type) where
  x : K
  y : K
  u : K
  v : K

variable {K : Type} [Field K]

def angular (p : State K) := p.x*p.v - p.y*p.u

def kick (f : K → K → K) (dt : K) (p : State K) : State K :=
  let a := dt * f p.x p.y
  { p with u := p.u + a*p.x, v := p.v + a*p.y }

def drift (dt : K) (p : State K) : State K :=
  { p with x := p.x + dt*p.u, y := p.y + dt*p.v }

def verlet (f : K → K → K) (h : K) (p : State K) :=
  kick f (h/2) (drift h (kick f (h/2) p))

theorem angular_kick (f : K → K → K) (dt : K) (p : State K) :
    angular (kick f dt p) = angular p := by
  unfold angular kick
  grind

theorem angular_drift (dt : K) (p : State K) :
    angular (drift dt p) = angular p := by
  unfold angular drift
  grind

theorem angular_verlet (f : K → K → K) (h : K) (p : State K) :
    angular (verlet f h p) = angular p := by
  simp only [verlet, angular_kick, angular_drift]

theorem angular_trajectory (f : K → K → K) (steps : List K) (p : State K) :
    angular (steps.foldl (fun s dt => verlet f dt s) p) = angular p := by
  induction steps generalizing p with
  | nil => rfl
  | cons dt tail ih => simp only [List.foldl_cons, ih, angular_verlet]

theorem undo_kick (f : K → K → K) (dt : K) (p : State K) :
    kick f (-dt) (kick f dt p) = p := by
  cases p
  simp only [kick]
  congr 1 <;> grind

theorem undo_drift (dt : K) (p : State K) :
    drift (-dt) (drift dt p) = p := by
  cases p
  simp only [drift]
  congr 1 <;> grind

theorem undo_verlet (f : K → K → K) (h : K) (p : State K) :
    verlet f (-h) (verlet f h p) = p := by
  have half : -h / 2 = -(h / 2) := by grind
  simp only [verlet, half, undo_kick, undo_drift]

-- Squared eccentricity identity with denominators cleared. Divide by
-- μ²r² for nonzero μ,r to recover e² = 1 + 2 E j²/μ².
theorem eccentricity (x y u v μ r : K) (radius : x^2 + y^2 = r^2) :
    let j := x*v - y*u
    (r*v*j - μ*x)^2 + (-r*u*j - μ*y)^2 =
      μ^2*r^2 + (r^2*(u^2 + v^2) - 2*μ*r)*j^2 := by
  dsimp
  grind

end CMKit.Orbit
