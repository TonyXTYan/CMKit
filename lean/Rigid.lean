import Std

/- Exact identities for the body-frame right-hand side and the Boris
   velocity rotation. The RK4 step need not preserve energy exactly. -/
namespace CMKit.Rigid
open Lean.Grind
variable {K : Type} [Field K]

-- Components a,b,c are the angular momentum in body axes, u,v,w
-- are the angular velocity. The gyroscopic term does no work.
theorem euler_power (a b c u v w x y z : K) :
    u*(x-(v*c-w*b)) + v*(y-(w*a-u*c)) + w*(z-(u*b-v*a)) =
    u*x + v*y + w*z := by grind

theorem free_momentum (a b c u v w : K) :
    a*(w*b-v*c) + b*(u*c-w*a) + c*(v*a-u*b) = 0 := by grind

-- The quaternion derivative is perpendicular to the quaternion.
theorem quaternion_tangent (s a b c u v w : K) :
    s*(-(a*u+b*v+c*w)/2) + a*((s*u+b*w-c*v)/2) +
    b*((s*v+c*u-a*w)/2) + c*((s*w+a*v-b*u)/2) = 0 := by grind

theorem normalise (s a b c length : K) (size : length^2 = s^2+a^2+b^2+c^2)
    (nz : length ≠ 0) : (s/length)^2 + (a/length)^2 + (b/length)^2 + (c/length)^2 = 1 := by
  grind

abbrev Vec (K : Type) := K × K × K
def dot (x y : Vec K) := x.1*y.1 + x.2.1*y.2.1 + x.2.2*y.2.2
def cross (x y : Vec K) : Vec K :=
  (x.2.1*y.2.2-x.2.2*y.2.1, x.2.2*y.1-x.1*y.2.2, x.1*y.2.1-x.2.1*y.1)
def add (x : Vec K) (h : K) (y : Vec K) : Vec K :=
  (x.1+h*y.1, x.2.1+h*y.2.1, x.2.2+h*y.2.2)
def norm2 (x : Vec K) := dot x x

theorem update_norm (x y : Vec K) (h : K) :
    norm2 (add x h y) = norm2 x + 2*h*dot x y + h^2*norm2 y := by
  simp only [norm2, dot, add]
  grind

-- Rotation q v q⁻¹ with q = (s,u), evaluated as two cross products.
theorem world_rotation (v u : Vec K) (s : K) (unit : s^2 + norm2 u = 1) :
    norm2 (add v 2 (cross u (add (cross u v) s v))) = norm2 v := by
  rw [update_norm]
  have d : dot v (cross u (add (cross u v) s v)) = -norm2 (cross u v) := by
    simp only [dot, add, cross, norm2]
    grind
  have n : norm2 (cross u (add (cross u v) s v)) = (s^2+norm2 u)*norm2 (cross u v) := by
    simp only [norm2, dot, cross, add]
    grind
  rw [d, n, unit]
  grind

-- t = (q/m) hB/2. The two electric half kicks bracket this rotation.
def prime (v t : Vec K) := add v 1 (cross v t)
def boris (v t : Vec K) := add v (2/(1+norm2 t)) (cross (prime v t) t)

theorem boris_speed (v t : Vec K) (nz : 1+norm2 t ≠ 0) :
    norm2 (boris v t) = norm2 v := by
  have d : dot v (cross (prime v t) t) = -norm2 (cross v t) := by
    simp only [norm2, prime, dot, cross, add]
    grind
  have n : norm2 (cross (prime v t) t) = (1+norm2 t) * norm2 (cross v t) := by
    simp only [norm2, prime, dot, cross, add]
    grind
  unfold boris
  rw [update_norm, d, n]
  grind

end CMKit.Rigid
