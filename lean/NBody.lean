import Std

/- One Cartesian component per scalar field. Each edge adds a force
   to i and its negative to j. The bodies may be any finite list of
   distinct indices containing the endpoints of the supplied edges. -/
namespace CMKit.NBody
open Lean.Grind
variable {K : Type} [Field K]
abbrev Edge := Nat × Nat
abbrev PairLaw (K : Type) := Nat → Nat → K

def scatter (e : Edge) (f : K) (i : Nat) :=
  (if i = e.1 then f else 0) - (if i = e.2 then f else 0)

def net (edges : List Edge) (law : PairLaw K) (i : Nat) : K :=
  match edges with
  | [] => 0
  | e :: es => scatter e (law e.1 e.2) i + net es law i

-- Dense and sparse traversals of the same edge set agree even when
-- the pairs are visited in a different order.
theorem permutation (law : PairLaw K) (i : Nat) {a b : List Edge} (p : a.Perm b) :
    net a law i = net b law i := by
  induction p with
  | nil => rfl
  | cons e _ ih => simp only [net, ih]
  | swap e f es => simp only [net]; grind
  | trans _ _ h k => exact h.trans k

theorem reverse_edge (i j k : Nat) (f : K) :
    scatter (i,j) f k = scatter (j,i) (-f) k := by
  simp only [scatter]
  split <;> split <;> grind

def sum (ids : List Nat) (v : Nat → K) : K :=
  match ids with
  | [] => 0
  | i :: tail => v i + sum tail v

theorem distribute (ids : List Nat) (v w : Nat → K) (a b : K) :
    sum ids (fun i => a*v i + b*w i) = a*sum ids v + b*sum ids w := by
  induction ids with
  | nil => simp only [sum]; grind
  | cons i tail ih => simp only [sum, ih]; grind

theorem impulse (ids : List Nat) (w : Nat → K) (j : Nat) (f : K) (nodup : ids.Nodup) :
    sum ids (fun i => w i * (if i = j then f else 0)) =
    if j ∈ ids then w j * f else 0 := by
  induction ids with
  | nil => simp [sum]
  | cons i tail ih =>
    rw [List.nodup_cons] at nodup
    rw [sum, ih nodup.2]
    simp only [List.mem_cons]
    split <;> split <;> split <;> grind

theorem weighted_edge (ids : List Nat) (w : Nat → K) (e : Edge) (f : K)
    (nodup : ids.Nodup) (ends : e.1 ∈ ids ∧ e.2 ∈ ids) :
    sum ids (fun i => w i * scatter e f i) = (w e.1 - w e.2)*f := by
  have eq : (fun i => w i * scatter e f i) = (fun i =>
      1 * (w i * (if i = e.1 then f else 0)) + (-1) * (w i * (if i = e.2 then f else 0))) := by
    funext i
    unfold scatter
    grind
  rw [eq, distribute, impulse ids w e.1 f nodup, impulse ids w e.2 f nodup,
      ite_eq_left ends.1, ite_eq_left ends.2]
  grind

def valid (ids : List Nat) (edges : List Edge) :=
  ids.Nodup ∧ ∀ e ∈ edges, e.1 ∈ ids ∧ e.2 ∈ ids

theorem weighted_cons (ids : List Nat) (w : Nat → K) (law : PairLaw K)
    (e : Edge) (es : List Edge) (h : valid ids (e :: es)) :
    sum ids (fun i => w i * net (e :: es) law i) =
      (w e.1 - w e.2) * law e.1 e.2 + sum ids (fun i => w i * net es law i) := by
  have eq : (fun i => w i * net (e :: es) law i) =
      (fun i => 1*(w i * scatter e (law e.1 e.2) i) + 1*(w i * net es law i)) := by
    funext i
    rw [net]
    grind
  rw [eq, distribute, weighted_edge ids w e _ h.1 (h.2 e (by simp))]
  grind

theorem sum_zero (ids : List Nat) : sum ids (fun _ => (0:K)) = 0 := by
  induction ids with
  | nil => rfl
  | cons i tail ih => rw [sum, ih]; grind

theorem internal_balance (ids : List Nat) (edges : List Edge) (law : PairLaw K)
    (h : valid ids edges) : sum ids (net edges law) = 0 := by
  induction edges with
  | nil => exact sum_zero ids
  | cons e es ih =>
    have s := weighted_cons ids (fun _ => 1) law e es h
    have t := ih ⟨h.1, fun a ha => h.2 a (by simp [ha])⟩
    simp only [Semiring.one_mul] at s
    grind

-- Any coordinate plane can be chosen, including in dimensions above three.
def torque (ids : List Nat) (x y fx fy : Nat → K) :=
  sum ids (fun i => x i * fy i) - sum ids (fun i => y i * fx i)

theorem central_torque (ids : List Nat) (edges : List Edge) (x y : Nat → K)
    (factor : PairLaw K) (h : valid ids edges) :
    torque ids x y (net edges (fun i j => factor i j * (x j - x i)))
      (net edges (fun i j => factor i j * (y j - y i))) = 0 := by
  unfold torque
  induction edges with
  | nil =>
    simp only [net, Semiring.mul_zero, sum_zero]
    grind
  | cons e es ih =>
    have t := ih ⟨h.1, fun a ha => h.2 a (by simp [ha])⟩
    rw [weighted_cons ids x _ e es h, weighted_cons ids y _ e es h]
    grind

-- A kick updates the velocity by the force divided by the body's mass.
def kick (m v f : Nat → K) (h : K) (i : Nat) := v i + h * (f i / m i)
def momentum (ids : List Nat) (m v : Nat → K) := sum ids (fun i => m i * v i)

theorem kick_momentum (ids : List Nat) (m v f : Nat → K) (h : K)
    (mass : ∀ i ∈ ids, m i ≠ 0) :
    momentum ids m (kick m v f h) = momentum ids m v + h * sum ids f := by
  unfold momentum
  induction ids with
  | nil => simp only [sum]; grind
  | cons i tail ih =>
    have prev := ih (fun j hj => mass j (by simp [hj]))
    have nz := mass i (by simp)
    simp only [sum, prev]
    unfold kick
    grind

theorem balanced_kick (ids : List Nat) (edges : List Edge) (law : PairLaw K)
    (m v : Nat → K) (h : K) (mass : ∀ i ∈ ids, m i ≠ 0) (ok : valid ids edges) :
    momentum ids m (kick m v (net edges law) h) = momentum ids m v := by
  rw [kick_momentum ids m v _ h mass, internal_balance ids edges law ok]
  grind

-- Stages may be evaluated at different times, positions and velocities.
-- If each stage balances separately, so does the complete RK4 update.
def rkForce (a b c d : Nat → K) (i : Nat) :=
  a i/6 + b i/3 + c i/3 + d i/6

theorem rk4_momentum (ids : List Nat) (m v a b c d : Nat → K) (h : K)
    (mass : ∀ i ∈ ids, m i ≠ 0)
    (balanced : sum ids a = 0 ∧ sum ids b = 0 ∧ sum ids c = 0 ∧ sum ids d = 0) :
    momentum ids m (kick m v (rkForce a b c d) h) = momentum ids m v := by
  have linear (xs : List Nat) :
      sum xs (rkForce a b c d) = sum xs a/6 + sum xs b/3 + sum xs c/3 + sum xs d/6 := by
    induction xs with
    | nil => simp only [sum]; grind
    | cons i tail ih =>
      simp only [sum, ih]
      unfold rkForce
      grind
  rw [kick_momentum ids m v _ h mass, linear]
  grind

-- Angular momentum in any coordinate plane. A kick adds its impulse
-- moment. During free drift the displacement and momentum are parallel.
def angular (ids : List Nat) (m x y u v : Nat → K) :=
  sum ids (fun i => m i * (x i * v i - y i * u i))

theorem angular_drift (ids : List Nat) (m x y u v : Nat → K) (h : K) :
    angular ids m (fun i => x i + h*u i) (fun i => y i + h*v i) u v =
    angular ids m x y u v := by
  unfold angular
  congr 1
  funext i
  grind

theorem angular_kick (ids : List Nat) (m x y u v fx fy : Nat → K) (h : K)
    (mass : ∀ i ∈ ids, m i ≠ 0) :
    angular ids m x y (kick m u fx h) (kick m v fy h) =
    angular ids m x y u v + h * torque ids x y fx fy := by
  unfold angular torque
  induction ids with
  | nil => simp only [sum]; grind
  | cons i tail ih =>
    have prev := ih (fun j hj => mass j (by simp [hj]))
    have nz := mass i (by simp)
    simp only [sum, prev]
    unfold kick
    grind

-- The acceleration can depend on the entire configuration.
def verlet (acc : (Nat → K) → Nat → K) (q v : Nat → K) (h : K) :=
  let half := fun i => v i + h/2 * acc q i
  let next := fun i => q i + h * half i
  (next, fun i => half i + h/2 * acc next i)

theorem verlet_reverse (acc : (Nat → K) → Nat → K) (q v : Nat → K) (h : K) :
    let step := verlet acc q v h
    verlet acc step.1 step.2 (-h) = (q,v) := by
  dsimp only [verlet]
  have undo (x : Nat → K) : (fun i => q i + h*x i + -h*x i) = q := by
    funext i
    grind
  have cancel (x y : K) : x + h/2*y + -h/2*y = x := by grind
  simp only [cancel, undo]

theorem verlet_momentum (ids : List Nat) (m q v : Nat → K) (h : K)
    (force : (Nat → K) → Nat → K) (mass : ∀ i ∈ ids, m i ≠ 0)
    (balanced : ∀ x, sum ids (force x) = 0) :
    let acc := fun x i => force x i / m i
    momentum ids m (verlet acc q v h).2 = momentum ids m v := by
  let half := kick m v (force q) (h/2)
  let next := fun i => q i + h * half i
  change momentum ids m (kick m half (force next) (h/2)) = _
  rw [kick_momentum ids m half _ _ mass, balanced]
  unfold half
  rw [kick_momentum ids m v _ _ mass, balanced]
  grind

-- Power checks for the velocity-dependent forces in forces.*.
theorem magnetic_power (u v w x y z charge : K) :
    u*(charge*(v*z-w*y)) + v*(charge*(w*x-u*z)) + w*(charge*(u*y-v*x)) = 0 := by
  grind

theorem drag_power [LE K] [LT K] [Std.LawfulOrderLT K] [Std.IsLinearOrder K] [OrderedRing K]
    (speedSq coefficient : K) (sq : 0 ≤ speedSq) (damping : 0 ≤ coefficient) :
    -coefficient * speedSq ≤ 0 := by
  have := OrderedRing.mul_nonneg damping sq
  grind

end CMKit.NBody
