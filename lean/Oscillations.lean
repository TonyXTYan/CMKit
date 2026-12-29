import Std

namespace CMKit.Oscillations
open Lean.Grind
variable {K : Type} [Field K]

-- Normal coordinates are half the sum and half the difference.
theorem recover [IsCharP K 0] (x y : K) :
    (x+y)/2 + (x-y)/2 = x ∧ (x+y)/2 - (x-y)/2 = y := by grind

def energy (m k c x y u v : K) :=
  (m*u^2 + k*x^2)/2 + (m*v^2 + k*y^2)/2 + c*(y-x)^2/2

theorem decompose [IsCharP K 0] (m k c a b u v : K) :
    energy m k c (a+b) (a-b) (u+v) (u-v) =
      (m*u^2 + k*a^2) + (m*v^2 + (k+2*c)*b^2) := by
  unfold energy
  grind

-- A mode update is an exact rotation in coordinates (ω x, v).
def mode (x v ω co si : K) : K × K :=
  (x*co + v*si/ω, v*co - x*ω*si)

theorem mode_energy (x v m k ω co si : K) (freq : m*ω^2 = k)
    (unit : co^2+si^2 = 1) (nz : ω ≠ 0) :
    let next := mode x v ω co si
    m*next.2^2 + k*next.1^2 = m*v^2 + k*x^2 := by
  have scaled : ω*(x*co + v*si/ω) = ω*x*co + v*si := by grind
  have rotation : (v*co - x*ω*si)^2 + (ω*x*co + v*si)^2 = v^2 + (ω*x)^2 := by grind
  dsimp [mode]
  rw [← freq]
  grind

-- Evolve both modes and recombine the two masses. The central spring
-- energy is counted exactly once in energy.
theorem coupled_energy [IsCharP K 0] (m k c a b u v ω ν co si d e : K)
    (even : m*ω^2 = k) (odd : m*ν^2 = k+2*c)
    (unit : co^2+si^2 = 1) (unit' : d^2+e^2 = 1) (nz : ω ≠ 0) (nz' : ν ≠ 0) :
    let p := mode a u ω co si
    let q := mode b v ν d e
    energy m k c (p.1+q.1) (p.1-q.1) (p.2+q.2) (p.2-q.2) =
      energy m k c (a+b) (a-b) (u+v) (u-v) := by
  dsimp only
  rw [decompose, decompose, mode_energy a u m k ω co si even unit nz,
    mode_energy b v m (k+2*c) ν d e odd unit' nz']

theorem undo_mode (x v ω co si : K) (unit : co^2+si^2 = 1) (nz : ω ≠ 0) :
    let next := mode x v ω co si
    mode next.1 next.2 ω co (-si) = (x,v) := by
  dsimp [mode]
  congr 1 <;> grind

-- If one mode completes an integer number of cycles and the other an
-- extra half cycle, recombination exchanges the two displacements.
theorem transfer [IsCharP K 0] (x y : K) :
    (x+y)/2 + -((x-y)/2) = y ∧ (x+y)/2 - -((x-y)/2) = x := by grind

-- The nonlinear one-metre period U already includes the release amplitude.
def length (duration cycles unit : K) := (duration/cycles/unit)^2

theorem tuning (duration cycles unit : K) (hn : cycles ≠ 0) (hu : unit ≠ 0) :
    length duration cycles unit * unit^2 * cycles^2 = duration^2 := by
  unfold length
  grind

theorem return_time (duration cycles : K) (hn : cycles ≠ 0) :
    duration/cycles * cycles = duration := Field.div_mul_cancel hn

theorem consecutive_half_cycles (duration cycles : K)
    (hn : cycles ≠ 0) (hs : cycles+1 ≠ 0) (hd : duration ≠ 0) :
    (duration/2)/(duration/(cycles+1)) - (duration/2)/(duration/cycles) = 1/2 := by
  grind

end CMKit.Oscillations
