import Std

/- Local derivatives are inputs to these algebraic identities. Each Euler–
   Lagrange row contracts the velocity Hessian with acceleration, and the
   mixed derivatives with velocity. No assumption of constant mass. -/
namespace CMKit.Mechanics
open Lean.Grind
variable {K : Type} [Field K]

theorem euler_lagrange_row (ma lq lvq_v lvt force : K) :
    ma = lq + force - lvt - lvq_v ↔ ma + lvq_v + lvt - lq = force := by grind

-- The differential dH = d(p·v − L) loses its dv terms when L_v = p.
theorem legendre_differential (p v dp dv lq dq lv lt dt : K) (dual : lv = p) :
    dp*v + p*dv - (lq*dq + lv*dv + lt*dt) = v*dp - lq*dq - lt*dt := by grind

-- One term of dH/dt in canonical coordinates, including an applied force.
theorem hamiltonian_power (hq hp dq dp force : K) (qdot : dq = hp)
    (pdot : dp = -hq + force) : hq*dq + hp*dp = dq*force := by grind

theorem quadratic_dual [IsCharP K 0] (m p v potential : K)
    (nz : m ≠ 0) (regular : m*v = p) :
    p*v - (m*v^2/2 - potential) = p^2/(2*m) + potential := by grind

-- Fourth-order centred differences on either coordinate of a smooth input.
theorem first_stencil [IsCharP K 0] (a b c d e x h : K) (nz : h ≠ 0) :
    let f := fun r => a*r^4+b*r^3+c*r^2+d*r+e
    (f (x-2*h)-8*f (x-h)+8*f (x+h)-f (x+2*h))/(12*h) =
      4*a*x^3+3*b*x^2+2*c*x+d := by
  dsimp
  grind

theorem second_stencil [IsCharP K 0] (a b c d e x h : K) (nz : h ≠ 0) :
    let f := fun r => a*r^4+b*r^3+c*r^2+d*r+e
    (-f (x-2*h)+16*f (x-h)-30*f x+16*f (x+h)-f (x+2*h))/(12*h^2) =
      12*a*x^2+6*b*x+2*c := by
  dsimp
  grind

-- For Ld = h L(t+h/2,(q+q')/2,(q'-q)/h), the initial and final
-- momenta are −D₁Ld and D₂Ld. Adjacent momenta must match.
theorem discrete_momenta [IsCharP K 0] (p next h lq lv : K)
    (start : p = lv-h/2*lq) (finish : next = p+h*lq) :
    next = lv+h/2*lq ∧ (next+p)/2 = lv := by grind

theorem discrete_stationary (p leftQ leftV rightQ rightV h k : K)
    (outgoing : p = leftV+h/2*leftQ) (incoming : p = rightV-k/2*rightQ) :
    (leftV+h/2*leftQ) + (k/2*rightQ-rightV) = 0 := by grind

theorem cyclic_momentum (p next h lq : K) (cyclic : lq = 0) (update : next = p+h*lq) :
    next = p := by grind

-- Directional derivative of the midpoint residual L_v − h L_q/2 − p.
theorem variational_jacobian (a vv vq qv qq : K) :
    (vv + vq*a) - a*(qv + qq*a) = vv + a*(vq-qv) - a^2*qq := by grind

theorem oscillator_energy [IsCharP K 0] (q p q' p' m k h : K)
    (drift : m*(q'-q) = h*(p+p')/2) (kick : p'-p = -h*k*(q+q')/2) :
    p'^2 + m*k*q'^2 = p^2 + m*k*q^2 := by
  have first : m*(q'-q)*(k*(q+q')) = h*(p+p')/2*(k*(q+q')) := by rw [drift]
  have second : (p'-p)*(p+p') = -h*k*(q+q')/2*(p+p') := by rw [kick]
  grind

end CMKit.Mechanics
