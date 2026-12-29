import Std

/- For a bond use d = q_i − q_j and w = 1/m_i + 1/m_j. The position
   solve is Newton iteration along the old gradient, the velocity solve
   uses the new one. The dot products can be in any dimension. -/
namespace CMKit.Constraints
open Lean.Grind
variable {K : Type} [Field K]

theorem internal_impulse (u v a b impulse : K) (na : a ≠ 0) (nb : b ≠ 0) :
    a*(u+impulse/a) + b*(v-impulse/b) = a*u + b*v := by grind

theorem relative_change (u v a b d lam : K) :
    (u+lam*d/a) - (v-lam*d/b) = (u-v) + (1/a+1/b)*lam*d := by grind

-- One term of ‖r + wλd‖², summed over Cartesian components.
theorem expand_square (r d w lam : K) :
    (r+w*lam*d)^2 = r^2 + 2*w*lam*(r*d) + (w*lam)^2*d^2 := by grind

-- A single SHAKE update leaves just the quadratic residual.
theorem shake_residual (r2 length2 rd d2 w : K) (ok : 2*w*rd ≠ 0) :
    let lam := (length2-r2)/(2*w*rd)
    (r2 + 2*w*lam*rd + (w*lam)^2*d2) - length2 = (w*lam)^2*d2 := by
  have h := Field.div_mul_cancel (x := length2-r2) ok
  dsimp
  grind

-- With rd = r·d the Newton step has size proportional to the residual.
theorem residual_squared (error rd d2 w : K) (ok : 2*w*rd ≠ 0) :
    let lam := -error/(2*w*rd)
    4*rd^2*((w*lam)^2*d2) = error^2*d2 := by
  have h := Field.div_mul_cancel (x := -error) ok
  dsimp
  grind

theorem rattle_tangent (dv d2 w : K) (ok : w*d2 ≠ 0) :
    let lam := -dv/(w*d2)
    dv + w*lam*d2 = 0 := by
  have h := Field.div_mul_cancel (x := -dv) ok
  dsimp
  grind

-- Equal and opposite central impulses preserve angular momentum in any plane.
theorem bond_torque (x y u v lam : K) :
    (x*lam*(y-v) - y*lam*(x-u)) - (u*lam*(y-v) - v*lam*(x-u)) = 0 := by grind

theorem corrected_drift (q velocity h trial corrected : K)
    (nonzero : h ≠ 0) (advance : trial = q+h*velocity) :
    q+h*(velocity + (corrected-trial)/h) = corrected := by grind

end CMKit.Constraints
