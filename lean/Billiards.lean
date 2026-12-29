import Std

/- Algebra of the event-driven square billiard. Distances along the ray
   are measured in metres, so (a,b) is a unit direction. The disc centre
   is the origin. Floating-point grazing and corner tolerances are separate. -/
namespace CMKit.Billiards
open Lean.Grind
variable {K : Type} [Field K]

def normSq (v : K × K) := v.1^2 + v.2^2
def dot (v n : K × K) := v.1*n.1 + v.2*n.2
def tangent (v n : K × K) := v.2*n.1 - v.1*n.2

def reflect (v n : K × K) : K × K :=
  (v.1 - 2*dot v n*n.1, v.2 - 2*dot v n*n.2)

theorem normal_reversed (v n : K × K) (unit : normSq n = 1) :
    dot (reflect v n) n = -dot v n := by
  unfold normSq at unit
  simp only [reflect, dot]
  grind

theorem tangent_unchanged (v n : K × K) :
    tangent (reflect v n) n = tangent v n := by
  simp only [tangent, reflect]
  grind

theorem involution (v n : K × K) (unit : normSq n = 1) :
    reflect (reflect v n) n = v := by
  have h := normal_reversed v n unit
  unfold reflect at *
  cases v
  congr 1 <;> grind

theorem speed (v n : K × K) (unit : normSq n = 1) :
    normSq (reflect v n) = normSq v := by
  unfold normSq at unit
  simp only [normSq, reflect, dot]
  grind

-- A corner is two perpendicular wall reflections, in either order.
theorem corner (u v : K) :
    reflect (reflect (u,v) (1,0)) (0,1) = (-u,-v) ∧
    reflect (reflect (u,v) (0,1)) (1,0) = (-u,-v) := by
  simp only [reflect, dot]
  constructor <;> congr 1 <;> grind

theorem speed_along_path (ns : List (K × K)) (v : K × K)
    (unit : ∀ n ∈ ns, normSq n = 1) :
    normSq (ns.foldl reflect v) = normSq v := by
  induction ns generalizing v with
  | nil => rfl
  | cons n tail ih =>
    rw [List.foldl_cons, ih _ (by intro a ha; exact unit a (by simp [ha]))]
    exact speed v n (unit n (by simp))

theorem wall_hit (x a wall : K) (nz : a ≠ 0) :
    x + ((wall-x)/a)*a = wall := by rw [Field.div_mul_cancel nz]; grind

-- p is the distance to closest approach, z is the signed perpendicular
-- offset divided by radius r, and c = √(1-z²). q is the starting radius.
def flight (q r p c : K) := (q-r)*(q+r)/(p+r*c)

theorem rationalised (x y a b p q r z c : K)
    (dir : a^2+b^2 = 1) (radius : q^2 = x^2+y^2)
    (along : p = -x*a-y*b) (across : r*z = y*a-x*b)
    (chord : c^2+z^2 = 1) (nz : p+r*c ≠ 0) :
    flight q r p c = p-r*c := by
  have rotate : p^2+(r*z)^2 = q^2 := by rw [along, across]; grind
  have factor : (q-r)*(q+r) = (p-r*c)*(p+r*c) := by grind
  unfold flight
  rw [factor]
  grind

def discNormal (a b c z : K) := (-c*a-z*b, -c*b+z*a)

theorem disc_contact (x y a b p r z c : K)
    (dir : a^2+b^2 = 1) (along : p = -x*a-y*b) (across : r*z = y*a-x*b) :
    (x + (p-r*c)*a, y + (p-r*c)*b) =
    (r*(discNormal a b c z).1, r*(discNormal a b c z).2) := by
  unfold discNormal
  congr 1 <;> grind

theorem disc_normal (a b c z : K) (dir : a^2+b^2 = 1) (chord : c^2+z^2 = 1) :
    normSq (discNormal a b c z) = 1 ∧ dot (a,b) (discNormal a b c z) = -c := by
  simp only [discNormal, normSq, dot]
  grind

theorem disc_outgoing (a b c z speed : K) (dir : a^2+b^2 = 1) :
    let n := discNormal a b c z
    reflect (speed*a,speed*b) n = (speed*(a+2*c*n.1), speed*(b+2*c*n.2)) := by
  simp only [reflect, discNormal, dot]
  congr 1 <;> grind

-- Before the near root the signed squared separation from the circle
-- is the product of two strictly positive factors.
theorem before_hit [LE K] [LT K] [Std.LawfulOrderLT K] [Std.IsLinearOrder K] [OrderedRing K]
    (x y a b p r z c t : K) (dir : a^2+b^2 = 1)
    (along : p = -x*a-y*b) (across : r*z = y*a-x*b)
    (chord : c^2+z^2 = 1) (extent : 0 ≤ r*c) (early : t < p-r*c) :
    r^2 < (x+t*a)^2 + (y+t*b)^2 := by
  have rotate : p^2+(r*z)^2 = x^2+y^2 := by rw [along, across]; grind
  have factor : (x+t*a)^2 + (y+t*b)^2 - r^2 = (p-r*c-t)*(p+r*c-t) := by grind
  have := OrderedRing.mul_pos (show 0 < p-r*c-t by grind) (show 0 < p+r*c-t by grind)
  grind

end CMKit.Billiards
